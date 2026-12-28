import { useMemo } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { api, type Device } from "@/api";
import { EmptyState, PageHeader } from "@/components/ui";

export default function Inventory() {
  const { t } = useTranslation();
  const q = useQuery({ queryKey: ["devices"], queryFn: api.listDevices });

  const grouped = useMemo(() => {
    const chassis: Record<string, Device[]> = {};
    for (const d of q.data ?? []) {
      const loc = d.physical_location;
      const key = loc?.chassis || t("inventory.unassigned");
      if (!chassis[key]) chassis[key] = [];
      chassis[key].push(d);
    }
    return chassis;
  }, [q.data, t]);

  return (
    <div className="col" style={{ gap: 18 }}>
      <PageHeader
        breadcrumb={<><span>Anvil</span><span>/</span><span>{t("nav.groupInventory")}</span><span>/</span><span className="muted">{t("inventory.title")}</span></>}
        title={t("inventory.title")}
        subtitle={t("inventory.subtitle")}
      />

      {q.isLoading ? (
        <div className="card dim">{t("common.loading")}</div>
      ) : Object.keys(grouped).length === 0 ? (
        <div className="card">
          <EmptyState title={t("inventory.empty")} />
        </div>
      ) : (
        Object.entries(grouped).map(([chassisName, devices]) => (
          <div key={chassisName} className="card">
            <h3>{t("inventory.chassisHeading", { name: chassisName, count: devices.length })}</h3>
            <BayGrid devices={devices} />
          </div>
        ))
      )}
    </div>
  );
}

function BayGrid({ devices }: { devices: Device[] }) {
  const { t } = useTranslation();
  const bays = useMemo(() => {
    const map = new Map<string, Device>();
    for (const d of devices) {
      const bay = d.physical_location?.bay;
      if (bay) map.set(String(bay), d);
    }
    const max = Math.max(1, ...Array.from(map.keys()).map(Number).filter((n) => !isNaN(n)));
    const rows: (Device | null)[][] = [];
    const cols = 8;
    for (let i = 0; i < max; i += cols) {
      rows.push(Array.from({ length: cols }, (_, j) => map.get(String(i + j + 1)) || null));
    }
    return rows;
  }, [devices]);

  const unassigned = devices.filter((d) => !d.physical_location?.bay);

  return (
    <div>
      <div className="table-scroll">
        <table style={{ width: "auto" }}>
          <tbody>
            {bays.map((row, ri) => (
              <tr key={ri}>
                {row.map((d, ci) => (
                  <td key={ci} style={{ padding: 6, border: "1px solid var(--border)", minWidth: 110, verticalAlign: "top" }}>
                    {d ? (
                      <Link to={`/devices/${d.id}`} style={{ textDecoration: "none" }}>
                        <div className="mono" style={{ fontSize: 11, fontWeight: 600 }}>{d.brand} {d.model}</div>
                        <div className="dim mono" style={{ fontSize: 10 }}>{d.serial}</div>
                        <div className="dim" style={{ fontSize: 10 }}>{d.protocol}</div>
                      </Link>
                    ) : (
                      <div className="dim mono" style={{ fontSize: 11, textAlign: "center", padding: "12px 0" }}>
                        {ri * 8 + ci + 1}
                      </div>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {unassigned.length > 0 && (
        <div className="dim mono" style={{ marginTop: 8, fontSize: 11 }}>
          {t("inventory.noBay", {
            count: unassigned.length,
            serials: unassigned.map((d) => d.serial).join(", "),
          })}
        </div>
      )}
    </div>
  );
}
