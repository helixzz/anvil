import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import dayjs from "dayjs";

import { api, getToken, type RunDiagnostics } from "@/api";
import { humanBps, humanBytes, humanIops, humanNs } from "@/lib/format";
import { useRunStream } from "@/hooks/useRunStream";
import {
  BW_FORMATTER,
  IOPS_FORMATTER,
  LAT_FORMATTER,
  TEMP_FORMATTER,
  TimeseriesChart,
} from "@/components/TimeseriesChart";
import { SweepChart } from "@/components/SweepChart";
import { LatencyHistogramChart } from "@/components/LatencyHistogramChart";
import { SniaAnalysisCard } from "@/components/SniaAnalysisCard";
import { PcieLinkCard, type PcieLinkData } from "@/components/PcieLinkCard";
import { ShareButton } from "@/components/ShareButton";

const POLL_INTERVAL_MS = 2000;

function isTerminalStatus(status: string | undefined): boolean {
  return status === "complete" || status === "failed" || status === "aborted";
}

function numericSmartFields(
  smart: Record<string, unknown> | null | undefined,
): Record<string, number> {
  const out: Record<string, number> = {};
  if (!smart) return out;
  const nvme = (smart as Record<string, unknown>).nvme_smart_log;
  if (nvme && typeof nvme === "object") {
    for (const [k, v] of Object.entries(nvme as Record<string, unknown>)) {
      if (typeof v === "number") out[k] = v;
    }
  }
  return out;
}

