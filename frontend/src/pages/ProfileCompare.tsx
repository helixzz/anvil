import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import ReactECharts from "echarts-for-react";

import { api } from "@/api";
import { humanBps, humanIops, humanNs } from "@/lib/format";
import { MultiSelect, type MultiSelectOption } from "@/components/MultiSelect";
import Plot3DBars from "@/components/Plot3DBars";
import {
  chartTooltipStyle,
  contrastTextForHex,
  escapeHtml,
  sampleRampColor,
  useChartPalette,
} from "@/lib/chartTheme";

const LS_PROFILE = "anvil.profileCompare.profile";
const LS_DEVICES = "anvil.profileCompare.devices";
const LS_VIEWMODE = "anvil.profileCompare.viewMode";
const LS_GROUPBY = "anvil.profileCompare.groupBy";
const LS_MODELS = "anvil.profileCompare.models";

type ViewMode = "heatmap" | "3d";
type GroupBy = "model" | "device";

interface Point {
  raw_name: string;
  group: string;
  pattern: string;
  bs_label: string;
  bs_bytes: number;
  qd: number;
  threads: number;
  read_iops: number | null;
  write_iops: number | null;
  read_bw_bytes: number | null;
  write_bw_bytes: number | null;
  read_clat_mean_ns: number | null;
  write_clat_mean_ns: number | null;
  // min/max/n behind each median: drive-to-drive for models, run-to-run for drives
  spread?: Record<string, { min: number; max: number; n: number }>;
}

interface Series {
  key: string;
  kind: GroupBy;
  model: string;
  serial: string;
  brand: string;
  unit_count: number;
  run_count: number;
  firmwares: string[];
  units?: { device_id: string; serial: string; firmware: string | null; run_count: number }[];
  points: Point[];
}

function displayName(brand: string, model: string): string {
  // brand is often inferred from the model's first word; don't print it twice
  if (!brand || model.toUpperCase().startsWith(brand.toUpperCase())) return model;
  return `${brand} ${model}`;
}

function seriesLabel(s: Series): string {
  const name = displayName(s.brand, s.model);
  return s.kind === "model" ? `${name} (n=${s.unit_count})` : `${name} · ${s.serial}`;
}

function findPoint(s: Series, xKey: DimKey, xv: string, yKey?: DimKey, yv?: string): Point | undefined {
  return s.points.find(
    (p) =>
      String(p[xKey as keyof Point]) === xv &&
      (yKey === undefined || String(p[yKey as keyof Point]) === yv),
  );
}

interface CompareResult {
  profile_name: string;
  series: Series[];
  groups: string[];
}

type DimKey = "bs_label" | "qd" | "threads";

const BS_NUMERIC: Record<string, number> = {
  "512b": 0.5, "1k": 1, "2k": 2, "4k": 4, "8k": 8, "16k": 16,
  "32k": 32, "64k": 64, "128k": 128, "1m": 1024,
};

function sortDim(values: string[], key: DimKey): string[] {
  if (key === "bs_label") {
    return [...values].sort((a, b) => (BS_NUMERIC[a] ?? 0) - (BS_NUMERIC[b] ?? 0));
  }
  return [...values].sort((a, b) => Number(a) - Number(b));
}

function loadLS<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    if (v == null) return fallback;
    return JSON.parse(v) as T;
  } catch {
    return fallback;
  }
}

function saveLS(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    void 0;
  }
}

