import { useMemo } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import dayjs from "dayjs";
import ReactECharts from "echarts-for-react";

import { api } from "@/api";
import { humanBps, humanBytes, humanIops } from "@/lib/format";
import { chartTooltipStyle, useChartPalette } from "@/lib/chartTheme";
import { PcieLinkCard, type PcieLinkData } from "@/components/PcieLinkCard";
import { PhysicalLocationCard } from "@/components/PhysicalLocationCard";

export default function DeviceDetail() {
  const { t } = useTranslation();
  const palette = useChartPalette();
  const { id = "" } = useParams();

  const historyQ = useQuery({
    queryKey: ["device-history", id],
    queryFn: () => api.getDeviceHistory(id),
    enabled: !!id,
  });

  const chartOption = useMemo(() => {
    const runs = historyQ.data?.runs ?? [];
    const completed = runs.filter((r) => r.status === "complete" && r.finished_at);
    if (completed.length === 0) return null;
    const labels = completed.map((r) =>
      r.finished_at ? dayjs(r.finished_at).format("MM-DD HH:mm") : r.id.slice(-6),
    );
    const readIops = completed.map((r) => r.best_read_iops ?? 0);
    const writeIops = completed.map((r) => r.best_write_iops ?? 0);
    const readBw = completed.map((r) => (r.best_read_bw_bytes ?? 0) / 1e6);
    const writeBw = completed.map((r) => (r.best_write_bw_bytes ?? 0) / 1e6);

    const hasWriteIops = writeIops.some((v) => v > 0);
    const hasReadBw = readBw.some((v) => v > 0);
    const hasWriteBw = writeBw.some((v) => v > 0);

    const markLines = (historyQ.data?.firmware_changes ?? []).map((fc) => {
      const ts = dayjs(fc.captured_at);
      const idx = completed.findIndex(
        (r) => r.finished_at && dayjs(r.finished_at).isAfter(ts),
      );
      return {
        xAxis: idx >= 0 ? idx : completed.length - 1,
        label: {
          formatter: `fw ${fc.firmware}`,
          color: palette.accent,
          fontSize: 10,
          fontFamily: palette.fontMono,
          position: "insideStartBottom" as const,
          distance: 6,
        },
        lineStyle: { color: palette.accent, type: "dashed" as const, opacity: 0.7 },
      };
    });

    const series: unknown[] = [
      {
        name: t("runs.readIops"),
        type: "bar",
        barMaxWidth: 36,
        data: readIops,
        itemStyle: { color: palette.read },
        markLine: markLines.length > 0 ? { silent: true, symbol: "none", data: markLines } : undefined,
      },
    ];
    if (hasWriteIops) {
      series.push({
        name: t("runs.writeIops"),
        type: "bar",
        barMaxWidth: 36,
        data: writeIops,
        itemStyle: { color: palette.write },
      });
    }
    if (hasReadBw) {
      series.push({
        name: `${t("runs.readBw")} (MB/s)`,
        type: "line",
        yAxisIndex: 1,
        data: readBw,
        lineStyle: { color: palette.ok, width: 2 },
        itemStyle: { color: palette.ok },
        smooth: true,
      });
    }
    if (hasWriteBw) {
      series.push({
        name: `${t("runs.writeBw")} (MB/s)`,
        type: "line",
        yAxisIndex: 1,
        data: writeBw,
        lineStyle: { color: palette.purple, width: 2 },
        itemStyle: { color: palette.purple },
        smooth: true,
      });
    }

    return {
      animation: false,
      textStyle: { fontFamily: palette.fontSans },
      grid: { top: 52, right: 18, bottom: 32, left: 16, containLabel: true },
      tooltip: {
        trigger: "axis",
        confine: true,
        ...chartTooltipStyle(palette),
      },
      legend: { textStyle: { color: palette.textDim, fontSize: 11.5 }, top: 6 },
      xAxis: {
        type: "category",
        data: labels,
        axisLabel: { color: palette.textDim, fontSize: 10, fontFamily: palette.fontMono },
        axisLine: { lineStyle: { color: palette.axis } },
      },
      yAxis: [
        {
          type: "value",
          name: "IOPS",
          nameTextStyle: { color: palette.textDim },
          axisLine: { lineStyle: { color: palette.axis } },
          axisLabel: { color: palette.textDim, fontFamily: palette.fontMono, formatter: humanIops },
          splitLine: { lineStyle: { color: palette.grid } },
        },
        {
          type: "value",
          name: "MB/s",
          nameTextStyle: { color: palette.textDim },
          axisLine: { lineStyle: { color: palette.axis } },
          axisLabel: { color: palette.textDim, fontFamily: palette.fontMono },
          splitLine: { show: false },
        },
      ],
      series,
    };
  }, [historyQ.data, t, palette]);

  if (!historyQ.data) {
    return <div className="card dim">{t("common.loading")}</div>;
  }
  const h = historyQ.data;

  return (
    <div className="col" style={{ gap: 18 }}>
      <div className="page-breadcrumb">
        <Link to="/" style={{ color: "var(--fg-dim)" }}>{t("app.name")}</Link>
        <span>/</span>
        <Link to="/devices" style={{ color: "var(--fg-dim)" }}>{t("nav.devices")}</Link>
        <span>/</span>
        <span className="muted mono">{h.model || h.serial || id}</span>
      </div>
      <div className="page-header">
        <div className="page-header-main">
          <h2 className="page-title">
            <span className="mono">{h.model || "—"}</span>
          </h2>
          <div className="page-subtitle">
            {h.serial && (<>{t("devices.serial")}: <span className="mono">{h.serial}</span></>)}
            {h.firmware && (
              <>
                {h.serial ? " · " : ""}FW: <span className="mono">{h.firmware}</span>
              </>
            )}
            {h.capacity_bytes != null && (
              <>
                {" · "}{humanBytes(h.capacity_bytes)}
              </>
            )}
            {h.sector_format && (
              <>
                {" · "}
                <span
                  className={`badge mono ${
                    h.sector_format === "4Kn"
                      ? "badge-warn"
                      : h.sector_format === "512e"
                        ? "badge-running"
                        : "badge-queued"
                  }`}
                  title={`${h.sector_size_logical ?? "?"} B logical / ${h.sector_size_physical ?? "?"} B physical`}
                >
                  {h.sector_format}
                </span>
                {" "}
                <span className="mono" style={{ fontSize: 11 }}>
                  ({h.sector_size_logical ?? "?"}/{h.sector_size_physical ?? "?"} B)
                </span>
              </>
            )}
          </div>
        </div>
        <Link to="/devices">← {t("common.back")}</Link>
      </div>

      {h.pcie && <PcieLinkCard pcie={h.pcie as PcieLinkData} />}

      <PhysicalLocationCard deviceId={id} />

      <div className="card">
        <h3>{t("devices.history")}</h3>
        {chartOption ? (
          <ReactECharts style={{ height: 320 }} option={chartOption} notMerge lazyUpdate />
        ) : (
          <div className="dim">{t("devices.noHistory")}</div>
        )}
      </div>

      <div className="card">
        <h3>{t("runs.title")}</h3>
        {h.runs.length === 0 ? (
          <div className="dim">{t("runs.noRuns")}</div>
        ) : (
          <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>{t("extra.runCol")}</th>
                <th>{t("runs.profile")}</th>
                <th>{t("runs.status")}</th>
                <th>{t("devices.bestReadIops")}</th>
                <th>{t("devices.bestWriteIops")}</th>
                <th>{t("devices.bestReadBw")}</th>
                <th>{t("devices.bestWriteBw")}</th>
                <th>{t("runs.finishedAt")}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {h.runs.map((r) => (
                <tr key={r.id}>
                  <td className="mono" style={{ fontSize: 11 }}>{r.id.slice(-12)}</td>
                  <td>{r.profile_name}</td>
                  <td>
                    <span
                      className={`badge badge-${
                        r.status === "complete"
                          ? "ok"
                          : r.status === "failed" || r.status === "aborted"
                            ? "err"
                            : r.status === "running" || r.status === "preflight"
                              ? "running"
                              : "queued"
                      }`}
                    >
                      {t(`status_labels.${r.status}` as const, r.status)}
                    </span>
                    {(r.status === "failed" || r.status === "aborted") && r.error_message && (
                      <div
                        className="dim mono"
                        title={r.error_message}
                        style={{
                          fontSize: 10,
                          marginTop: 2,
                          maxWidth: 200,
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                          color: "var(--danger)",
                        }}
                      >
                        {r.error_message}
                      </div>
                    )}
                  </td>
                  <td>{humanIops(r.best_read_iops)}</td>
                  <td>{humanIops(r.best_write_iops)}</td>
                  <td>{humanBps(r.best_read_bw_bytes)}</td>
                  <td>{humanBps(r.best_write_bw_bytes)}</td>
                  <td className="dim">
                    {r.finished_at ? dayjs(r.finished_at).format("YYYY-MM-DD HH:mm") : "—"}
                  </td>
                  <td>
                    <Link to={`/runs/${r.id}`}>{t("runs.viewReport")} →</Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        )}
      </div>
    </div>
  );
}
