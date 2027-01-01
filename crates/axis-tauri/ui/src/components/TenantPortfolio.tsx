import { AssessmentViews, isAssessmentView, type AssessmentView } from "./assessment/AssessmentViews";
import type { Tenant } from "../hooks/useTenantRegistry";
import { STALE_DEVICE_DAYS, type StoredSignIn } from "../types/glance";
import { storedSignInLabel } from "./TenantConnections";
import { useState, type ReactNode } from "react";
import { ContextMenu, type ContextMenuState } from "./ui/ContextMenu";
import { navigate, PORTFOLIO_PATH } from "../lib/route";
import { categories, type Category, type Customer } from "../lib/tenantReports";
import type { TenantOverviewData } from "../lib/tauri";
import { healthTitle } from "./TenantHealthPanel";
import type { InventoryDetail } from "./PortfolioEvidence";
import { Panel } from "./ui/PageChrome";
import { SortableTh, useColumnSort } from "./workbench/shared";

type NavItem = "Overview" | "Alerts" | "Tenants" | "Assessment" | "Settings comparison" | "Assessment library" | "Policy packs" | "Pack library" | "App catalogue";
export type PortfolioView = NavItem | AssessmentView | "Generate report" | "Documentation" | Category;

const links = {
  "Assessment library": ["Assessment library", "M3 4H8V20H3Z M11 4V20 M14 5L18 4L22 19L18 20Z"],
  "Pack library": ["Pack library", "M3 3H21V21H3Z M3 9H21 M9 9V21"],
  Assessment: ["Assessment", "M5 4H19V22H5Z M9 2H15V6H9Z M8 14L11 17L16 11"],
  Overview: ["Overview", "M3 4H21V20H3Z M3 9H21 M9 9V20"],
  Alerts: ["Alerts", "M12 3L22 21H2Z M12 9V14 M12 17V17.2"],
  Tenants: ["Tenants", "M2 7L12 2L22 7L12 12Z M2 12L12 17L22 12 M2 17L12 22L22 17"],
  "Settings comparison": ["Compare settings", "M5 9V17Q5 19 7 19H11 M19 15V7Q19 5 17 5H13 M8 6A3 3 0 1 0 2 6A3 3 0 1 0 8 6 M22 18A3 3 0 1 0 16 18A3 3 0 1 0 22 18"],
  "Policy packs": ["Policy packs", "M3 6L12 2L21 6L12 10Z M3 6V17L12 22L21 17V6 M12 10V22"],
  "App catalogue": ["App catalogue", "M3 3H10V10H3Z M14 3H21V10H14Z M3 14H10V21H3Z M14 14H21V21H14Z"],
} satisfies Record<NavItem, [string, string]>;

function PortfolioIcon({ name }: { name: NavItem }) {
  return <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.7" aria-hidden="true"><path d={links[name][1]} /></svg>;
}

type Navigate = (view: PortfolioView) => void;
const tabs: NavItem[] = ["Overview", "Alerts", "Tenants", "Settings comparison", "Assessment"];
const library: NavItem[] = ["Assessment library", "Policy packs", "App catalogue"];
const slug = (name: PortfolioView) => name.toLowerCase().replace(/ & /g, "-").replaceAll(" ", "-");
export function portfolioView(param: string | null, configured: boolean) {
  if (param === "review" || param === "devices") return "Overview";
  if (param === "inbox") return "Assessment";
  if (param === "reports" || param === "generate-report") return "Generate report";
  if (param === "reports-audits" || param === "explore") return "Explore";
  if (param === "findings") return "Findings";
  return [...tabs, ...categories, ...library, "Documentation" as const, "Pack library" as const].find(v => slug(v) === param) ?? (configured ? "Overview" : "Tenants");
}

export function portfolioPath(view: PortfolioView) {
  return PORTFOLIO_PATH + "?view=" + slug(view);
}

