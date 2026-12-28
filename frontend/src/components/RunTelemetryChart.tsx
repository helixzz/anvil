import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import ReactECharts from "echarts-for-react";

import type { MetricPoint, PhaseSummary } from "@/api";
import { humanBps, humanIops, humanNs } from "@/lib/format";
import { chartTooltipStyle, escapeHtml, useChartPalette } from "@/lib/chartTheme";

type ViewMode = "stacked" | "composite";
type MetricGroup = "iops" | "bw" | "lat" | "temp";

interface Props {
  metrics: MetricPoint[];
  phases: PhaseSummary[];
  thermalThreshold: number;
}

function formatTimeAxis(val: number): string {
  const d = new Date(val);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

function formatTimeFull(val: number): string {
  const d = new Date(val);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const ss = String(d.getSeconds()).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}

/** Pick one consistent unit across an entire axis so ticks never jump B/MiB/GiB mid-scale. */
function makeBwAxisScaler(maxVal: number): { unit: string; fmt: (v: number) => string } {
  if (maxVal >= 1024 ** 3) {
    return { unit: "GiB/s", fmt: (v) => (v / 1024 ** 3).toFixed(v === 0 ? 0 : 1) };
  }
  if (maxVal >= 1024 ** 2) {
    return { unit: "MiB/s", fmt: (v) => (v / 1024 ** 2).toFixed(0) };
  }
  if (maxVal >= 1024) {
    return { unit: "KiB/s", fmt: (v) => (v / 1024).toFixed(0) };
  }
  return { unit: "B/s", fmt: (v) => v.toFixed(0) };
}

function makeIopsAxisScaler(maxVal: number): { unit: string; fmt: (v: number) => string } {
  if (maxVal >= 1_000_000) {
    return { unit: "M", fmt: (v) => (v / 1_000_000).toFixed(v === 0 ? 0 : 2) };
  }
  if (maxVal >= 1_000) {
    return { unit: "k", fmt: (v) => (v / 1_000).toFixed(0) };
  }
  return { unit: "", fmt: (v) => v.toFixed(0) };
}

function makeLatAxisScaler(maxVal: number): { unit: string; fmt: (v: number) => string } {
  if (maxVal >= 1_000_000) {
    return { unit: "ms", fmt: (v) => (v / 1_000_000).toFixed(v === 0 ? 0 : 1) };
  }
  if (maxVal >= 1_000) {
    return { unit: "µs", fmt: (v) => (v / 1_000).toFixed(0) };
  }
  return { unit: "ns", fmt: (v) => v.toFixed(0) };
}

export function RunTelemetryChart({ metrics, phases, thermalThreshold }: Props) {
  const { t } = useTranslation();
  const palette = useChartPalette();
  const [mode, setMode] = useState<ViewMode>("stacked");
  const [showPhaseLines, setShowPhaseLines] = useState(true);
  const [activeGroups, setActiveGroups] = useState<MetricGroup[]>(["iops", "temp"]);

  const parsed = useMemo(() => {
    const keys = [
      "read_iops",
      "write_iops",
      "read_bw_bytes",
      "write_bw_bytes",
      "read_clat_mean_ns",
      "write_clat_mean_ns",
      "temperature_c",
    ] as const;
    const series: Record<(typeof keys)[number], [number, number][]> = {
      read_iops: [],
      write_iops: [],
      read_bw_bytes: [],
      write_bw_bytes: [],
      read_clat_mean_ns: [],
      write_clat_mean_ns: [],
      temperature_c: [],
    };
    let minT = Infinity;
    let maxT = -Infinity;
    for (const m of metrics) {
      const k = m.metric_name as (typeof keys)[number];
      if (!series[k]) continue;
      const ts = new Date(m.ts).getTime();
      if (Number.isNaN(ts)) continue;
      series[k].push([ts, m.value]);
      if (ts < minT) minT = ts;
      if (ts > maxT) maxT = ts;
    }
    for (const k of keys) series[k].sort((a, b) => a[0] - b[0]);
    const totalPts = keys.reduce((acc, k) => acc + series[k].length, 0);

    const maxOf = (arr: [number, number][]) => arr.reduce((mx, [, v]) => (v > mx ? v : mx), 0);
    const maxIops = Math.max(maxOf(series.read_iops), maxOf(series.write_iops));
    const maxBw = Math.max(maxOf(series.read_bw_bytes), maxOf(series.write_bw_bytes));
    const maxLat = Math.max(maxOf(series.read_clat_mean_ns), maxOf(series.write_clat_mean_ns));
    const maxTemp = Math.max(thermalThreshold + 5, maxOf(series.temperature_c));

    return {
      series,
      totalPts,
      minT: Number.isFinite(minT) ? minT : 0,
      maxT: Number.isFinite(maxT) ? maxT : 0,
      maxIops,
      maxBw,
      maxLat,
      maxTemp,
    };
  }, [metrics, thermalThreshold]);

  const phaseRanges = useMemo(() => {
    const out: {
      name: string;
      order: number;
      start: number;
      end: number;
      status: string;
      isInstant: boolean;
      message: string | null;
    }[] = [];
    for (const p of phases) {
      if (!p.started_at) continue;
      const start = new Date(p.started_at).getTime();
      if (Number.isNaN(start)) continue;
      const status = p.status ?? "complete";
      const rawEnd = p.finished_at ? new Date(p.finished_at).getTime() : parsed.maxT || start + 1000;
      const isInstant = status === "skipped" && (Number.isNaN(rawEnd) || rawEnd <= start);
      if (!isInstant && (Number.isNaN(rawEnd) || rawEnd <= start)) continue;
      out.push({
        name: p.phase_name,
        order: p.phase_order,
        start,
        end: isInstant ? start : rawEnd,
        status,
        isInstant,
        message: p.error_message ?? null,
      });
    }
    out.sort((a, b) => (a.start - b.start) || (a.order - b.order));
    return out;
  }, [phases, parsed.maxT]);

  function findPhaseAt(ts: number): string | null {
    for (const pr of phaseRanges) {
      if (pr.isInstant) continue;
      if (ts >= pr.start && ts <= pr.end) return pr.name;
    }
    return null;
  }

  function toggleGroup(g: MetricGroup) {
    setActiveGroups((prev) => {
      if (prev.includes(g)) {
        if (prev.length === 1) return prev;
        return prev.filter((x) => x !== g);
      }
      return [...prev, g];
    });
  }

  const boundaryLines = useMemo(() => {
    const timed = phaseRanges.filter((pr) => !pr.isInstant);
    if (!showPhaseLines || timed.length <= 1) return [];
    // Skip first boundary when it sits flush against the Y axis.
    return timed.slice(1).map((pr) => ({
      xAxis: pr.start,
      lineStyle: { color: palette.axis, type: "dashed" as const, width: 1, opacity: 0.45 },
      label: { show: false },
    }));
  }, [phaseRanges, showPhaseLines, palette.axis]);

  const bwScale = useMemo(() => makeBwAxisScaler(parsed.maxBw), [parsed.maxBw]);
  const iopsScale = useMemo(() => makeIopsAxisScaler(parsed.maxIops), [parsed.maxIops]);
  const latScale = useMemo(() => makeLatAxisScaler(parsed.maxLat), [parsed.maxLat]);

  const seriesMeta = useMemo(
    () => ({
      read_iops: { name: t("telemetry.readIops"), color: palette.read, fmt: humanIops },
      write_iops: { name: t("telemetry.writeIops"), color: palette.write, fmt: humanIops },
      read_bw_bytes: { name: t("telemetry.readBw"), color: palette.read, fmt: humanBps },
      write_bw_bytes: { name: t("telemetry.writeBw"), color: palette.write, fmt: humanBps },
      read_clat_mean_ns: { name: t("telemetry.readLat"), color: palette.read, fmt: humanNs },
      write_clat_mean_ns: { name: t("telemetry.writeLat"), color: palette.write, fmt: humanNs },
      temperature_c: { name: t("telemetry.temp"), color: palette.err, fmt: (v: number) => `${v.toFixed(1)} °C` },
    }),
    [t, palette],
  );

  const tooltipFormatter = (params: { seriesId?: string; axisValue?: number; value?: [number, number]; color?: string; seriesName?: string }[]) => {
    if (!Array.isArray(params) || params.length === 0) return "";
    const ts = Number(params[0].value?.[0] ?? params[0].axisValue ?? 0);
    const phaseName = findPhaseAt(ts);
    const rows: string[] = [];
    rows.push(
      `<div style="font-family:${palette.fontMono};font-size:11px;color:${palette.textDim};margin-bottom:4px">` +
        `${escapeHtml(formatTimeFull(ts))}` +
        (phaseName ? ` · <span style="color:${palette.accent}">${escapeHtml(phaseName)}</span>` : "") +
        `</div>`,
    );
    const seen = new Set<string>();
    for (const p of params) {
      const id = String(p.seriesId ?? "");
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const meta = seriesMeta[id as keyof typeof seriesMeta];
      if (!meta) continue;
      const v = p.value?.[1];
      if (v == null || !Number.isFinite(v)) continue;
      rows.push(
        `<div style="display:flex;align-items:center;justify-content:space-between;gap:16px;font-size:11.5px;line-height:1.55">` +
          `<span style="display:inline-flex;align-items:center;gap:6px;color:${palette.textDim}">` +
            `<span style="display:inline-block;width:8px;height:8px;border-radius:2px;background:${meta.color}"></span>` +
            `${escapeHtml(meta.name)}` +
          `</span>` +
          `<span style="font-family:${palette.fontMono};font-weight:600;color:${palette.text}">${escapeHtml(meta.fmt(v))}</span>` +
        `</div>`,
      );
    }
    return rows.join("");
  };

  const stackedOption = useMemo(() => {
    const grids = [
      { top: 28, height: 112, left: 68, right: 20 },
      { top: 170, height: 112, left: 68, right: 20 },
      { top: 312, height: 112, left: 68, right: 20 },
      { top: 454, height: 92, left: 68, right: 20 },
    ];
    const titles = [
      { text: `${t("telemetry.seriesIops")}${iopsScale.unit ? ` (${iopsScale.unit})` : ""}`, top: 8, left: 68 },
      { text: `${t("telemetry.seriesBw")} (${bwScale.unit})`, top: 150, left: 68 },
      { text: `${t("telemetry.seriesLat")} (${latScale.unit})`, top: 292, left: 68 },
      { text: `${t("telemetry.seriesTemp")} (°C)`, top: 434, left: 68 },
    ].map((item) => ({
      ...item,
      textStyle: { color: palette.text, fontSize: 11.5, fontWeight: 600, fontFamily: palette.fontSans },
    }));

    const markLineObj =
      boundaryLines.length > 0
        ? { silent: true, symbol: "none", data: boundaryLines }
        : undefined;

    const tempMarkLine = {
      silent: true,
      symbol: "none",
      data: [
        ...boundaryLines,
        {
          yAxis: thermalThreshold,
          lineStyle: { color: palette.err, type: "dashed" as const, width: 1.2 },
          label: {
            formatter: t("telemetry.thermalLimit", { temp: thermalThreshold }),
            color: palette.err,
            fontSize: 10,
            fontFamily: palette.fontSans,
            position: "insideStartTop" as const,
          },
        },
      ],
    };

    const mkAxisX = (idx: number, showLabel: boolean) => ({
      type: "time" as const,
      gridIndex: idx,
      axisLine: { lineStyle: { color: palette.axis } },
      axisTick: { show: showLabel, lineStyle: { color: palette.axis } },
      axisLabel: showLabel
        ? { color: palette.textDim, fontSize: 10.5, fontFamily: palette.fontMono, formatter: formatTimeAxis, hideOverlap: true }
        : { show: false },
      splitLine: { show: false },
      axisPointer: { label: { show: false } },
    });

    const mkAxisY = (idx: number, fmt: (v: number) => string, max?: number) => ({
      type: "value" as const,
      gridIndex: idx,
      splitNumber: 3,
      max,
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: palette.textDim, fontSize: 10.5, fontFamily: palette.fontMono, margin: 10, formatter: fmt },
      splitLine: { lineStyle: { color: palette.grid } },
    });

    return {
      animation: false,
      textStyle: { fontFamily: palette.fontSans },
      grid: grids,
      title: titles,
      axisPointer: {
        link: [{ xAxisIndex: "all" }],
        lineStyle: { color: palette.accent, width: 1, type: "dashed" },
      },
      tooltip: {
        trigger: "axis",
        confine: true,
        ...chartTooltipStyle(palette),
        formatter: tooltipFormatter,
      },
      dataZoom: [
        { type: "inside", xAxisIndex: [0, 1, 2, 3], filterMode: "none" },
        {
          type: "slider",
          xAxisIndex: [0, 1, 2, 3],
          bottom: 10,
          height: 22,
          borderColor: palette.axis,
          backgroundColor: "transparent",
          fillerColor: palette.mode === "light" ? "rgba(168,86,5,0.12)" : "rgba(230,150,44,0.16)",
          handleStyle: { color: palette.accent, borderColor: palette.accent },
          textStyle: { color: palette.textDim, fontSize: 10, fontFamily: palette.fontMono },
          labelFormatter: (v: number) => formatTimeAxis(v),
          filterMode: "none",
        },
      ],
      xAxis: [mkAxisX(0, false), mkAxisX(1, false), mkAxisX(2, false), mkAxisX(3, true)],
      yAxis: [
        mkAxisY(0, iopsScale.fmt),
        mkAxisY(1, bwScale.fmt),
        mkAxisY(2, latScale.fmt),
        mkAxisY(3, (v) => v.toFixed(0), parsed.maxTemp),
      ],
      series: [
        { id: "read_iops", name: t("telemetry.readIops"), type: "line", xAxisIndex: 0, yAxisIndex: 0, showSymbol: false, itemStyle: { color: palette.read }, lineStyle: { width: 1.8, color: palette.read }, areaStyle: { opacity: 0.08, color: palette.read }, data: parsed.series.read_iops, markLine: markLineObj },
        { id: "write_iops", name: t("telemetry.writeIops"), type: "line", xAxisIndex: 0, yAxisIndex: 0, showSymbol: false, itemStyle: { color: palette.write }, lineStyle: { width: 1.8, color: palette.write }, areaStyle: { opacity: 0.08, color: palette.write }, data: parsed.series.write_iops },
        { id: "read_bw_bytes", name: t("telemetry.readBw"), type: "line", xAxisIndex: 1, yAxisIndex: 1, showSymbol: false, itemStyle: { color: palette.read }, lineStyle: { width: 1.8, color: palette.read }, areaStyle: { opacity: 0.08, color: palette.read }, data: parsed.series.read_bw_bytes, markLine: markLineObj },
        { id: "write_bw_bytes", name: t("telemetry.writeBw"), type: "line", xAxisIndex: 1, yAxisIndex: 1, showSymbol: false, itemStyle: { color: palette.write }, lineStyle: { width: 1.8, color: palette.write }, areaStyle: { opacity: 0.08, color: palette.write }, data: parsed.series.write_bw_bytes },
        { id: "read_clat_mean_ns", name: t("telemetry.readLat"), type: "line", xAxisIndex: 2, yAxisIndex: 2, showSymbol: false, itemStyle: { color: palette.read }, lineStyle: { width: 1.8, color: palette.read }, areaStyle: { opacity: 0.08, color: palette.read }, data: parsed.series.read_clat_mean_ns, markLine: markLineObj },
        { id: "write_clat_mean_ns", name: t("telemetry.writeLat"), type: "line", xAxisIndex: 2, yAxisIndex: 2, showSymbol: false, itemStyle: { color: palette.write }, lineStyle: { width: 1.8, color: palette.write }, areaStyle: { opacity: 0.08, color: palette.write }, data: parsed.series.write_clat_mean_ns },
        { id: "temperature_c", name: t("telemetry.temp"), type: "line", xAxisIndex: 3, yAxisIndex: 3, showSymbol: false, itemStyle: { color: palette.err }, lineStyle: { width: 1.8, color: palette.err }, areaStyle: { opacity: 0.07, color: palette.err }, data: parsed.series.temperature_c, markLine: tempMarkLine },
      ],
    };
  }, [parsed, palette, t, iopsScale, bwScale, latScale, boundaryLines, thermalThreshold]);

  const compositeOption = useMemo(() => {
    const groups = activeGroups.length > 0 ? activeGroups : (["iops"] as MetricGroup[]);
    const yAxes: unknown[] = [];
    const seriesList: unknown[] = [];
    let leftOffset = 0;
    let rightOffset = 0;

    groups.forEach((g, idx) => {
      const side = idx % 2 === 0 ? "left" : "right";
      const offset = side === "left" ? leftOffset : rightOffset;
      if (side === "left") leftOffset += 56;
      else rightOffset += 56;

      if (g === "iops") {
        yAxes.push({
          type: "value",
          position: side,
          offset,
          name: iopsScale.unit ? `${t("telemetry.seriesIops")} (${iopsScale.unit})` : t("telemetry.seriesIops"),
          nameTextStyle: { color: palette.read, fontSize: 10.5 },
          axisLine: { show: true, lineStyle: { color: palette.read } },
          axisLabel: { color: palette.textDim, fontSize: 10.5, fontFamily: palette.fontMono, formatter: iopsScale.fmt },
          splitLine: { show: idx === 0, lineStyle: { color: palette.grid } },
        });
        seriesList.push(
          { id: "read_iops", name: t("telemetry.readIops"), type: "line", yAxisIndex: idx, showSymbol: false, itemStyle: { color: palette.read }, lineStyle: { width: 2, color: palette.read }, data: parsed.series.read_iops, markLine: idx === 0 && boundaryLines.length > 0 ? { silent: true, symbol: "none", data: boundaryLines } : undefined },
          { id: "write_iops", name: t("telemetry.writeIops"), type: "line", yAxisIndex: idx, showSymbol: false, itemStyle: { color: palette.write }, lineStyle: { width: 2, color: palette.write }, data: parsed.series.write_iops },
        );
      } else if (g === "bw") {
        yAxes.push({
          type: "value",
          position: side,
          offset,
          name: `${t("telemetry.seriesBw")} (${bwScale.unit})`,
          nameTextStyle: { color: palette.blue, fontSize: 10.5 },
          axisLine: { show: true, lineStyle: { color: palette.blue } },
          axisLabel: { color: palette.textDim, fontSize: 10.5, fontFamily: palette.fontMono, formatter: bwScale.fmt },
          splitLine: { show: idx === 0, lineStyle: { color: palette.grid } },
        });
        seriesList.push(
          { id: "read_bw_bytes", name: t("telemetry.readBw"), type: "line", yAxisIndex: idx, showSymbol: false, itemStyle: { color: palette.blue }, lineStyle: { width: 1.9, color: palette.blue, type: "solid" }, data: parsed.series.read_bw_bytes },
          { id: "write_bw_bytes", name: t("telemetry.writeBw"), type: "line", yAxisIndex: idx, showSymbol: false, itemStyle: { color: palette.cyan }, lineStyle: { width: 1.9, color: palette.cyan, type: "dashed" }, data: parsed.series.write_bw_bytes },
        );
      } else if (g === "lat") {
        yAxes.push({
          type: "value",
          position: side,
          offset,
          name: `${t("telemetry.seriesLat")} (${latScale.unit})`,
          nameTextStyle: { color: palette.purple, fontSize: 10.5 },
          axisLine: { show: true, lineStyle: { color: palette.purple } },
          axisLabel: { color: palette.textDim, fontSize: 10.5, fontFamily: palette.fontMono, formatter: latScale.fmt },
          splitLine: { show: idx === 0, lineStyle: { color: palette.grid } },
        });
        seriesList.push(
          { id: "read_clat_mean_ns", name: t("telemetry.readLat"), type: "line", yAxisIndex: idx, showSymbol: false, itemStyle: { color: palette.purple }, lineStyle: { width: 1.8, color: palette.purple }, data: parsed.series.read_clat_mean_ns },
          { id: "write_clat_mean_ns", name: t("telemetry.writeLat"), type: "line", yAxisIndex: idx, showSymbol: false, itemStyle: { color: palette.warn }, lineStyle: { width: 1.8, color: palette.warn, type: "dotted" }, data: parsed.series.write_clat_mean_ns },
        );
      } else if (g === "temp") {
        yAxes.push({
          type: "value",
          position: side,
          offset,
          max: parsed.maxTemp,
          name: `${t("telemetry.seriesTemp")} (°C)`,
          nameTextStyle: { color: palette.err, fontSize: 10.5 },
          axisLine: { show: true, lineStyle: { color: palette.err } },
          axisLabel: { color: palette.textDim, fontSize: 10.5, fontFamily: palette.fontMono, formatter: (v: number) => v.toFixed(0) },
          splitLine: { show: idx === 0, lineStyle: { color: palette.grid } },
        });
        seriesList.push({
          id: "temperature_c",
          name: t("telemetry.temp"),
          type: "line",
          yAxisIndex: idx,
          showSymbol: false,
          itemStyle: { color: palette.err },
          lineStyle: { width: 2, color: palette.err },
          data: parsed.series.temperature_c,
          markLine: {
            silent: true,
            symbol: "none",
            data: [
              ...(idx === 0 ? boundaryLines : []),
              {
                yAxis: thermalThreshold,
                lineStyle: { color: palette.err, type: "dashed" as const, width: 1.2 },
                label: {
                  formatter: t("telemetry.thermalLimit", { temp: thermalThreshold }),
                  color: palette.err,
                  fontSize: 10,
                  fontFamily: palette.fontSans,
                  position: "insideStartTop" as const,
                },
              },
            ],
          },
        });
      }
    });

    const padLeft = Math.max(60, leftOffset + 12);
    const padRight = Math.max(24, rightOffset + 12);

    return {
      animation: false,
      textStyle: { fontFamily: palette.fontSans },
      grid: { top: 58, bottom: 68, left: padLeft, right: padRight },
      legend: {
        top: 4,
        left: padLeft,
        type: "scroll",
        textStyle: { color: palette.textDim, fontSize: 11 },
        itemWidth: 16,
        itemHeight: 8,
      },
      tooltip: {
        trigger: "axis",
        confine: true,
        ...chartTooltipStyle(palette),
        formatter: tooltipFormatter,
      },
      axisPointer: {
        lineStyle: { color: palette.accent, width: 1, type: "dashed" },
      },
      dataZoom: [
        { type: "inside", filterMode: "none" },
        {
          type: "slider",
          bottom: 10,
          height: 22,
          borderColor: palette.axis,
          backgroundColor: "transparent",
          fillerColor: palette.mode === "light" ? "rgba(168,86,5,0.12)" : "rgba(230,150,44,0.16)",
          handleStyle: { color: palette.accent, borderColor: palette.accent },
          textStyle: { color: palette.textDim, fontSize: 10, fontFamily: palette.fontMono },
          labelFormatter: (v: number) => formatTimeAxis(v),
          filterMode: "none",
        },
      ],
      xAxis: {
        type: "time",
        axisLine: { lineStyle: { color: palette.axis } },
        axisLabel: { color: palette.textDim, fontSize: 10.5, fontFamily: palette.fontMono, formatter: formatTimeAxis, hideOverlap: true },
      },
      yAxis: yAxes,
      series: seriesList,
    };
  }, [activeGroups, parsed, palette, t, iopsScale, bwScale, latScale, boundaryLines, thermalThreshold]);

  const spanTotal = parsed.maxT - parsed.minT;

  if (parsed.totalPts === 0) {
    return (
      <div className="card">
        <div className="row" style={{ justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
          <h3 style={{ margin: 0 }}>{t("telemetry.title")}</h3>
        </div>
        <div
          style={{
            height: 220,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color: "var(--fg-dim)",
            border: "1px dashed var(--border-strong)",
            borderRadius: "var(--r-md)",
            background: "var(--bg-inset)",
            fontSize: 12.5,
          }}
        >
          {t("telemetry.empty")}
        </div>
      </div>
    );
  }

  return (
    <div className="card">
      <div className="row" style={{ justifyContent: "space-between", alignItems: "center", gap: 12, marginBottom: 10 }}>
        <div className="row" style={{ alignItems: "center", gap: 10 }}>
          <h3 style={{ margin: 0, color: "var(--fg)" }}>{t("telemetry.title")}</h3>
          <span className="mono dim" style={{ fontSize: 11.5 }}>
            {t("telemetry.samplesCount", { count: parsed.totalPts })}
          </span>
        </div>

        <div className="row" style={{ alignItems: "center", gap: 10 }}>
          <label className="dim" style={{ fontSize: 11.5, display: "inline-flex", alignItems: "center", gap: 5, cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={showPhaseLines}
              onChange={(e) => setShowPhaseLines(e.target.checked)}
            />
            <span>{t("telemetry.showPhaseLines")}</span>
          </label>
          <div className="segmented" role="group">
            <button
              type="button"
              aria-pressed={mode === "stacked"}
              onClick={() => setMode("stacked")}
            >
              {t("telemetry.modeStacked")}
            </button>
            <button
              type="button"
              aria-pressed={mode === "composite"}
              onClick={() => setMode("composite")}
            >
              {t("telemetry.modeComposite")}
            </button>
          </div>
        </div>
      </div>

      {/* Shared horizontal phase strip — replaces dense vertical markLine labels */}
      {phaseRanges.length > 0 && spanTotal > 0 && (
        <div className="phase-strip" aria-label={t("telemetry.phaseLabel")}>
          {phaseRanges.map((pr, idx) => {
            const pct = pr.isInstant ? 0 : ((pr.end - pr.start) / spanTotal) * 100;
            const cls =
              pr.status === "failed"
                ? "is-failed"
                : pr.status === "skipped"
                  ? pr.isInstant
                    ? "is-skipped is-instant"
                    : "is-skipped"
                  : idx % 2 === 1
                    ? "is-alt"
                    : "";
            const title = pr.message
              ? `#${pr.order} ${pr.name} (${pr.status}) — ${pr.message}`
              : `#${pr.order} ${pr.name} (${pr.status})`;
            return (
              <div
                key={`${pr.order}-${pr.name}`}
                className={`phase-strip-seg ${cls}`}
                style={pr.isInstant ? undefined : { width: `${Math.max(0.5, pct)}%` }}
                title={title}
              >
                {!pr.isInstant && pct >= 4.2 ? `#${pr.order}` : ""}
              </div>
            );
          })}
        </div>
      )}

      {/* Composite mode series toggles */}
      {mode === "composite" && (
        <div className="row" style={{ gap: 6, marginBottom: 8, alignItems: "center" }}>
          {(["iops", "bw", "lat", "temp"] as const).map((g) => {
            const labelMap = {
              iops: t("telemetry.seriesIops"),
              bw: t("telemetry.seriesBw"),
              lat: t("telemetry.seriesLat"),
              temp: t("telemetry.seriesTemp"),
            };
            const dotColor =
              g === "iops"
                ? palette.read
                : g === "bw"
                  ? palette.blue
                  : g === "lat"
                    ? palette.purple
                    : palette.err;
            return (
              <button
                key={g}
                type="button"
                className="choice-chip"
                aria-pressed={activeGroups.includes(g)}
                onClick={() => toggleGroup(g)}
              >
                <span style={{ width: 8, height: 8, borderRadius: 2, background: dotColor, display: "inline-block" }} />
                <span>{labelMap[g]}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Shared legend strip for stacked mode */}
      {mode === "stacked" && (
        <div className="row" style={{ gap: 14, fontSize: 11.5, color: "var(--fg-dim)", marginBottom: 4, alignItems: "center" }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <span style={{ width: 10, height: 3, borderRadius: 1, background: palette.read, display: "inline-block" }} />
            <span>{t("runHeader.readTag")}</span>
          </span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <span style={{ width: 10, height: 3, borderRadius: 1, background: palette.write, display: "inline-block" }} />
            <span>{t("runHeader.writeTag")}</span>
          </span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <span style={{ width: 10, height: 3, borderRadius: 1, background: palette.err, display: "inline-block" }} />
            <span>{t("telemetry.temp")}</span>
          </span>
          <span className="dim" style={{ marginLeft: "auto", fontSize: 11 }}>
            {t("telemetry.zoomHint")}
          </span>
        </div>
      )}

      <ReactECharts
        key={mode}
        style={{ height: mode === "stacked" ? 610 : 410, width: "100%" }}
        notMerge
        lazyUpdate
        option={mode === "stacked" ? stackedOption : compositeOption}
      />
    </div>
  );
}
