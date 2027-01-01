import { useEffect, useMemo, useState } from "react";
import { useSessionRequest } from "../../hooks/useSessionRequest";
import { fetchCompliancePolicySettings, fetchCompliancePolicyStatus } from "../../lib/tauri";
import {
  clearCachedObject,
  readCachedComplianceStatus,
  writeCachedComplianceStatus,
} from "../../lib/inspectorCache";
import type {
  ComplianceDeviceStatus,
  ComplianceDeviceStatusOverview,
  CompliancePolicyStatusReport,
  ComplianceSettingStatusSummary,
  ComplianceUserStatus,
} from "../../types/inventory";
import { formatRelative } from "./shared";
import { DeploymentCount, useDeploymentSummary } from "./DeploymentStatus";

/** Intune portal wording for Graph complianceStatus. */
const STATUS_LABELS: Record<string, string> = {
  compliant: "Compliant",
  noncompliant: "Noncompliant",
  error: "Error",
  conflict: "Conflict",
  notapplicable: "Not applicable",
  unknown: "Not evaluated",
  pending: "Pending",
  remediated: "Remediated",
  notassigned: "Not assigned",
  ingraceperiod: "In grace period",
};

function statusKey(value?: string | null): string {
  const state = (value ?? "unknown").replace(/[^a-zA-Z]/g, "").toLowerCase();
  if (state === "success") return "compliant";
  if (state === "failed") return "noncompliant";
  if (state === "notevaluated") return "unknown";
  return state;
}

function statusLabel(value?: string | null): string {
  return STATUS_LABELS[statusKey(value)] ?? "Not evaluated";
}

function statusPillClass(value?: string | null): string {
  const key = statusKey(value);
  if (key === "compliant" || key === "remediated" || key === "success") {
    return "axis-pill axis-pill-success";
  }
  if (key === "noncompliant" || key === "failed" || key === "error") {
    return "axis-pill axis-pill-danger";
  }
  if (key === "conflict" || key === "ingraceperiod") {
    return "axis-pill axis-pill-warning";
  }
  return "axis-pill";
}

function ComplianceCounts({
  overview,
  active,
  onSelect,
}: {
  overview: ComplianceDeviceStatusOverview;
  active: string | null;
  onSelect: (key: string | null) => void;
}) {
  const items = [
    ["compliant", "Compliant", overview.successCount],
    ["noncompliant", "Noncompliant", overview.failedCount],
    ["error", "Error", overview.errorCount],
    ["conflict", "Conflict", overview.conflictCount],
    ["notapplicable", "Not applicable", overview.notApplicableCount],
    ["pending", "Pending", overview.pendingCount],
    ["unknown", "Not evaluated", overview.unknownDeviceCount],
    ["ingraceperiod", "In grace period", overview.inGracePeriodCount],
  ] as const;
  const visible = items.filter(([, , count]) => typeof count === "number" && count >= 0);
  if (!visible.length) return null;
  return (
    <div className="deployment-counts">
      {visible.map(([key, label, count]) => count != null &&
        <DeploymentCount key={key} label={label} count={count} active={active === key}
          onClick={() => onSelect(active === key ? null : key)} />)}
    </div>
  );
}

