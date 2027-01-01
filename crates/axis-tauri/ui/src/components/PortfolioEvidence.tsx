import { useEffect, useRef, useState } from "react";
import type { TenantOverviewData } from "../lib/tauri";
import type { Assessment, CheckInventory } from "../lib/assessment";
import type { Customer } from "../lib/tenantReports";
import type { ManagedDeviceSummary } from "../types/glance";
import { checkInTime, DevicesList, type AttentionFilter } from "./DevicesList";
import { healthTitle } from "./TenantHealthPanel";

export type InventoryDetail = AttentionFilter | "health" | "conflicts" | "policies";

export function PortfolioEvidence({ tenant, kind, data, health, check, refresh, refreshing, error, openWorkspace, close }: {
  tenant: Customer;
  kind: InventoryDetail;
  data?: CheckInventory;
  health?: TenantOverviewData["health"];
  check?: Assessment;
  refresh: () => void;
  refreshing: boolean;
  error?: string;
  openWorkspace: (path: string) => void;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  const title = check?.title ?? (kind === "health" ? "Connector checks" : kind === "conflicts" ? "Policy conflicts"
    : kind === "policies" ? "Compliance policies" : "Managed devices");
  const field = check?.check;
  const devices = data?.devices;
  const collected = kind === "health" ? health?.fetchedAt : data?.at;
  const available = kind === "conflicts" ? data?.conflicts :
    kind === "policies" ? data?.inventory : devices?.complete && (devices.records?.length ?? 0) === devices.total;
  return <dialog ref={dialog} className="axis-modal portfolio-evidence" aria-labelledby="portfolio-evidence-title" closedby="any"
    onCancel={e => { e.preventDefault(); close(); }}>
    <header className="tenant-tools">
      <h2 id="portfolio-evidence-title">{tenant.name} · {title}</h2>
      <button className="axis-btn" disabled={refreshing} onClick={refresh}>
        {check ? "Rerun check" : kind === "health" ? "Refresh connectors" : "Refresh inventory"}
      </button>
      <button className="axis-btn" onClick={close}>Close</button>
    </header>
    <small className="muted">{tenant.id}{collected && " · Collected " + new Date(collected).toLocaleString()}</small>
    {kind === "health" ? <>
      {health?.items.length ? <p>Review expiry dates and the last successful sync before renewing a connection.</p>
        : <p role="status">{health?.error || (refreshing ? "Checking connectors…" : "No connector checks available.")}</p>}
      {[...(health?.items ?? [])].sort((a,b) => {
        const order = ["error", "warning", "unknown", "ok", "notConfigured"];
        return order.indexOf(a.status) - order.indexOf(b.status) || (a.expires ?? "~").localeCompare(b.expires ?? "~");
      }).map((item,i) => <div className="portfolio-evidence-row" key={i}>
        <strong>{healthTitle(item)}</strong>
        <span className={item.status === "error" || item.status === "warning" ? "tenant-issue" : ""}>{item.detail}</span>
        {item.expires && <span>Expires {new Date(item.expires).toLocaleString()}</span>}
        {item.lastSync && <span>Last sync {new Date(item.lastSync).toLocaleString()}</span>}
        <details><summary>Check JSON</summary><pre>{JSON.stringify(item, null, 2)}</pre></details>
      </div>)}
      <button className="axis-link" onClick={() => openWorkspace("/intune/tenant-admin/connectors")}>Open tenant connectors ↗</button>
    </> : !available || !data ? <p role="status">{refreshing ? "Reading results…" : data?.warnings.join(" ") || error ||
      (check ? "No saved records for this result. Rerun the check to collect them." : "Records unavailable. Refresh to collect them.")}</p>
    : kind === "conflicts" ? data.conflicts && <>
      {data.conflicts.warning && <p className="tenant-issue">{data.conflicts.warning}</p>}
      {!data.conflicts.summaryCount && !data.conflicts.warning && <p>No reported conflicts.</p>}
      {data.conflicts.items.map(item => <div className="portfolio-evidence-row" key={item.id}>
        {data.conflicts?.warning ? <strong>{item.label}</strong> :
          <button className="axis-link" onClick={() => openWorkspace("/intune/policies/settings-catalog?policy=" + encodeURIComponent(item.id))}>
            {item.label} ↗
          </button>}
        {data.conflicts?.warning && item.policies?.map(({ id, displayName }, i) => id ?
          <button key={id} className="axis-link" onClick={() => openWorkspace("/intune/policies/device-configuration?policy=" + encodeURIComponent(id))}>
            {displayName || id} ↗
          </button> : <span key={i}>{displayName}</span>)}
        <span>{item.deviceCheckinsImpacted ?? "Unknown"} device check-ins</span>
        {!!item.contributingSettings?.length && <details>
          <summary>{item.settingCount} conflicting settings</summary>
          {item.contributingSettings.map((setting, i) => <p key={i}>{setting}</p>)}
        </details>}
        <details><summary>Conflict JSON</summary><pre>{JSON.stringify(item, null, 2)}</pre></details>
      </div>)}
    </> : kind === "policies" ? data?.inventory && <>
      {data.inventory.filter(p => p.id === "CompliancePolicies" || p.id === "CompliancePoliciesV2").map(p =>
        <p key={p.id}>{p.title} · {p.error || p.count}</p>)}
      <button className="axis-link" onClick={() => openWorkspace("/intune/policies/compliance")}>Open tenant compliance policies ↗</button>
    </> : <PortfolioDevices key={data.at} tenant={tenant} devices={devices?.records ?? []} filter={kind}
      snapshot={field === "sync" || field === "compliance" || field === "encryption" ? field : "all"}
      refresh={refresh} openWorkspace={openWorkspace} />}
  </dialog>;
}

function PortfolioDevices({ tenant, devices, filter, snapshot, refresh, openWorkspace }: {
  tenant: Customer; devices: ManagedDeviceSummary[]; filter: AttentionFilter; openWorkspace: (path: string) => void;
  snapshot: "all" | "sync" | "compliance" | "encryption"; refresh: () => void;
}) {
  const [selected, setSelected] = useState("");
  const detail = useRef<HTMLElement>(null);
  const device = devices.find(d => d.id === selected);
  useEffect(() => { if (device) detail.current?.focus(); }, [device]);
  return <>
    {device && <section className="report-detail" ref={detail} tabIndex={-1}>
      <div className="tenant-tools">
        <strong>{device.deviceName}</strong>
        <button className="axis-link" onClick={() => openWorkspace("/intune/devices/all?device=" + encodeURIComponent(device.id))}>
          Open in {tenant.name} ↗
        </button>
        <button className="axis-btn" onClick={() => setSelected("")}>Close details</button>
      </div>
      <p>{device.userPrincipalName || "No user"} · {device.id}</p>
      {(snapshot === "all" || snapshot === "compliance") && <p>Compliance · {device.complianceState || "Unknown"}</p>}
      {(snapshot === "all" || snapshot === "encryption") && <p>Encryption · {device.isEncrypted == null ? "Unreported" : device.isEncrypted ? "On" : "Off"}</p>}
      {(snapshot === "all" || snapshot === "sync") && <p>Last check-in · {checkInTime(device.lastSyncDateTime)}</p>}
      <details><summary>Device JSON</summary><pre>{JSON.stringify(device, null, 2)}</pre></details>
    </section>}
    <DevicesList devices={devices} loading={false} error={null} truncated={false} fetchedAt={null}
      snapshot={snapshot} initialAttention={filter} onRefresh={refresh} onSelect={setSelected} selectedId={selected} />
  </>;
}
