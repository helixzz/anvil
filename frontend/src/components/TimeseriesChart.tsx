import ReactECharts from "echarts-for-react";
import type { MetricPoint, PhaseSummary } from "@/api";
import { humanBps, humanIops, humanNs } from "@/lib/format";
import { chartTooltipStyle, useChartPalette } from "@/lib/chartTheme";

interface SeriesDef {
  key: string;
  name: string;
  color: string;
  valueFormat: (v: number) => string;
}

interface ThresholdLine {
  y: number;
  label: string;
  color?: string;
}

interface Props {
  title: string;
  metrics: MetricPoint[];
  series: SeriesDef[];
  phases?: PhaseSummary[];
  thresholdLines?: ThresholdLine[];
  height?: number;
  yAxisName?: string;
  yAxisFormatter?: (v: number) => string;
  tooltipFormatter?: (v: number) => string;
}

function phaseBoundaries(phases: PhaseSummary[] | undefined): { x: number; name: string }[] {
  if (!phases) return [];
  const out: { x: number; name: string }[] = [];
  for (const p of phases) {
    if (p.started_at) {
      out.push({ x: new Date(p.started_at).getTime(), name: p.phase_name });
    }
  }
  return out;
}

export function TimeseriesChart({
  title,
  metrics,
  series,
  phases,
  thresholdLines,
  height = 280,
  yAxisName,
  yAxisFormatter,
  tooltipFormatter,
}: Props) {
  const palette = useChartPalette();
  const grouped: Record<string, [number, number][]> = {};
  for (const s of series) grouped[s.key] = [];
  for (const m of metrics) {
    if (grouped[m.metric_name]) {
      grouped[m.metric_name].push([new Date(m.ts).getTime(), m.value]);
    }
  }
  for (const key of Object.keys(grouped)) {
    grouped[key].sort((a, b) => a[0] - b[0]);
  }

  const totalPoints = Object.values(grouped).reduce(
    (acc, arr) => acc + arr.length,
    0,
  );

  if (totalPoints === 0) {
    return (
      <div style={{ height }}>
        <div
          style={{
            fontSize: 13,
            fontWeight: 600,
            color: "var(--fg)",
            marginBottom: 6,
          }}
        >
          {title}
        </div>
        <div
          style={{
            height: height - 24,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color: "var(--fg-dim)",
            border: "1px dashed var(--border-strong)",
            borderRadius: "var(--r-md)",
            background: "var(--bg-inset)",
            fontSize: 12,
          }}
        >
          {metrics.length === 0
            ? "Waiting for samples…"
            : `Received ${metrics.length} sample(s), none matched series keys`}
        </div>
      </div>
    );
  }

  const markLines = [
    ...phaseBoundaries(phases).map((b, idx) => ({
      xAxis: b.x,
      label: {
        formatter: b.name,
        color: palette.textDim,
        fontSize: 10,
        position: idx % 2 === 0 ? ("insideEndTop" as const) : ("insideEndBottom" as const),
      },
      lineStyle: { color: palette.axis, type: "dashed" as const },
    })),
    ...(thresholdLines ?? []).map((th) => ({
      yAxis: th.y,
      label: {
        formatter: th.label,
        color: th.color ?? palette.err,
        fontSize: 10,
        position: "insideEndTop" as const,
      },
      lineStyle: { color: th.color ?? palette.err, type: "dashed" as const, width: 1.5 },
    })),
  ];
  const yAxisMax =
    thresholdLines && thresholdLines.length > 0
      ? Math.max(
          ...thresholdLines.map((th) => th.y + 5),
          ...Object.values(grouped).flatMap((arr) => arr.map(([, v]) => v)),
        )
      : undefined;

  return (
    <ReactECharts
      style={{ height, width: "100%" }}
      notMerge
      lazyUpdate
      option={{
        animation: false,
        textStyle: { fontFamily: palette.fontSans },
        grid: { top: 44, right: 24, bottom: 40, left: 70 },
        title: {
          text: `${title}  ·  ${totalPoints} pts`,
          left: 8,
          top: 4,
          textStyle: { color: palette.text, fontSize: 13, fontWeight: 600, fontFamily: palette.fontSans },
        },
        tooltip: {
          trigger: "axis",
          ...chartTooltipStyle(palette),
          valueFormatter: tooltipFormatter ?? ((v: number) => v.toFixed(2)),
        },
        legend: {
          data: series.map((s) => s.name),
          textStyle: { color: palette.textDim },
          top: 24,
          right: 10,
        },
        xAxis: {
          type: "time",
          axisLine: { lineStyle: { color: palette.axis } },
          axisLabel: { color: palette.textDim, fontFamily: palette.fontMono, fontSize: 10.5 },
        },
        yAxis: {
          type: "value",
          name: yAxisName,
          max: yAxisMax,
          nameTextStyle: { color: palette.textDim },
          axisLine: { lineStyle: { color: palette.axis } },
          axisLabel: {
            color: palette.textDim,
            fontFamily: palette.fontMono,
            fontSize: 10.5,
            formatter: yAxisFormatter ?? ((v: number) => v.toString()),
          },
          splitLine: { lineStyle: { color: palette.grid } },
        },
        series: series.map((s) => ({
          name: s.name,
          type: "line",
          showSymbol: false,
          smooth: false,
          connectNulls: false,
          lineStyle: { width: 2, color: s.color },
          areaStyle: { opacity: 0.15, color: s.color },
          data: grouped[s.key],
          markLine:
            markLines.length > 0
              ? {
                  silent: true,
                  symbol: "none",
                  data: markLines,
                }
              : undefined,
        })),
      }}
    />
  );
}

export const IOPS_FORMATTER = (v: number) => humanIops(v);
export const BW_FORMATTER = (v: number) => humanBps(v);
export const LAT_FORMATTER = (v: number) => humanNs(v);
export const TEMP_FORMATTER = (v: number) => `${v.toFixed(1)} °C`;