export function PortfolioNav({ view, onView, broken, section = "Assessment", findings = 0 }: {
  view: PortfolioView; onView: Navigate; broken: number; section?: AssessmentView; findings?: number;
}) {
  const workspace = isAssessmentView(view) || categories.some(name => name === view) ||
    view === "Generate report" || view === "Documentation";
  const active = workspace ? "Assessment" : view;
  function item(name: NavItem) {
    const label = links[name][0];
    const badge = name === "Alerts" && broken > 0;
    const title = badge ? label + " · " + broken + (broken === 1 ? " broken connector" : " broken connectors") : label;
    const state = active === name ? " active" : name === "Policy packs" && view === "Pack library" ? " ancestor" : "";
    return <button key={name} className={"shell-nav-item" + state} title={title} aria-label={title}
      aria-current={active === name ? "page" : undefined} onClick={() => onView(name)}>
      <PortfolioIcon name={name} /><span>{label}</span>
      {badge && <b className="axis-pill axis-pill-danger" style={{ marginLeft: "auto" }}>{broken}</b>}
    </button>;
  }
  return <nav className="portfolio-nav" aria-label="Portfolio">
    <div className="shell-nav-section">Workspace</div>
    {tabs.map(item)}
    {workspace && <AssessmentViews view={section} change={onView} count={findings} />}
    <div className="shell-nav-section">Library</div>
    {library.map(item)}
  </nav>;
}

export function TenantLaunch({ tenant, current, accounts, onConnect, disabled, edit, card }: {
  tenant: Customer; current?: string | null; accounts: StoredSignIn[]; disabled?: boolean;
  card?: { domain?: string; tags: string[]; status: string; checkbox: ReactNode };
  onConnect: (tenant: Customer, openClientId?: string) => void;
  edit?: () => void;
}) {
  const [menu, setMenu] = useState<ContextMenuState>(null);
  const clients = accounts.filter(c => c.tenantId?.trim().toLowerCase() === tenant.id);
  const direct = clients.length === 1 ? clients[0] : undefined;
  const active = tenant.id === current;
  const choose = !active && clients.length > 1;
  const choosing = menu?.items[0]?.id !== "connections" && !!menu;
  const action = active || clients.length ? "Open" : "Connect";
  const launch = <button type="button" className="axis-btn" disabled={disabled}
      aria-label={action + " · " + tenant.name}
      aria-haspopup={choose ? "menu" : undefined} aria-expanded={choose ? choosing : undefined}
      title={direct ? storedSignInLabel(direct) + " · " + (direct.accountName || direct.clientId) : undefined}
      onClick={e => {
        if (active) return navigate("/intune");
        if (!choose) return onConnect(tenant, direct?.clientId);
        const rect = e.currentTarget.getBoundingClientRect();
        setMenu({ x: rect.left, y: rect.bottom, items: clients.map(client => ({
          id: client.clientId, label: storedSignInLabel(client) + " · " + (client.accountName || client.clientId),
          run: () => onConnect(tenant, client.clientId),
        })) });
      }}>
      {action}{choose ? " ▾" : card && <span aria-hidden="true">→</span>}
    </button>;
  return <div className={card ? "tenant-card" : "tenant-tools tenant-launch"}>
      {card ? <div className="tenant-card-open">
        <span className="tenant-card-heading">
          <label className="tenant-card-select">{card.checkbox}</label>
          <span className="tenant-monogram" aria-hidden="true">{tenant.name.slice(0, 2).toUpperCase()}</span>
          {active && <span className="tenant-current">Current tenant</span>}
        </span>
        <strong>{tenant.name}</strong>
        <span className="tenant-card-domain">{card.domain || tenant.id}</span>
        {!!card.tags.length && <span className="tenant-card-tags">{card.tags.join(" · ")}</span>}
        <span className="tenant-card-footer">
          <span className="tenant-card-status" data-status={card.status}>{card.status}</span>
          {launch}
        </span>
      </div> : launch}
    <button type="button" className="axis-btn" disabled={disabled} aria-label={"Settings for " + tenant.name} aria-haspopup="menu"
      aria-expanded={!!menu && !choosing} onClick={e => {
        const rect = e.currentTarget.getBoundingClientRect();
        setMenu({ x: rect.left, y: rect.bottom, items: [
          { id: "connections", label: "Connections", run: () => onConnect(tenant) },
          ...(edit && clients.length ? [{ id: "edit", label: "Edit permissions", run: edit }] : []),
        ] });
      }}>•••</button>
    <ContextMenu state={menu} onClose={() => setMenu(null)} />
  </div>;
}