function SmartDiffCard({
  smartBefore,
  smartAfter,
}: {
  smartBefore: Record<string, unknown> | null | undefined;
  smartAfter: Record<string, unknown> | null | undefined;
}) {
  const { t } = useTranslation();
  const before = numericSmartFields(smartBefore);
  const after = numericSmartFields(smartAfter);
  const keys = Array.from(new Set([...Object.keys(before), ...Object.keys(after)])).sort();
  const rows = keys
    .map((k) => ({ k, b: before[k], a: after[k], delta: (after[k] ?? 0) - (before[k] ?? 0) }))
    .filter((r) => r.b !== undefined || r.a !== undefined);

  if (rows.length === 0) return null;

  const TEMP_KEY = "temperature";

  return (
    <div className="card">
      <h3>{t("runs.smartDiff")}</h3>
      <div className="dim" style={{ fontSize: 11, marginBottom: 8 }}>
        {t("runs.smartDiffHelp")}
      </div>
      <table>
        <thead>
          <tr>
            <th>{t("runs.smartField")}</th>
            <th>{t("runs.smartBefore")}</th>
            <th>{t("runs.smartAfter")}</th>
            <th>{t("runs.smartDelta")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.k}>
              <td className="mono" style={{ fontSize: 12 }}>{r.k}</td>
              <td className="mono">
                {r.b === undefined ? "—" : r.k === TEMP_KEY ? `${r.b - 273} °C` : r.b.toLocaleString()}
              </td>
              <td className="mono">
                {r.a === undefined ? "—" : r.k === TEMP_KEY ? `${r.a - 273} °C` : r.a.toLocaleString()}
              </td>
              <td
                className="mono"
                style={{
                  color: r.delta === 0 ? "#94a3b8" : r.delta > 0 ? "#fde68a" : "#a7f3d0",
                }}
              >
                {r.b === undefined || r.a === undefined
                  ? "—"
                  : (r.delta > 0 ? "+" : "") + r.delta.toLocaleString()}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const PHASE_BADGE_CLASS: Record<string, string> = {
  complete: "badge-ok",
  failed: "badge-err",
  aborted: "badge-err",
  skipped: "badge-warn",
  running: "badge-running",
  pending: "badge-queued",
};

function DiagnosticsCard({
  status,
  errorMessage,
  diagnostics,
  onRequeue,
  requeuing,
  requeueError,
}: {
  status: string;
  errorMessage: string | null;
  diagnostics: RunDiagnostics | null | undefined;
  onRequeue?: () => void;
  requeuing?: boolean;
  requeueError?: string | null;
}) {
  const { t } = useTranslation();
  const [showJobfile, setShowJobfile] = useState(false);

  const category = diagnostics?.category ?? status;
  const isSkipsOnly = category === "completed_with_skips";
  const summary = diagnostics?.summary ?? errorMessage ?? "";
  const hint = diagnostics?.hint ?? null;
  const thermal = diagnostics?.thermal;
  const fp = diagnostics?.failed_phase;
  const categoryLabel = t(`runs.diagCategories.${category}` as const, category);

  const warnTime = thermal?.warning_temp_time_after ?? thermal?.warning_temp_time_before;
  const critTime = thermal?.critical_comp_time_after ?? thermal?.critical_comp_time_before;

  return (
    <div
      className="card"
      style={{
        background: isSkipsOnly ? "rgba(180, 83, 9, 0.14)" : "#2d141c",
        border: `1px solid ${isSkipsOnly ? "#b45309" : "#7f1d1d"}`,
        display: "flex",
        flexDirection: "column",
        gap: 10,
      }}
    >
      <div className="row" style={{ alignItems: "center", justifyContent: "space-between" }}>
        <div className="row" style={{ alignItems: "center", gap: 8 }}>
          <h3 style={{ margin: 0 }}>{t("runs.diagnostics")}</h3>
          <span className={`badge ${isSkipsOnly ? "badge-warn" : "badge-err"}`}>{categoryLabel}</span>
          {diagnostics?.device_sector_format && (
            <span className="badge badge-queued mono">{diagnostics.device_sector_format}</span>
          )}
        </div>
        <div className="row" style={{ alignItems: "center", gap: 10 }}>
          {fp && (
            <span className="mono dim" style={{ fontSize: 12 }}>
              #{fp.phase_order} {fp.phase_name}
              {fp.exit_code != null && ` · ${t("runs.diagExitCode", { code: fp.exit_code })}`}
            </span>
          )}
          {!isSkipsOnly && onRequeue && (
            <button
              type="button"
              className="btn-primary"
              disabled={requeuing}
              onClick={onRequeue}
              style={{ fontSize: 12, padding: "4px 10px" }}
            >
              {requeuing ? t("common.loading") : t("runs.requeueBtn")}
            </button>
          )}
        </div>
      </div>
      {requeueError && (
        <div className="mono" style={{ fontSize: 12, color: "#fca5a5" }}>
          {requeueError}
        </div>
      )}

      {summary && (
        <div className="mono" style={{ fontSize: 13, whiteSpace: "pre-wrap" }}>
          {summary}
        </div>
      )}

      {thermal && (
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: 12,
            alignItems: "center",
            padding: "8px 10px",
            borderRadius: 6,
            background: thermal.triggered ? "rgba(239, 68, 68, 0.16)" : "rgba(34, 197, 94, 0.1)",
            border: `1px solid ${thermal.triggered ? "#991b1b" : "#166534"}`,
            fontSize: 12,
          }}
        >
          <strong>{t("runs.diagThermal")}:</strong>
          <span>
            {thermal.triggered
              ? t("runs.diagThermalTriggered", {
                  max: thermal.max_temp_c ?? "—",
                  threshold: thermal.threshold_c,
                })
              : thermal.max_temp_c != null
                ? t("runs.diagThermalOk", {
                    max: thermal.max_temp_c,
                    threshold: thermal.threshold_c,
                  })
                : t("runs.diagThermalNoSamples", {
                    threshold: thermal.threshold_c,
                  })}
          </span>
          {(warnTime != null || critTime != null) && (
            <span className="dim mono">
              {t("runs.diagThermalSmartCounters", {
                warn: warnTime ?? "—",
                crit: critTime ?? "—",
              })}
            </span>
          )}
        </div>
      )}

      {fp && (
        <div className="dim mono" style={{ fontSize: 12 }}>
          {t("runs.diagFailedPhase")}: #{fp.phase_order} {fp.phase_name} · {fp.pattern} · bs=
          {humanBytes(fp.block_size)} ({fp.block_size} B) · qd={fp.iodepth} · jobs={fp.numjobs}
          {diagnostics?.device_sector_size_logical
            ? ` · logical_sector=${diagnostics.device_sector_size_logical} B`
            : ""}
        </div>
      )}

      {hint && (
        <div style={{ fontSize: 12, color: "#fde68a" }}>
          <strong>{t("runs.diagHint")}:</strong> {hint}
        </div>
      )}

      {fp?.stderr && (
        <div>
          <div className="dim" style={{ fontSize: 11, marginBottom: 4 }}>
            {t("runs.diagStderr")}
          </div>
          <pre
            className="mono"
            style={{
              margin: 0,
              padding: 10,
              fontSize: 11,
              maxHeight: 240,
              overflow: "auto",
              background: "#0b1220",
              border: "1px solid #233256",
              borderRadius: 6,
              whiteSpace: "pre-wrap",
            }}
          >
            {fp.stderr}
          </pre>
        </div>
      )}

      {fp?.fio_jobfile && (
        <div>
          <button
            type="button"
            onClick={() => setShowJobfile((v) => !v)}
            style={{ fontSize: 11, padding: "4px 8px" }}
          >
            {showJobfile ? t("runs.diagHideDetails") : t("runs.diagShowDetails")}:{" "}
            {t("runs.diagJobfile")}
          </button>
          {showJobfile && (
            <pre
              className="mono"
              style={{
                margin: "6px 0 0 0",
                padding: 10,
                fontSize: 11,
                maxHeight: 220,
                overflow: "auto",
                background: "#0b1220",
                border: "1px solid #233256",
                borderRadius: 6,
                whiteSpace: "pre-wrap",
              }}
            >
              {fp.fio_jobfile}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}

export default function RunDetail() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { id = "" } = useParams();
  const queryClient = useQueryClient();
  const [requeueError, setRequeueError] = useState<string | null>(null);

  const runQ = useQuery({
    queryKey: ["run", id],
    queryFn: () => api.getRun(id),
    refetchInterval: (q) =>
      isTerminalStatus(q.state.data?.status) ? false : POLL_INTERVAL_MS,
    enabled: !!id,
  });

  const runnersQ = useQuery({ queryKey: ["runners"], queryFn: api.listRunners });
  const profilesQ = useQuery({ queryKey: ["profiles"], queryFn: api.listProfiles });

  const terminal = isTerminalStatus(runQ.data?.status);

  const phasesQ = useQuery({
    queryKey: ["run-phases", id],
    queryFn: () => api.getRunPhases(id),
    refetchInterval: terminal ? false : POLL_INTERVAL_MS,
    enabled: !!id,
  });

  const timeseriesQ = useQuery({
    queryKey: ["run-timeseries", id],
    queryFn: () => api.getRunTimeseries(id),
    refetchInterval: terminal ? false : POLL_INTERVAL_MS,
    enabled: !!id,
  });

  const { events, connected } = useRunStream(id || null);

  // Fast-path nudge: when WS delivers a phase_complete / run_complete event,
  // invalidate the polling queries immediately so the next poll happens now
  // rather than waiting the full POLL_INTERVAL_MS. Depend only on the events
  // array length; do NOT depend on query objects (their identity changes on
  // every render and would trigger an infinite refetch loop).
  const lastProcessedIdx = useRef(0);
  useEffect(() => {
    for (let i = lastProcessedIdx.current; i < events.length; i++) {
      const ev = events[i];
      if (ev.event === "phase_complete" || ev.event === "run_complete") {
        void queryClient.invalidateQueries({ queryKey: ["run", id] });
        void queryClient.invalidateQueries({ queryKey: ["run-phases", id] });
      }
    }
    lastProcessedIdx.current = events.length;
  }, [events.length, id, queryClient]);

  const run = runQ.data;
  const phases = phasesQ.data ?? [];
  const metrics = timeseriesQ.data ?? [];
  const hostSys = (run?.host_system ?? null) as Record<string, unknown> | null;
  const hostName =
    run?.runner_id != null
      ? (runnersQ.data?.find((r) => r.id === run.runner_id)?.name ?? run.runner_id)
      : typeof hostSys?.hostname === "string"
        ? hostSys.hostname
        : null;
  const hostFacts = [hostSys?.kernel, hostSys?.cpu_model]
    .filter((v): v is string => typeof v === "string" && v.length > 0);
  const abortMut = useMutation({
    mutationFn: () => api.abortRun(id),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ["run", id] }),
  });

  const requeueMut = useMutation({
    mutationFn: (confirmSerialLast6?: string) => api.requeueRun(id, confirmSerialLast6),
    onSuccess: (created) => {
      setRequeueError(null);
      void queryClient.invalidateQueries({ queryKey: ["runs"] });
      navigate(`/runs/${created.id}`);
    },
    onError: (err: Error) => setRequeueError(err.message),
  });

  function handleRequeue() {
    if (!run) return;
    const profileMeta = profilesQ.data?.find((p) => p.name === run.profile_name);
    if (profileMeta?.destructive) {
      const code = window.prompt(t("runs.requeuePrompt"));
      if (!code) return;
      requeueMut.mutate(code.trim());
    } else {
      requeueMut.mutate(undefined);
    }
  }

  const [histogramPhaseId, setHistogramPhaseId] = useState<string>("");
  const [histogramMode, setHistogramMode] = useState<"pdf" | "cdf" | "exceedance">("exceedance");
  const [expandedPhaseId, setExpandedPhaseId] = useState<string | null>(null);

  const histogramQ = useQuery({
    queryKey: ["phase-histogram", id, histogramPhaseId],
    queryFn: () => api.getPhaseHistogram(id, histogramPhaseId),
    enabled: !!id && !!histogramPhaseId,
  });

  useEffect(() => {
    if (histogramPhaseId) return;
    const firstComplete = phases.find((p) => p.finished_at);
    if (firstComplete) setHistogramPhaseId(firstComplete.id);
  }, [phases, histogramPhaseId]);

  const latestSample = useMemo(() => {
    const readIops = [...metrics].reverse().find((m) => m.metric_name === "read_iops");
    const writeIops = [...metrics].reverse().find((m) => m.metric_name === "write_iops");
    const readBw = [...metrics].reverse().find((m) => m.metric_name === "read_bw_bytes");
    const writeBw = [...metrics].reverse().find((m) => m.metric_name === "write_bw_bytes");
    const readClat = [...metrics].reverse().find((m) => m.metric_name === "read_clat_mean_ns");
    const temp = [...metrics].reverse().find((m) => m.metric_name === "temperature_c");
    return {
      read_iops: readIops?.value,
      write_iops: writeIops?.value,
      read_bw_bytes: readBw?.value,
      write_bw_bytes: writeBw?.value,
      read_clat_mean_ns: readClat?.value,
      temperature_c: temp?.value,
    };
  }, [metrics]);

  const { bsSweepPhases, qdSweepPhases } = useMemo(() => {
    const bsGroupKey = (p: { pattern: string; iodepth: number; numjobs: number }) =>
      `${p.pattern}|${p.iodepth}|${p.numjobs}`;
    const qdGroupKey = (p: { pattern: string; block_size: number; numjobs: number }) =>
      `${p.pattern}|${p.block_size}|${p.numjobs}`;
    const bsBuckets: Record<string, typeof phases> = {};
    const qdBuckets: Record<string, typeof phases> = {};
    for (const p of phases) {
      (bsBuckets[bsGroupKey(p)] = bsBuckets[bsGroupKey(p)] || []).push(p);
      (qdBuckets[qdGroupKey(p)] = qdBuckets[qdGroupKey(p)] || []).push(p);
    }
    const bsSweep = Object.values(bsBuckets).flatMap((g) =>
      new Set(g.map((p) => p.block_size)).size >= 3 ? g : [],
    );
    const qdSweep = Object.values(qdBuckets).flatMap((g) =>
      new Set(g.map((p) => p.iodepth)).size >= 3 ? g : [],
    );
    return { bsSweepPhases: bsSweep, qdSweepPhases: qdSweep };
  }, [phases]);

  if (!run) {
    return <div className="card dim">{t("common.loading")}</div>;
  }

  const thermalThreshold = run.diagnostics?.thermal?.threshold_c ?? 75;
  const showDiagnostics =
    run.status === "failed" ||
    run.status === "aborted" ||
    Boolean(run.error_message) ||
    (run.diagnostics?.skipped_phase_count ?? 0) > 0;

  return (
    <div className="col" style={{ gap: 20 }}>
      <div className="topbar">
        <div>
          <h2 style={{ marginBottom: 4 }}>
            {run.profile_name} ·{" "}
            <span className="mono" style={{ fontSize: 14 }}>{run.id}</span>
          </h2>
          <div className="dim">
            {run.device_path_at_run} ·{" "}
            <span
              className={`badge badge-${
                run.status === "complete"
                  ? "ok"
                  : run.status === "failed"
                    ? "err"
                    : run.status === "running"
                      ? "running"
                      : "queued"
              }`}
            >
              {t(`status_labels.${run.status}` as const, run.status)}
            </span>
            {connected ? (
              <span className="badge badge-ok" style={{ marginLeft: 8 }}>WS</span>
            ) : (
              <span className="badge badge-queued" style={{ marginLeft: 8 }}>WS idle</span>
            )}
            {hostName && (
              <span className="dim" style={{ fontSize: 12, marginLeft: 8 }}>
                {t("runs.host")}: <span className="mono">{hostName}</span>
                {hostFacts.length > 0 && <span> · {hostFacts.join(" · ")}</span>}
              </span>
            )}
          </div>
        </div>
        <div className="dim" style={{ textAlign: "right" }}>
          <div>{t("runs.queuedAt")}: <span className="mono">{dayjs(run.queued_at).format("MM-DD HH:mm:ss")}</span></div>
          {run.started_at && <div>{t("runs.startedAt")}: <span className="mono">{dayjs(run.started_at).format("MM-DD HH:mm:ss")}</span></div>}
          {run.finished_at && <div>{t("runs.finishedAt")}: <span className="mono">{dayjs(run.finished_at).format("MM-DD HH:mm:ss")}</span></div>}
          {!terminal && (
            <div style={{ marginTop: 8 }}>
              <button
                className="btn-danger"
                disabled={abortMut.isPending}
                onClick={() => {
                  if (window.confirm(t("runs.abortConfirm"))) abortMut.mutate();
                }}
              >
                {abortMut.isPending ? t("common.loading") : t("runs.abortBtn")}
              </button>
            </div>
          )}
          <div style={{ marginTop: 8, display: "flex", gap: 8, justifyContent: "flex-end", flexWrap: "wrap" }}>
            <a
              href={`/api/runs/${encodeURIComponent(run.id)}/export.html?token=${encodeURIComponent(getToken() ?? "")}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              <button>{t("runs.exportHtml")}</button>
            </a>
            <a
              href={`/api/runs/${encodeURIComponent(run.id)}/export.json?token=${encodeURIComponent(getToken() ?? "")}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              <button>{t("runs.exportJson")}</button>
            </a>
            <a
              href={`/api/runs/${encodeURIComponent(run.id)}/export.csv?token=${encodeURIComponent(getToken() ?? "")}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              <button>{t("runs.exportCsv")}</button>
            </a>
            <ShareButton runId={run.id} />
          </div>
        </div>
      </div>

      {showDiagnostics && (
        <DiagnosticsCard
          status={run.status}
          errorMessage={run.error_message}
          diagnostics={run.diagnostics}
          onRequeue={
            run.status === "failed" || run.status === "aborted" ? handleRequeue : undefined
          }
          requeuing={requeueMut.isPending}
          requeueError={requeueError}
        />
      )}

      <div className="row">
        <div className="card stretch">
          <h3>{t("runs.readIops")}</h3>
          <div className="mono" style={{ fontSize: 20 }}>{humanIops(latestSample.read_iops)}</div>
        </div>
        <div className="card stretch">
          <h3>{t("runs.writeIops")}</h3>
          <div className="mono" style={{ fontSize: 20 }}>{humanIops(latestSample.write_iops)}</div>
        </div>
        <div className="card stretch">
          <h3>{t("runs.readBw")}</h3>
          <div className="mono" style={{ fontSize: 20 }}>{humanBps(latestSample.read_bw_bytes)}</div>
        </div>
        <div className="card stretch">
          <h3>{t("runs.writeBw")}</h3>
          <div className="mono" style={{ fontSize: 20 }}>{humanBps(latestSample.write_bw_bytes)}</div>
        </div>
        <div className="card stretch">
          <h3>{t("runs.meanLat")}</h3>
          <div className="mono" style={{ fontSize: 20 }}>
            {humanNs(latestSample.read_clat_mean_ns)}
          </div>
        </div>
        <div className="card stretch">
          <h3>{t("runs.temperature")}</h3>
          <div className="mono" style={{ fontSize: 20 }}>
            {latestSample.temperature_c != null
              ? `${latestSample.temperature_c.toFixed(1)} °C`
              : "—"}
          </div>
        </div>
      </div>

      <div className="card">
        <TimeseriesChart
          title={t("runs.liveIops")}
          metrics={metrics}
          phases={phases}
          yAxisName="IOPS"
          yAxisFormatter={IOPS_FORMATTER}
          tooltipFormatter={IOPS_FORMATTER}
          series={[
            { key: "read_iops", name: t("runs.readIops"), color: "#60a5fa", valueFormat: IOPS_FORMATTER },
            { key: "write_iops", name: t("runs.writeIops"), color: "#f4a340", valueFormat: IOPS_FORMATTER },
          ]}
        />
      </div>

      <div className="card">
        <TimeseriesChart
          title={t("runs.bandwidthOverTime")}
          metrics={metrics}
          phases={phases}
          yAxisName="B/s"
          yAxisFormatter={BW_FORMATTER}
          tooltipFormatter={BW_FORMATTER}
          series={[
            { key: "read_bw_bytes", name: t("runs.readBw"), color: "#60a5fa", valueFormat: BW_FORMATTER },
            { key: "write_bw_bytes", name: t("runs.writeBw"), color: "#f4a340", valueFormat: BW_FORMATTER },
          ]}
        />
      </div>

      <div className="card">
        <TimeseriesChart
          title={t("runs.latencyOverTime")}
          metrics={metrics}
          phases={phases}
          yAxisName="Latency"
          yAxisFormatter={LAT_FORMATTER}
          tooltipFormatter={LAT_FORMATTER}
          series={[
            { key: "read_clat_mean_ns", name: `${t("runs.readIops")} — ${t("runs.meanLat")}`, color: "#60a5fa", valueFormat: LAT_FORMATTER },
            { key: "write_clat_mean_ns", name: `${t("runs.writeIops")} — ${t("runs.meanLat")}`, color: "#f4a340", valueFormat: LAT_FORMATTER },
          ]}
        />
      </div>

      <div className="card">
        <TimeseriesChart
          title={t("runs.temperatureOverTime")}
          metrics={metrics}
          phases={phases}
          thresholdLines={[
            {
              y: thermalThreshold,
              label: t("runs.thermalAbortLine", { temp: thermalThreshold }),
              color: "#ef4444",
            },
          ]}
          yAxisName="°C"
          yAxisFormatter={TEMP_FORMATTER}
          tooltipFormatter={TEMP_FORMATTER}
          series={[
            { key: "temperature_c", name: t("runs.temperature"), color: "#f87171", valueFormat: TEMP_FORMATTER },
          ]}
        />
      </div>

      {bsSweepPhases.length >= 3 && (
        <div className="card">
          <SweepChart
            title={t("runs.bsSweep")}
            subtitle="IOPS vs block size, grouped by read/write pattern"
            phases={bsSweepPhases}
            xAxis="block_size"
            metric="iops"
          />
        </div>
      )}
      {qdSweepPhases.length >= 3 && (
        <div className="card">
          <SweepChart
            title={t("runs.qdSweep")}
            subtitle="IOPS vs queue depth, grouped by read/write pattern"
            phases={qdSweepPhases}
            xAxis="iodepth"
            metric="iops"
          />
        </div>
      )}

      <div className="card">
        <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
          <h3 style={{ margin: 0 }}>{t("runs.latencyDistribution")}</h3>
          <div className="row" style={{ gap: 8 }}>
            <select
              value={histogramPhaseId}
              onChange={(e) => setHistogramPhaseId(e.target.value)}
            >
              <option value="">—</option>
              {phases
                .filter((p) => p.finished_at)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.phase_name}
                  </option>
                ))}
            </select>
            <select
              value={histogramMode}
              onChange={(e) => setHistogramMode(e.target.value as "pdf" | "cdf" | "exceedance")}
            >
              <option value="pdf">{t("runs.pdf")}</option>
              <option value="cdf">{t("runs.cdf")}</option>
              <option value="exceedance">{t("runs.exceedance")}</option>
            </select>
          </div>
        </div>
        {!histogramPhaseId ? (
          <div className="dim" style={{ padding: 20, textAlign: "center" }}>
            {t("runs.histogramEmpty")}
          </div>
        ) : histogramQ.isLoading ? (
          <div className="dim">{t("common.loading")}</div>
        ) : histogramQ.data && Object.keys(histogramQ.data.directions).length > 0 ? (
          <LatencyHistogramChart
            title={`${histogramQ.data.phase_name} · ${histogramMode.toUpperCase()}`}
            directions={histogramQ.data.directions}
            mode={histogramMode}
          />
        ) : (
          <div className="dim" style={{ padding: 20, textAlign: "center" }}>
            {t("runs.histogramUnavailable")}
          </div>
        )}
      </div>

      {(run.smart_before || run.smart_after) && (
        <SmartDiffCard smartBefore={run.smart_before} smartAfter={run.smart_after} />
      )}

      {(run.host_system as { pcie_at_run?: PcieLinkData } | undefined)?.pcie_at_run && (
        <PcieLinkCard
          pcie={(run.host_system as { pcie_at_run: PcieLinkData }).pcie_at_run}
        />
      )}

      {run.profile_name.startsWith("snia_") && <SniaAnalysisCard runId={run.id} />}

      <div className="card">
        <h3>{t("runs.phases")}</h3>
        {phases.length === 0 ? (
          <div className="dim">{t("runs.noPhases")}</div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>Name</th>
                <th>{t("runs.phaseStatus")}</th>
                <th>Pattern</th>
                <th>BS</th>
                <th>QD</th>
                <th>Jobs</th>
                <th>{t("runs.readIops")}</th>
                <th>{t("runs.readBw")}</th>
                <th>{t("runs.writeIops")}</th>
                <th>{t("runs.writeBw")}</th>
                <th>{t("runs.meanLat")}</th>
                <th>{t("runs.p99Lat")}</th>
                <th>{t("runs.p9999Lat")}</th>
              </tr>
            </thead>
            <tbody>
              {phases.map((p) => {
                const pStatus = p.status ?? (p.finished_at ? "complete" : p.started_at ? "running" : "pending");
                const hasDetails = Boolean(p.error_message || p.stderr || p.fio_jobfile);
                const isExpanded = expandedPhaseId === p.id;
                const isProblem = pStatus === "failed" || pStatus === "aborted";
                return (
                  <Fragment key={p.id}>
                    <tr
                      style={
                        isProblem
                          ? { background: "rgba(127, 29, 29, 0.28)" }
                          : undefined
                      }
                    >
                      <td>{p.phase_order}</td>
                      <td className="mono">
                        {p.phase_name}
                        {hasDetails && (
                          <button
                            type="button"
                            onClick={() => setExpandedPhaseId(isExpanded ? null : p.id)}
                            style={{ marginLeft: 8, fontSize: 10, padding: "2px 6px" }}
                          >
                            {isExpanded ? t("runs.diagHideDetails") : t("runs.diagShowDetails")}
                          </button>
                        )}
                      </td>
                      <td>
                        <span className={`badge ${PHASE_BADGE_CLASS[pStatus] ?? "badge-queued"}`}>
                          {t(`runs.phaseStatuses.${pStatus}` as const, pStatus)}
                        </span>
                      </td>
                      <td>{p.pattern}</td>
                      <td>{p.block_size}</td>
                      <td>{p.iodepth}</td>
                      <td>{p.numjobs}</td>
                      <td>{humanIops(p.read_iops)}</td>
                      <td>{humanBps(p.read_bw_bytes)}</td>
                      <td>{humanIops(p.write_iops)}</td>
                      <td>{humanBps(p.write_bw_bytes)}</td>
                      <td>{humanNs(p.read_clat_mean_ns ?? p.write_clat_mean_ns)}</td>
                      <td>{humanNs(p.read_clat_p99_ns ?? p.write_clat_p99_ns)}</td>
                      <td>{humanNs(p.read_clat_p9999_ns ?? p.write_clat_p9999_ns)}</td>
                    </tr>
                    {isExpanded && hasDetails && (
                      <tr>
                        <td colSpan={14} style={{ background: "#0f172a", padding: 12 }}>
                          <div className="col" style={{ gap: 8 }}>
                            {p.error_message && (
                              <div className="mono" style={{ fontSize: 12, color: "#fca5a5" }}>
                                {p.exit_code != null ? `[${t("runs.diagExitCode", { code: p.exit_code })}] ` : ""}
                                {p.error_message}
                              </div>
                            )}
                            {p.stderr && (
                              <div>
                                <div className="dim" style={{ fontSize: 11, marginBottom: 4 }}>
                                  {t("runs.diagStderr")}
                                </div>
                                <pre
                                  className="mono"
                                  style={{
                                    margin: 0,
                                    padding: 8,
                                    fontSize: 11,
                                    maxHeight: 200,
                                    overflow: "auto",
                                    background: "#0b1220",
                                    border: "1px solid #233256",
                                    borderRadius: 6,
                                    whiteSpace: "pre-wrap",
                                  }}
                                >
                                  {p.stderr}
                                </pre>
                              </div>
                            )}
                            {p.fio_jobfile && (
                              <div>
                                <div className="dim" style={{ fontSize: 11, marginBottom: 4 }}>
                                  {t("runs.diagJobfile")}
                                </div>
                                <pre
                                  className="mono"
                                  style={{
                                    margin: 0,
                                    padding: 8,
                                    fontSize: 11,
                                    maxHeight: 180,
                                    overflow: "auto",
                                    background: "#0b1220",
                                    border: "1px solid #233256",
                                    borderRadius: 6,
                                    whiteSpace: "pre-wrap",
                                  }}
                                >
                                  {p.fio_jobfile}
                                </pre>
                              </div>
                            )}
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