export default function ProfileCompare() {
  const { t } = useTranslation();
  const profilesQ = useQuery({ queryKey: ["profiles"], queryFn: api.listProfiles });

  const [profileName, setProfileName] = useState<string>(() => loadLS<string>(LS_PROFILE, ""));
  const [groupBy, setGroupBy] = useState<GroupBy>(() => loadLS<GroupBy>(LS_GROUPBY, "model"));
  const [modelSlugs, setModelSlugs] = useState<Set<string>>(
    () => new Set(loadLS<string[]>(LS_MODELS, [])),
  );
  const [deviceIds, setDeviceIds] = useState<Set<string>>(
    () => new Set(loadLS<string[]>(LS_DEVICES, [])),
  );
  const [error, setError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>(() => loadLS<ViewMode>(LS_VIEWMODE, "heatmap"));
  const [result, setResult] = useState<CompareResult | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => { saveLS(LS_PROFILE, profileName); }, [profileName]);
  useEffect(() => { saveLS(LS_DEVICES, Array.from(deviceIds)); }, [deviceIds]);
  useEffect(() => { saveLS(LS_VIEWMODE, viewMode); }, [viewMode]);
  useEffect(() => { saveLS(LS_GROUPBY, groupBy); }, [groupBy]);
  useEffect(() => { saveLS(LS_MODELS, Array.from(modelSlugs)); }, [modelSlugs]);

  const profiles = profilesQ.data ?? [];
  // Only models / drives that actually have complete runs of this profile.
  const candQ = useQuery({
    queryKey: ["profile-compare-candidates", profileName],
    queryFn: () => api.profileCompareCandidates(profileName),
    enabled: !!profileName,
  });
  const cand = candQ.data;

  const modelOptions: MultiSelectOption[] = (cand?.models ?? []).map((m) => ({
    value: m.model_slug,
    label: displayName(m.brand, m.model),
    sub: [
      t("profileCompare.unitsRuns", { units: m.unit_count, runs: m.run_count }),
      m.firmwares.length ? `FW ${m.firmwares.join(", ")}` : "",
    ].filter(Boolean).join(" · "),
  }));
  const deviceOptions: MultiSelectOption[] = (cand?.devices ?? []).map((d) => ({
    value: d.device_id,
    label: displayName(d.brand, d.model),
    sub: [d.serial, t("profileCompare.runsOnly", { runs: d.run_count }), d.firmware ? `FW ${d.firmware}` : ""]
      .filter(Boolean).join(" · "),
  }));
  const options = groupBy === "model" ? modelOptions : deviceOptions;
  const rawSelected = groupBy === "model" ? modelSlugs : deviceIds;
  const setSelected = groupBy === "model" ? setModelSlugs : setDeviceIds;
  // Drop remembered selections that have no data for the current profile.
  const available = new Set(options.map((o) => o.value));
  const selected = cand ? new Set([...rawSelected].filter((v) => available.has(v))) : rawSelected;

  async function load() {
    if (!profileName || selected.size === 0) return;
    setLoading(true);
    setError(null);
    try {
      setResult(await api.profileCompare<CompareResult>(profileName, groupBy, Array.from(selected)));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="col" style={{ gap: 20 }}>
      <div className="topbar">
        <div>
          <h2>{t("profileCompare.title")}</h2>
          <div className="dim" style={{ fontSize: 12 }}>
            {t("profileCompare.subtitle")}
          </div>
        </div>
      </div>

      <div className="card">
        <div className="row" style={{ gap: 16, flexWrap: "wrap", alignItems: "end" }}>
          <div className="col" style={{ gap: 4, minWidth: 200 }}>
            <span className="dim" style={{ fontSize: 11 }}>{t("profileCompare.pickProfile")}</span>
            <select value={profileName} onChange={(e) => setProfileName(e.target.value)} style={{ fontSize: 13 }}>
              <option value="">—</option>
              {profiles.map((p) => (
                <option key={p.name} value={p.name}>{p.title} ({p.phases.length} phases)</option>
              ))}
            </select>
          </div>
          <div className="col" style={{ gap: 4 }}>
            <span className="dim" style={{ fontSize: 11 }}>{t("profileCompare.groupBy")}</span>
            <div className="row" style={{ gap: 0 }}>
              <button
                className={groupBy === "model" ? "btn-primary" : ""}
                onClick={() => { setGroupBy("model"); setResult(null); }}
                style={{ fontSize: 12, padding: "6px 10px", borderTopRightRadius: 0, borderBottomRightRadius: 0 }}
              >
                {t("profileCompare.groupByModel")}
              </button>
              <button
                className={groupBy === "device" ? "btn-primary" : ""}
                onClick={() => { setGroupBy("device"); setResult(null); }}
                style={{ fontSize: 12, padding: "6px 10px", borderTopLeftRadius: 0, borderBottomLeftRadius: 0 }}
              >
                {t("profileCompare.groupByDevice")}
              </button>
            </div>
          </div>
          <div className="col" style={{ gap: 4, minWidth: 360, flex: "1 1 360px" }}>
            <span className="dim" style={{ fontSize: 11 }}>
              {groupBy === "model" ? t("profileCompare.pickModels") : t("profileCompare.pickDevices")}
            </span>
            <MultiSelect
              options={options}
              selected={selected}
              onChange={setSelected}
              placeholder={
                !profileName
                  ? t("profileCompare.pickProfileFirst")
                  : cand && options.length === 0
                    ? t("profileCompare.noCandidates")
                    : groupBy === "model" ? t("profileCompare.pickModels") : t("profileCompare.pickDevices")
              }
              searchPlaceholder={t("profileCompare.filter")}
              allLabel={t("profileCompare.all")}
              noneLabel={t("profileCompare.none")}
              disabled={!profileName || options.length === 0}
            />
          </div>
          <div className="col" style={{ gap: 4 }}>
            <span className="dim" style={{ fontSize: 11 }}>{t("profileCompare.viewMode")}</span>
            <div className="row" style={{ gap: 0 }}>
              <button
                className={viewMode === "heatmap" ? "btn-primary" : ""}
                onClick={() => setViewMode("heatmap")}
                style={{ fontSize: 12, padding: "6px 10px", borderTopRightRadius: 0, borderBottomRightRadius: 0 }}
              >
                {t("profileCompare.viewHeatmap")}
              </button>
              <button
                className={viewMode === "3d" ? "btn-primary" : ""}
                onClick={() => setViewMode("3d")}
                style={{ fontSize: 12, padding: "6px 10px", borderTopLeftRadius: 0, borderBottomLeftRadius: 0 }}
              >
                {t("profileCompare.view3D")}
              </button>
            </div>
          </div>
          <button className="btn-primary" onClick={load} disabled={loading || !profileName || selected.size === 0}>
            {loading ? t("profileCompare.loading") : t("profileCompare.compare")}
          </button>
        </div>
      </div>

      {error && <div className="badge badge-err" style={{ padding: 8 }}>{error}</div>}

      {result && result.series.length > 0 && (
        <div className="col" style={{ gap: 24 }}>
          <SampleSummary series={result.series} />
          {result.groups.map((group) => (
            <GroupChart key={group} group={group} series={result.series} viewMode={viewMode} />
          ))}
        </div>
      )}

      {result && result.series.length === 0 && (
        <div className="card dim" style={{ textAlign: "center", padding: 40 }}>
          {t("profileCompare.noData")}
        </div>
      )}
    </div>
  );
}

function SampleSummary({ series }: { series: Series[] }) {
  const { t } = useTranslation();
  const palette = useChartPalette();
  const isModel = series[0]?.kind === "model";
  return (
    <div className="card">
      <h3 style={{ marginTop: 0 }}>{t("profileCompare.samplesTitle")}</h3>
      <div className="dim" style={{ fontSize: 12, marginBottom: 10 }}>
        {isModel ? t("profileCompare.medianNoteModel") : t("profileCompare.medianNoteDevice")}
      </div>
      <div className="table-scroll">
      <table>
        <thead>
          <tr>
            <th>{t("profileCompare.colSeries")}</th>
            {isModel && <th>{t("profileCompare.colUnits")}</th>}
            <th>{t("profileCompare.colRuns")}</th>
            <th>{t("profileCompare.colFirmware")}</th>
          </tr>
        </thead>
        <tbody>
          {series.map((s, i) => (
            <tr key={s.key}>
              <td>
                <span style={{ color: palette.series[i % palette.series.length], marginRight: 6 }}>■</span>
                {seriesLabel(s)}
                {s.units && (
                  <div className="dim mono" style={{ fontSize: 10, marginTop: 2 }}>
                    {s.units.map((u) => `${u.serial}×${u.run_count}`).join("  ")}
                  </div>
                )}
              </td>
              {isModel && <td className="mono">{s.unit_count}</td>}
              <td className="mono">{s.run_count}</td>
              <td className="mono" style={{ fontSize: 12 }}>
                {s.firmwares.join(", ") || "—"}
                {s.firmwares.length > 1 && (
                  <span className="badge badge-warn" style={{ marginLeft: 6, fontSize: 10 }}>
                    {t("profileCompare.mixedFirmware")}
                  </span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </div>
  );
}

function spreadText(
  t: (k: string) => string,
  s: Series,
  pt: Point | undefined,
  metric: string,
  formatter: (v: number) => string,
): string {
  const sp = pt?.spread?.[metric];
  if (!sp || sp.n < 2) return "";
  const label = s.kind === "model" ? t("profileCompare.rangeUnits") : t("profileCompare.rangeRuns");
  return `${label}: ${formatter(sp.min)} – ${formatter(sp.max)} (n=${sp.n})`;
}

function dimLabel(t: (k: string) => string, k: DimKey): string {
  if (k === "bs_label") return t("profileCompare.blockSize");
  if (k === "threads") return t("profileCompare.threads");
  return t("profileCompare.queueDepth");
}

function formatGroupLabel(group: string, t: (k: string, fallback?: string) => string): string {
  if (/^g[0-9]+$/.test(group)) return t(`profileCompare.${group}` as any, group);
  const m = group.match(/^sr_([0-9]+[kKmM]?b?)_(read|write|mixed)$/i);
  if (m) {
    const bs = m[1].toUpperCase();
    const pat = m[2].toLowerCase();
    const patLabel = pat === "read"
      ? t("profileCompare.patternRead", "Sequential Read")
      : pat === "write"
        ? t("profileCompare.patternWrite", "Sequential Write")
        : t("profileCompare.patternMixed", "Mixed");
    return `${bs} ${patLabel}`;
  }
  return group.split("_").map((s) => s.charAt(0).toUpperCase() + s.slice(1)).join(" ");
}

function GroupChart({ group, series, viewMode }: { group: string; series: Series[]; viewMode: ViewMode }) {
  const { t } = useTranslation();
  const groupSeries = series
    .map((s) => ({ ...s, points: s.points.filter((p) => p.group === group) }))
    .filter((s) => s.points.length > 0);

  if (groupSeries.length === 0) return null;

  const allPoints = groupSeries.flatMap((s) => s.points);
  const bsValues = sortDim([...new Set(allPoints.map((p) => p.bs_label))], "bs_label");
  const qdValues = sortDim([...new Set(allPoints.map((p) => String(p.qd)))], "qd");
  const threadValues = sortDim([...new Set(allPoints.map((p) => String(p.threads)))], "threads");

  const dims: { key: DimKey; values: string[] }[] = [];
  if (bsValues.length > 1) dims.push({ key: "bs_label", values: bsValues });
  if (qdValues.length > 1) dims.push({ key: "qd", values: qdValues });
  if (threadValues.length > 1) dims.push({ key: "threads", values: threadValues });

  if (dims.length === 0) return null;

  const isMatrix = dims.length >= 2;
  const xDim = dims[0];
  const yDim = dims[1];

  const hasRead = allPoints.some((p) => p.read_iops && p.read_iops > 0);
  const hasWrite = allPoints.some((p) => p.write_iops && p.write_iops > 0);

  const charts: { title: string; metric: string; formatter: (v: number) => string }[] = [];
  if (hasRead) charts.push({ title: t("profileCompare.readIops"), metric: "read_iops", formatter: humanIops });
  if (hasWrite) charts.push({ title: t("profileCompare.writeIops"), metric: "write_iops", formatter: humanIops });
  if (hasRead) charts.push({ title: t("profileCompare.readBw"), metric: "read_bw_bytes", formatter: humanBps });
  if (hasWrite) charts.push({ title: t("profileCompare.writeBw"), metric: "write_bw_bytes", formatter: humanBps });
  if (hasRead) charts.push({ title: t("profileCompare.readLatency"), metric: "read_clat_mean_ns", formatter: humanNs });

  const groupLabel = formatGroupLabel(group, t as any);

  return (
    <div className="card">
      <h3>{groupLabel}</h3>
      <div className="col" style={{ gap: 24 }}>
        {charts.map((chart) =>
          isMatrix ? (
            viewMode === "3d" ? (
              <Chart3DSection
                key={chart.metric}
                title={chart.title}
                xDim={xDim}
                yDim={yDim}
                metric={chart.metric}
                formatter={chart.formatter}
                series={groupSeries}
                t={t as any}
              />
            ) : (
              <HeatmapRow
                key={chart.metric}
                title={chart.title}
                xDim={xDim}
                yDim={yDim}
                metric={chart.metric}
                formatter={chart.formatter}
                series={groupSeries}
                t={t as any}
              />
            )
          ) : (
            <Chart2D
              key={chart.metric}
              title={chart.title}
              xDim={xDim}
              metric={chart.metric}
              formatter={chart.formatter}
              series={groupSeries}
              t={t as any}
            />
          ),
        )}
      </div>
    </div>
  );
}

function Chart3DSection({
  title, xDim, yDim, metric, formatter, series, t,
}: {
  title: string;
  xDim: { key: DimKey; values: string[] };
  yDim: { key: DimKey; values: string[] };
  metric: string;
  formatter: (v: number) => string;
  series: Series[];
  t: (k: string) => string;
}) {
  const palette = useChartPalette();
  const devices = series.map((dev, devIdx) => {
    const devLabel = seriesLabel(dev);
    const matrix: (number | null)[][] = xDim.values.map((xv) =>
      yDim.values.map((yv) => {
        const pt = dev.points.find(
          (p) =>
            String(p[xDim.key as keyof Point]) === xv &&
            String(p[yDim.key as keyof Point]) === yv,
        );
        const v = pt ? (pt as any)[metric] : null;
        return typeof v === "number" && v > 0 ? v : null;
      }),
    );
    return {
      name: devLabel,
      color: palette.series[devIdx % palette.series.length],
      matrix,
    };
  });

  return (
    <div className="col" style={{ gap: 8 }}>
      <div style={{ fontSize: 13, fontWeight: 500, color: "var(--fg)" }}>{title}</div>
      <Plot3DBars
        xLabels={xDim.values}
        yLabels={yDim.values}
        xAxisName={dimLabel(t, xDim.key)}
        yAxisName={dimLabel(t, yDim.key)}
        zAxisName={title}
        devices={devices}
        formatter={formatter}
        height={460}
      />
    </div>
  );
}

function HeatmapRow({
  title, xDim, yDim, metric, formatter, series, t,
}: {
  title: string;
  xDim: { key: DimKey; values: string[] };
  yDim: { key: DimKey; values: string[] };
  metric: string;
  formatter: (v: number) => string;
  series: Series[];
  t: (k: string) => string;
}) {
  const palette = useChartPalette();
  const allValues: number[] = [];
  series.forEach((dev) => {
    dev.points.forEach((p) => {
      const v = (p as any)[metric];
      if (typeof v === "number" && v > 0) allValues.push(v);
    });
  });
  const minVal = allValues.length ? Math.min(...allValues) : 0;
  const maxVal = allValues.length ? Math.max(...allValues) : 1;

  return (
    <div className="col" style={{ gap: 8 }}>
      <div style={{ fontSize: 13, fontWeight: 500, color: "var(--fg)" }}>{title}</div>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: `repeat(${Math.min(series.length, 3)}, minmax(0, 1fr))`,
          gap: 12,
        }}
      >
        {series.map((dev, devIdx) => (
          <DeviceHeatmap
            key={dev.key}
            device={dev}
            devColor={palette.series[devIdx % palette.series.length]}
            xDim={xDim}
            yDim={yDim}
            metric={metric}
            formatter={formatter}
            min={minVal}
            max={maxVal}
            t={t}
            title={title}
          />
        ))}
      </div>
    </div>
  );
}

function DeviceHeatmap({
  device, devColor, xDim, yDim, metric, formatter, min, max, t, title,
}: {
  device: Series;
  devColor: string;
  xDim: { key: DimKey; values: string[] };
  yDim: { key: DimKey; values: string[] };
  metric: string;
  formatter: (v: number) => string;
  min: number;
  max: number;
  t: (k: string) => string;
  title: string;
}) {
  const palette = useChartPalette();
  const devLabel = seriesLabel(device);
  const heatColors = palette.heatmap;

  const data: [number, number, number | "-"][] = [];
  xDim.values.forEach((xv, xi) => {
    yDim.values.forEach((yv, yi) => {
      const pt = device.points.find(
        (p) =>
          String(p[xDim.key as keyof Point]) === xv &&
          String(p[yDim.key as keyof Point]) === yv,
      );
      const val = pt ? (pt as any)[metric] : null;
      data.push([xi, yi, typeof val === "number" && val > 0 ? val : "-"]);
    });
  });

  const rangeSpan = max - min;
  const styledData = data.map(([xi, yi, val]) => {
    if (val === "-") return { value: [xi, yi, "-"] };
    const ratio = rangeSpan > 0 ? (val - min) / rangeSpan : 0.5;
    const cellColor = sampleRampColor(heatColors, ratio);
    return {
      value: [xi, yi, val],
      label: { color: contrastTextForHex(cellColor) },
    };
  });

  const option = {
    animation: false,
    textStyle: { fontFamily: palette.fontSans },
    title: {
      text: devLabel,
      textStyle: { color: devColor, fontSize: 12, fontWeight: 600 },
      left: "center",
      top: 4,
    },
    tooltip: {
      position: "top",
      ...chartTooltipStyle(palette),
      formatter: (p: any) => {
        const xv = xDim.values[p.value[0]];
        const yv = yDim.values[p.value[1]];
        const v = p.value[2];
        const pt = findPoint(device, xDim.key, xv, yDim.key, yv);
        const range = spreadText(t, device, pt, metric, formatter);
        return `<b>${escapeHtml(devLabel)}</b><br/>${escapeHtml(dimLabel(t, xDim.key))}: ${escapeHtml(xv)}<br/>${escapeHtml(dimLabel(t, yDim.key))}: ${escapeHtml(yv)}<br/>${escapeHtml(title)}: ${v === "-" ? "—" : escapeHtml(formatter(v))}${range ? `<br/><span style="color:${palette.textDim}">${escapeHtml(range)}</span>` : ""}`;
      },
    },
    grid: { top: 36, bottom: 64, left: 64, right: 16 },
    xAxis: {
      type: "category",
      data: xDim.values,
      name: dimLabel(t, xDim.key),
      nameLocation: "middle",
      nameGap: 28,
      nameTextStyle: { color: palette.text, fontSize: 11, fontWeight: 500 },
      axisLine: { lineStyle: { color: palette.axis } },
      axisLabel: { color: palette.textDim, fontSize: 10, fontFamily: palette.fontMono },
      splitArea: { show: false },
    },
    yAxis: {
      type: "category",
      data: yDim.values,
      name: dimLabel(t, yDim.key),
      nameLocation: "middle",
      nameGap: 40,
      nameRotate: 90,
      nameTextStyle: { color: palette.text, fontSize: 11, fontWeight: 500 },
      axisLine: { lineStyle: { color: palette.axis } },
      axisLabel: { color: palette.textDim, fontSize: 10, fontFamily: palette.fontMono },
      splitArea: { show: false },
    },
    visualMap: {
      min: min,
      max: max,
      calculable: false,
      orient: "horizontal",
      left: "center",
      bottom: 4,
      itemWidth: 12,
      itemHeight: 80,
      textStyle: { color: palette.textDim, fontSize: 9, fontFamily: palette.fontMono },
      formatter: (v: number) => formatter(v),
      inRange: { color: heatColors },
    },
    series: [
      {
        name: devLabel,
        type: "heatmap",
        data: styledData,
        label: {
          show: true,
          fontSize: 9,
          fontFamily: palette.fontMono,
          formatter: (p: any) => (p.value[2] === "-" ? "" : compactFormat(p.value[2], metric)),
        },
        emphasis: {
          itemStyle: {
            shadowBlur: 8,
            shadowColor: "rgba(0,0,0,0.35)",
            borderColor: palette.text,
            borderWidth: 1,
          },
        },
      },
    ],
  };

  return <ReactECharts style={{ height: 320, minWidth: 0 }} option={option} notMerge />;
}

function compactFormat(v: number, metric: string): string {
  if (metric.includes("iops")) {
    if (v >= 1000) return `${(v / 1000).toFixed(0)}k`;
    return v.toFixed(0);
  }
  if (metric.includes("bw")) {
    const mb = v / (1024 * 1024);
    if (mb >= 1024) return `${(mb / 1024).toFixed(1)}G`;
    return `${mb.toFixed(0)}M`;
  }
  if (metric.includes("latency") || metric.includes("clat")) {
    if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}ms`;
    if (v >= 1000) return `${(v / 1000).toFixed(0)}μs`;
    return `${v.toFixed(0)}ns`;
  }
  return String(v);
}

function Chart2D({
  title, xDim, metric, formatter, series, t,
}: {
  title: string;
  xDim: { key: DimKey; values: string[] };
  metric: string;
  formatter: (v: number) => string;
  series: Series[];
  t: (k: string) => string;
}) {
  const palette = useChartPalette();
  const echartsSeries = series.map((dev, devIdx) => {
    const devLabel = seriesLabel(dev);
    const data = xDim.values.map((xv) => {
      const pt = dev.points.find((p) => String(p[xDim.key as keyof Point]) === xv);
      return pt ? (pt as any)[metric] ?? null : null;
    });
    return {
      name: devLabel,
      type: "line",
      smooth: false,
      symbol: "circle",
      symbolSize: 5,
      lineStyle: { width: 2 },
      itemStyle: { color: palette.series[devIdx % palette.series.length] },
      data,
    };
  });

  const option = {
    animation: false,
    textStyle: { fontFamily: palette.fontSans },
    title: { text: title, textStyle: { color: palette.text, fontSize: 13, fontWeight: 600 }, left: "center", top: 4 },
    tooltip: {
      trigger: "axis" as const,
      ...chartTooltipStyle(palette),
      formatter: (params: { axisValue: string; seriesIndex: number; marker: string; value: number | null }[]) => {
        const xv = params[0]?.axisValue ?? "";
        const lines = params.map((p) => {
          const s = series[p.seriesIndex];
          const range = spreadText(t, s, findPoint(s, xDim.key, xv), metric, formatter);
          return `${p.marker}${escapeHtml(seriesLabel(s))}: <b>${p.value == null ? "—" : escapeHtml(formatter(p.value))}</b>${
            range ? ` <span style="color:${palette.textDim}">${escapeHtml(range)}</span>` : ""
          }`;
        });
        return [`${escapeHtml(dimLabel(t, xDim.key))}: ${escapeHtml(xv)}`, ...lines].join("<br/>");
      },
    },
    legend: { bottom: 0, textStyle: { color: palette.textDim, fontSize: 10 }, type: "scroll" },
    grid: { top: 50, bottom: 60, left: 80, right: 24 },
    xAxis: {
      type: "category" as const,
      data: xDim.values,
      name: dimLabel(t, xDim.key),
      nameLocation: "middle" as const,
      nameGap: 30,
      nameTextStyle: { color: palette.text, fontSize: 12, fontWeight: 500 },
      axisLine: { lineStyle: { color: palette.axis } },
      axisLabel: { color: palette.textDim, fontSize: 11, fontFamily: palette.fontMono },
    },
    yAxis: {
      type: "value" as const,
      name: title,
      nameLocation: "middle" as const,
      nameGap: 60,
      nameRotate: 90,
      nameTextStyle: { color: palette.text, fontSize: 12, fontWeight: 500 },
      axisLine: { lineStyle: { color: palette.axis } },
      axisLabel: { color: palette.textDim, fontFamily: palette.fontMono, formatter: (v: number) => formatter(v), fontSize: 11 },
      splitLine: { lineStyle: { color: palette.grid } },
    },
    series: echartsSeries,
  };

  return <ReactECharts style={{ height: 300 }} option={option} notMerge />;
}
