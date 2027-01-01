import { useCallback, useMemo, useState } from "react";
import { invalidateInventories, useCachedInventory, useInventory } from "../../hooks/useInventory";
import { RefreshIcon } from "../ui/PageChrome";
import { fetchAppInstallHealth, fetchPolicyHealth, fetchDeploymentStatus } from "../../lib/tauri";
import { formatRelative } from "./shared";

type Row = Record<string, unknown>;
type Counts = Record<string, number>;
const policyKinds = ["configurationPolicy", "deviceConfiguration", "groupPolicyConfiguration", "windowsUpdate:rings"];
const problems = new Set(["Failed", "Error", "Uninstall failed", "Noncompliant", "Conflict"]);
const family = (kind: string) => kind === "mobileApp" ? "app-health" :
  kind === "compliancePolicy" ? "compliance-health" : "configuration-health";
const reportKey = (kind: string, id: string, reportKind = kind) => family(kind) + ":" + reportKind + ":" + id;

export function hasDeploymentStatus(kind: string) {
  return kind === "mobileApp" || policyKinds.includes(kind);
}

export function refreshDeployment(kind: string, id?: string) {
  if (!hasDeploymentStatus(kind) && kind !== "compliancePolicy") return;
  const prefix = family(kind) + ":";
  invalidateInventories(key => typeof key === "string" && key.startsWith(prefix) &&
    (!id || key === prefix + "summary" || key.endsWith(":" + id)));
}

function ReportError({ title, error, queryKey }: { title: string; error: string; queryKey: string }) {
  return <div className="axis-alert axis-alert-warning deployment-notice" role="alert">
    <details><summary>{title}</summary>{error}</details>
    <button type="button" className="axis-btn" onClick={() => invalidateInventories(key => key === queryKey)}>Retry</button>
  </div>;
}

export function useDeploymentSummary(kind: string, enabled = true) {
  const app = kind === "mobileApp";
  const compliance = kind === "compliancePolicy";
  const summaryKey = family(kind) + ":summary";
  const loadPolicies = useCallback(() => fetchPolicyHealth(compliance), [compliance]);
  const apps = useInventory(fetchAppInstallHealth, app, enabled, summaryKey);
  const policies = useInventory(loadPolicies, compliance || policyKinds.includes(kind), enabled, summaryKey);
  const { loading, error, fetchedAt } = app ? apps : policies;
  const byId = useMemo(() => {
    const index = new Map<string, Counts>();
    for (const row of apps.items) {
      if (row.appId) index.set(row.appId.toLowerCase(), {
        Installed: row.installed, Failed: row.failed, Pending: row.pending,
        "Not installed": row.notInstalled, "Not applicable": row.notApplicable,
      });
    }
    for (const row of policies.items) {
      if (row.policyId) index.set(row.policyId.toLowerCase(), {
        [compliance ? "Compliant" : "Succeeded"]: row.compliant, Noncompliant: row.noncompliant, Error: row.error,
        Conflict: row.conflict, "Not applicable": row.notApplicable,
      });
    }
    return index;
  }, [apps.items, policies.items, compliance]);

  function line(id: string) {
    if (!hasDeploymentStatus(kind) && !compliance) return null;
    const counts = byId.get(id.toLowerCase());
    if (counts) return <DeploymentLine counts={counts} at={fetchedAt} />;
    return compliance ? null : <CachedReportLine kind={kind} id={id} />;
  }
  const notice = error && !loading && (
    <ReportError title={app ? "Install summaries unavailable" : "Policy summaries unavailable"} error={error} queryKey={summaryKey} />
  );
  return { byId, line, notice, loading, fetchedAt };
}

