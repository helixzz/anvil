import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import ReactECharts from "echarts-for-react";
import { api } from "@/api";
import { humanIops } from "@/lib/format";
import { chartTooltipStyle, useChartPalette } from "@/lib/chartTheme";

export function SniaAnalysisCard({ runId }: { runId: string }) {
  const { t } = useTranslation();
  const palette = useChartPalette();
  const q = useQuery({
    queryKey: ["snia-analysis", runId],
    queryFn: () => api.getSniaAnalysis(runId),
    enabled: !!runId,
  });

  const chartOption = useMemo(() => {
    const d = q.data;
    if (!d || d.rounds.length === 0) return null;
    const xs = d.rounds.map((r) => r.round_idx);
    const ys = d.rounds.map((r) => r.canonical_4k_100w_iops ?? 0);
    const ss = d.steady_state;
    const bandSeries: unknown[] = [];
    if (ss.window_mean != null && ss.range_limit != null) {
      const lower = ss.window_mean - ss.range_limit / 2;
      const upper = ss.window_mean + ss.range_limit / 2;
      bandSeries.push(
        {
          name: `${t("runs.sniaRangeBand")} (±20%)`,
          type: "line",
          data: xs.map(() => upper),
          lineStyle: { color: palette.ok, type: "dashed", width: 1 },
          symbol: "none",
        },
        {
          name: `${t("runs.sniaRangeBand")} (-)`,
          type: "line",
          data: xs.map(() => lower),
          lineStyle: { color: palette.ok, type: "dashed", width: 1 },
          symbol: "none",
          legendHoverLink: false,
          tooltip: { show: false },
          showInLegend: false,
        },
      );
    }
    return {
      animation: false,
      textStyle: { fontFamily: palette.fontSans },
      grid: { top: 50, right: 30, bottom: 50, left: 90 },
      title: {
        text: t("runs.sniaIopsPerRound"),
        left: 8,
        top: 4,
        textStyle: { color: palette.text, fontSize: 13, fontWeight: 600 },
      },
      tooltip: {
        trigger: "axis",
        ...chartTooltipStyle(palette),
        valueFormatter: (v: number) => humanIops(v),
      },
      legend: { textStyle: { color: palette.textDim }, top: 24 },
      xAxis: {
        type: "category",
        data: xs.map((x) => `R${x}`),
        axisLine: { lineStyle: { color: palette.axis } },
        axisLabel: { color: palette.textDim, fontFamily: palette.fontMono },
      },
      yAxis: {
        type: "value",
        name: "4K 100%w IOPS",
        nameTextStyle: { color: palette.textDim },
        axisLine: { lineStyle: { color: palette.axis } },
        axisLabel: { color: palette.textDim, fontFamily: palette.fontMono, formatter: humanIops },
        splitLine: { lineStyle: { color: palette.grid } },
      },
      series: [
        {
          name: t("runs.sniaMetric"),
          type: "line",
          data: ys,
          symbol: "circle",
          symbolSize: 8,
          lineStyle: { color: palette.write, width: 2 },
          itemStyle: { color: palette.write },
        },
        ...bandSeries,
      ],
    };
  }, [q.data, t, palette]);

  if (!q.data) return null;
  if (q.data.rounds.length === 0) return null;
  const ss = q.data.steady_state;
  const badgeClass = ss.steady ? "badge-ok" : "badge-warn";

  return (
    <div className="card">
      <div className="row" style={{ justifyContent: "space-between", alignItems: "baseline" }}>
        <h3 style={{ margin: 0 }}>{t("runs.sniaAnalysis")}</h3>
        <span className={`badge ${badgeClass}`}>
          {ss.steady ? t("runs.sniaSteady") : ss.reason}
        </span>
      </div>
      <div className="dim" style={{ fontSize: 11, marginTop: 6 }}>
        {t("runs.sniaHelp")}
      </div>
      {chartOption && (
        <ReactECharts style={{ height: 260 }} option={chartOption} notMerge lazyUpdate />
      )}
      <div className="table-scroll">
      <table style={{ marginTop: 12 }}>
        <thead>
          <tr>
            <th>{t("runs.sniaCriterion")}</th>
            <th>{t("runs.sniaObserved")}</th>
            <th>{t("runs.sniaLimit")}</th>
            <th>{t("runs.status")}</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td className="mono">{t("extra.sniaRange")}</td>
            <td className="mono">{ss.window_range?.toFixed(2) ?? "—"}</td>
            <td className="mono">{ss.range_limit?.toFixed(2) ?? "—"}</td>
            <td>
              <span className={`badge ${ss.range_ok ? "badge-ok" : "badge-err"}`}>
                {ss.range_ok ? t("extra.sniaPass") : t("extra.sniaFail")}
              </span>
            </td>
          </tr>
          <tr>
            <td className="mono">{t("extra.sniaSlope")}</td>
            <td className="mono">{ss.slope_across_window?.toFixed(2) ?? "—"}</td>
            <td className="mono">{ss.slope_limit?.toFixed(2) ?? "—"}</td>
            <td>
              <span className={`badge ${ss.slope_ok ? "badge-ok" : "badge-err"}`}>
                {ss.slope_ok ? t("extra.sniaPass") : t("extra.sniaFail")}
              </span>
            </td>
          </tr>
          <tr>
            <td className="mono dim">{t("extra.sniaWindowMean")}</td>
            <td className="mono">{ss.window_mean?.toFixed(0) ?? "—"}</td>
            <td className="mono dim">—</td>
            <td className="dim">{t("extra.sniaRounds", { count: ss.rounds_observed })}</td>
          </tr>
        </tbody>
      </table>
      </div>
    </div>
  );
}
