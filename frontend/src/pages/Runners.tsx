import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import dayjs from "dayjs";

import { api, type RunnerOut } from "@/api";
import { humanBytes } from "@/lib/format";
import { ConfirmDialog, PromptDialog } from "@/components/ui";

function StatusBadge({ runner }: { runner: RunnerOut }) {
  const { t } = useTranslation();
  if (!runner.enabled) {
    return <span className="badge badge-queued">{t("runners.disabled")}</span>;
  }
  if (runner.busy) {
    return <span className="badge badge-running">{t("runners.busy")}</span>;
  }
  if (runner.online) {
    return <span className="badge badge-ok">{t("runners.online")}</span>;
  }
  return <span className="badge badge-err">{t("runners.offline")}</span>;
}

function shortFingerprint(fp: string | null): string {
  if (!fp) return "—";
  return fp.length > 16 ? `${fp.slice(0, 16)}…` : fp;
}

export default function Runners() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["runners"], queryFn: api.listRunners });
  const meQ = useQuery({ queryKey: ["whoami"], queryFn: api.whoami });
  const isAdmin = meQ.data?.role === "admin" || meQ.data?.is_token;

  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [token, setTokenValue] = useState("");
  const [fingerprint, setFingerprint] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pinned, setPinned] = useState<{ name: string; fingerprint: string } | null>(null);

  const createMut = useMutation({
    mutationFn: () =>
      api.createRunner({
        name,
        address,
        token,
        tls_fingerprint: fingerprint.trim() ? fingerprint.trim() : null,
      }),
    onSuccess: (r) => {
      setShowForm(false);
      setName("");
      setAddress("");
      setTokenValue("");
      setFingerprint("");
      setError(null);
      if (r.tls_fingerprint) {
        setPinned({ name: r.name, fingerprint: r.tls_fingerprint });
      }
      qc.invalidateQueries({ queryKey: ["runners"] });
    },
    onError: (err: Error) => setError(err.message),
  });

  const [rotateTarget, setRotateTarget] = useState<RunnerOut | null>(null);
  const [repinTarget, setRepinTarget] = useState<RunnerOut | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<RunnerOut | null>(null);

  const updateMut = useMutation({
    mutationFn: (p: { id: string; body: Parameters<typeof api.updateRunner>[1] }) =>
      api.updateRunner(p.id, p.body),
    onSuccess: (r) => {
      if (r.tls_fingerprint) {
        setPinned({ name: r.name, fingerprint: r.tls_fingerprint });
      }
      setRotateTarget(null);
      setRepinTarget(null);
      qc.invalidateQueries({ queryKey: ["runners"] });
    },
    onError: (err: Error) => setError(err.message),
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => api.deleteRunner(id),
    onSuccess: () => {
      setDeleteTarget(null);
      qc.invalidateQueries({ queryKey: ["runners"] });
    },
    onError: (err: Error) => setError(err.message),
  });

  function rotateToken(r: RunnerOut) {
    setError(null);
    setRotateTarget(r);
  }

  function repin(r: RunnerOut) {
    setError(null);
    setRepinTarget(r);
  }

  return (
    <div className="col" style={{ gap: 20 }}>
      <div className="topbar">
        <div>
          <h2>{t("runners.title")}</h2>
          <div className="dim" style={{ fontSize: 12, maxWidth: 720 }}>
            {t("runners.subtitle")}
          </div>
        </div>
        {isAdmin && (
          <button className="btn-primary" onClick={() => { setShowForm((v) => !v); setError(null); }}>
            {t("runners.addRunner")}
          </button>
        )}
      </div>

      {pinned && (
        <div className="banner banner-warn" style={{ flexDirection: "column", gap: 8 }}>
          <div className="banner-title">{t("runners.pinnedTitle")}</div>
          <div className="banner-desc">{t("runners.pinnedHelp")}</div>
          <div className="code-block" style={{ wordBreak: "break-all" }}>
            {pinned.name}: {pinned.fingerprint}
          </div>
          <div>
            <button onClick={() => setPinned(null)} className="btn-sm">
              OK
            </button>
          </div>
        </div>
      )}

      {isAdmin && showForm && (
        <div className="card">
          <h3>{t("runners.addRunner")}</h3>
          <form
            className="col"
            onSubmit={(e) => {
              e.preventDefault();
              if (!name || !address || token.length < 16) return;
              createMut.mutate();
            }}
          >
            <div className="row">
              <input
                value={name}
                placeholder={t("runners.name")}
                onChange={(e) => setName(e.target.value)}
              />
              <input
                value={address}
                placeholder={t("runners.addressPlaceholder")}
                onChange={(e) => setAddress(e.target.value)}
              />
              <input
                type="password"
                value={token}
                placeholder={t("runners.tokenPlaceholder")}
                onChange={(e) => setTokenValue(e.target.value)}
              />
              <input
                value={fingerprint}
                placeholder={t("runners.fingerprintOptional")}
                onChange={(e) => setFingerprint(e.target.value)}
              />
              <button type="submit" className="btn-primary" disabled={createMut.isPending}>
                {createMut.isPending ? t("common.loading") : t("runners.createBtn")}
              </button>
              <button type="button" onClick={() => setShowForm(false)}>
                {t("common.cancel")}
              </button>
            </div>
          </form>
        </div>
      )}

      {error && <div className="badge badge-err" style={{ padding: 8 }}>{error}</div>}

      {q.isLoading ? (
        <div className="dim">{t("common.loading")}</div>
      ) : !q.data || q.data.length === 0 ? (
        <div className="card dim">{t("runners.noRunners")}</div>
      ) : (
        <div className="card">
          <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>{t("runners.name")}</th>
                <th>{t("runners.status")}</th>
                <th>{t("runners.address")}</th>
                <th>{t("runners.host")}</th>
                <th>{t("runners.version")}</th>
                <th>{t("runners.devices")}</th>
                <th>{t("runners.lastSeen")}</th>
                <th>{t("runners.fingerprint")}</th>
                {isAdmin && <th />}
              </tr>
            </thead>
            <tbody>
              {q.data.map((r) => {
                const hi = r.host_info;
                return (
                  <tr key={r.id}>
                    <td>
                      <span className="mono">{r.name}</span>{" "}
                      {r.kind === "unix" && (
                        <span className="badge">{t("runners.localKind")}</span>
                      )}
                      {r.error && !r.online && (
                        <div className="dim" style={{ fontSize: 11, color: "var(--danger)" }}>
                          {r.error}
                        </div>
                      )}
                    </td>
                    <td>
                      <StatusBadge runner={r} />
                    </td>
                    <td className="mono" style={{ fontSize: 12 }}>{r.address}</td>
                    <td>
                      {hi ? (
                        <>
                          <div style={{ fontSize: 12 }}>{hi.hostname ?? "—"}</div>
                          <div className="dim" style={{ fontSize: 11 }}>
                            {[
                              hi.cpu_model,
                              hi.cpu_count != null ? t("runners.cores", { count: hi.cpu_count }) : null,
                              hi.mem_total_bytes != null ? humanBytes(hi.mem_total_bytes) : null,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </div>
                        </>
                      ) : (
                        <span className="dim">—</span>
                      )}
                    </td>
                    <td className="mono" style={{ fontSize: 12 }}>
                      {hi?.runner_version ?? "—"}
                    </td>
                    <td className="mono">{r.device_count}</td>
                    <td className="dim" style={{ fontSize: 11 }}>
                      {r.last_seen_at ? dayjs(r.last_seen_at).format("YYYY-MM-DD HH:mm") : "—"}
                    </td>
                    <td className="mono" style={{ fontSize: 11 }} title={r.tls_fingerprint ?? undefined}>
                      {shortFingerprint(r.tls_fingerprint)}
                    </td>
                    {isAdmin && (
                      <td style={{ whiteSpace: "nowrap" }}>
                        <button
                          onClick={() => updateMut.mutate({ id: r.id, body: { enabled: !r.enabled } })}
                          disabled={updateMut.isPending}
                          style={{ fontSize: 12 }}
                        >
                          {r.enabled ? t("runners.disable") : t("runners.enable")}
                        </button>
                        {r.kind === "tcp" && (
                          <>
                            <button
                              onClick={() => rotateToken(r)}
                              disabled={updateMut.isPending}
                              style={{ fontSize: 12, marginLeft: 4 }}
                            >
                              {t("runners.rotateToken")}
                            </button>
                            <button
                              onClick={() => repin(r)}
                              disabled={updateMut.isPending}
                              style={{ fontSize: 12, marginLeft: 4 }}
                            >
                              {t("runners.repin")}
                            </button>
                          </>
                        )}
                        {r.id !== "local" && (
                          <button
                            type="button"
                            className="btn-danger"
                            onClick={() => setDeleteTarget(r)}
                            disabled={deleteMut.isPending}
                            style={{ fontSize: 12, marginLeft: 4 }}
                          >
                            {t("runners.delete")}
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
        </div>
      )}

      <PromptDialog
        open={rotateTarget !== null}
        title={t("runners.rotateToken")}
        description={t("runners.rotateTokenPrompt", { name: rotateTarget?.name ?? "" })}
        inputType="password"
        minLength={16}
        error={rotateTarget ? error : null}
        confirmLabel={t("extra.confirmAction")}
        cancelLabel={t("common.cancel")}
        pending={updateMut.isPending}
        onSubmit={(next) => {
          if (rotateTarget) updateMut.mutate({ id: rotateTarget.id, body: { token: next } });
        }}
        onCancel={() => setRotateTarget(null)}
      />

      <ConfirmDialog
        open={repinTarget !== null}
        title={t("runners.repin")}
        description={t("runners.repinConfirm", { name: repinTarget?.name ?? "" })}
        confirmLabel={t("runners.repin")}
        cancelLabel={t("common.cancel")}
        pending={updateMut.isPending}
        onConfirm={() => {
          if (repinTarget) updateMut.mutate({ id: repinTarget.id, body: { refetch_fingerprint: true } });
        }}
        onCancel={() => setRepinTarget(null)}
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        title={t("runners.delete")}
        description={t("runners.deleteConfirm", { name: deleteTarget?.name ?? "" })}
        confirmLabel={t("runners.delete")}
        cancelLabel={t("common.cancel")}
        danger
        pending={deleteMut.isPending}
        onConfirm={() => {
          if (deleteTarget) deleteMut.mutate(deleteTarget.id);
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
