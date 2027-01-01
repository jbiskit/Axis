import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { saveTextFile } from "../lib/tauri";
import { SelectCheckbox, useCheckedIds } from "./workbench/PolicyBulkAssign";
import { STALE_DEVICE_DAYS, type ManagedDeviceSummary } from "../types/glance";
import {
  compareBool,
  compareIso,
  compareText,
  sortRows,
} from "../lib/listSelection";
import { PageHeader } from "./ui/PageChrome";
import { SortableTh, useColumnSort, WorkspaceSplit } from "./workbench/shared";

const STALE_SYNC_MS = STALE_DEVICE_DAYS * 24 * 60 * 60 * 1000;

const ATTENTION = {
  "": "All",
  attention: "Needs attention",
  noncompliant: "Noncompliant",
  complianceError: "Compliance errors",
  unencrypted: "Unencrypted",
  stale: "Stale check-ins",
  compliant: "Compliant",
  unreported: "Encryption unreported",
  otherCompliance: "Other compliance states",
} as const;
export type AttentionFilter = keyof typeof ATTENTION;
const QUICK_FILTERS: AttentionFilter[] = ["", "attention", "noncompliant", "complianceError", "unencrypted", "stale"];

export function attentionFromSearch(value: string | null): AttentionFilter {
  return value && Object.prototype.hasOwnProperty.call(ATTENTION, value) ? value as AttentionFilter : "";
}

const DEVICE_SORTS = {
  issues: "Issues first", name: "Name", user: "User", os: "OS", compliance: "Compliance",
  lastCheckIn: "Last check-in", model: "Model", encrypted: "Encryption",
};

function complianceKey(state?: string | null) {
  return (state ?? "").trim().toLowerCase().replace(/[_ ]/g, "");
}

function complianceClass(state: string | null | undefined): string {
  const value = complianceKey(state);
  if (value === "compliant") return "axis-pill axis-pill-success";
  if (value === "noncompliant" || value === "error" || value === "failed") return "axis-pill axis-pill-danger";
  if (value === "ingraceperiod") return "axis-pill axis-pill-warning";
  return "axis-pill";
}

export function checkInTime(iso?: string | null): string {
  return iso && Number.isFinite(Date.parse(iso)) ? new Date(iso).toLocaleString() : "Unknown";
}