const appStates: Record<string, string> = {
  "1": "Installed", installed: "Installed", "2": "Failed", failed: "Failed",
  "3": "Not installed", notinstalled: "Not installed", "4": "Uninstall failed", uninstallfailed: "Uninstall failed",
  "5": "Pending", pendinginstall: "Pending", installpending: "Pending", pending: "Pending", installing: "Pending",
  "-1": "Not applicable", notapplicable: "Not applicable", "99": "Unknown", unknown: "Unknown",
};
const policyStates: Record<string, string> = {
  "0": "Unknown", "1": "Not applicable", "2": "Succeeded", "3": "Remediated",
  "4": "Noncompliant", "5": "Error", "6": "Conflict", "7": "Not assigned",
  success: "Succeeded", succeeded: "Succeeded", compliant: "Succeeded", noncompliant: "Noncompliant",
  error: "Error", conflict: "Conflict", notapplicable: "Not applicable", pending: "Pending",
};

function stateLabel(row: Row, app: boolean) {
  const values = app ? [row.AppInstallState_loc, row.InstallState_loc, row.AppInstallState, row.InstallState]
    : [row.ReportStatus_loc, row.PolicyStatus_loc, row.PolicyStatus, row.ReportStatus];
  const states = app ? appStates : policyStates;
  const labels = values.map(value => String(value ?? "").trim()).filter(Boolean);
  // Keep the sign of resultantAppState (-1 is not applicable, 1 is installed).
  const numeric = (value: string) => /^-?\d+$/.test(value);
  for (const label of labels.sort((a, b) => Number(numeric(a)) - Number(numeric(b)))) {
    const key = numeric(label) ? label : label.replace(/[ _-]/g, "").toLowerCase();
    if (Object.prototype.hasOwnProperty.call(states, key)) return states[key];
  }
  return labels.length ? numeric(labels[0]) ? "Unknown (" + labels[0] + ")" : labels[0] : "Unknown";
}

function tone(label: string) {
  if (["Installed", "Succeeded", "Compliant", "Remediated"].includes(label)) return "success";
  if (["Conflict", "Pending", "In grace period"].includes(label)) return "warning";
  return problems.has(label) ? "danger" : "neutral";
}

function countLabel(label: string, count: number) {
  return count !== 1 && (label === "Error" || label === "Conflict") ? label + "s" : label;
}

function reportCounts(labels: string[], app: boolean): Counts {
  if (!labels.length) return {};
  const states = app ? ["Installed", "Failed", "Pending", "Not installed", "Not applicable"] :
    ["Succeeded", "Noncompliant", "Error", "Conflict", "Not applicable"];
  const counts = new Map<string, number>(states.map(label => [label, 0] as const));
  for (const label of labels) counts.set(label, (counts.get(label) ?? 0) + 1);
  return Object.fromEntries(counts);
}

function CachedReportLine({ kind, id }: { kind: string; id: string }) {
  const report = useCachedInventory<Row>(reportKey(kind, id));
  const app = kind === "mobileApp";
  const counts = useMemo(() => report?.items.length
    ? reportCounts(report.items.map(row => stateLabel(row, app)), app) : null, [report?.items, app]);
  return counts && report ? <DeploymentLine counts={counts} at={report.fetchedAt} source="Device reports" />
    : app ? <span className="muted" title="No install summary available">—</span> : null;
}

function DeploymentLine({ counts, at, source = "Device summary" }: { counts: Counts; at: string | null; source?: string }) {
  const entries = Object.entries(counts);
  const active = entries.filter(([, count]) => count > 0);
  const title = [source, ...entries.map(([label, n]) => label + " " + n), at && "Read " + formatRelative(at)];
  const summary = title.filter(Boolean).join(" · ");
  const primary = (active.find(([label]) => problems.has(label)) ?? active[0])?.[0];
  return <small className="deployment-line" title={summary} aria-label={summary}>
    {active.length ? active.map(([label, count]) =>
      <span key={label} data-tone={tone(label)} data-primary={label === primary}>
        {count.toLocaleString()} {countLabel(label, count).toLowerCase()}
      </span>
    ) : "0 devices"}
  </small>;
}

