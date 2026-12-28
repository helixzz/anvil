import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import dayjs from "dayjs";
import { RefreshCw } from "lucide-react";
import { api } from "@/api";
import { humanBytes } from "@/lib/format";
import { Banner, EmptyState, PageHeader } from "@/components/ui";

function mountPoints(meta: Record<string, unknown> | undefined | null): string[] {
  const raw = meta?.mount_points;
  if (!Array.isArray(raw)) return [];
  return raw.filter((v): v is string => typeof v === "string" && v.length > 0);
}

export default function Devices() {
  const { t } = useTranslation();
  const client = useQueryClient();
  const q = useQuery({ queryKey: ["devices"], queryFn: api.listDevices });
  const runnersQ = useQuery({ queryKey: ["runners"], queryFn: api.listRunners });

  const [hostFilter, setHostFilter] = useState<string>("");
  const [sectorFilter, setSectorFilter] = useState<string>("");
  const [availFilter, setAvailFilter] = useState<string>("");
  const [rescanTarget, setRescanTarget] = useState<string>("");
  const [rescanErrors, setRescanErrors] = useState<Record<string, string> | null>(null);

  const runnerNames = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of runnersQ.data ?? []) m.set(r.id, r.name);
    return m;
  }, [runnersQ.data]);

  const rescan = useMutation({
    mutationFn: (runnerId?: string) => api.rescanDevices(runnerId),
    onSuccess: (data) => {
      client.setQueryData(["devices"], data.devices);
      setRescanErrors(data.errors && Object.keys(data.errors).length > 0 ? data.errors : null);
    },
  });

  const sectorFormats = useMemo(() => {
    const s = new Set<string>();
    for (const d of q.data ?? []) {
      if (d.sector_format) s.add(d.sector_format);
    }
    return Array.from(s).sort();
  }, [q.data]);

  const counts = useMemo(() => {
    const all = q.data ?? [];
    const testable = all.filter((d) => d.is_testable).length;
    return { testable, excluded: all.length - testable };
  }, [q.data]);

  const filtered = useMemo(() => {
    const all = q.data ?? [];
    return all.filter((d) => {
      if (hostFilter && (d.runner_id ?? "") !== hostFilter) return false;
      if (sectorFilter && (d.sector_format ?? "") !== sectorFilter) return false;
      if (availFilter === "testable" && !d.is_testable) return false;
      if (availFilter === "excluded" && d.is_testable) return false;
      return true;
    });
  }, [q.data, hostFilter, sectorFilter, availFilter]);

  return (
    <div className="col" style={{ gap: 18 }}>
      <PageHeader
        breadcrumb={<><span>Anvil</span><span>/</span><span>{t("nav.groupInventory")}</span><span>/</span><span className="muted">{t("devices.title")}</span></>}
        title={t("devices.title")}
        subtitle={q.data && q.data.length > 0 ? t("devices.summaryCounts", counts) : undefined}
        actions={
          <>
            <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12 }} className="dim">
              <span className="nowrap">{t("polish.scanScope")}:</span>
              <select
                value={rescanTarget}
                onChange={(e) => setRescanTarget(e.target.value)}
                title={t("polish.scanScope")}
              >
                <option value="">{t("devices.allHosts")}</option>
                {(runnersQ.data ?? []).map((r) => (
                  <option key={r.id} value={r.id}>{r.name}</option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="btn-primary"
              onClick={() => rescan.mutate(rescanTarget || undefined)}
              disabled={rescan.isPending}
            >
              <RefreshCw size={14} strokeWidth={1.75} />
              <span>{rescan.isPending ? t("common.loading") : t("common.rescan")}</span>
            </button>
          </>
        }
      />

      <div className="card" style={{ padding: "12px 16px" }}>
        <div className="row" style={{ gap: 12, alignItems: "end", flexWrap: "wrap" }}>
          <label className="col" style={{ gap: 4 }}>
            <span className="dim" style={{ fontSize: 11, fontWeight: 600 }}>{t("polish.filterHost")}</span>
            <select value={hostFilter} onChange={(e) => setHostFilter(e.target.value)}>
              <option value="">{t("devices.allHosts")}</option>
              {(runnersQ.data ?? []).map((r) => (
                <option key={r.id} value={r.id}>{r.name}</option>
              ))}
            </select>
          </label>
          {sectorFormats.length > 0 && (
            <label className="col" style={{ gap: 4 }}>
              <span className="dim" style={{ fontSize: 11, fontWeight: 600 }}>{t("polish.filterSector")}</span>
              <select value={sectorFilter} onChange={(e) => setSectorFilter(e.target.value)}>
                <option value="">{t("devices.allSectors")}</option>
                {sectorFormats.map((fmt) => (
                  <option key={fmt} value={fmt}>{fmt}</option>
                ))}
              </select>
            </label>
          )}
          <label className="col" style={{ gap: 4 }}>
            <span className="dim" style={{ fontSize: 11, fontWeight: 600 }}>{t("polish.filterAvail")}</span>
            <select value={availFilter} onChange={(e) => setAvailFilter(e.target.value)}>
              <option value="">{t("devices.allAvailability")}</option>
              <option value="testable">{t("devices.testable")}</option>
              <option value="excluded">{t("devices.excluded")}</option>
            </select>
          </label>
        </div>
      </div>

      {rescanErrors && (
        <Banner tone="warn" title={t("devices.rescanErrors")}>
          {Object.entries(rescanErrors).map(([runnerName, msg]) => (
            <div key={runnerName} className="mono" style={{ fontSize: 12 }}>
              {runnerName}: {msg}
            </div>
          ))}
        </Banner>
      )}

      {q.isLoading ? (
        <div className="card dim">{t("common.loading")}</div>
      ) : !q.data || q.data.length === 0 ? (
        <div className="card">
          <EmptyState title={t("devices.noDevices")} />
        </div>
      ) : (
        <div className="card card-table">
          <div className="table-scroll">
            <table>
            <thead>
              <tr>
                <th>{t("devices.model")}</th>
                <th>{t("devices.serial")}</th>
                <th>{t("devices.firmware")}</th>
                <th>{t("devices.size")}</th>
                <th>{t("devices.path")}</th>
                <th>{t("devices.protocol")}</th>
                <th>{t("devices.sectorFormat")}</th>
                <th>{t("devices.host")}</th>
                <th>{t("devices.mountPoints")}</th>
                <th>{t("devices.testable")}</th>
                <th>{t("devices.lastSeen")}</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((d) => {
                const mps = mountPoints(d.metadata_json as Record<string, unknown>);
                return (
                  <tr key={d.id}>
                    <td>
                      <Link to={`/devices/${encodeURIComponent(d.id)}`} className="mono" style={{ fontSize: 12 }}>
                        {d.model}
                      </Link>
                    </td>
                    <td className="mono" style={{ fontSize: 12 }}>{d.serial}</td>
                    <td className="mono" style={{ fontSize: 12 }}>{d.firmware ?? "—"}</td>
                    <td>{humanBytes(d.capacity_bytes)}</td>
                    <td className="mono" style={{ fontSize: 12 }}>{d.current_device_path ?? "—"}</td>
                    <td>{d.protocol}</td>
                    <td>
                      {d.sector_format ? (
                        <span
                          className={`badge mono ${
                            d.sector_format === "4Kn"
                              ? "badge-warn"
                              : d.sector_format === "512e"
                                ? "badge-running"
                                : "badge-queued"
                          }`}
                          title={`${d.sector_size_logical ?? "?"} B logical / ${d.sector_size_physical ?? "?"} B physical`}
                        >
                          {d.sector_format}
                        </span>
                      ) : (
                        <span className="dim">—</span>
                      )}
                    </td>
                    <td style={{ fontSize: 12 }}>
                      {d.runner_id ? (runnerNames.get(d.runner_id) ?? d.runner_id) : "—"}
                    </td>
                    <td>
                      {mps.length === 0 ? (
                        <span className="dim">—</span>
                      ) : (
                        <div className="col" style={{ gap: 2 }}>
                          {mps.map((m) => (
                            <span
                              key={m}
                              className="badge badge-warn mono"
                              style={{ fontSize: 11, width: "fit-content" }}
                            >
                              {m}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                    <td>
                      {d.is_testable ? (
                        <span className="badge badge-ok">{t("devices.testable")}</span>
                      ) : (
                        <span className="badge badge-warn" title={d.exclusion_reason ?? ""}>
                          {t("devices.excluded")}
                        </span>
                      )}
                      {d.exclusion_reason && !d.is_testable && (
                        <div className="dim" style={{ fontSize: 11 }}>{d.exclusion_reason}</div>
                      )}
                    </td>
                    <td className="dim">{dayjs(d.last_seen).format("YYYY-MM-DD HH:mm")}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
        </div>
      )}
    </div>
  );
}
