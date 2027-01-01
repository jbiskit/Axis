import { useState } from "react";
import type { HealthItem, TenantOverviewData } from "../lib/tauri";
import type { Customer } from "../lib/tenantReports";
import { healthTitle } from "./TenantHealthPanel";
import { Panel } from "./ui/PageChrome";

const labels = { all: "All", error: "Broken", warning: "Warnings", unknown: "Unverified" };
type Filter = keyof typeof labels;
type Alert = {
  tenant: Customer;
  status: Exclude<Filter, "all">;
  item?: HealthItem;
  detail: string;
  at: string;
};

export function PortfolioAlerts({ tenants, healthFor, busy, refresh, open, onConnect }: {
  tenants: Customer[];
  healthFor: (id: string) => TenantOverviewData["health"];
  busy: boolean;
  refresh: () => void;
  open: (id: string) => void;
  onConnect: (tenant: Customer) => void;
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const rows: Alert[] = [];
  let pending = 0;
  for (const tenant of tenants) {
    const health = healthFor(tenant.id);
    if (!health) { pending++; continue; }
    const at = health.fetchedAt;
    if (!health.items.length) {
      rows.push({ tenant, at, status: "unknown", detail: health.error || "No connector checks returned." });
    }
    for (const item of health.items) {
      const { status, detail } = item;
      if (status === "error" || status === "warning" || status === "unknown") {
        rows.push({ tenant, at, status, item, detail });
      }
    }
  }
  const filters: Filter[] = ["all", "error", "warning", "unknown"];
  const visible = rows.filter(row => filter === "all" || row.status === filter).sort((a, b) =>
    filters.indexOf(a.status) - filters.indexOf(b.status) || a.tenant.name.localeCompare(b.tenant.name));
  return <Panel className="portfolio-health">
    <header>
      <div><h2>Connector alerts</h2>
        <span className="muted">Certificates, tokens and sync failures · {pending
          ? "Checking " + pending + " of " + tenants.length + " tenants…"
          : tenants.length + (tenants.length === 1 ? " tenant in scope" : " tenants in scope")}</span>
      </div>
      <div className="tenant-tools portfolio-queue">
        {filters.map(key => <button key={key} className="axis-btn" aria-pressed={filter === key} onClick={() => setFilter(key)}>
          {labels[key]} · {key === "all" ? rows.length : rows.filter(row => row.status === key).length}
        </button>)}
        <button className="axis-btn axis-btn-primary" disabled={busy || !!pending} onClick={refresh}>Refresh connectors</button>
      </div>
    </header>
    {visible.length ? <div className="axis-table-wrap"><table className="axis-table">
      <thead><tr><th>Tenant</th><th>Status</th><th>Connector</th><th>Reason</th><th>Checked</th></tr></thead>
      <tbody>{visible.map(({ tenant, status, item, detail, at }, i) =>
        <tr key={tenant.id + "/" + i}>
          <td><button className="axis-link" title={tenant.id} onClick={() => open(tenant.id)}>{tenant.name}</button>
            {status === "unknown" && <small><button className="axis-link" disabled={busy} onClick={() => onConnect(tenant)}>Connections</button></small>}
          </td>
          <td><span className={status === "error" ? "axis-pill axis-pill-danger" : status === "warning" ? "axis-pill axis-pill-warning" : "axis-pill"}>
            {status === "warning" ? "Warning" : labels[status]}
          </span></td>
          <td>{item ? healthTitle(item) : "Tenant connection"}</td>
          <td>{detail}
            {item?.expires && <small>Expires {new Date(item.expires).toLocaleString()}</small>}
            {item?.lastSync && <small>Last sync {new Date(item.lastSync).toLocaleString()}</small>}
          </td>
          <td>{new Date(at).toLocaleString()}</td>
        </tr>)}</tbody>
    </table></div> : <p role="status" className="axis-panel-padded muted">{pending ? "Checking connectors…" :
      rows.length ? "No alerts match this filter." : "No connector issues reported in this scope."}</p>}
  </Panel>;
}
