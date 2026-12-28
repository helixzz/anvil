import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import dayjs from "dayjs";

import { api } from "@/api";
import { ConfirmDialog, EmptyState, PageHeader } from "@/components/ui";

interface ScheduleRow {
  id: string;
  name: string;
  device_id: string;
  profile_name: string;
  enabled: boolean;
  interval_hours: number;
  last_run_at: string | null;
  next_run_at: string | null;
}

export default function Schedules() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const q = useQuery<ScheduleRow[]>({ queryKey: ["schedules"], queryFn: api.listSchedules });
  const devicesQ = useQuery({ queryKey: ["devices"], queryFn: api.listDevices });

  const [showForm, setShowForm] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [deviceId, setDeviceId] = useState("");
  const [profile, setProfile] = useState("snia_quick_pts");
  const [intervalH, setIntervalH] = useState(168);
  const [enabled, setEnabled] = useState(true);
  const [pendingDelete, setPendingDelete] = useState<ScheduleRow | null>(null);

  const intervals = [
    { v: 1, label: t("schedules.interval1h") },
    { v: 6, label: t("schedules.interval6h") },
    { v: 24, label: t("schedules.interval24h") },
    { v: 168, label: t("schedules.interval168h") },
    { v: 720, label: t("schedules.interval720h") },
  ];

  const saveMut = useMutation({
    mutationFn: async () => {
      const body = { name, device_id: deviceId, profile_name: profile, interval_hours: intervalH, enabled };
      if (editId) return api.updateSchedule(editId, body);
      return api.createSchedule(body);
    },
    onSuccess: () => {
      setShowForm(false);
      setEditId(null);
      qc.invalidateQueries({ queryKey: ["schedules"] });
    },
  });

  const delMut = useMutation({
    mutationFn: (id: string) => api.deleteSchedule(id),
    onSuccess: () => {
      setPendingDelete(null);
      qc.invalidateQueries({ queryKey: ["schedules"] });
    },
  });

  function openNew() {
    setEditId(null); setName(""); setDeviceId(""); setProfile("snia_quick_pts");
    setIntervalH(168); setEnabled(true); setShowForm(true);
  }

  function openEdit(r: ScheduleRow) {
    setEditId(r.id); setName(r.name); setDeviceId(r.device_id); setProfile(r.profile_name);
    setIntervalH(r.interval_hours); setEnabled(r.enabled); setShowForm(true);
  }

  return (
    <div className="col" style={{ gap: 18 }}>
      <PageHeader
        breadcrumb={<><span>Anvil</span><span>/</span><span>{t("nav.groupAccess")}</span><span>/</span><span className="muted">{t("schedules.title")}</span></>}
        title={t("schedules.title")}
        subtitle={t("schedules.subtitle")}
        actions={
          <button type="button" className="btn-primary" onClick={openNew}>
            {t("schedules.newBtn")}
          </button>
        }
      />

      {showForm && (
        <div className="card">
          <h3>{editId ? t("schedules.editTitle") : t("schedules.newTitle")}</h3>
          <div className="col" style={{ gap: 10 }}>
            <input placeholder={t("schedules.namePlaceholder")} value={name} onChange={(e) => setName(e.target.value)} />
            <select value={deviceId} onChange={(e) => setDeviceId(e.target.value)}>
              <option value="">{t("schedules.pickDevice")}</option>
              {(devicesQ.data ?? []).map((d) => (
                <option key={d.id} value={d.id}>{d.brand} {d.model} ({d.serial})</option>
              ))}
            </select>
            <div className="row" style={{ gap: 8 }}>
              <select value={profile} onChange={(e) => setProfile(e.target.value)}>
                <option value="snia_quick_pts">{t("schedules.profileQuickPts")}</option>
                <option value="sweep_quick">{t("schedules.profileSweepQuick")}</option>
                <option value="sweep_full">{t("schedules.profileSweepFull")}</option>
                <option value="endurance_soak">{t("schedules.profileEndurance")}</option>
              </select>
              <select value={intervalH} onChange={(e) => setIntervalH(Number(e.target.value))}>
                {intervals.map((iv) => <option key={iv.v} value={iv.v}>{iv.label}</option>)}
              </select>
            </div>
            <label style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
              <span>{t("schedules.enabled")}</span>
            </label>
            <div className="row" style={{ gap: 8 }}>
              <button type="button" className="btn-primary" onClick={() => saveMut.mutate()} disabled={saveMut.isPending}>
                {saveMut.isPending ? t("schedules.saving") : t("schedules.save")}
              </button>
              <button type="button" onClick={() => setShowForm(false)}>{t("common.cancel")}</button>
            </div>
          </div>
        </div>
      )}

      {q.isLoading ? (
        <div className="card dim">{t("common.loading")}</div>
      ) : !q.data || q.data.length === 0 ? (
        <div className="card">
          <EmptyState title={t("schedules.empty")} />
        </div>
      ) : (
        <div className="card">
          <div className="table-scroll table-bleed">
            <table>
              <thead>
                <tr>
                  <th>{t("schedules.colName")}</th>
                  <th>{t("schedules.colDevice")}</th>
                  <th>{t("schedules.colProfile")}</th>
                  <th>{t("schedules.colInterval")}</th>
                  <th>{t("schedules.colNextRun")}</th>
                  <th>{t("schedules.colLastRun")}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {q.data.map((r) => (
                  <tr key={r.id}>
                    <td>
                      {r.name}{" "}
                      {!r.enabled && <span className="badge badge-queued">{t("schedules.paused")}</span>}
                    </td>
                    <td className="mono" style={{ fontSize: 12 }}>{r.device_id.slice(-8)}</td>
                    <td className="mono" style={{ fontSize: 12 }}>{r.profile_name}</td>
                    <td className="mono nowrap">
                      {r.interval_hours >= 24 && r.interval_hours % 24 === 0
                        ? t("polish.everyDays", { days: r.interval_hours / 24 })
                        : t("polish.everyHours", { hours: r.interval_hours })}
                    </td>
                    <td className="dim mono" style={{ fontSize: 11.5, whiteSpace: "nowrap" }}>
                      {r.next_run_at ? dayjs(r.next_run_at).format("YYYY-MM-DD HH:mm:ss") : "—"}
                    </td>
                    <td className="dim mono" style={{ fontSize: 11.5, whiteSpace: "nowrap" }}>
                      {r.last_run_at ? dayjs(r.last_run_at).format("YYYY-MM-DD HH:mm:ss") : "—"}
                    </td>
                    <td style={{ whiteSpace: "nowrap" }}>
                      <button type="button" className="btn-sm" onClick={() => openEdit(r)}>
                        {t("schedules.edit")}
                      </button>
                      <button
                        type="button"
                        className="btn-danger btn-sm"
                        style={{ marginLeft: 4 }}
                        onClick={() => setPendingDelete(r)}
                      >
                        {t("schedules.delete")}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={pendingDelete !== null}
        title={t("schedules.deleteConfirmTitle")}
        description={t("schedules.deleteConfirmDesc", { name: pendingDelete?.name ?? "" })}
        confirmLabel={t("schedules.delete")}
        cancelLabel={t("common.cancel")}
        danger
        pending={delMut.isPending}
        onConfirm={() => { if (pendingDelete) delMut.mutate(pendingDelete.id); }}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  );
}
