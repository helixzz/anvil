import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import dayjs from "dayjs";
import { Check, ChevronDown, ChevronRight, Copy, Download } from "lucide-react";

import { api, getToken, type RunDiagnostics } from "@/api";
import { humanBps, humanBytes, humanIops, humanNs } from "@/lib/format";
import { useRunStream } from "@/hooks/useRunStream";
import { ConfirmDialog, PromptDialog, StatusDot } from "@/components/ui";
import { RunTelemetryChart } from "@/components/RunTelemetryChart";
import { SweepChart } from "@/components/SweepChart";
import { LatencyHistogramChart } from "@/components/LatencyHistogramChart";
import { SniaAnalysisCard } from "@/components/SniaAnalysisCard";
import { PcieLinkCard, type PcieLinkData } from "@/components/PcieLinkCard";
import { ShareButton } from "@/components/ShareButton";

function fmtElapsed(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "—";
  const totalS = Math.floor(ms / 1000);
  const h = Math.floor(totalS / 3600);
  const m = Math.floor((totalS % 3600) / 60);
  const s = totalS % 60;
  if (h > 0) return `${h}h ${m}m ${s}s`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

function ExportMenu({ runId }: { runId: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);
  const token = encodeURIComponent(getToken() ?? "");
  const encodedId = encodeURIComponent(runId);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="dropdown-anchor">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-haspopup="menu">
        <Download size={14} strokeWidth={1.75} />
        <span>{t("runHeader.export")}</span>
        <ChevronDown size={13} strokeWidth={1.75} />
      </button>
      {open && (
        <div className="dropdown-menu" role="menu">
          <a
            className="dropdown-item"
            href={`/api/runs/${encodedId}/export.html?token=${token}`}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setOpen(false)}
          >
            <span>{t("runs.exportHtml")}</span>
            <span className="dropdown-item-desc">{t("runHeader.exportHtmlDesc")}</span>
          </a>
          <a
            className="dropdown-item"
            href={`/api/runs/${encodedId}/export.json?token=${token}`}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setOpen(false)}
          >
            <span>{t("runs.exportJson")}</span>
            <span className="dropdown-item-desc">{t("runHeader.exportJsonDesc")}</span>
          </a>
          <a
            className="dropdown-item"
            href={`/api/runs/${encodedId}/export.csv?token=${token}`}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setOpen(false)}
          >
            <span>{t("runs.exportCsv")}</span>
            <span className="dropdown-item-desc">{t("runHeader.exportCsvDesc")}</span>
          </a>
        </div>
      )}
    </div>
  );
}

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
      <div className="table-scroll">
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
                  color: r.delta === 0 ? "var(--fg-dim)" : r.delta > 0 ? "var(--warn)" : "var(--success)",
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
        background: isSkipsOnly ? "var(--warn-soft)" : "var(--danger-soft)",
        border: `1px solid ${isSkipsOnly ? "var(--warn-border)" : "var(--danger-border)"}`,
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
        <div className="mono tone-err" style={{ fontSize: 12 }}>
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
            background: thermal.triggered ? "var(--danger-soft)" : "var(--success-soft)",
            border: `1px solid ${thermal.triggered ? "var(--danger-border)" : "var(--success-border)"}`,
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
        <div className="tone-warn" style={{ fontSize: 12 }}>
          <strong>{t("runs.diagHint")}:</strong> {hint}
        </div>
      )}

      {fp?.stderr && (
        <div>
          <div className="dim" style={{ fontSize: 11, marginBottom: 4 }}>
            {t("runs.diagStderr")}
          </div>
          <pre
            className="code-block"
            style={{ maxHeight: 240 }}
          >
            {fp.stderr}
          </pre>
        </div>
      )}

      {fp?.fio_jobfile && (
        <div>
          <button
            type="button"
            className="btn-sm"
            onClick={() => setShowJobfile((v) => !v)}
          >
            {showJobfile ? t("runs.diagHideDetails") : t("runs.diagShowDetails")}:{" "}
            {t("runs.diagJobfile")}
          </button>
          {showJobfile && (
            <pre
              className="code-block"
              style={{ marginTop: 6, maxHeight: 220 }}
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
  const [copiedId, setCopiedId] = useState(false);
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

  const [abortConfirmOpen, setAbortConfirmOpen] = useState(false);
  const [requeuePromptOpen, setRequeuePromptOpen] = useState(false);

  const requeueMut = useMutation({
    mutationFn: (confirmSerialLast6?: string) => api.requeueRun(id, confirmSerialLast6),
    onSuccess: (created) => {
      setRequeueError(null);
      setRequeuePromptOpen(false);
      void queryClient.invalidateQueries({ queryKey: ["runs"] });
      navigate(`/runs/${created.id}`);
    },
    onError: (err: Error) => setRequeueError(err.message),
  });

  function handleRequeue() {
    if (!run) return;
    const profileMeta = profilesQ.data?.find((p) => p.name === run.profile_name);
    if (profileMeta?.destructive) {
      setRequeueError(null);
      setRequeuePromptOpen(true);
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
    const rev = [...metrics].reverse();
    const readIops = rev.find((m) => m.metric_name === "read_iops");
    const writeIops = rev.find((m) => m.metric_name === "write_iops");
    const readBw = rev.find((m) => m.metric_name === "read_bw_bytes");
    const writeBw = rev.find((m) => m.metric_name === "write_bw_bytes");
    const readClat = rev.find((m) => m.metric_name === "read_clat_mean_ns");
    const writeClat = rev.find((m) => m.metric_name === "write_clat_mean_ns");
    const temp = rev.find((m) => m.metric_name === "temperature_c");
    const lastPhase = phases.length > 0 ? phases[phases.length - 1] : null;
    const latestActivePhase = phases.find((p) => p.started_at && !p.finished_at) ?? lastPhase;
    const rLat = readClat?.value ?? 0;
    const wLat = writeClat?.value ?? 0;
    const latVal = rLat > 0 ? rLat : wLat > 0 ? wLat : null;
    const latDir: "read" | "write" | null = rLat > 0 ? "read" : wLat > 0 ? "write" : null;
    return {
      read_iops: readIops && readIops.value > 0 ? readIops.value : null,
      write_iops: writeIops && writeIops.value > 0 ? writeIops.value : null,
      read_bw_bytes: readBw && readBw.value > 0 ? readBw.value : null,
      write_bw_bytes: writeBw && writeBw.value > 0 ? writeBw.value : null,
      mean_lat_ns: latVal,
      mean_lat_dir: latDir,
      temperature_c: temp?.value ?? null,
      phase_name: latestActivePhase?.phase_name ?? null,
    };
  }, [metrics, phases]);

  const summaryKpis = useMemo(() => {
    const completed = phases.filter((p) => p.status !== "skipped");
    let peakReadIops: { val: number; phase: string } | null = null;
    let peakWriteIops: { val: number; phase: string } | null = null;
    let peakReadBw: { val: number; phase: string } | null = null;
    let peakWriteBw: { val: number; phase: string } | null = null;
    let bestLat: { val: number; phase: string; dir: "read" | "write" } | null = null;

    for (const p of completed) {
      if (p.read_iops != null && p.read_iops > 0 && (!peakReadIops || p.read_iops > peakReadIops.val)) {
        peakReadIops = { val: p.read_iops, phase: p.phase_name };
      }
      if (p.write_iops != null && p.write_iops > 0 && (!peakWriteIops || p.write_iops > peakWriteIops.val)) {
        peakWriteIops = { val: p.write_iops, phase: p.phase_name };
      }
      if (p.read_bw_bytes != null && p.read_bw_bytes > 0 && (!peakReadBw || p.read_bw_bytes > peakReadBw.val)) {
        peakReadBw = { val: p.read_bw_bytes, phase: p.phase_name };
      }
      if (p.write_bw_bytes != null && p.write_bw_bytes > 0 && (!peakWriteBw || p.write_bw_bytes > peakWriteBw.val)) {
        peakWriteBw = { val: p.write_bw_bytes, phase: p.phase_name };
      }
      if (p.read_clat_mean_ns != null && p.read_clat_mean_ns > 0 && (!bestLat || p.read_clat_mean_ns < bestLat.val)) {
        bestLat = { val: p.read_clat_mean_ns, phase: p.phase_name, dir: "read" };
      }
      if (p.write_clat_mean_ns != null && p.write_clat_mean_ns > 0 && (!bestLat || p.write_clat_mean_ns < bestLat.val)) {
        bestLat = { val: p.write_clat_mean_ns, phase: p.phase_name, dir: "write" };
      }
    }

    const temps = metrics
      .filter((m) => m.metric_name === "temperature_c" && Number.isFinite(m.value))
      .sort((a, b) => new Date(a.ts).getTime() - new Date(b.ts).getTime());
    const peakTemp = temps.length > 0 ? Math.max(...temps.map((m) => m.value)) : null;
    const startTemp = temps.length > 0 ? temps[0].value : null;
    const endTemp = temps.length > 0 ? temps[temps.length - 1].value : null;

    return { peakReadIops, peakWriteIops, peakReadBw, peakWriteBw, bestLat, peakTemp, startTemp, endTemp };
  }, [phases, metrics]);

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

  const queueWaitMs =
    run.started_at && run.queued_at
      ? new Date(run.started_at).getTime() - new Date(run.queued_at).getTime()
      : null;
  const runDurationMs = run.started_at
    ? (run.finished_at ? new Date(run.finished_at).getTime() : Date.now()) -
      new Date(run.started_at).getTime()
    : null;

  async function copyRunId() {
    if (!run) return;
    try {
      await navigator.clipboard.writeText(run.id);
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 1500);
    } catch {
      // ignore clipboard restrictions
    }
  }

  return (
    <div className="col" style={{ gap: 18 }}>
      <div className="col" style={{ gap: 12 }}>
        <div className="page-breadcrumb">
          <Link to="/" style={{ color: "var(--fg-dim)" }}>{t("app.name")}</Link>
          <span>/</span>
          <Link to="/runs" style={{ color: "var(--fg-dim)" }}>{t("nav.runs")}</Link>
          <span>/</span>
          <span className="muted mono">{run.id.length > 14 ? `${run.id.slice(0, 14)}…` : run.id}</span>
        </div>

        <div className="run-header-top">
          <div style={{ minWidth: 0 }}>
            <div className="run-title-row">
              <h2>{run.profile_name}</h2>
              <span
                className={`badge badge-${
                  run.status === "complete"
                    ? "ok"
                    : run.status === "failed" || run.status === "aborted"
                      ? "err"
                      : run.status === "running" || run.status === "preflight"
                        ? "running"
                        : "queued"
                }`}
              >
                {t(`status_labels.${run.status}` as const, run.status)}
              </span>
              {!terminal && connected && (
                <span className="badge badge-ok" style={{ gap: 5 }}>
                  <StatusDot tone="ok" pulse />
                  <span>WS</span>
                </span>
              )}
            </div>
            <div className="run-meta-line">
              <button
                type="button"
                className="run-id-chip"
                onClick={() => void copyRunId()}
                title={t("runHeader.copyId")}
              >
                <span>{copiedId ? t("runHeader.copied") : run.id}</span>
                {copiedId ? <Check size={11} strokeWidth={2} className="tone-ok" /> : <Copy size={11} strokeWidth={1.75} />}
              </button>
              {run.device_path_at_run && <span className="mono">{run.device_path_at_run}</span>}
              {hostName && (
                <span>
                  · {t("runs.host")}: <span className="mono">{hostName}</span>
                  {hostFacts.length > 0 && <span> · {hostFacts.join(" · ")}</span>}
                </span>
              )}
            </div>
          </div>

          <div className="run-header-actions">
            {!terminal && (
              <button
                type="button"
                className="btn-danger"
                disabled={abortMut.isPending}
                onClick={() => setAbortConfirmOpen(true)}
              >
                {abortMut.isPending ? t("common.loading") : t("runs.abortBtn")}
              </button>
            )}
            <ExportMenu runId={run.id} />
            <ShareButton runId={run.id} />
          </div>
        </div>

        <dl className="run-timeline">
          <div className="run-timeline-item">
            <dt>{t("runs.queuedAt")}</dt>
            <dd>{dayjs(run.queued_at).format("MM-DD HH:mm:ss")}</dd>
          </div>
          <div className="run-timeline-item">
            <dt>{t("runs.startedAt")}</dt>
            <dd>{run.started_at ? dayjs(run.started_at).format("MM-DD HH:mm:ss") : "—"}</dd>
          </div>
          <div className="run-timeline-item">
            <dt>{t("runs.finishedAt")}</dt>
            <dd>{run.finished_at ? dayjs(run.finished_at).format("MM-DD HH:mm:ss") : "—"}</dd>
          </div>
          <div className="run-timeline-item">
            <dt>{terminal ? t("runHeader.duration") : t("runHeader.elapsed")}</dt>
            <dd>
              <span>{runDurationMs != null ? fmtElapsed(runDurationMs) : "—"}</span>
              {queueWaitMs != null && queueWaitMs >= 60_000 && (
                <span className="dim" style={{ fontSize: 11, marginLeft: 8, fontFamily: "var(--font-sans)" }}>
                  ({t("runHeader.queueWait", { duration: fmtElapsed(queueWaitMs) })})
                </span>
              )}
            </dd>
          </div>
        </dl>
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

      {/* State-aware KPI row — never shows misleading trailing-second zeros on finished runs */}
      <div className="col" style={{ gap: 8 }}>
        <div className="row" style={{ alignItems: "center", gap: 8, fontSize: 12 }}>
          {!terminal ? (
            <>
              <StatusDot tone="info" pulse />
              <span className="muted">
                {latestSample.phase_name
                  ? t("runHeader.livePhaseBanner", { phase: latestSample.phase_name })
                  : t("runHeader.liveBannerGeneric")}
              </span>
            </>
          ) : (
            <span className="dim">{t("runHeader.summaryHint")}</span>
          )}
        </div>

        <div className="kpi-6">
          {terminal ? (
            <>
              <div className="card stat-tile">
                <span className="stat-tile-label">{t("runHeader.peakReadIops")}</span>
                <div className="stat-tile-value mono">{summaryKpis.peakReadIops ? humanIops(summaryKpis.peakReadIops.val) : "—"}</div>
                <span className="kpi-source" title={summaryKpis.peakReadIops?.phase}>
                  {summaryKpis.peakReadIops ? summaryKpis.peakReadIops.phase : t("runHeader.noReadPhase")}
                </span>
              </div>
              <div className="card stat-tile">
                <span className="stat-tile-label">{t("runHeader.peakWriteIops")}</span>
                <div className="stat-tile-value mono">{summaryKpis.peakWriteIops ? humanIops(summaryKpis.peakWriteIops.val) : "—"}</div>
                <span className="kpi-source" title={summaryKpis.peakWriteIops?.phase}>
                  {summaryKpis.peakWriteIops ? summaryKpis.peakWriteIops.phase : t("runHeader.noWritePhase")}
                </span>
              </div>
              <div className="card stat-tile">
                <span className="stat-tile-label">{t("runHeader.peakReadBw")}</span>
                <div className="stat-tile-value mono">{summaryKpis.peakReadBw ? humanBps(summaryKpis.peakReadBw.val) : "—"}</div>
                <span className="kpi-source" title={summaryKpis.peakReadBw?.phase}>
                  {summaryKpis.peakReadBw ? summaryKpis.peakReadBw.phase : t("runHeader.noReadPhase")}
                </span>
              </div>
              <div className="card stat-tile">
                <span className="stat-tile-label">{t("runHeader.peakWriteBw")}</span>
                <div className="stat-tile-value mono">{summaryKpis.peakWriteBw ? humanBps(summaryKpis.peakWriteBw.val) : "—"}</div>
                <span className="kpi-source" title={summaryKpis.peakWriteBw?.phase}>
                  {summaryKpis.peakWriteBw ? summaryKpis.peakWriteBw.phase : t("runHeader.noWritePhase")}
                </span>
              </div>
              <div className="card stat-tile">
                <span className="stat-tile-label">{t("runHeader.bestMeanLat")}</span>
                <div className="stat-tile-value mono">{summaryKpis.bestLat ? humanNs(summaryKpis.bestLat.val) : "—"}</div>
                <span className="kpi-source" title={summaryKpis.bestLat?.phase}>
                  {summaryKpis.bestLat
                    ? `${summaryKpis.bestLat.dir === "read" ? t("runHeader.readTag") : t("runHeader.writeTag")} · ${summaryKpis.bestLat.phase}`
                    : t("runHeader.noSamples")}
                </span>
              </div>
              <div className="card stat-tile">
                <span className="stat-tile-label">{t("runHeader.peakTemp")}</span>
                <div className="stat-tile-value mono">
                  {summaryKpis.peakTemp != null ? `${summaryKpis.peakTemp.toFixed(1)} °C` : "—"}
                </div>
                <span className="kpi-source">
                  {summaryKpis.startTemp != null && summaryKpis.endTemp != null
                    ? t("runHeader.tempRange", {
                        start: `${summaryKpis.startTemp.toFixed(1)}°`,
                        end: `${summaryKpis.endTemp.toFixed(1)}°`,
                      })
                    : t("runHeader.tempPeakOnly")}
                </span>
              </div>
            </>
          ) : (
            <>
              <div className="card stat-tile">
                <span className="stat-tile-label">{t("runs.readIops")}</span>
                <div className="stat-tile-value mono">{latestSample.read_iops != null ? humanIops(latestSample.read_iops) : "—"}</div>
              </div>
              <div className="card stat-tile">
                <span className="stat-tile-label">{t("runs.writeIops")}</span>
                <div className="stat-tile-value mono">{latestSample.write_iops != null ? humanIops(latestSample.write_iops) : "—"}</div>
              </div>
              <div className="card stat-tile">
                <span className="stat-tile-label">{t("runs.readBw")}</span>
                <div className="stat-tile-value mono">{latestSample.read_bw_bytes != null ? humanBps(latestSample.read_bw_bytes) : "—"}</div>
              </div>
              <div className="card stat-tile">
                <span className="stat-tile-label">{t("runs.writeBw")}</span>
                <div className="stat-tile-value mono">{latestSample.write_bw_bytes != null ? humanBps(latestSample.write_bw_bytes) : "—"}</div>
              </div>
              <div className="card stat-tile">
                <span className="stat-tile-label">{t("runs.meanLat")}</span>
                <div className="stat-tile-value mono">{latestSample.mean_lat_ns != null ? humanNs(latestSample.mean_lat_ns) : "—"}</div>
                {latestSample.mean_lat_dir && (
                  <span className="kpi-source">
                    {latestSample.mean_lat_dir === "read" ? t("runHeader.readTag") : t("runHeader.writeTag")}
                  </span>
                )}
              </div>
              <div className="card stat-tile">
                <span className="stat-tile-label">{t("runs.temperature")}</span>
                <div className="stat-tile-value mono">
                  {latestSample.temperature_c != null ? `${latestSample.temperature_c.toFixed(1)} °C` : "—"}
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Synchronized stacked multi-grid + composite overlay chart */}
      <RunTelemetryChart
        metrics={metrics}
        phases={phases}
        thermalThreshold={thermalThreshold}
      />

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
            title={histogramQ.data.phase_name || undefined}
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

      <div className="card card-table">
        <div className="card-table-head">
          <h3 style={{ margin: 0 }}>{t("runs.phases")}</h3>
          <span className="mono dim" style={{ fontSize: 11.5 }}>{phases.length}</span>
        </div>
        {phases.length === 0 ? (
          <div className="dim" style={{ padding: "0 16px 16px" }}>{t("runs.noPhases")}</div>
        ) : (
          <div className="table-scroll" style={{ maxHeight: 620 }}>
          <table className="phase-table">
            <thead>
              <tr>
                <th style={{ width: 32 }} />
                <th>#</th>
                <th>{t("runs.phaseName")}</th>
                <th>{t("runs.phaseStatus")}</th>
                <th>{t("runs.phasePattern")}</th>
                <th className="num">BS</th>
                <th className="num">QD</th>
                <th className="num">{t("runs.phaseJobs")}</th>
                <th className="num">{t("runs.readIops")}</th>
                <th className="num">{t("runs.readBw")}</th>
                <th className="num">{t("runs.writeIops")}</th>
                <th className="num">{t("runs.writeBw")}</th>
                <th className="num">{t("runs.meanLat")}</th>
                <th className="num">{t("runs.p99Lat")}</th>
                <th className="num">{t("runs.p9999Lat")}</th>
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
                          ? { background: "var(--danger-soft)" }
                          : undefined
                      }
                    >
                      <td style={{ paddingRight: 4 }}>
                        {hasDetails && (
                          <button
                            type="button"
                            className="phase-row-toggle"
                            onClick={() => setExpandedPhaseId(isExpanded ? null : p.id)}
                            aria-expanded={isExpanded}
                            aria-label={isExpanded ? t("runs.diagHideDetails") : t("runs.diagShowDetails")}
                            title={isExpanded ? t("runs.diagHideDetails") : t("runs.diagShowDetails")}
                          >
                            {isExpanded ? <ChevronDown size={14} strokeWidth={1.75} /> : <ChevronRight size={14} strokeWidth={1.75} />}
                          </button>
                        )}
                      </td>
                      <td className="mono dim">{p.phase_order}</td>
                      <td className="mono" style={{ fontWeight: 500 }}>{p.phase_name}</td>
                      <td>
                        <span className={`badge ${PHASE_BADGE_CLASS[pStatus] ?? "badge-queued"}`}>
                          {t(`runs.phaseStatuses.${pStatus}` as const, pStatus)}
                        </span>
                      </td>
                      <td className="muted">{p.pattern}</td>
                      <td className="num">{humanBytes(p.block_size)}</td>
                      <td className="num">{p.iodepth}</td>
                      <td className="num">{p.numjobs}</td>
                      <td className="num">{humanIops(p.read_iops)}</td>
                      <td className="num">{humanBps(p.read_bw_bytes)}</td>
                      <td className="num">{humanIops(p.write_iops)}</td>
                      <td className="num">{humanBps(p.write_bw_bytes)}</td>
                      <td className="num">{humanNs(p.read_clat_mean_ns ?? p.write_clat_mean_ns)}</td>
                      <td className="num">{humanNs(p.read_clat_p99_ns ?? p.write_clat_p99_ns)}</td>
                      <td className="num">{humanNs(p.read_clat_p9999_ns ?? p.write_clat_p9999_ns)}</td>
                    </tr>
                    {isExpanded && hasDetails && (
                      <tr>
                        <td colSpan={15} style={{ background: "var(--bg-inset)", padding: 12, whiteSpace: "normal" }}>
                          <div className="col" style={{ gap: 8 }}>
                            {p.error_message && (
                              <div className="mono tone-err" style={{ fontSize: 12 }}>
                                {p.exit_code != null ? `[${t("runs.diagExitCode", { code: p.exit_code })}] ` : ""}
                                {p.error_message}
                              </div>
                            )}
                            {p.stderr && (
                              <div>
                                <div className="dim" style={{ fontSize: 11, marginBottom: 4 }}>
                                  {t("runs.diagStderr")}
                                </div>
                                <pre className="code-block" style={{ maxHeight: 200 }}>
                                  {p.stderr}
                                </pre>
                              </div>
                            )}
                            {p.fio_jobfile && (
                              <div>
                                <div className="dim" style={{ fontSize: 11, marginBottom: 4 }}>
                                  {t("runs.diagJobfile")}
                                </div>
                                <pre className="code-block" style={{ maxHeight: 180 }}>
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
          </div>
        )}
      </div>

      <ConfirmDialog
        open={abortConfirmOpen}
        title={t("runs.abortBtn")}
        description={t("runs.abortConfirm")}
        confirmLabel={t("runs.abortBtn")}
        cancelLabel={t("common.cancel")}
        danger
        pending={abortMut.isPending}
        onConfirm={() => {
          abortMut.mutate();
          setAbortConfirmOpen(false);
        }}
        onCancel={() => setAbortConfirmOpen(false)}
      />

      <PromptDialog
        open={requeuePromptOpen}
        title={t("runs.requeueBtn")}
        description={t("runs.requeuePrompt")}
        placeholder={t("extra.serialPlaceholder")}
        maxLength={6}
        minLength={6}
        error={requeueError}
        confirmLabel={t("runs.requeueBtn")}
        cancelLabel={t("common.cancel")}
        pending={requeueMut.isPending}
        onSubmit={(code) => requeueMut.mutate(code)}
        onCancel={() => setRequeuePromptOpen(false)}
      />
    </div>
  );
}
