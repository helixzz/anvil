import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import dayjs from "dayjs";
import { ArrowLeft, ArrowRight, Plus, Trash2 } from "lucide-react";

import { api } from "@/api";
import { Banner, ConfirmDialog, EmptyState, PageHeader } from "@/components/ui";

const PAGE = 25;

const badgeFor: Record<string, string> = {
  complete: "badge-ok",
  failed: "badge-err",
  aborted: "badge-err",
  running: "badge-running",
  preflight: "badge-running",
  queued: "badge-queued",
};

const STATUSES = ["queued", "preflight", "running", "complete", "failed", "aborted"];

export default function Runs() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [offset, setOffset] = useState(0);
  const [statusFilter, setStatusFilter] = useState("");
  const [profileFilter, setProfileFilter] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [pendingDeleteIds, setPendingDeleteIds] = useState<string[] | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const q = useQuery({
    queryKey: ["runs", offset, statusFilter, profileFilter],
    queryFn: () =>
      api.listRuns({
        offset,
        limit: PAGE,
        status: statusFilter || undefined,
        profile_name: profileFilter || undefined,
      }),
    refetchInterval: 2000,
  });

  const items = q.data?.items ?? [];
  const total = q.data?.total ?? 0;

  const pageIds = useMemo(() => items.map((r) => r.id), [items]);
  const selectedOnPage = useMemo(
    () => pageIds.filter((id) => selected.has(id)),
    [pageIds, selected],
  );
  const allOnPageSelected = pageIds.length > 0 && selectedOnPage.length === pageIds.length;

  const delMut = useMutation({
    mutationFn: (ids: string[]) => api.batchDeleteRuns(ids),
    onSuccess: (_res, deletedIds) => {
      setSelected((prev) => {
        const next = new Set(prev);
        for (const id of deletedIds) next.delete(id);
        return next;
      });
      setPendingDeleteIds(null);
      setDeleteError(null);
      // If we deleted every row on a non-first page, step back one page.
      if (offset > 0 && deletedIds.length >= items.length) {
        setOffset(Math.max(0, offset - PAGE));
      }
      qc.invalidateQueries({ queryKey: ["runs"] });
    },
    onError: (err) => {
      setDeleteError((err as Error)?.message ?? String(err));
    },
  });

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function selectAll() {
    setSelected((prev) => {
      const next = new Set(prev);
      if (allOnPageSelected) {
        for (const id of pageIds) next.delete(id);
      } else {
        for (const id of pageIds) next.add(id);
      }
      return next;
    });
  }

  function openDeleteConfirm() {
    if (selectedOnPage.length === 0) return;
    setDeleteError(null);
    setPendingDeleteIds([...selectedOnPage]);
  }

  function prevPage() { setOffset(Math.max(0, offset - PAGE)); setSelected(new Set()); }
  function nextPage() { setOffset(offset + PAGE); setSelected(new Set()); }

  return (
    <div className="col" style={{ gap: 18 }}>
      <PageHeader
        breadcrumb={<><span>Anvil</span><span>/</span><span>{t("nav.groupBenchmark")}</span><span>/</span><span className="muted">{t("runs.title")}</span></>}
        title={t("runs.title")}
        actions={
          <Link to="/runs/new" className="btn btn-primary">
            <Plus size={15} strokeWidth={2} />
            <span>{t("nav.newRun")}</span>
          </Link>
        }
      />

      <div className="card" style={{ padding: "12px 16px" }}>
        <div className="row" style={{ gap: 12, flexWrap: "wrap", alignItems: "end" }}>
          <label className="col" style={{ gap: 4 }}>
            <span className="dim" style={{ fontSize: 11, fontWeight: 600 }}>{t("runs.status")}</span>
            <select
              value={statusFilter}
              onChange={(e) => { setStatusFilter(e.target.value); setOffset(0); setSelected(new Set()); }}
            >
              <option value="">*</option>
              {STATUSES.map((s) => (
                <option key={s} value={s}>{t(`status_labels.${s}` as const, s)}</option>
              ))}
            </select>
          </label>
          <label className="col" style={{ gap: 4 }}>
            <span className="dim" style={{ fontSize: 11, fontWeight: 600 }}>{t("runs.profile")}</span>
            <input
              type="text"
              value={profileFilter}
              onChange={(e) => { setProfileFilter(e.target.value); setOffset(0); setSelected(new Set()); }}
              placeholder={t("runs.profilePlaceholder")}
              style={{ width: 190 }}
            />
          </label>
          {selectedOnPage.length > 0 && (
            <button
              type="button"
              className="btn-danger"
              onClick={openDeleteConfirm}
              disabled={delMut.isPending}
              style={{ marginLeft: "auto" }}
            >
              <Trash2 size={14} strokeWidth={1.75} />
              <span>{delMut.isPending ? "…" : t("runs.deleteCount", { count: selectedOnPage.length })}</span>
            </button>
          )}
        </div>
      </div>

      {q.isLoading ? (
        <div className="card dim">{t("common.loading")}</div>
      ) : q.isError ? (
        <Banner
          tone="err"
          title={t("common.error")}
          action={
            <button type="button" className="btn-sm" onClick={() => void q.refetch()}>
              {t("common.retry")}
            </button>
          }
        >
          {String((q.error as Error)?.message ?? q.error)}
        </Banner>
      ) : items.length === 0 ? (
        <div className="card">
          <EmptyState
            title={t("runs.noRuns")}
            action={
              offset > 0 ? (
                <button type="button" onClick={prevPage}>
                  <ArrowLeft size={14} strokeWidth={1.75} />
                  <span>{t("common.prev")}</span>
                </button>
              ) : (
                <Link to="/runs/new" className="btn btn-primary">
                  <Plus size={14} strokeWidth={2} />
                  <span>{t("nav.newRun")}</span>
                </Link>
              )
            }
          />
        </div>
      ) : (
        <div className="card" style={{ paddingBottom: 12 }}>
          <div className="table-scroll table-bleed">
            <table>
              <thead>
                <tr>
                  <th style={{ width: 34 }}>
                    <input
                      type="checkbox"
                      checked={allOnPageSelected}
                      onChange={selectAll}
                      aria-label={t("common.selectAll")}
                    />
                  </th>
                  <th>{t("runs.device")}</th>
                  <th>{t("runs.profile")}</th>
                  <th>{t("runs.status")}</th>
                  <th>{t("runs.queuedAt")}</th>
                  <th>{t("runs.startedAt")}</th>
                  <th>{t("runs.finishedAt")}</th>
                  <th style={{ width: 120 }} />
                </tr>
              </thead>
              <tbody>
                {items.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <input
                        type="checkbox"
                        checked={selected.has(r.id)}
                        onChange={() => toggle(r.id)}
                        aria-label={r.id}
                      />
                    </td>
                    <td>
                      <div className="mono" style={{ fontWeight: 500 }}>{r.device_model}</div>
                      <div className="dim mono" style={{ fontSize: 11 }}>{r.device_serial}</div>
                    </td>
                    <td className="mono" style={{ fontSize: 12 }}>{r.profile_name}</td>
                    <td>
                      <span className={`badge ${badgeFor[r.status] ?? "badge-queued"}`}>
                        {t(`status_labels.${r.status}` as const, r.status)}
                      </span>
                      {r.status === "complete" && (r.skipped_phase_count ?? 0) > 0 && (
                        <div className="mono tone-warn" style={{ fontSize: 10.5, marginTop: 3 }}>
                          {t("runs.skippedPhasesBadge", { count: r.skipped_phase_count })}
                        </div>
                      )}
                      {(r.status === "failed" || r.status === "aborted") &&
                        (r.failed_phase_name || r.error_message) && (
                          <div
                            className="mono tone-err"
                            title={[r.failed_phase_name, r.error_message].filter(Boolean).join(": ")}
                            style={{
                              fontSize: 11,
                              marginTop: 3,
                              maxWidth: 260,
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {r.failed_phase_name
                              ? `${r.failed_phase_name}${r.error_message && r.error_message !== "phase failed" ? ` · ${r.error_message}` : ""}`
                              : r.error_message}
                          </div>
                        )}
                    </td>
                    <td className="dim mono" style={{ fontSize: 12, whiteSpace: "nowrap" }}>
                      {dayjs(r.queued_at).format("MM-DD HH:mm:ss")}
                    </td>
                    <td className="dim mono" style={{ fontSize: 12, whiteSpace: "nowrap" }}>
                      {r.started_at ? dayjs(r.started_at).format("MM-DD HH:mm:ss") : "—"}
                    </td>
                    <td className="dim mono" style={{ fontSize: 12, whiteSpace: "nowrap" }}>
                      {r.finished_at ? dayjs(r.finished_at).format("MM-DD HH:mm:ss") : "—"}
                    </td>
                    <td style={{ textAlign: "right" }}>
                      <Link to={`/runs/${r.id}`} style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12 }}>
                        {t("runs.viewReport")} <ArrowRight size={13} strokeWidth={1.75} />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="row" style={{ justifyContent: "space-between", alignItems: "center", marginTop: 12, fontSize: 12 }}>
            <button type="button" className="btn-sm" onClick={prevPage} disabled={offset === 0}>
              <ArrowLeft size={13} strokeWidth={1.75} />
              <span>{t("common.prev")}</span>
            </button>
            <span className="dim mono">
              {offset + 1}–{Math.min(offset + PAGE, total)} / {total}
            </span>
            <button type="button" className="btn-sm" onClick={nextPage} disabled={offset + PAGE >= total}>
              <span>{t("common.next")}</span>
              <ArrowRight size={13} strokeWidth={1.75} />
            </button>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={pendingDeleteIds !== null}
        title={t("runs.deleteConfirmTitle", { count: pendingDeleteIds?.length ?? 0 })}
        description={t("runs.deleteConfirmDesc")}
        error={deleteError}
        confirmLabel={t("common.delete")}
        cancelLabel={t("common.cancel")}
        danger
        pending={delMut.isPending}
        onConfirm={() => {
          if (pendingDeleteIds && pendingDeleteIds.length > 0) {
            setDeleteError(null);
            delMut.mutate(pendingDeleteIds);
          }
        }}
        onCancel={() => {
          setPendingDeleteIds(null);
          setDeleteError(null);
        }}
      />
    </div>
  );
}
