import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import ReactECharts from "echarts-for-react";
import { humanNs } from "@/lib/format";
import { chartTooltipStyle, useChartPalette } from "@/lib/chartTheme";

export interface HistBin {
  bin_ns: number;
  count: number;
}
export interface CdfPoint {
  bin_ns: number;
  cdf: number;
  exceedance: number;
}
export interface HistogramDirection {
  total_ios: number;
  histogram: HistBin[];
  cdf: CdfPoint[];
}

interface Props {
  title?: string;
  directions: Record<string, HistogramDirection>;
  mode: "pdf" | "cdf" | "exceedance";
  height?: number;
}

export function LatencyHistogramChart({
  title,
  directions,
  mode,
  height = 300,
}: Props) {
  const { t } = useTranslation();
  const palette = useChartPalette();
  const dirColor: Record<string, string> = useMemo(
    () => ({ read: palette.read, write: palette.write }),
    [palette.read, palette.write],
  );

  const series = useMemo(() => {
    const arr: unknown[] = [];
    for (const [direction, data] of Object.entries(directions)) {
      if (!data.total_ios) continue;
      const color = dirColor[direction] || palette.textDim;
      if (mode === "pdf") {
        const total = data.total_ios;
        const points = data.histogram.map((b) => [b.bin_ns, b.count / total]);
        arr.push({
          name: `${direction} · PDF`,
          type: "line",
          showSymbol: false,
          smooth: false,
          sampling: "lttb",
          itemStyle: { color },
          lineStyle: { color, width: 2 },
          areaStyle: { color, opacity: 0.12 },
          data: points,
        });
      } else {
        const metric = mode === "cdf" ? "cdf" : "exceedance";
        const points = data.cdf.map((p) => [p.bin_ns, p[metric]]);
        arr.push({
          name: `${direction} · ${mode.toUpperCase()}`,
          type: "line",
          showSymbol: false,
          smooth: false,
          sampling: "lttb",
          itemStyle: { color },
          lineStyle: { color, width: 2 },
          data: points,
        });
      }
    }
    return arr;
  }, [directions, mode, dirColor, palette.textDim]);

  const yAxis =
    mode === "pdf"
      ? {
          type: "value" as const,
          name: t("runs.probability", "Probability"),
          nameTextStyle: { color: palette.textDim, fontSize: 11 },
          axisLine: { show: false },
          axisLabel: {
            color: palette.textDim,
            fontFamily: palette.fontMono,
            fontSize: 10.5,
            formatter: (v: number) => v.toExponential(1),
          },
          splitLine: { lineStyle: { color: palette.grid } },
        }
      : {
          type: mode === "exceedance" ? ("log" as const) : ("value" as const),
          name: mode === "cdf" ? "P(latency ≤ x)" : "P(latency > x)",
          nameTextStyle: { color: palette.textDim, fontSize: 11 },
          min: mode === "exceedance" ? 1e-6 : 0,
          max: 1,
          axisLine: { show: false },
          axisLabel: {
            color: palette.textDim,
            fontFamily: palette.fontMono,
            fontSize: 10.5,
            formatter: (v: number) =>
              mode === "exceedance" ? v.toExponential(0) : v.toFixed(2),
          },
          splitLine: { lineStyle: { color: palette.grid } },
        };

  return (
    <div>
      {title && (
        <div className="mono dim" style={{ fontSize: 11.5, marginBottom: 4 }}>
          {title}
        </div>
      )}
      <ReactECharts
        style={{ height, width: "100%" }}
        notMerge
        lazyUpdate
        option={{
          animation: false,
          textStyle: { fontFamily: palette.fontSans },
          grid: { top: 40, right: 20, bottom: 32, left: 16, containLabel: true },
          tooltip: {
            trigger: "axis",
            confine: true,
            ...chartTooltipStyle(palette),
            valueFormatter: (v: number) =>
              mode === "pdf" ? v.toExponential(3) : v.toFixed(6),
          },
          legend: {
            data: series.map((s) => (s as { name: string }).name),
            textStyle: { color: palette.textDim, fontSize: 11.5 },
            top: 4,
            right: 8,
          },
          xAxis: {
            type: "log",
            logBase: 10,
            name: t("telemetry.seriesLat"),
            nameTextStyle: { color: palette.textDim, fontSize: 11 },
            axisLine: { lineStyle: { color: palette.axis } },
            axisLabel: {
              color: palette.textDim,
              fontFamily: palette.fontMono,
              fontSize: 10.5,
              formatter: (v: number) => humanNs(v),
            },
          },
          yAxis,
          series,
        }}
      />
    </div>
  );
}
