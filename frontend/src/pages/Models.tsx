import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import dayjs from "dayjs";
import { ArrowRight } from "lucide-react";

import { api } from "@/api";
import { humanBytes } from "@/lib/format";
import { EmptyState, PageHeader } from "@/components/ui";

export default function Models() {
  const { t } = useTranslation();
  const q = useQuery({ queryKey: ["models"], queryFn: api.listModels });

  return (
    <div className="col" style={{ gap: 18 }}>
      <PageHeader
        breadcrumb={<><span>Anvil</span><span>/</span><span>{t("nav.groupInventory")}</span><span>/</span><span className="muted">{t("models.title")}</span></>}
        title={t("models.title")}
        subtitle={t("models.subtitle")}
      />

      {q.isLoading ? (
        <div className="card dim">{t("common.loading")}</div>
      ) : !q.data || q.data.length === 0 ? (
        <div className="card">
          <EmptyState title={t("models.noModels")} />
        </div>
      ) : (
        <div className="card" style={{ paddingBottom: 8 }}>
          <div className="table-scroll table-bleed">
            <table>
              <thead>
                <tr>
                  <th>{t("models.brand")}</th>
                  <th>{t("models.model")}</th>
                  <th>{t("models.protocol")}</th>
                  <th>{t("models.capacity")}</th>
                  <th className="num">{t("models.deviceCount")}</th>
                  <th className="num">{t("models.runCount")}</th>
                  <th>{t("models.firmwares")}</th>
                  <th>{t("models.lastRunAt")}</th>
                  <th style={{ width: 96 }} />
                </tr>
              </thead>
              <tbody>
                {q.data.map((m) => (
                  <tr key={m.slug}>
                    <td><span className="badge">{m.brand}</span></td>
                    <td className="mono" style={{ fontWeight: 500 }}>{m.model}</td>
                    <td>{m.protocol}</td>
                    <td className="mono">{humanBytes(m.capacity_bytes_typical)}</td>
                    <td className="num">{m.device_count}</td>
                    <td className="num">{m.run_count}</td>
                    <td className="dim mono" style={{ fontSize: 11.5 }}>
                      {m.firmwares.length === 0 ? "—" : m.firmwares.join(", ")}
                    </td>
                    <td className="dim mono" style={{ fontSize: 12, whiteSpace: "nowrap" }}>
                      {m.last_run_at
                        ? dayjs(m.last_run_at).format("YYYY-MM-DD HH:mm:ss")
                        : "—"}
                    </td>
                    <td style={{ textAlign: "right" }}>
                      <Link to={`/models/${encodeURIComponent(m.slug)}`} style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12 }}>
                        {t("runs.viewReport")} <ArrowRight size={13} strokeWidth={1.75} />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