export function CompliancePolicyStatus({ policyId, summary, overviewOnly, open }: {
  policyId: string;
  summary: ComplianceDeviceStatusOverview | null;
  overviewOnly: boolean;
  open: () => void;
}) {
  const [report, setReport] = useState<CompliancePolicyStatusReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string | null>(null);
  const [limit, setLimit] = useState(100);
  const [pane, setPane] = useState<"devices" | "users" | "settings">("devices");
  const [generating, setGenerating] = useState(false);

  const beginRead = useSessionRequest(policyId);
  async function load() {
    const current = beginRead();
    if (!current()) return;
    setLoading(true);
    setError(null);
    try {
      const response = await fetchCompliancePolicyStatus(policyId);
      if (!current()) return;
      if (!response.report) throw new Error(response.error || "Compliance status unavailable.");
      writeCachedComplianceStatus(policyId, response.report);
      setReport(response.report);
      setError(response.error);
    } catch (err) {
      if (!current()) return;
      clearCachedObject("compliancePolicy", policyId);
      setReport(null);
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (current()) setLoading(false);
    }
  }

  async function loadSettings(generate: boolean) {
    if (!report || loading || generating) return;
    const current = beginRead();
    if (!current()) return;
    setGenerating(true);
    try {
      const [settings, settingsReport] = await fetchCompliancePolicySettings(policyId, generate);
      if (!current()) return;
      const next = { ...report, settings, settingsReport, settingsError: undefined };
      writeCachedComplianceStatus(policyId, next);
      setReport(next);
    } catch (err) {
      if (current()) setReport({ ...report, settingsError: err instanceof Error ? err.message : String(err) });
    } finally {
      if (current()) setGenerating(false);
    }
  }

  useEffect(() => {
    if (overviewOnly || report || loading) return;
    setReport(readCachedComplianceStatus(policyId));
    void load();
  }, [policyId, overviewOnly]);

  const users = report?.users ?? [];
  const settings = report?.settings ?? [];
  const settingsStatus = (report?.settingsReport?.status ?? "missing").toLowerCase();
  const settingsReady = settingsStatus === "completed";
  const settingsBusy = generating || (!report?.settingsError && (settingsStatus === "inprogress" || settingsStatus === "notstarted"));
  const showUsers = users.length > 0 || !!report?.userError;
  useEffect(() => { setLimit(100); }, [pane, statusFilter, query]);

  useEffect(() => {
    if (overviewOnly || pane !== "settings" || !settingsBusy || generating || loading || error) return;
    const timer = window.setTimeout(() => void loadSettings(false), 3000);
    return () => window.clearTimeout(timer);
  }, [generating, loading, error, policyId, report, settingsBusy, overviewOnly, pane]);

  const filteredDevices = useMemo(() => {
    const rows = report?.devices ?? [];
    const needle = query.trim().toLowerCase();
    return rows.filter((row) => {
      if (statusFilter && statusKey(row.status) !== statusFilter) return false;
      if (!needle) return true;
      return [
        row.deviceDisplayName,
        row.userPrincipalName,
        row.userName,
        row.deviceModel,
        statusLabel(row.status),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(needle);
    });
  }, [query, report?.devices, statusFilter]);

  const filteredUsers = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return users;
    return users.filter((row) =>
      [row.userDisplayName, row.userPrincipalName, statusLabel(row.status)]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(needle),
    );
  }, [query, users]);

  const filteredSettings = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return settings;
    return settings.filter((row) =>
      [row.settingName, row.platformType].filter(Boolean).join(" ").toLowerCase().includes(needle),
    );
  }, [query, settings]);

  const direct = [report?.overview, summary].find(value => value && Object.entries(value).some(
    ([key, count]) => key.endsWith("Count") && typeof count === "number" && count >= 0,
  ));
  const bulk = useDeploymentSummary("compliancePolicy", !direct);
  const counts = bulk.byId.get(policyId.toLowerCase());
  const overview: ComplianceDeviceStatusOverview | undefined = direct ?? (counts && {
    successCount: counts.Compliant, failedCount: counts.Noncompliant, conflictCount: counts.Conflict,
    errorCount: counts.Error, notApplicableCount: counts["Not applicable"],
  });
  if (overviewOnly) {
    function inspect(key: string | null) {
      setStatusFilter(key);
      setQuery("");
      setPane("devices");
      open();
    }
    return <section className="axis-panel deployment-status">
      <div className="deployment-heading">
        <h2>Device compliance</h2>
        {overview?.lastUpdateDateTime && <small>Updated {formatRelative(overview.lastUpdateDateTime)}</small>}
        <div className="deployment-actions">
          <button type="button" className="overview-link" onClick={() => inspect(null)}>View devices</button>
        </div>
      </div>
      {overview ? <ComplianceCounts overview={overview} active={null} onSelect={inspect} />
        : <p className="muted">{bulk.loading ? "Reading compliance…" : "Summary unavailable. Select View devices for individual results."}</p>}
    </section>;
  }
  const deviceError = error || report?.deviceError || null;
  const userError = error || report?.userError || null;
  const matches = pane === "devices" ? filteredDevices.length : pane === "users" ? filteredUsers.length : 0;
  return (
    <section className="axis-panel deployment-status">
      <div className="device-toolbar">
        <div>
          <p className="muted" style={{ margin: 0 }}>
            Device compliance against this policy, from Graph. Assign the policy and wait for a
            client check-in.
          </p>
        </div>
        <button type="button" className="axis-btn" disabled={loading || generating} onClick={() => void load()}>
          {loading ? "Loading…" : "Refresh"}
        </button>
      </div>
      <div className="tab-row" style={{ marginTop: "0.75rem" }}>
        <button
          type="button"
          className={`tab-btn${pane === "devices" ? " active" : ""}`}
          onClick={() => setPane("devices")}
        >
          Devices {report && !deviceError && "(" + report.devices.length + ")"}
        </button>
        {showUsers ? (
          <button
            type="button"
            className={`tab-btn${pane === "users" ? " active" : ""}`}
            onClick={() => setPane("users")}
          >
            Users {!userError && "(" + users.length + ")"}
          </button>
        ) : null}
        <button
          type="button"
          className={`tab-btn${pane === "settings" ? " active" : ""}`}
          onClick={() => setPane("settings")}
        >
          Settings{settingsReady ? ` (${settings.length})` : ""}
        </button>
      </div>
      {pane === "devices" && overview ? (
        <ComplianceCounts
          overview={overview}
          active={statusFilter}
          onSelect={key => { setStatusFilter(key); setQuery(""); }}
        />
      ) : null}
      {pane === "devices" && report && !deviceError && (statusFilter || query.trim()) && (
        <div className="tenant-tools">
          <span className="muted" role="status">
            {filteredDevices.length} of {report.devices.length} device reports{statusFilter && " · " + statusLabel(statusFilter)}
          </span>
          <button type="button" className="overview-link" onClick={() => { setStatusFilter(null); setQuery(""); }}>
            Clear filters
          </button>
        </div>
      )}
      <label className="device-field" style={{ marginTop: "0.75rem" }}>
        {pane === "users" ? "Filter users" : pane === "settings" ? "Filter settings" : "Filter devices"}
        <input
          className="axis-input"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={
            pane === "users"
              ? "User, status…"
              : pane === "settings"
                ? "Setting name…"
                : "Device, user, status…"
          }
        />
      </label>
      {error ? <div className="axis-alert axis-alert-danger">{error}</div> : null}
      {pane === "devices" && report?.deviceError && <div className="axis-alert axis-alert-danger">{report.deviceError}</div>}
      {pane === "users" && report?.userError && <div className="axis-alert axis-alert-danger">{report.userError}</div>}
      {pane === "settings" && report?.settingsError && <div className="axis-alert axis-alert-danger">{report.settingsError}</div>}
      {loading && !report ? <p className="muted">Loading compliance status…</p> : null}
      {pane === "users" ? (
        <UserTable loading={loading} error={userError} rows={filteredUsers.slice(0, limit)} />
      ) : pane === "settings" ? (
        <SettingsPane
          loading={loading || !report}
          generating={settingsBusy}
          error={report?.settingsError ?? error}
          status={settingsStatus}
          lastRefresh={report?.settingsReport?.lastRefreshDateTime}
          rows={filteredSettings}
          onGenerate={() => void loadSettings(true)}
        />
      ) : (
        <DeviceTable loading={loading} error={deviceError} rows={filteredDevices.slice(0, limit)} filtered={!!statusFilter || !!query.trim()} />
      )}
      {matches > limit && <button type="button" className="axis-btn" onClick={() => setLimit(value => value + 100)}>
        Show more · {matches - limit} remaining
      </button>}
    </section>
  );
}