export function DeploymentCount({ label, count, active, onClick }: {
  label: string; count: number; active: boolean; onClick: () => void;
}) {
  return <button type="button" className="deployment-count" data-tone={count ? tone(label) : "empty"}
    aria-pressed={active} onClick={onClick}>
    <strong>{count.toLocaleString()}</strong>
    <span>{countLabel(label, count)}</span>
  </button>;
}

export function DeploymentStatus({ kind, id, details, open }: {
  kind: string; id: string; details: boolean; open: () => void;
}) {
  const app = kind === "mobileApp";
  const summary = useDeploymentSummary(kind);
  const counts = summary.byId.get(id.toLowerCase());
  const [users, setUsers] = useState(false);
  const [filter, setFilter] = useState("");
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(100);
  const [raw, setRaw] = useState(false);
  const showUsers = users && details;
  const reportKind = showUsers ? "mobileAppUsers" : kind;
  const load = useCallback(() => fetchDeploymentStatus(reportKind, id), [id, reportKind]);
  const queryKey = reportKey(kind, id, reportKind);
  const report = useInventory(load, details || (!counts && !summary.loading), true, queryKey);
  const rows = useMemo(() => report.items.map(row => ({ row, label: showUsers ? "" : stateLabel(row, app) }))
    .sort((a, b) => showUsers ? Number(b.row.FailedCount ?? 0) - Number(a.row.FailedCount ?? 0) :
      Number(problems.has(b.label)) - Number(problems.has(a.label)) ||
      String(a.row.DeviceName ?? "").localeCompare(String(b.row.DeviceName ?? ""))), [report.items, app, showUsers]);
  const reported = useMemo<Counts>(() => showUsers ? {} : reportCounts(rows.map(row => row.label), app), [app, rows, showUsers]);
  const loaded = !!report.fetchedAt && !report.error;
  const displayed = details && !showUsers && loaded ? reported : counts ?? reported;
  const differs = details && !showUsers && loaded && counts &&
    Object.entries(counts).some(([label, count]) => count !== (reported[label] ?? 0));
  const needle = query.trim().toLowerCase();
  const visible = !details || (!filter && !needle) ? rows : rows.filter(({ row, label }) => (!filter || label === filter) &&
    (!needle || [row.DeviceName, row.DeviceId, row.IntuneDeviceId, row.UPN, row.UserPrincipalName, row.UserName,
      row.AppVersion, row.HexErrorCode, row.ErrorCode, row.AppInstallStateDetails_loc, row.InstallStateDetail_loc,
      row.AppInstallStateDetails, row.InstallStateDetail, label].join(" ").toLowerCase().includes(needle)));
  function inspect(label: string, userReport = false) {
    setUsers(userReport);
    setFilter(label);
    setQuery("");
    setLimit(100);
    setRaw(false);
    open();
  }
  const reading = report.loading || (!details && summary.loading);
  const at = !details && counts ? summary.fetchedAt : loaded ? report.fetchedAt : null;
  return <section className="axis-panel deployment-status" aria-label={app ? "App install status" : "Policy deployment"}>
    <div className="deployment-heading">
      <h2>{app ? "App install status" : "Policy deployment"}</h2>
      {reading ? <small role="status">Reading…</small> : at && <small title={new Date(at).toLocaleString()}>Read {formatRelative(at)}</small>}
      <div className="deployment-actions">
        <button type="button" className="overview-link" aria-pressed={details && !showUsers && !filter} onClick={() => inspect("")}>
          {details && !showUsers && loaded ? "All reports (" + rows.length + ")" : "View devices"}
        </button>
        {app && <button type="button" className="overview-link" aria-pressed={showUsers} onClick={() => inspect("", true)}>Users</button>}
        {details && <button type="button" className="axis-btn axis-btn-icon axis-btn-ghost" aria-label="Refresh report"
          title="Refresh report" onClick={() => refreshDeployment(kind, id)} disabled={reading}><RefreshIcon /></button>}
      </div>
    </div>
    {!showUsers && Object.keys(displayed).length > 0 && <div className="deployment-counts">
      {Object.entries(displayed).map(([label, count]) =>
        <DeploymentCount key={label} label={label} count={count} active={details && filter === label}
          onClick={() => inspect(details && filter === label ? "" : label)} />)}
    </div>}
    {report.error && !reading && <ReportError title={showUsers ? "User report unavailable" : "Device report unavailable"}
      error={report.error} queryKey={queryKey} />}
    {differs && <p className="muted" role="status">These counts use the individual check-ins below. Intune’s device summary differs and may update separately.</p>}
    {!reading && !report.error && !Object.keys(displayed).length && !showUsers && <p className="muted">Intune returned no individual device reports.</p>}
    {details && loaded && <>
      <div className="tenant-tools">
        <input className="axis-input" type="search" aria-label="Search deployment results" value={query}
          placeholder={showUsers ? "Search users…" : "Device, user, status or error…"} onChange={e => { setQuery(e.target.value); setLimit(100); }} />
        <span className="muted">{visible.length} of {rows.length} {showUsers ? "users" : "reports"}{filter && " · " + filter}</span>
        {(filter || query) && <button type="button" className="overview-link" onClick={() => inspect("", showUsers)}>Clear filters</button>}
      </div>
      {visible.length ? <div className="axis-table-wrap"><table className="axis-table">
        <thead><tr>{showUsers ? <>
          <th>User</th><th>Installed</th><th>Failed</th><th>Pending</th><th>Not installed</th><th>Not applicable</th>
        </> : <>
          <th>Device</th><th>User</th><th>Status</th>{app && <><th>Version</th><th>Error / detail</th></>}<th>Last report</th>
        </>}</tr></thead>
        <tbody>{visible.slice(0, limit).map(({ row, label }, index) => {
          const user = String(row.UserPrincipalName || row.UPN || row.UserName || "—");
          const deviceId = String(row.IntuneDeviceId || row.DeviceId || "");
          const last = String(row.LastModifiedDateTime || row.PspdpuLastModifiedTimeUtc || "");
          const error = String(row.HexErrorCode || row.ErrorCode || "");
          return <tr key={index}>{showUsers ? <>
            <td>{user}</td>
            {["InstalledCount", "FailedCount", "PendingInstallCount", "NotInstalledCount", "NotApplicableCount"]
              .map(key => <td key={key}>{String(row[key] ?? "—")}</td>)}
          </> : <>
            <td title={[row.Manufacturer, row.Model, row.SerialNumber, deviceId].filter(Boolean).join(" · ")}>{String(row.DeviceName || deviceId || "Unknown device")}
              {app && row.Platform != null && <small>{String(row.Platform)}</small>}</td>
            <td>{user}</td>
            <td><span className={"axis-pill axis-pill-" + tone(label)}>{label}</span></td>
            {app && <><td>{String(row.AppVersion || "—")}</td>
              <td>{[!/^0(x0+)?$/i.test(error) && error, row.AppInstallStateDetails_loc || row.InstallStateDetail_loc ||
                row.AppInstallStateDetails || row.InstallStateDetail].filter(Boolean).join(" · ") || "—"}</td></>}
            <td title={last}>{last ? formatRelative(last) : "—"}</td>
          </>}</tr>;
        })}</tbody>
      </table></div> : (rows.length > 0 || showUsers) && <p className="muted">{rows.length ? "No matching reports." : "No users have reported yet."}</p>}
      {visible.length > limit && <button className="axis-btn" onClick={() => setLimit(limit + 100)}>Show more · {visible.length - limit} remaining</button>}
      <details open={raw} onToggle={e => setRaw(e.currentTarget.open)}>
        <summary>Report JSON</summary>{raw && <pre className="inspector-code">{JSON.stringify(report.items, null, 2)}</pre>}
      </details>
    </>}
  </section>;
}
