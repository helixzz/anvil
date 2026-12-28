import { useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { api, type EnvironmentCheck, type TuneReceipt } from "@/api";
import { ConfirmDialog } from "@/components/ui";

const STATUS_BADGE: Record<string, string> = {
  pass: "badge-ok",
  warn: "badge-warn",
  fail: "badge-err",
  info: "badge-queued",
};

const SEVERITY_ORDER: Record<string, number> = {
  critical: 0,
  warning: 1,
  info: 2,
};

export default function System() {
  const { t } = useTranslation();
  const [runnerId, setRunnerId] = useState<string>("local");
  const q = useQuery({
    queryKey: ["environment", runnerId],
    queryFn: () => api.getEnvironment(runnerId),
  });
  const [onlyIssues, setOnlyIssues] = useState(false);
  const runnersQ = useQuery({ queryKey: ["runners"], queryFn: api.listRunners });
  const runners = runnersQ.data ?? [];
  const meQ = useQuery({ queryKey: ["whoami"], queryFn: api.whoami });
  const isAdmin = meQ.data?.role === "admin" || meQ.data?.is_token;
  const [lastReceipt, setLastReceipt] = useState<TuneReceipt | null>(null);
  const [tuneConfirm, setTuneConfirm] = useState<"apply" | "revert" | null>(null);
  const preview = useQuery({
    queryKey: ["tune-preview", runnerId],
    queryFn: () => api.tunePreview(undefined, runnerId),
    enabled: isAdmin,
  });
  const applyMut = useMutation({
    mutationFn: () => api.tuneApply(null, runnerId),
    onSuccess: (r) => {
      setLastReceipt(r);
      void q.refetch();
      void preview.refetch();
    },
  });
  const revertMut = useMutation({
    mutationFn: () =>
      lastReceipt?.receipt_id
        ? api.tuneRevert(lastReceipt.receipt_id)
        : Promise.reject(new Error("no receipt to revert")),
    onSuccess: (r) => {
      setLastReceipt(r);
      void q.refetch();
      void preview.refetch();
    },
  });

  const applyErrorMessage = applyMut.error
    ? String((applyMut.error as Error).message ?? applyMut.error)
    : null;
  const revertErrorMessage = revertMut.error
    ? String((revertMut.error as Error).message ?? revertMut.error)
    : null;
  const lastReceiptOkCount = lastReceipt?.results.filter((r) => r.ok).length ?? 0;
  const lastReceiptFailCount = lastReceipt?.results.filter((r) => !r.ok).length ?? 0;

  const grouped = useMemo(() => {
    const groups: Record<string, EnvironmentCheck[]> = {};
    for (const c of q.data?.checks ?? []) {
      if (onlyIssues && c.status !== "warn" && c.status !== "fail") continue;
      (groups[c.category] = groups[c.category] || []).push(c);
    }
    for (const arr of Object.values(groups)) {
      arr.sort((a, b) => (SEVERITY_ORDER[a.severity] ?? 9) - (SEVERITY_ORDER[b.severity] ?? 9));
    }
    return groups;
  }, [q.data, onlyIssues]);

  return (
    <div className="col" style={{ gap: 20 }}>
      <div className="topbar">
        <div>
          <h2>{t("system.title")}</h2>
          <div className="dim" style={{ fontSize: 12 }}>{t("system.subtitle")}</div>
        </div>
        <div className="row" style={{ alignItems: "center" }}>
          <span className="dim" style={{ fontSize: 12 }}>{t("system.runner")}:</span>
          <select
            value={runnerId}
            onChange={(e) => {
              setRunnerId(e.target.value);
              setLastReceipt(null);
            }}
          >
            {runners.length === 0 && <option value="local">local</option>}
            {runners.map((r) => (
              <option key={r.id} value={r.id} disabled={!r.online}>
                {r.name}{!r.online ? ` (${t("runners.offline")})` : ""}
              </option>
            ))}
          </select>
          <label className="dim" style={{ fontSize: 12, alignSelf: "center" }}>
            <input
              type="checkbox"
              checked={onlyIssues}
              onChange={(e) => setOnlyIssues(e.target.checked)}
              style={{ marginRight: 6 }}
            />
            {t("system.onlyIssues")}
          </label>
          <button onClick={() => q.refetch()}>{t("common.refresh")}</button>
        </div>
      </div>

      {q.isLoading ? (
        <div className="dim">{t("common.loading")}</div>
      ) : q.isError ? (
        <div className="banner banner-err">
          {String((q.error as Error)?.message ?? q.error)}
        </div>
      ) : !q.data ? (
        <div className="dim">—</div>
      ) : (
        <>
          <div className="row">
            <div className="card stretch">
              <h3>{t("system.total")}</h3>
              <div className="mono" style={{ fontSize: 20, fontWeight: 600 }}>{q.data.summary.total}</div>
            </div>
            <div className="card stretch">
              <h3>{t("system.pass")}</h3>
              <div className="mono tone-ok" style={{ fontSize: 20, fontWeight: 600 }}>
                {q.data.summary.pass}
              </div>
            </div>
            <div className="card stretch">
              <h3>{t("system.warn")}</h3>
              <div className="mono tone-warn" style={{ fontSize: 20, fontWeight: 600 }}>
                {q.data.summary.warn}
              </div>
            </div>
            <div className="card stretch">
              <h3>{t("system.fail")}</h3>
              <div className="mono tone-err" style={{ fontSize: 20, fontWeight: 600 }}>
                {q.data.summary.fail}
              </div>
            </div>
            <div className="card stretch">
              <h3>{t("system.info")}</h3>
              <div className="mono muted" style={{ fontSize: 20, fontWeight: 600 }}>
                {q.data.summary.info}
              </div>
            </div>
          </div>

          {isAdmin && (
            <div
              className="card"
              style={{ borderColor: "var(--warn-border)", background: "var(--warn-soft)" }}
            >
              <div className="row" style={{ justifyContent: "space-between", alignItems: "baseline" }}>
                <h3 style={{ margin: 0, color: "var(--warn)" }}>
                  {t("tune.title")}
                </h3>
                <div className="row" style={{ gap: 8 }}>
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={() => setTuneConfirm("apply")}
                    disabled={applyMut.isPending}
                  >
                    {applyMut.isPending ? t("common.loading") : t("tune.applyBtn")}
                  </button>
                  <button
                    type="button"
                    className="btn-danger"
                    disabled={!lastReceipt || revertMut.isPending}
                    onClick={() => setTuneConfirm("revert")}
                  >
                    {revertMut.isPending ? t("common.loading") : t("tune.revertBtn")}
                  </button>
                </div>
              </div>
              <div className="dim" style={{ fontSize: 11, marginTop: 6, marginBottom: 10 }}>
                {t("tune.help")}
              </div>
              {preview.data && preview.data.preview.length > 0 && (
                <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>{t("tune.key")}</th>
                      <th>{t("tune.path")}</th>
                      <th>{t("tune.current")}</th>
                      <th>{t("tune.desired")}</th>
                      <th>{t("tune.change")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.data.preview.map((p, i) => (
                      <tr key={`${p.key}-${i}-${p.path}`}>
                        <td className="mono" style={{ fontSize: 12 }}>{p.key}</td>
                        <td className="mono dim" style={{ fontSize: 11 }}>{p.path ?? "—"}</td>
                        <td className="mono">{p.current ?? "—"}</td>
                        <td className="mono">{p.desired ?? "—"}</td>
                        <td>
                          {p.will_change ? (
                            <span className="badge badge-warn">{t("tune.willChange")}</span>
                          ) : (
                            <span className="badge badge-ok">{t("tune.alreadyOk")}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
              )}
              {(applyErrorMessage || revertErrorMessage) && (
                <div
                  className="badge badge-err"
                  style={{ marginTop: 8, padding: 8, display: "block" }}
                >
                  {applyErrorMessage || revertErrorMessage}
                </div>
              )}
              {lastReceipt && (
                <div style={{ marginTop: 12 }}>
                  <div style={{ fontSize: 12, marginBottom: 6, display: "flex", gap: 10, alignItems: "baseline", flexWrap: "wrap" }}>
                    <span>
                      {lastReceipt.reverted ? t("tune.revertedReceipt") : t("tune.appliedReceipt")}
                    </span>
                    {lastReceiptOkCount > 0 && (
                      <span className="badge badge-ok">
                        {lastReceiptOkCount} ok
                      </span>
                    )}
                    {lastReceiptFailCount > 0 && (
                      <span className="badge badge-err">
                        {lastReceiptFailCount} failed
                      </span>
                    )}
                    {lastReceipt.reverted && lastReceiptFailCount > 0 && (
                      <span className="dim" style={{ fontSize: 11 }}>
                        — all writes rolled back because every tunable failed
                      </span>
                    )}
                  </div>
                  <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>{t("tune.key")}</th>
                        <th>{t("tune.path")}</th>
                        <th>{t("tune.before")}</th>
                        <th>{t("tune.after")}</th>
                        <th>{t("tune.ok")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {lastReceipt.results.map((r, i) => (
                        <tr key={`${r.key}-${i}-${r.path}`}>
                          <td className="mono" style={{ fontSize: 12 }}>{r.key}</td>
                          <td className="mono dim" style={{ fontSize: 11 }}>{r.path}</td>
                          <td className="mono">{r.before ?? "—"}</td>
                          <td className="mono">{r.after ?? "—"}</td>
                          <td>
                            <span className={`badge ${r.ok ? "badge-ok" : "badge-err"}`}>
                              {r.ok ? "ok" : "fail"}
                            </span>
                            {r.error && (
                              <span className="dim mono" style={{ fontSize: 10, marginLeft: 6 }}>
                                {r.error}
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  </div>
                  {lastReceipt.revert_error && (
                    <div className="badge badge-err" style={{ marginTop: 8 }}>
                      {t("tune.revertError")}: {lastReceipt.revert_error}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {Object.keys(grouped).length === 0 ? (
            <div className="card dim">{t("system.noneInCategory")}</div>
          ) : (
            Object.entries(grouped).map(([cat, checks]) => (
              <div className="card" key={cat}>
                <h3 style={{ textTransform: "uppercase", letterSpacing: "0.5px" }}>{cat}</h3>
                <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>{t("system.check")}</th>
                      <th>{t("system.status")}</th>
                      <th>{t("system.value")}</th>
                      <th>{t("system.expected")}</th>
                      <th>{t("system.severity")}</th>
                      <th>{t("system.remediation")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {checks.map((c) => (
                      <tr key={`${cat}-${c.name}`}>
                        <td className="mono">{c.name}</td>
                        <td>
                          <span className={`badge ${STATUS_BADGE[c.status] ?? "badge-queued"}`}>
                            {c.status}
                          </span>
                        </td>
                        <td className="mono" style={{ fontSize: 12 }}>{c.value ?? "—"}</td>
                        <td className="dim" style={{ fontSize: 12 }}>{c.expected ?? "—"}</td>
                        <td className="dim">{c.severity}</td>
                        <td className="mono" style={{ fontSize: 11 }}>
                          {c.remediation ?? "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
              </div>
            ))
          )}
        </>
      )}

      <ConfirmDialog
        open={tuneConfirm !== null}
        title={tuneConfirm === "revert" ? t("tune.revertBtn") : t("tune.applyBtn")}
        description={tuneConfirm === "revert" ? t("tune.revertConfirm") : t("tune.applyConfirm")}
        confirmLabel={tuneConfirm === "revert" ? t("tune.revertBtn") : t("tune.applyBtn")}
        cancelLabel={t("common.cancel")}
        danger={tuneConfirm === "revert"}
        pending={applyMut.isPending || revertMut.isPending}
        onConfirm={() => {
          const action = tuneConfirm;
          setTuneConfirm(null);
          if (action === "revert") revertMut.mutate();
          else if (action === "apply") applyMut.mutate();
        }}
        onCancel={() => setTuneConfirm(null)}
      />
    </div>
  );
}