function DeviceTable({
  loading,
  error,
  rows,
  filtered,
}: {
  loading: boolean;
  error: string | null;
  rows: ComplianceDeviceStatus[];
  filtered: boolean;
}) {
  if (!loading && !error && rows.length === 0) {
    return (
      <p className="muted">
        {filtered ? "No devices match these filters." : "No devices have reported against this policy yet."}
      </p>
    );
  }
  if (rows.length === 0) return null;
  return (
    <div className="axis-table-wrap" style={{ marginTop: "0.75rem" }}>
      <table className="axis-table">
        <thead>
          <tr>
            <th>Device</th>
            <th>User</th>
            <th>Status</th>
            <th>Reported</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={row.id ?? `${row.deviceId ?? row.deviceDisplayName ?? "device"}:${index}`}>
              <td>
                <div>{row.deviceDisplayName?.trim() || "Unknown device"}</div>
                {row.deviceModel ? (
                  <div className="muted" style={{ fontSize: "0.75rem" }}>
                    {row.deviceModel}
                  </div>
                ) : null}
              </td>
              <td>{row.userPrincipalName?.trim() || row.userName?.trim() || "—"}</td>
              <td>
                <span className={statusPillClass(row.status)}>{statusLabel(row.status)}</span>
              </td>
              <td title={row.lastReportedDateTime ?? undefined}>
                {formatRelative(row.lastReportedDateTime)}
                {row.complianceGracePeriodExpirationDateTime ? (
                  <div className="muted" style={{ fontSize: "0.75rem" }}>
                    Grace ends {formatRelative(row.complianceGracePeriodExpirationDateTime)}
                  </div>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function UserTable({
  loading,
  error,
  rows,
}: {
  loading: boolean;
  error: string | null;
  rows: ComplianceUserStatus[];
}) {
  if (!loading && !error && rows.length === 0) {
    return <p className="muted">No user status yet.</p>;
  }
  if (rows.length === 0) return null;
  return (
    <div className="axis-table-wrap" style={{ marginTop: "0.75rem" }}>
      <table className="axis-table">
        <thead>
          <tr>
            <th>User</th>
            <th>Devices</th>
            <th>Status</th>
            <th>Reported</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={row.id ?? `${row.userPrincipalName ?? "user"}:${index}`}>
              <td>
                <div>{row.userDisplayName?.trim() || row.userPrincipalName?.trim() || "—"}</div>
                {row.userDisplayName && row.userPrincipalName ? (
                  <div className="muted" style={{ fontSize: "0.75rem" }}>
                    {row.userPrincipalName}
                  </div>
                ) : null}
              </td>
              <td>{row.devicesCount ?? "—"}</td>
              <td>
                <span className={statusPillClass(row.status)}>{statusLabel(row.status)}</span>
              </td>
              <td title={row.lastReportedDateTime ?? undefined}>
                {formatRelative(row.lastReportedDateTime)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SettingsPane({
  loading,
  generating,
  error,
  status,
  lastRefresh,
  rows,
  onGenerate,
}: {
  loading: boolean;
  generating: boolean;
  error: string | null;
  status: string;
  lastRefresh?: string | null;
  rows: ComplianceSettingStatusSummary[];
  onGenerate: () => void;
}) {
  return (
    <div>
      <div className="device-toolbar" style={{ marginTop: "0.75rem" }}>
        <p className="muted" style={{ margin: 0 }}>
          Per-setting compliance from Intune’s cached report. This is the same Generate report
          action as the portal.
        </p>
        <button
          type="button"
          className="axis-btn axis-btn-primary"
          disabled={generating || loading}
          onClick={onGenerate}
        >
          {generating ? "Generating…" : rows.length ? "Regenerate report" : "Generate report"}
        </button>
      </div>
      {lastRefresh ? (
        <p className="muted" style={{ margin: "0.5rem 0 0", fontSize: "0.75rem" }}>
          Last refresh {formatRelative(lastRefresh)}
        </p>
      ) : null}
      {generating ? (
        <p className="muted">Intune is generating the setting report…</p>
      ) : status === "failed" ? (
        <p className="muted">The last report failed. Generate it again to retry.</p>
      ) : !loading && !error && rows.length === 0 ? (
        <p className="muted">No setting report yet. Generate a report to see the breakdown.</p>
      ) : rows.length ? (
        <div className="axis-table-wrap" style={{ marginTop: "0.75rem" }}>
          <table className="axis-table">
            <thead>
              <tr>
                <th>Setting</th>
                <th>Compliant</th>
                <th>Noncompliant</th>
                <th>Not evaluated</th>
                <th>Error</th>
                <th>Not applicable</th>
                <th>Other</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => (
                <tr key={row.settingId ?? `${row.settingName ?? "setting"}:${index}`}>
                  <td>{row.settingName?.trim() || "Setting"}</td>
                  <td>{row.numberOfCompliantDevices ?? 0}</td>
                  <td>{row.numberOfNonCompliantDevices ?? 0}</td>
                  <td>{row.numberOfUnknownDevices ?? 0}</td>
                  <td>{row.numberOfErrorDevices ?? 0}</td>
                  <td>{row.numberOfNotApplicableDevices ?? 0}</td>
                  <td>{row.numberOfOtherDevices ?? 0}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
