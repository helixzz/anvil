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

function dedupModelName(brand: string | null | undefined, model: string | null | undefined): string {
  const b = (brand ?? "").trim();
  const m = (model ?? "").trim();
  if (!b) return m;
  if (m.toLowerCase().startsWith(b.toLowerCase())) return m;
  return `${b} ${m}`;
}

function BayGrid({ devices }: { devices: Device[] }) {
  const { t } = useTranslation();
  const slots = useMemo(() => {
    const map = new Map<number, Device>();
    let maxSlot = 8;
    for (const d of devices) {
      const bayNum = Number(d.physical_location?.bay);
      if (!Number.isNaN(bayNum) && bayNum >= 1) {
        map.set(bayNum, d);
        if (bayNum > maxSlot) maxSlot = bayNum;
      }
    }
    const totalSlots = Math.ceil(maxSlot / 8) * 8;
    return Array.from({ length: totalSlots }, (_, idx) => ({
      num: idx + 1,
      device: map.get(idx + 1) ?? null,
    }));
  }, [devices]);

  const unassigned = devices.filter((d) => !d.physical_location?.bay);

  return (
    <div>
      <div className="table-scroll">
        <div className="bay-grid">
          {slots.map(({ num, device: d }) =>
            d ? (
              <Link
                key={num}
                to={`/devices/${encodeURIComponent(d.id)}`}
                className="bay-slot is-occupied"
                title={`${dedupModelName(d.brand, d.model)} · ${d.serial}`}
              >
                <span className="bay-slot-num">#{num}</span>
                <span className="bay-slot-model">{dedupModelName(d.brand, d.model)}</span>
                <span className="bay-slot-sn">{d.serial}</span>
                <span className="dim" style={{ fontSize: 10 }}>{d.protocol}</span>
              </Link>
            ) : (
              <div key={num} className="bay-slot">
                <span className="bay-slot-num">#{num}</span>
              </div>
            ),
          )}
        </div>
      </div>
      {unassigned.length > 0 && (
        <div className="dim mono" style={{ marginTop: 10, fontSize: 11 }}>
          {t("inventory.noBay", {
            count: unassigned.length,
            serials: unassigned.map((d) => d.serial).join(", "),
          })}
        </div>
      )}
    </div>
  );
}