export function inventoryMetrics(data?: TenantOverviewData) {
  const d = data?.devices.complete ? data.devices : undefined;
  const conflicts = data?.conflicts;
  const items = data?.health?.items;
  return {
    devices: d?.total,
    noncompliant: d && data?.compliance.noncompliant,
    other: d && data ? d.total - data.compliance.compliant - data.compliance.noncompliant : undefined,
    stale: d?.stale,
    unencrypted: d?.encryptionReported && d.encrypted != null ? d.encryptionReported - d.encrypted : undefined,
    unreported: d && d.total - (d.encryptionReported ?? 0),
    conflicts: conflicts?.warning && !conflicts.summaryCount ? undefined : conflicts?.summaryCount,
    connectors: items?.length ? items.filter(h => h.status === "warning" || h.status === "error").length : undefined,
    unknown: items?.length ? items.filter(h => h.status === "unknown").length : undefined,
  };
}

export function TenantPortfolio({ tenants, inventoryFor, failures, reading, current, onView,
  open, onConnect, accounts, busy, exportOverview }: {
  tenants: Tenant[];
  inventoryFor: (id: string) => TenantOverviewData | undefined;
  failures: Record<string, string>; reading: string[]; current: string | null;
  onView: Navigate;
  open: (id: string, kind: InventoryDetail) => void;
  onConnect: (t: Customer, openClientId?: string) => void;
  accounts: StoredSignIn[];
  busy: boolean; exportOverview: () => void;
}) {
  const [issuesOnly, setIssuesOnly] = useState(false);
  const { sort, toggle } = useColumnSort<"priority" | "devices" | "noncompliant" | "stale" | "unencrypted" | "conflicts" | "connectors">("priority");
  const rows = tenants.map(tenant => {
    const data = inventoryFor(tenant.id);
    const values = inventoryMetrics(data);
    const items = data?.health?.items;
    const alert = items?.find(h => h.status === "error") ?? items?.find(h => h.status === "warning");
    const pending = reading.includes(tenant.id);
    const failed = failures[tenant.id] || (!pending && !data?.devices.complete ? "Device inventory unavailable" : "");
    const outdated = data && !(Date.now() - Date.parse(data.at) < 86_400_000);
    const priority = failed || alert || data?.health?.error || outdated ? 0 : values.noncompliant || values.stale || values.unencrypted || values.conflicts ? 1
      : values.unknown || values.unreported || values.other || data?.warnings.length || data?.conflicts.warning || !items?.length ? 2 : 3;
    return { tenant, data, pending, failed, alert, priority, outdated, ...values };
  }).filter(row => !issuesOnly || row.priority < 3).sort((a, b) => {
    const left = a[sort.key], right = b[sort.key];
    const byName = a.tenant.name.localeCompare(b.tenant.name);
    if (left == null || right == null) return Number(left == null) - Number(right == null) || byName;
    return (sort.dir === "asc" ? left - right : right - left) || byName;
  });

  return <Panel className="portfolio-health">
    <header>
      <div><h2>Device and connector health</h2>
        <span className="muted">Devices with no check-in in the last {STALE_DEVICE_DAYS} days count as stale. Dashes mean unavailable.</span>
      </div>
      <div className="tenant-tools portfolio-queue">
        <button className="axis-btn" aria-pressed={!issuesOnly} onClick={() => setIssuesOnly(false)}>All in scope</button>
        <button className="axis-btn" aria-pressed={issuesOnly} onClick={() => setIssuesOnly(true)}>Needs attention</button>
        <button className="axis-btn" onClick={exportOverview} disabled={tenants.some(t => reading.includes(t.id))}>Export scope CSV</button>
        <button className="axis-btn" onClick={() => onView("Alerts")}>Alerts →</button>
        <button className="axis-btn" onClick={() => onView("Assessment")}>Assessment →</button>
      </div>
    </header>
    <div className="axis-table-wrap"><table className="axis-table">
      <thead><tr>
        <SortableTh column="priority" label="Tenant · priority" sort={sort} onSort={toggle} />
        <SortableTh column="devices" label="Devices" sort={sort} onSort={toggle} />
        <SortableTh column="noncompliant" label="Noncompliant" sort={sort} onSort={toggle} />
        <SortableTh column="unencrypted" label="Encryption off" sort={sort} onSort={toggle} />
        <SortableTh column="stale" label="Stale" sort={sort} onSort={toggle} />
        <SortableTh column="conflicts" label="Conflicts" sort={sort} onSort={toggle} />
        <SortableTh column="connectors" label="Connectors" sort={sort} onSort={toggle} />
        <th>Workspace</th>
      </tr></thead>
      <tbody>{rows.map(row => {
        const { tenant, data, alert, failed, pending } = row;
        const { id, name } = tenant;
        function count(kind: InventoryDetail, value: number | undefined, label: string) {
          return value == null ? "—" : <button className={"axis-link" + (value && kind !== "" ? " tenant-issue" : "")}
            aria-label={name + " · " + label + " · " + value} onClick={() => open(id, kind)}>{value.toLocaleString()}</button>;
        }
        return <tr key={id}>
          <td><strong title={id}>{name}</strong> {current === id && <span className="tenant-current">Current</span>}
            {!!tenant.tags.length && <small>{tenant.tags.join(" · ")}</small>}
            {pending ? <small>Refreshing…</small> : <>
              {data && <small>Read {new Date(data.at).toLocaleString()}</small>}
              {row.outdated && <small className="tenant-issue">No inventory within 24 hours · Refresh</small>}
              {failed && <><details className="tenant-issue"><summary>{data ? "Partial inventory" : "Inventory unavailable"}</summary>{failed}</details>
                {tenant.summary && <small>Last complete inventory · {new Date(tenant.summary.at).toLocaleString()}</small>}
                <button className="axis-link" disabled={busy} onClick={() => onConnect(tenant)}>Connections</button></>}
              {!!data?.warnings.length && <details><summary>Read warnings</summary>{data.warnings.map((w,i) => <p key={i}>{w}</p>)}</details>}
            </>}
          </td>
          <td>{count("", row.devices, "All devices")}</td>
          <td>{count("noncompliant", row.noncompliant, "Noncompliant")}
            {!!row.other && <small>{count("otherCompliance", row.other, "Other compliance states")} other states</small>}</td>
          <td>{count("unencrypted", row.unencrypted, "Encryption off")}
            {!!row.unreported && <small>{count("unreported", row.unreported, "Encryption unreported")} unreported</small>}</td>
          <td>{count("stale", row.stale, "Stale")}</td>
          <td>{count("conflicts", row.conflicts, "Policy conflicts")}
            {data?.conflicts.warning && <details><summary>Read issue</summary>{data.conflicts.warning}</details>}</td>
          <td>{!data?.health ? "—" : <button className={"axis-link" + (alert ? " tenant-issue" : "")}
            onClick={() => open(id, "health")}>{!data.health.items.length ? "Unable to verify" : alert ? healthTitle(alert) : row.unknown ? "Check coverage" : "View checks"}
            {alert && <small>{alert.detail}</small>}
            {row.connectors != null && row.connectors > 1 && <small>{row.connectors - 1} more alerts</small>}
            {!!row.unknown && <small>{row.unknown} unknown</small>}</button>}
            {data?.health?.error && <details className="tenant-issue"><summary>Connector read failed</summary>{data.health.error}</details>}</td>
          <td><TenantLaunch tenant={{ id, name }} current={current} accounts={accounts} onConnect={onConnect} disabled={busy} /></td>
        </tr>;
      })}</tbody>
    </table></div>
    {!rows.length && <p className="axis-panel-padded muted">{reading.length ? "Reading inventory…" : "No device or connector issues found in this scope."}</p>}
  </Panel>;
}