function formatRelative(iso?: string | null): string {
  if (!iso) return "Never";
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return "—";
  const delta = Date.now() - then;
  const minutes = Math.floor(delta / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(iso).toLocaleDateString();
}

function isNoncompliant(device: ManagedDeviceSummary): boolean {
  return complianceKey(device.complianceState) === "noncompliant";
}

function isStaleSync(device: ManagedDeviceSummary, now = Date.now()): boolean {
  if (device.staleAtCollection != null) return device.staleAtCollection;
  if (!device.lastSyncDateTime) return true;
  const then = Date.parse(device.lastSyncDateTime);
  if (Number.isNaN(then)) return true;
  return now - then > STALE_SYNC_MS;
}

function isUnencrypted(device: ManagedDeviceSummary): boolean {
  return device.isEncrypted === false;
}

function issueRank(device: ManagedDeviceSummary, now: number): number {
  if (isNoncompliant(device)) return 4;
  if (["error", "failed"].includes(complianceKey(device.complianceState))) return 3;
  if (isUnencrypted(device)) return 2;
  return isStaleSync(device, now) ? 1 : 0;
}

function matchesAttention(device: ManagedDeviceSummary, filter: AttentionFilter, now: number): boolean {
  switch (filter) {
    case "compliant": return complianceKey(device.complianceState) === "compliant";
    case "noncompliant": return isNoncompliant(device);
    case "complianceError": return ["error", "failed"].includes(complianceKey(device.complianceState));
    case "otherCompliance": return !isNoncompliant(device) && complianceKey(device.complianceState) !== "compliant";
    case "unreported": return device.isEncrypted == null;
    case "stale": return isStaleSync(device, now);
    case "unencrypted": return isUnencrypted(device);
    case "attention": return issueRank(device, now) > 0;
    default: return true;
  }
}

export function DevicesList({
  devices,
  loading,
  error,
  truncated,
  fetchedAt,
  onRefresh,
  onSelect,
  selectedId,
  inspector,
  onInitialSelect,
  compact = false,
  initialAttention = "",
  snapshot,
}: {
  devices: ManagedDeviceSummary[];
  loading: boolean;
  error: string | null;
  truncated: boolean;
  fetchedAt: string | null;
  onRefresh: () => void;
  onSelect?: (deviceId: string) => void;
  selectedId?: string | null;
  inspector?: ReactNode;
  onInitialSelect?: (deviceId: string) => void;
  compact?: boolean;
  initialAttention?: AttentionFilter;
  snapshot?: "all" | "compliance" | "sync" | "encryption";
}) {
  const review = onInitialSelect != null;
  const [exportError, setExportError] = useState<string | null>(null);
  const all = !snapshot || snapshot === "all";
  const compliance = all || snapshot === "compliance";
  const sync = all || snapshot === "sync";
  const encryption = all || snapshot === "encryption";
  const [query, setQuery] = useState("");
  const [osFilter, setOsFilter] = useState("all");
  const [complianceFilter, setComplianceFilter] = useState("all");
  const [attentionFilter, setAttentionFilter] = useState<AttentionFilter>(initialAttention);
  const [limit, setLimit] = useState(500);
  const { sort, toggle: toggleSort } = useColumnSort<keyof typeof DEVICE_SORTS>(review ? "issues" : "name");
  const now = useMemo(() => Date.now(), [devices]);

  const osOptions = useMemo(() => {
    const values = new Set(
      devices.map((device) => device.operatingSystem?.trim() || "Unknown"),
    );
    return ["all", ...[...values].sort()];
  }, [devices]);

  const complianceOptions = useMemo(() => {
    const values = new Set(
      devices.map((device) => device.complianceState?.trim() || "Unknown"),
    );
    return ["all", ...[...values].sort()];
  }, [devices]);

  const matching = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return devices.filter((device) => {
      if (
        osFilter !== "all" &&
        (device.operatingSystem?.trim() || "Unknown") !== osFilter
      ) {
        return false;
      }
      if (
        complianceFilter !== "all" &&
        (device.complianceState?.trim() || "Unknown") !== complianceFilter
      ) {
        return false;
      }
      if (!needle) return true;
      const haystack = [
        device.deviceName,
        device.id,
        device.userPrincipalName,
        device.operatingSystem,
        device.osVersion,
        device.model,
        device.manufacturer,
        device.complianceState,
        device.managementAgent,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(needle);
    });
  }, [complianceFilter, devices, osFilter, query]);

  const counts = useMemo(() => review ? QUICK_FILTERS.map((key) => ({
    key, count: matching.filter((device) => matchesAttention(device, key, now)).length,
  })) : [], [matching, now, review]);

  const filtered = useMemo(() => {
    const rows = matching.filter((device) => matchesAttention(device, attentionFilter, now));
    return sortRows(rows, sort.dir, (a, b) => {
      switch (sort.key) {
        case "issues":
          return issueRank(b, now) - issueRank(a, now) || compareText(a.deviceName, b.deviceName);
        case "user":
          return compareText(a.userPrincipalName, b.userPrincipalName) || compareText(a.deviceName, b.deviceName);
        case "os":
          return (
            compareText(a.operatingSystem, b.operatingSystem) ||
            compareText(a.osVersion, b.osVersion) ||
            compareText(a.deviceName, b.deviceName)
          );
        case "compliance":
          return compareText(a.complianceState, b.complianceState) || compareText(a.deviceName, b.deviceName);
        case "lastCheckIn":
          return compareIso(a.lastSyncDateTime, b.lastSyncDateTime) || compareText(a.deviceName, b.deviceName);
        case "model":
          return (
            compareText([a.manufacturer, a.model].filter(Boolean).join(" "), [b.manufacturer, b.model].filter(Boolean).join(" ")) ||
            compareText(a.deviceName, b.deviceName)
          );
        case "encrypted":
          return compareBool(a.isEncrypted, b.isEncrypted) || compareText(a.deviceName, b.deviceName);
        default:
          return compareText(a.deviceName, b.deviceName) || compareText(a.id, b.id);
      }
    });
  }, [attentionFilter, matching, now, sort]);

  const visible = filtered.slice(0, limit);
  const selection = useCheckedIds(review ? visible.map((device) => device.id) : []);
  const [first] = filtered;
  const selectedRow = useRef<HTMLTableRowElement>(null);
  useEffect(() => {
    if (review) selectedRow.current?.scrollIntoView({ block: "nearest" });
  }, [review, selectedId, loading]);

  const opened = useRef(Boolean(selectedId));
  useEffect(() => {
    if (selectedId) opened.current = true;
    if (!onInitialSelect || opened.current || loading || error || !first) return;
    // Open once. Filtering, refreshing and closing must never silently change the action target.
    opened.current = true;
    onInitialSelect(first.id);
  }, [first, selectedId, loading, error, onInitialSelect]);

  async function exportDevices() {
    const rows = selection.checkedIds.size ? visible.filter((device) => selection.checkedIds.has(device.id)) : filtered;
    setExportError(null);
    try {
      await saveTextFile({
        title: "Export device inventory",
        suggestedName: "axis-devices.json",
        contents: JSON.stringify({ fetchedAt, truncated, devices: rows }, null, 2),
      });
    } catch (err) {
      setExportError(err instanceof Error ? err.message : String(err));
    }
  }

  const countLabel = loading
    ? "Loading…"
    : `${filtered.length} of ${devices.length} device${devices.length === 1 ? "" : "s"}`;

  const fieldLabel = (text: string) => review ? <span className="visually-hidden">{text}</span> : text;
  const filters = (
    <div className="device-toolbar" style={compact ? { flexDirection: "column", alignItems: "stretch" } : undefined}>
      <label className="device-field">
        {fieldLabel("Search")}
        <input
          className="axis-input"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={snapshot ? "Name, user, device ID…" : "Name, user, model…"}
        />
      </label>
      <label className="device-field">
        {fieldLabel("OS")}
        <select
          className="axis-input"
          value={osFilter}
          onChange={(event) => setOsFilter(event.target.value)}
        >
          {osOptions.map((option) => (
            <option key={option} value={option}>
              {option === "all" ? "All OS" : option}
            </option>
          ))}
        </select>
      </label>
      {compliance && <label className="device-field">
        {fieldLabel("Compliance")}
        <select
          className="axis-input"
          value={complianceFilter}
          onChange={(event) => setComplianceFilter(event.target.value)}
        >
          {complianceOptions.map((option) => (
            <option key={option} value={option}>
              {option === "all" ? "All states" : option}
            </option>
          ))}
        </select>
      </label>}
      <label className="device-field">
        {fieldLabel(snapshot ? "Result" : "Attention")}
        <select
          className="axis-input"
          value={attentionFilter}
          onChange={(event) => setAttentionFilter(event.target.value as AttentionFilter)}
        >
          <option value="">All devices</option>
          {all && <option value="attention">Needs attention</option>}
          {compliance && <option value="compliant">Compliant</option>}
          {compliance && <option value="noncompliant">Noncompliant</option>}
          {compliance && <option value="complianceError">Compliance errors</option>}
          {compliance && <option value="otherCompliance">Other compliance states</option>}
          {sync && <option value="stale">Stale or missing check-in</option>}
          {encryption && <option value="unencrypted">Not encrypted</option>}
          {encryption && <option value="unreported">Encryption unreported</option>}
        </select>
      </label>
      {review ? (
        <div className="device-field">
          <span className="device-sort">
            <select className="axis-input" aria-label="Sort by" value={sort.key} onChange={(event) => toggleSort(event.target.value as keyof typeof DEVICE_SORTS)}>
              {Object.entries(DEVICE_SORTS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
            <button type="button" className="axis-btn" aria-label={sort.dir === "asc" ? "Sort descending" : "Sort ascending"}
              onClick={() => toggleSort(sort.key)}>{sort.dir === "asc" ? "↑" : "↓"}</button>
          </span>
        </div>
      ) : <p className="muted" style={{ margin: 0, fontSize: "0.6875rem", alignSelf: compact ? "start" : "end" }}>
        {countLabel}
      </p>}
    </div>
  );

  if (compact) {
    return (
      <div className="device-list-compact">
        <div className="device-inspector-head">
          <div>
            <h1 style={{ fontSize: "0.95rem" }}>Devices</h1>
            <p className="muted" style={{ margin: "0.2rem 0 0", fontSize: "0.6875rem" }}>
              Select a device to inspect it here.
            </p>
          </div>
          <button type="button" className="axis-btn" onClick={onRefresh} disabled={loading}>
            {loading ? "Refreshing…" : "Refresh"}
          </button>
        </div>
        {error ? <div className="axis-alert axis-alert-danger">{error}</div> : null}
        {truncated ? (
          <div className="axis-alert axis-alert-warning">
            Showing the first {devices.length} devices.
          </div>
        ) : null}
        {filters}
        {loading && devices.length === 0 ? (
          <p className="muted">Loading managed devices…</p>
        ) : !loading && filtered.length === 0 ? (
          <p className="muted">No devices match these filters.</p>
        ) : (
          <ul className="device-card-list">
            {filtered.map((device) => {
              const selected = device.id === selectedId;
              const noncompliant = isNoncompliant(device);
              const stale = isStaleSync(device, now);
              const unencrypted = isUnencrypted(device);
              return (
                <li key={device.id}>
                  <button
                    type="button"
                    className={`device-card${selected ? " selected" : ""}${
                      !selected && noncompliant ? " noncompliant" : ""
                    }${!selected && (stale || unencrypted) && !noncompliant ? " attention" : ""}`}
                    onClick={() => onSelect?.(device.id)}
                  >
                    <p className="device-card-name">{device.deviceName}</p>
                    <p className="device-card-meta">
                      {device.userPrincipalName ?? "No user"}
                      {device.operatingSystem ? ` · ${device.operatingSystem}` : ""}
                    </p>
                    <div className="device-card-flags">
                      <span className={complianceClass(device.complianceState)}>
                        {device.complianceState ?? "unknown"}
                      </span>
                      <span className="muted" style={stale ? { color: "var(--axis-warning)" } : undefined}>
                        {formatRelative(device.lastSyncDateTime)}
                      </span>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    );
  }

  const inventory = (
    <section className="axis-panel">
      {loading && devices.length === 0 ? (
        <p className="muted" style={{ margin: 0, padding: "1.25rem" }}>
          Loading managed devices…
        </p>
      ) : !loading && devices.length === 0 && !error ? (
        <p className="muted" style={{ margin: 0, padding: "1.25rem" }}>
          No managed devices returned for this tenant.
        </p>
      ) : !loading && filtered.length === 0 ? (
        <p className="muted" style={{ margin: 0, padding: "1.25rem" }}>
          No devices match these filters.
        </p>
      ) : (
          <table className="axis-table inventory-table device-inventory">
            <thead>
              <tr>
                {review && <th className="device-select">
                  <SelectCheckbox label="Select visible devices" checked={selection.allSelected}
                    indeterminate={selection.checkedIds.size > 0} onChange={selection.toggleAll} />
                </th>}
                <SortableTh column="name" label="Name" sort={sort} onSort={toggleSort} />
                <SortableTh column="user" label="User" sort={sort} onSort={toggleSort} className="col-secondary device-user" />
                <SortableTh column="os" label="OS" sort={sort} onSort={toggleSort} className="col-context" />
                {compliance && <SortableTh column="compliance" label="Compliance" sort={sort} onSort={toggleSort} />}
                {sync && <SortableTh column="lastCheckIn" label="Last check-in" sort={sort} onSort={toggleSort} className={snapshot ? "" : "col-context"} />}
                {!snapshot && <SortableTh column="model" label="Model" sort={sort} onSort={toggleSort} className="col-secondary" />}
                {encryption && <SortableTh column="encrypted" label="Encrypted" sort={sort} onSort={toggleSort} className={snapshot ? "" : "col-secondary"} />}
              </tr>
            </thead>
            <tbody>
              {visible.map((device) => {
                const stale = sync && isStaleSync(device, now);
                return (
                  <tr
                    key={device.id}
                    ref={selectedId === device.id ? selectedRow : null}
                    className={
                      onSelect
                        ? `row-link${selectedId === device.id ? " selected" : ""}`
                        : undefined
                    }
                    onClick={() => onSelect?.(device.id)}
                  >
                    {review && <td className="device-select" onClick={(event) => event.stopPropagation()}>
                      <SelectCheckbox label={`Select ${device.deviceName}`} checked={selection.checkedIds.has(device.id)}
                        onChange={() => selection.toggle(device.id)} />
                    </td>}
                    <td className="device-name">
                      {onSelect ? <button type="button" className="axis-link list-name" title={device.deviceName}
                        onClick={e => { e.stopPropagation(); onSelect(device.id); }}>{device.deviceName}</button>
                        : <span className="list-name" title={device.deviceName}>{device.deviceName}</span>}
                      <span className="list-context muted">
                        {device.operatingSystem ?? "Unknown"}
                        {!snapshot && <> · <span style={stale ? { color: "var(--axis-warning)" } : undefined}>{formatRelative(device.lastSyncDateTime)}</span></>}
                      </span>
                    </td>
                    <td className="muted col-secondary device-user" title={device.userPrincipalName ?? "No user"}>
                      {device.userPrincipalName ?? "No user"}
                    </td>
                    <td className="muted col-context">
                      {device.operatingSystem ?? "Unknown"}
                      {device.osVersion ? (
                        <span style={{ display: "block", fontSize: "0.6875rem" }}>
                          {device.osVersion}
                        </span>
                      ) : null}
                    </td>
                    {compliance && <td className="device-state" title={device.complianceState ?? "Unknown"}>
                      <span className={complianceClass(device.complianceState)}>
                        {device.complianceState ?? "unknown"}
                      </span>
                    </td>}
                    {sync && <td className={snapshot ? "" : stale ? "col-context" : "muted col-context"} style={stale ? { color: "var(--axis-warning)" } : undefined}>
                      {snapshot ? checkInTime(device.lastSyncDateTime) : formatRelative(device.lastSyncDateTime)}
                    </td>}
                    {!snapshot && <td className="muted col-secondary">
                      {[device.manufacturer, device.model].filter(Boolean).join(" ") || "—"}
                    </td>}
                    {encryption && <td className={snapshot ? "muted" : "muted col-secondary"}>
                      {device.isEncrypted == null
                        ? snapshot ? "Unreported" : "—"
                        : device.isEncrypted
                          ? "Yes"
                          : "No"}
                    </td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
      )}
      {filtered.length > limit && <button className="axis-btn" onClick={() => setLimit(limit + 500)}>
        Show more · {filtered.length - limit} remaining
      </button>}
    </section>
  );

  return (
    <div className={review ? "stack device-list device-review" : "stack device-list"}>
      {!snapshot && <PageHeader
        title={review ? "Device review" : "All devices"}
        platformChips={review ? "responsive" : true}
        onRefresh={onRefresh}
        refreshing={loading}
        description={[review ? countLabel : "Microsoft Graph", fetchedAt && "Updated " + new Date(fetchedAt).toLocaleString()].filter(Boolean).join(" · ")}
        actions={<>
          <button type="button" className="axis-btn" onClick={onRefresh} disabled={loading}>
            {loading ? "Refreshing…" : "Refresh"}
          </button>
          {review && <button type="button" className="axis-btn" disabled={!filtered.length || loading} onClick={() => void exportDevices()}
            title={selection.checkedIds.size ? "Export selected devices" : "Export all filtered devices"}>
            Export JSON{selection.checkedIds.size > 0 && ` (${selection.checkedIds.size})`}
          </button>}
        </>}
      />}
      {exportError && <div role="alert" className="axis-alert axis-alert-danger">{exportError}</div>}

      {error ? <div className="axis-alert axis-alert-danger">{error}</div> : null}

      {truncated ? (
        <div className="axis-alert axis-alert-warning">
          Device inventory is partial. Counts and filters cover only the {devices.length} loaded devices.
        </div>
      ) : null}

      {review && (
        <div className="device-quick-filters" role="group" aria-label="Device attention filters">
          {counts.map(({ key, count }) => (
            <button key={key} type="button" className="axis-btn" aria-pressed={attentionFilter === key}
              onClick={() => setAttentionFilter(key)}>
              {ATTENTION[key]} <span>{loading && !devices.length ? "…" : count.toLocaleString()}</span>
            </button>
          ))}
        </div>
      )}
      {review ? (
        <>
          {filters}
          {selectedId && !loading && !filtered.some((device) => device.id === selectedId) && (
            <div className="axis-alert axis-alert-warning" role="status">The open device is outside the filtered list.</div>
          )}
          <WorkspaceSplit widthKey="axis.deviceInspectorWidth" minListWidth={230} maxShare={0.8}
            master={inventory} inspector={inspector} />
        </>
      ) : <div className="stack searchable-table">{filters}{inventory}</div>}
    </div>
  );
}
