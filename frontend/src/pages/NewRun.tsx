import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";

import { api, type Device, type Profile } from "@/api";
import { formatDuration, humanBytes } from "@/lib/format";
import { MultiSelect, type MultiSelectOption } from "@/components/MultiSelect";
import { PageHeader } from "@/components/ui";

// Mirrors the server-side limits in backend/anvil/api/runs.py.
const MAX_REPEAT = 100;
const MAX_BATCH_RUNS = 2000;

export default function NewRun() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const devicesQ = useQuery({ queryKey: ["devices"], queryFn: api.listDevices });
  const profilesQ = useQuery({ queryKey: ["profiles"], queryFn: api.listProfiles });
  const runnersQ = useQuery({ queryKey: ["runners"], queryFn: api.listRunners });

  const [deviceIds, setDeviceIds] = useState<Set<string>>(new Set());
  const [profileNames, setProfileNames] = useState<Set<string>>(new Set());
  const [serialMap, setSerialMap] = useState<Record<string, string>>({});
  const [repeat, setRepeat] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [skipped, setSkipped] = useState<
    { created: number; items: { device_id: string; profile_name: string; reason: string }[] } | null
  >(null);

  const create = useMutation({
    mutationFn: api.batchCreateRuns,
    onSuccess: (res) => {
      // Stay on the page when part of the batch was rejected so the
      // operator sees what was not queued.
      if (res.skipped.length > 0) setSkipped({ created: res.created, items: res.skipped });
      else navigate("/runs");
    },
    onError: (err: Error) => setError(err.message),
  });

  const testable: Device[] = (devicesQ.data ?? []).filter((d) => d.is_testable);
  const profiles = profilesQ.data ?? [];

  const runnerName = (runnerId: string | null): string => {
    if (!runnerId) return "local";
    return runnersQ.data?.find((r) => r.id === runnerId)?.name ?? runnerId;
  };
  const deviceOptions: MultiSelectOption[] = testable.map((d) => ({
    value: d.id,
    label: `${d.model} · ${d.serial} · @${runnerName(d.runner_id)}`,
    sub: `${humanBytes(d.capacity_bytes)}${d.sector_format ? ` · ${d.sector_format}` : ""} · ${d.current_device_path || "—"}`,
  }));

  const profileOptions: MultiSelectOption[] = profiles.map((p) => ({
    value: p.name,
    label: `${p.title} ${p.destructive ? "⚠" : ""}`,
    sub: `${formatDuration(p.estimated_duration_seconds)} · ${p.phases.length} phases`,
  }));

  const selectedDevices = testable.filter((d) => deviceIds.has(d.id));
  const selectedProfiles = profiles.filter((p) => profileNames.has(p.name));
  const destructiveProfiles = selectedProfiles.filter((p) => p.destructive);
  const needsSerial = selectedDevices.length > 0 && destructiveProfiles.length > 0;
  interface CompatNotice {
    severity: "error" | "warning" | "info";
    device: Device;
    profile: Profile;
    format: string;
    logical: number;
    physical: number | null;
    count: number;
    total: number;
    minBs: number;
  }
  const compatWarnings: CompatNotice[] = [];
  for (const d of selectedDevices) {
    const logical = d.sector_size_logical;
    const physical = d.sector_size_physical;
    const fmt = d.sector_format ?? (logical ? `${logical} B` : "");
    if (!logical || logical <= 0) continue;
    for (const p of selectedProfiles) {
      const bad = p.phases.filter(
        (ph) => ph.block_size < logical || ph.block_size % logical !== 0,
      );
      if (bad.length > 0) {
        const minBs = Math.min(...bad.map((ph) => ph.block_size));
        const allBad = bad.length === p.phases.length && p.phases.length > 0;
        compatWarnings.push({
          severity: allBad ? "error" : "warning",
          device: d,
          profile: p,
          format: fmt,
          logical,
          physical,
          count: bad.length,
          total: p.phases.length,
          minBs,
        });
      } else if (physical && physical > logical) {
        const subPhys = p.phases.filter(
          (ph) => ph.block_size < physical || ph.block_size % physical !== 0,
        );
        if (subPhys.length > 0) {
          const minBs = Math.min(...subPhys.map((ph) => ph.block_size));
          compatWarnings.push({
            severity: "info",
            device: d,
            profile: p,
            format: fmt,
            logical,
            physical,
            count: subPhys.length,
            total: p.phases.length,
            minBs,
          });
        }
      }
    }
  }
  const repeatCount = Number.isFinite(repeat) ? Math.min(Math.max(Math.trunc(repeat), 1), MAX_REPEAT) : 1;
  const comboCount = deviceIds.size * profileNames.size * repeatCount;
  const tooMany = comboCount > MAX_BATCH_RUNS;
  // Runs on one host execute one at a time; hosts work in parallel, so the
  // batch finishes when the busiest host does.
  const perRoundSeconds = selectedProfiles.reduce((s, p) => s + p.estimated_duration_seconds, 0);
  const devicesPerHost = new Map<string, number>();
  for (const d of selectedDevices) {
    const key = d.runner_id ?? "local";
    devicesPerHost.set(key, (devicesPerHost.get(key) ?? 0) + 1);
  }
  const busiestHostDevices = Math.max(0, ...devicesPerHost.values());
  const estimatedSeconds = busiestHostDevices * perRoundSeconds * repeatCount;

  function submit() {
    if (deviceIds.size === 0 || profileNames.size === 0) return;
    let confirm: Record<string, string> | undefined;
    if (needsSerial) {
      confirm = { ...serialMap };
      const missing = selectedDevices.filter((d) => !confirm?.[d.id]);
      if (missing.length > 0) {
        setError(t("extra.missingSerialConfirm", { serials: missing.map((d) => d.serial).join(", ") }));
        return;
      }
    }
    setError(null);
    setSkipped(null);
    create.mutate({
      device_ids: Array.from(deviceIds),
      profile_names: Array.from(profileNames),
      repeat: repeatCount,
      confirm_serial: confirm,
    });
  }

  return (
    <div className="col" style={{ gap: 18 }}>
      <PageHeader
        breadcrumb={<><span>Anvil</span><span>/</span><span>{t("nav.groupBenchmark")}</span><span>/</span><span className="muted">{t("newRun.title")}</span></>}
        title={t("newRun.title")}
        subtitle={
          comboCount > 0
            ? t("newRun.batchSummary", {
                devices: deviceIds.size,
                profiles: profileNames.size,
                repeat: repeatCount,
                total: comboCount,
              })
            : t("newRun.batchHint")
        }
      />

      {testable.length === 0 ? (
        <div className="card dim">{t("newRun.noTestable")}</div>
      ) : (
        <div className="col form-narrow" style={{ gap: 14 }}>
          <div className="card">
            <div className="dim" style={{ fontSize: 12, marginBottom: 8 }}>
              {t("newRun.pickDevice")}
            </div>
            <MultiSelect
              options={deviceOptions}
              selected={deviceIds}
              onChange={setDeviceIds}
              placeholder={t("newRun.pickDevicesPlaceholder")}
              searchPlaceholder={t("newRun.filterDevices")}
              allLabel={t("newRun.selectAll")}
              noneLabel={t("newRun.selectNone")}
            />
          </div>

          <div className="card">
            <div className="dim" style={{ fontSize: 12, marginBottom: 8 }}>
              {t("newRun.pickProfile")}
            </div>
            <MultiSelect
              options={profileOptions}
              selected={profileNames}
              onChange={setProfileNames}
              placeholder={t("newRun.pickProfilesPlaceholder")}
              searchPlaceholder={t("newRun.filterProfiles")}
              allLabel={t("newRun.selectAll")}
              noneLabel={t("newRun.selectNone")}
              disabled={profilesQ.isLoading}
            />
          </div>

          <div className="card">
            <div className="dim" style={{ fontSize: 12, marginBottom: 8 }}>
              {t("newRun.repeat")}
            </div>
            <div className="row" style={{ alignItems: "center", gap: 12, flexWrap: "wrap" }}>
              <input
                type="number"
                min={1}
                max={MAX_REPEAT}
                step={1}
                value={repeat}
                onChange={(e) => setRepeat(e.target.valueAsNumber)}
                onBlur={() => setRepeat(repeatCount)}
                style={{ width: 90, fontSize: 13 }}
              />
              <span className="dim" style={{ fontSize: 12 }}>{t("newRun.repeatHelp")}</span>
            </div>
            {comboCount > 0 && (
              <div style={{ fontSize: 12, marginTop: 10 }}>
                {t("newRun.batchSummary", {
                  devices: deviceIds.size,
                  profiles: profileNames.size,
                  repeat: repeatCount,
                  total: comboCount,
                })}
                {" · "}
                {t("newRun.batchEta", {
                  duration: formatDuration(estimatedSeconds),
                  hosts: devicesPerHost.size,
                })}
              </div>
            )}
            {tooMany && (
              <div className="badge badge-err" style={{ padding: 8, marginTop: 10 }}>
                {t("newRun.batchTooMany", { max: MAX_BATCH_RUNS })}
              </div>
            )}
          </div>

          {selectedProfiles.length > 0 && (
            <div className="card" style={{ background: "var(--bg-elev-2)" }}>
              {selectedProfiles.map((p) => (
                <div key={p.name} style={{ marginBottom: 16 }}>
                  <h3 style={{ margin: "0 0 4px 0" }}>
                    {p.title}{" "}
                    {p.destructive && (
                      <span className="badge badge-err" style={{ fontSize: 10 }}>
                        destructive
                      </span>
                    )}
                  </h3>
                  <div className="dim" style={{ fontSize: 12, marginBottom: 6 }}>
                    {p.description}
                  </div>
                  <div style={{ fontSize: 12, marginBottom: 6 }}>
                    {t("newRun.estimatedDuration")}:{" "}
                    <span className="mono">{formatDuration(p.estimated_duration_seconds)}</span>{" "}
                    · <span className="mono">{t("extra.phasesCount", { count: p.phases.length })}</span>
                  </div>
                  {selectedProfiles.length <= 2 && (
                    <div className="table-scroll">
                    <table>
                      <thead>
                        <tr>
                          <th>{t("extra.phaseCol")}</th>
                          <th>{t("extra.patternCol")}</th>
                          <th>BS</th>
                          <th>QD</th>
                          <th>{t("extra.jobsCol")}</th>
                          <th>{t("extra.runtimeCol")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {p.phases.map((ph) => (
                          <tr key={ph.name}>
                            <td className="mono" style={{ fontSize: 11 }}>{ph.name}</td>
                            <td style={{ fontSize: 12 }}>{ph.pattern}</td>
                            <td style={{ fontSize: 12 }}>{humanBytes(ph.block_size)}</td>
                            <td style={{ fontSize: 12 }}>{ph.iodepth}</td>
                            <td style={{ fontSize: 12 }}>{ph.numjobs}</td>
                            <td style={{ fontSize: 12 }}>{ph.runtime_s}s</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {compatWarnings.length > 0 && (
            <div
              className="card"
              style={{
                background: compatWarnings.some((w) => w.severity === "error")
                  ? "var(--danger-soft)"
                  : compatWarnings.some((w) => w.severity === "warning")
                    ? "var(--warn-soft)"
                    : "var(--info-soft)",
                border: `1px solid ${
                  compatWarnings.some((w) => w.severity === "error")
                    ? "var(--danger-border)"
                    : compatWarnings.some((w) => w.severity === "warning")
                      ? "var(--warn-border)"
                      : "var(--info-border)"
                }`,
                fontSize: 12,
              }}
            >
              <div style={{ fontWeight: 600, color: "var(--warn)", marginBottom: 6 }}>
                ⚠ {t("newRun.compatWarningTitle", { count: compatWarnings.length })}
              </div>
              <div className="col" style={{ gap: 4 }}>
                {compatWarnings.map((w) => (
                  <div
                    key={`${w.device.id}-${w.profile.name}-${w.severity}`}
                    className={`mono ${
                      w.severity === "error"
                        ? "tone-err"
                        : w.severity === "warning"
                          ? "tone-warn"
                          : "tone-info"
                    }`}
                    style={{ fontSize: 11 }}
                  >
                    {w.severity === "error"
                      ? t("newRun.compatErrorItem", {
                          model: w.device.model,
                          serial: w.device.serial,
                          format: w.format,
                          logical: w.logical,
                          profile: w.profile.name,
                          phases: w.count,
                        })
                      : w.severity === "warning"
                        ? t("newRun.compatWarningItem", {
                            model: w.device.model,
                            serial: w.device.serial,
                            format: w.format,
                            logical: w.logical,
                            profile: w.profile.name,
                            phases: w.count,
                            total: w.total,
                            min: w.minBs,
                          })
                        : t("newRun.compatInfoItem", {
                            model: w.device.model,
                            serial: w.device.serial,
                            format: w.format,
                            logical: w.logical,
                            physical: w.physical ?? "?",
                            profile: w.profile.name,
                            phases: w.count,
                            min: w.minBs,
                          })}
                  </div>
                ))}
              </div>
            </div>
          )}

          {needsSerial && (
            <div className="card" style={{ background: "var(--danger-soft)", border: "1px solid var(--danger-border)" }}>
              <div style={{ marginBottom: 12, fontSize: 13 }}>
                {t("extra.destructivePrompt", {
                  profiles: destructiveProfiles.map((p) => p.title).join(", "),
                })}
              </div>
              <div className="col" style={{ gap: 6 }}>
                {selectedDevices.map((d) => (
                  <div key={d.id} className="row" style={{ alignItems: "center", gap: 8 }}>
                    <span className="mono" style={{ fontSize: 12, minWidth: 200 }}>
                      {d.model} · {d.serial}
                    </span>
                    <input
                      value={serialMap[d.id] || ""}
                      onChange={(e) => setSerialMap((m) => ({ ...m, [d.id]: e.target.value }))}
                      placeholder={t("extra.serialPlaceholder")}
                      maxLength={6}
                      style={{ width: 110, fontSize: 13 }}
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          {error && <div className="badge badge-err" style={{ padding: 8 }}>{error}</div>}

          {skipped && (
            <div className="card" style={{ border: "1px solid var(--warn-border)" }}>
              <div style={{ fontSize: 13, marginBottom: 8 }}>
                {t("newRun.skippedTitle", { created: skipped.created, skipped: skipped.items.length })}
              </div>
              <div className="col" style={{ gap: 2, maxHeight: 200, overflow: "auto" }}>
                {skipped.items.map((s, i) => {
                  const dev = (devicesQ.data ?? []).find((d) => d.id === s.device_id);
                  return (
                    <div key={i} className="mono" style={{ fontSize: 11 }}>
                      {dev ? `${dev.model} · ${dev.serial}` : s.device_id} · {s.profile_name} — {s.reason}
                    </div>
                  );
                })}
              </div>
              <button style={{ marginTop: 10 }} onClick={() => navigate("/runs")}>
                {t("newRun.goToRuns")}
              </button>
            </div>
          )}

          <div className="row" style={{ gap: 8 }}>
            <button
              className="btn-primary"
              disabled={deviceIds.size === 0 || profileNames.size === 0 || tooMany || create.isPending}
              onClick={submit}
            >
              {create.isPending
                ? t("common.loading")
                : comboCount > 0
                  ? t("newRun.launchN", { count: comboCount })
                  : t("newRun.launch")}
            </button>
            <button onClick={() => navigate(-1)}>{t("common.cancel")}</button>
          </div>
        </div>
      )}
    </div>
  );
}
