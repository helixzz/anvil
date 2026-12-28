import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import dayjs from "dayjs";
import { ArrowLeft, ArrowRight } from "lucide-react";

import { api } from "@/api";
import { Banner, EmptyState, PageHeader } from "@/components/ui";

const PAGE_SIZE = 100;

export default function AuditLog() {
  const { t } = useTranslation();
  const [before, setBefore] = useState<string | null>(null);
  const [actionFilter, setActionFilter] = useState<string>("");
  const [actorFilter, setActorFilter] = useState<string>("");
  const [stack, setStack] = useState<string[]>([]);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());

  function toggleExpand(id: string) {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const q = useQuery({
    queryKey: ["audit-log", before, actionFilter, actorFilter],
    queryFn: () =>
      api.adminAuditLog({
        limit: PAGE_SIZE,
        before: before ?? undefined,
        action: actionFilter || undefined,
        actor: actorFilter || undefined,
      }),
  });

  const items = q.data?.items ?? [];
  const actions = q.data?.actions ?? [];

  useEffect(() => {
    if (before !== null && stack.length > 0 && stack[stack.length - 1] !== before) {
      setStack((s) => [...s, before]);
    }
  }, [before, stack]);

  function goNext() {
    if (q.data?.next_before != null) {
      setBefore(String(q.data.next_before));
    }
  }

  function goPrev() {
    const s = [...stack];
    s.pop();
    setStack(s);
    setBefore(s.length > 0 ? s[s.length - 1] : null);
  }

  return (
    <div className="col" style={{ gap: 18 }}>
      <PageHeader
        breadcrumb={<><span>Anvil</span><span>/</span><span>{t("nav.groupMonitor")}</span><span>/</span><span className="muted">{t("audit.title")}</span></>}
        title={t("audit.title")}
        subtitle={t("audit.subtitle")}
      />

      <div className="card" style={{ padding: "12px 16px" }}>
        <div className="row" style={{ gap: 12, flexWrap: "wrap", alignItems: "end" }}>
          <FilterSelect
            label={t("audit.action")}
            value={actionFilter}
            onChange={(v) => { setActionFilter(v); setBefore(null); setStack([]); }}
            options={actions}
            placeholder={t("audit.allActions")}
          />
          <label className="col" style={{ gap: 4 }}>
            <span className="dim" style={{ fontSize: 11, fontWeight: 600 }}>
              {t("audit.actor")}
            </span>
            <input
              type="text"
              value={actorFilter}
              onChange={(e) => {
                setActorFilter(e.target.value);
                setBefore(null);
                setStack([]);
              }}
              placeholder={t("audit.actorPlaceholder")}
              style={{ width: 180 }}
            />
          </label>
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
          <EmptyState title={t("audit.empty")} />
        </div>
      ) : (
        <div className="card" style={{ paddingBottom: 12 }}>
          <div className="table-scroll table-bleed">
            <table>
              <thead>
                <tr>
                  <th style={{ width: 170 }}>{t("audit.timestamp")}</th>
                  <th style={{ width: 140 }}>{t("audit.actor")}</th>
                  <th style={{ width: 180 }}>{t("audit.action")}</th>
                  <th style={{ width: 240 }}>{t("audit.target")}</th>
                  <th>{t("audit.details")}</th>
                </tr>
              </thead>
              <tbody>
                {items.map((row) => (
                  <tr key={row.id}>
                    <td className="dim mono" style={{ fontSize: 11.5, whiteSpace: "nowrap" }}>
                      {row.ts ? dayjs(row.ts).format("YYYY-MM-DD HH:mm:ss") : "—"}
                    </td>
                    <td className="mono" style={{ fontSize: 12 }}>
                      {row.actor || "—"}
                    </td>
                    <td className="mono" style={{ fontSize: 12 }}>
                      {row.action}
                    </td>
                    <td className="mono dim" style={{ fontSize: 11.5 }}>
                      {row.target || "—"}
                    </td>
                    <td>
                      {row.details ? (
                        <div className="col" style={{ gap: 4 }}>
                          <div className="row" style={{ alignItems: "center", gap: 8, flexWrap: "nowrap" }}>
                            <span
                              className="mono dim"
                              style={{
                                fontSize: 11,
                                maxWidth: 360,
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                                whiteSpace: "nowrap",
                              }}
                            >
                              {JSON.stringify(row.details)}
                            </span>
                            <button
                              type="button"
                              className="btn-ghost btn-sm"
                              style={{ padding: "2px 6px", fontSize: 11 }}
                              onClick={() => toggleExpand(String(row.id))}
                            >
                              {expandedIds.has(String(row.id)) ? t("polish.collapseJson") : t("polish.expandJson")}
                            </button>
                          </div>
                          {expandedIds.has(String(row.id)) && (
                            <pre className="code-block" style={{ fontSize: 10.5, maxHeight: 220, padding: "8px 10px" }}>
                              {JSON.stringify(row.details, null, 2)}
                            </pre>
                          )}
                        </div>
                      ) : (
                        <span className="dim">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="row" style={{ justifyContent: "space-between", alignItems: "center", marginTop: 12, fontSize: 12 }}>
            <button type="button" className="btn-sm" onClick={goPrev} disabled={stack.length === 0}>
              <ArrowLeft size={13} strokeWidth={1.75} />
              <span>{t("common.prev")}</span>
            </button>
            <span className="dim mono">
              {q.data?.has_more
                ? t("audit.entriesMore", { count: items.length })
                : t("audit.entriesCount", { count: items.length })}
            </span>
            <button type="button" className="btn-sm" onClick={goNext} disabled={!q.data?.has_more}>
              <span>{t("common.next")}</span>
              <ArrowRight size={13} strokeWidth={1.75} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function FilterSelect({
  label,
  value,
  onChange,
  options,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: string[];
  placeholder: string;
}) {
  return (
    <label className="col" style={{ gap: 4 }}>
      <span className="dim" style={{ fontSize: 11, fontWeight: 600 }}>
        {label}
      </span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{placeholder}</option>
        {options.map((a) => (
          <option key={a} value={a}>
            {a}
          </option>
        ))}
      </select>
    </label>
  );
}
