import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import dayjs from "dayjs";
import ReactECharts from "echarts-for-react";
import { ArrowRight, Plus, RefreshCw } from "lucide-react";

import { api, type LeaderboardCategory } from "@/api";
import { humanBps, humanBytes, humanIops, humanNs } from "@/lib/format";
import { chartTooltipStyle, useChartPalette } from "@/lib/chartTheme";
import { Banner, PageHeader, StatTile, StatusDot, type Tone } from "@/components/ui";

function LeaderboardPanel({
  categoryKey,
  data,
}: {
  categoryKey: string;
  data: LeaderboardCategory;
}) {
  const { t } = useTranslation();
  if (data.entries.length === 0) {
    return (
      <div className="card">
        <h3>{data.title}</h3>
        <div className="dim">{t("dashboard.noData")}</div>
      </div>
    );
  }
  const isLatency = data.metric.endsWith("_ns");
  const isBw = data.metric.includes("_bw_");
  const fmt = isLatency ? humanNs : isBw ? humanBps : humanIops;
  return (
    <div className="card card-table">
      <div className="card-table-head">
        <h3 style={{ margin: 0 }}>{data.title}</h3>
      </div>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th style={{ width: 40 }}>#</th>
              <th>{t("dashboard.device")}</th>
              <th className="num">{t("dashboard.value")}</th>
              <th style={{ width: 40 }} />
            </tr>
          </thead>
          <tbody>
            {data.entries.map((e, i) => (
              <tr key={`${categoryKey}-${e.run_id}`}>
                <td className="mono dim">{i + 1}</td>
                <td>
                  <Link to={`/devices/${encodeURIComponent(e.device_id)}`} style={{ display: "inline-flex", alignItems: "center", gap: 6, color: "var(--fg)" }}>
                    <span className="badge">{e.brand}</span>
                    <span className="mono" style={{ fontSize: 12 }}>
                      {e.model}
                    </span>
                  </Link>
                </td>
                <td className="num">{e.value != null ? fmt(e.value) : "—"}</td>
                <td>
                  <Link to={`/runs/${e.run_id}`} aria-label={t("runs.viewReport")}>
                    <ArrowRight size={14} strokeWidth={1.85} />
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ActivityChart() {
  const { t } = useTranslation();
  const palette = useChartPalette();
  const q = useQuery({ queryKey: ["dashboard-activity"], queryFn: () => api.activity(30) });
  if (!q.data) return null;
  const labels = q.data.series.map((d) => d.day.slice(5));
  const complete = q.data.series.map((d) => d.complete);
  const failed = q.data.series.map((d) => d.failed);
  const aborted = q.data.series.map((d) => d.aborted);

  return (
    <div className="card">
      <div className="row" style={{ justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
        <h3 style={{ margin: 0 }}>{t("dashboard.activity")}</h3>
      </div>
      <ReactECharts
        style={{ height: 224 }}
        notMerge
        lazyUpdate
        option={{
          animation: false,
          textStyle: { fontFamily: palette.fontSans },
          grid: { top: 34, right: 16, bottom: 26, left: 38 },
          tooltip: { trigger: "axis", ...chartTooltipStyle(palette) },
          legend: { top: 4, right: 4, textStyle: { color: palette.textDim, fontSize: 11 } },
          xAxis: {
            type: "category",
            data: labels,
            axisLine: { lineStyle: { color: palette.axis } },
            axisLabel: { color: palette.textDim, fontSize: 10, fontFamily: palette.fontMono },
          },
          yAxis: {
            type: "value",
            axisLine: { lineStyle: { color: palette.axis } },
            axisLabel: { color: palette.textDim, fontSize: 10.5, fontFamily: palette.fontMono },
            splitLine: { lineStyle: { color: palette.grid } },
          },
          series: [
            { name: t("runs.completed"), type: "bar", stack: "runs", data: complete, itemStyle: { color: palette.ok, borderRadius: [1, 1, 0, 0] } },
            { name: t("runs.failed"), type: "bar", stack: "runs", data: failed, itemStyle: { color: palette.err } },
            { name: t("runs.aborted"), type: "bar", stack: "runs", data: aborted, itemStyle: { color: palette.warn } },
          ],
        }}
      />
    </div>
  );
}

export default function Dashboard() {
  const { t } = useTranslation();
  const status = useQuery({ queryKey: ["status"], queryFn: api.status });
  const fleet = useQuery({ queryKey: ["dashboard-fleet"], queryFn: api.fleetStats });
  const runs = useQuery({ queryKey: ["runs"], queryFn: () => api.listRuns({}) });
  const board = useQuery({ queryKey: ["dashboard-leaderboards"], queryFn: () => api.leaderboards(5) });
  const degraded = useQuery({
    queryKey: ["dashboard-degraded"],
    queryFn: () => api.pcieDegraded(),
  });
  const env = useQuery({ queryKey: ["environment"], queryFn: () => api.getEnvironment() });
  const alarms = useQuery({ queryKey: ["dashboard-alarms"], queryFn: () => api.alarms(24) });

  const envTone: Tone = env.data
    ? env.data.summary.fail > 0
      ? "err"
      : env.data.summary.warn > 0
        ? "warn"
        : "ok"
    : "neutral";

  const runnerConnected = status.data?.runner_connected === true;

  return (
    <div className="col" style={{ gap: 18 }}>
      <PageHeader
        breadcrumb={<><span>Anvil</span><span>/</span><span>{t("nav.groupMonitor")}</span><span>/</span><span className="muted">{t("nav.dashboard")}</span></>}
        title={t("nav.dashboard")}
        subtitle={t("app.tagline")}
        actions={
          <>
            <Link to="/devices" className="btn">
              <RefreshCw size={14} strokeWidth={1.75} />
              <span>{t("polish.manageDevices")}</span>
            </Link>
            <Link to="/runs/new" className="btn btn-primary">
              <Plus size={15} strokeWidth={2} />
              <span>{t("nav.newRun")}</span>
            </Link>
          </>
        }
      />

      <div className="grid-4">
        <StatTile
          label={t("dashboard.testableDevices")}
          value={
            fleet.data ? (
              <>
                {fleet.data.testable_device_count} <span className="dim" style={{ fontSize: 14, fontWeight: 500 }}>/ {fleet.data.device_count}</span>
              </>
            ) : "—"
          }
          sub={
            fleet.data
              ? `${fleet.data.distinct_models} ${t("dashboard.models")} · ${fleet.data.distinct_brands} ${t("dashboard.brandsSeen")}`
              : undefined
          }
          tone={fleet.data && fleet.data.testable_device_count > 0 ? "ok" : "neutral"}
        />
        <StatTile
          label={t("dashboard.totalRuns")}
          value={fleet.data?.total_runs ?? "—"}
          sub={
            fleet.data ? (
              <span>
                <span className="tone-ok nowrap">
                  {fleet.data.complete_runs} {t("status_labels.complete")}
                </span>
                {" · "}
                <span className={fleet.data.failed_runs > 0 ? "tone-err nowrap" : "nowrap"}>
                  {fleet.data.failed_runs} {t("status_labels.failed")}
                </span>
                {" · "}
                <span className="nowrap">
                  {fleet.data.aborted_runs} {t("status_labels.aborted")}
                </span>
              </span>
            ) : undefined
          }
          right={
            (status.data?.running_count ?? 0) > 0 ? (
              <span className="badge badge-running nowrap">
                {t("polish.liveCount", { count: status.data?.running_count })}
              </span>
            ) : undefined
          }
        />
        <StatTile
          label={t("dashboard.bytesWritten")}
          value={fleet.data ? humanBytes(fleet.data.approx_bytes_written) : "—"}
          sub={t("dashboard.approxBw")}
        />
        <StatTile
          label={t("status.runner")}
          value={
            <span
              title={
                status.data?.runners
                  ?.map((r) => `${r.name}: ${r.online ? t("runners.online") : t("runners.offline")}`)
                  .join("\n") || undefined
              }
              style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 18 }}
            >
              <StatusDot tone={runnerConnected ? "ok" : "err"} pulse={runnerConnected} />
              <span>
                {runnerConnected ? t("status.runnerConnected") : t("status.runnerDisconnected")}
              </span>
            </span>
          }
          sub={
            <Link to="/system" style={{ color: "var(--fg-dim)", display: "inline-flex", alignItems: "center", gap: 6 }}>
              <StatusDot tone={envTone} />
              <span>
                {env.data
                  ? `${env.data.summary.pass}/${env.data.summary.total} ${t("dashboard.pass")}`
                  : "—"}
              </span>
              {status.data?.runners && status.data.runners.length > 0 && (
                <span>
                  · {t("status.runnersOnline", {
                    online: status.data.runners.filter((r) => r.online).length,
                    total: status.data.runners.length,
                  })}
                </span>
              )}
            </Link>
          }
        />
      </div>

      {degraded.data && degraded.data.length > 0 && (
        <Banner
          tone="warn"
          title={`${t("dashboard.pcieDegradedTitle")} (${degraded.data.length})`}
        >
          <div style={{ marginBottom: 8 }}>{t("dashboard.pcieDegradedHelp")}</div>
          <div className="desktop-only-table table-scroll" style={{ borderRadius: "var(--r-sm)", border: "1px solid var(--warn-border)", background: "var(--bg-elev)" }}>
            <table>
              <thead>
                <tr>
                  <th>{t("dashboard.device")}</th>
                  <th>{t("pcie.capability")}</th>
                  <th>{t("pcie.status")}</th>
                  <th style={{ width: 40 }} />
                </tr>
              </thead>
              <tbody>
                {degraded.data.map((e) => {
                  const cap = e.capability as { pcie_gen?: string; width?: number } | null;
                  const st = e.status as { pcie_gen?: string; width?: number } | null;
                  return (
                    <tr key={e.device_id}>
                      <td>
                        <Link to={`/devices/${encodeURIComponent(e.device_id)}`} style={{ display: "inline-flex", alignItems: "center", gap: 6, color: "var(--fg)" }}>
                          <span className="badge">{e.brand}</span>
                          <span className="mono" style={{ fontSize: 12 }}>{e.model}</span>
                        </Link>
                      </td>
                      <td className="mono nowrap">{cap?.pcie_gen} x{cap?.width}</td>
                      <td className="mono tone-warn nowrap" style={{ fontWeight: 600 }}>{st?.pcie_gen} x{st?.width}</td>
                      <td>
                        <Link to={`/devices/${encodeURIComponent(e.device_id)}`}>
                          <ArrowRight size={14} strokeWidth={1.75} />
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="mobile-alert-list">
            {degraded.data.map((e) => {
              const cap = e.capability as { pcie_gen?: string; width?: number } | null;
              const st = e.status as { pcie_gen?: string; width?: number } | null;
              return (
                <Link key={e.device_id} to={`/devices/${encodeURIComponent(e.device_id)}`} className="mobile-alert-card" style={{ borderColor: "var(--warn-border)" }}>
                  <div className="mobile-alert-row">
                    <span className="mono" style={{ fontWeight: 600, fontSize: 12 }}>{e.brand} {e.model}</span>
                    <ArrowRight size={13} strokeWidth={1.75} className="tone-warn" />
                  </div>
                  <div className="mono nowrap" style={{ fontSize: 11.5 }}>
                    <span className="dim">{cap?.pcie_gen} ×{cap?.width}</span>
                    <span className="dim"> → </span>
                    <span className="tone-warn" style={{ fontWeight: 600 }}>{st?.pcie_gen} ×{st?.width}</span>
                  </div>
                </Link>
              );
            })}
          </div>
        </Banner>
      )}

      {alarms.data && alarms.data.length > 0 && (
        <Banner tone="err" title={t("dashboard.alarmsTitle")}>
          <div style={{ marginBottom: 8 }}>{t("dashboard.alarmsHelp")}</div>
          <div className="desktop-only-table table-scroll" style={{ borderRadius: "var(--r-sm)", border: "1px solid var(--danger-border)", background: "var(--bg-elev)" }}>
            <table>
              <thead>
                <tr>
                  <th>{t("dashboard.device")}</th>
                  <th>{t("runs.profile")}</th>
                  <th>{t("runs.status")}</th>
                  <th>{t("runs.finishedAt")}</th>
                  <th>{t("runs.errorMessage")}</th>
                  <th style={{ width: 40 }} />
                </tr>
              </thead>
              <tbody>
                {alarms.data.map((a) => (
                  <tr key={a.run_id}>
                    <td className="mono" style={{ fontSize: 12 }}>{a.model ?? "—"}</td>
                    <td className="mono" style={{ fontSize: 12 }}>{a.profile}</td>
                    <td>
                      <span className={`badge badge-${a.status === "aborted" ? "warn" : "err"}`}>
                        {t(`status_labels.${a.status}` as const, a.status)}
                      </span>
                    </td>
                    <td className="dim mono nowrap" style={{ fontSize: 11.5 }}>
                      {a.finished_at ? dayjs(a.finished_at).format("MM-DD HH:mm:ss") : "—"}
                    </td>
                    <td className="dim mono" style={{ fontSize: 11 }}>
                      {(a.error_message ?? "").slice(0, 80)}
                    </td>
                    <td>
                      <Link to={`/runs/${a.run_id}`}>
                        <ArrowRight size={14} strokeWidth={1.75} />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mobile-alert-list">
            {alarms.data.map((a) => (
              <Link key={a.run_id} to={`/runs/${a.run_id}`} className="mobile-alert-card" style={{ borderColor: "var(--danger-border)" }}>
                <div className="mobile-alert-row">
                  <span className="mono" style={{ fontWeight: 600, fontSize: 12 }}>{a.model ?? "—"}</span>
                  <span className={`badge badge-${a.status === "aborted" ? "warn" : "err"}`}>
                    {t(`status_labels.${a.status}` as const, a.status)}
                  </span>
                </div>
                <div className="dim mono" style={{ fontSize: 11 }}>{a.profile}</div>
                {a.error_message && (
                  <div className="mono tone-err" style={{ fontSize: 11, wordBreak: "break-word" }}>
                    {a.error_message}
                  </div>
                )}
                <div className="mobile-alert-row dim mono" style={{ fontSize: 11 }}>
                  <span>{a.finished_at ? dayjs(a.finished_at).format("MM-DD HH:mm:ss") : "—"}</span>
                  <span style={{ color: "var(--accent)", display: "inline-flex", alignItems: "center", gap: 3 }}>
                    {t("runs.viewReport")} <ArrowRight size={12} strokeWidth={1.75} />
                  </span>
                </div>
              </Link>
            ))}
          </div>
        </Banner>
      )}

      <ActivityChart />

      {board.data && Object.keys(board.data).length > 0 && (
        <div className="grid-2">
          {Object.entries(board.data).map(([k, v]) => (
            <LeaderboardPanel key={k} categoryKey={k} data={v} />
          ))}
        </div>
      )}

      <div className="card" style={{ paddingBottom: 8 }}>
        <div className="row" style={{ justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
          <h3 style={{ margin: 0 }}>{t("dashboard.recentRuns")}</h3>
          <Link to="/runs" className="mono" style={{ fontSize: 11.5, display: "inline-flex", alignItems: "center", gap: 4 }}>
            {t("nav.runs")} <ArrowRight size={13} />
          </Link>
        </div>
        {runs.isLoading ? (
          <div className="dim" style={{ padding: "12px 0" }}>{t("common.loading")}</div>
        ) : runs.isError ? (
          <Banner
            tone="err"
            title={t("common.error")}
            action={
              <button type="button" className="btn-sm" onClick={() => void runs.refetch()}>
                {t("common.retry")}
              </button>
            }
          >
            {String((runs.error as Error)?.message ?? runs.error)}
          </Banner>
        ) : !runs.data?.items || runs.data.items.length === 0 ? (
          <div className="dim" style={{ padding: "12px 0" }}>{t("runs.noRuns")}</div>
        ) : (
          <div className="table-scroll table-bleed">
            <table>
              <thead>
                <tr>
                  <th>{t("runs.device")}</th>
                  <th>{t("runs.profile")}</th>
                  <th>{t("runs.status")}</th>
                  <th>{t("runs.queuedAt")}</th>
                  <th style={{ width: 120 }} />
                </tr>
              </thead>
              <tbody>
                {runs.data.items.slice(0, 10).map((r) => (
                  <tr key={r.id}>
                    <td>
                      <div className="mono" style={{ fontWeight: 500 }}>{r.device_model}</div>
                      <div className="dim mono" style={{ fontSize: 11 }}>{r.device_serial}</div>
                    </td>
                    <td className="mono" style={{ fontSize: 12 }}>{r.profile_name}</td>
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
                    </td>
                    <td className="dim mono" style={{ fontSize: 12, whiteSpace: "nowrap" }}>
                      {dayjs(r.queued_at).format("YYYY-MM-DD HH:mm:ss")}
                    </td>
                    <td style={{ textAlign: "right" }}>
                      <Link to={`/runs/${r.id}`} style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12 }}>
                        {t("runs.viewReport")} <ArrowRight size={13} />
                      </Link>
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
