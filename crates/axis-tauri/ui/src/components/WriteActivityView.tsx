import { useCallback, useEffect, useMemo, useState } from "react";
import { auditActor, auditEventKey, type IntuneAuditEvent, type UndoOutcome, type WriteLogEntry } from "../types/glance";
import { hrefWithParam, navigate } from "../lib/route";
import { listIntuneAuditEvents, listWriteLog, saveTextFile, undoWrite } from "../lib/tauri";
import { READ_ONLY_WRITE_HINT, useReadOnly } from "../lib/readOnly";
import { fromPolicySet } from "../lib/assignmentSummary";
import { formatCatalogSettingRows } from "../lib/catalogSettingDisplay";
import { requestObjectRefresh } from "../lib/inspectorCache";
import { SettingValueDiff } from "./workbench/SettingValueDiff";
import { CloseButton } from "./ui/CloseButton";
import { PageHeader } from "./ui/PageChrome";
import {
  CompactObjectList,
  InspectorEmpty,
  WorkspaceSplit,
  formatRelative,
  useListSearchState,
} from "./workbench/shared";

type ActivitySource = "axis" | "intune";

const RESULT_OPTIONS = [
  { value: "all", label: "All results" },
  { value: "success", label: "Success" },
  { value: "failed", label: "Unsuccessful or unknown" },
];

function sourceFilter(pathname: string, search: URLSearchParams, value: ActivitySource) {
  return {
    label: "Source",
    value,
    onChange: (next: string) => {
      const params = new URLSearchParams(search);
      params.delete("event");
      params.delete("device");
      navigate(hrefWithParam(pathname, params, "source", next === "axis" ? null : next));
    },
    options: [
      { value: "axis", label: "Axis writes" },
      { value: "intune", label: "Intune audit" },
    ],
  };
}

function EventNavigation({ ids, selectedId, onSelect }: {
  ids: string[];
  selectedId: string;
  onSelect: (id: string) => void;
}) {
  const index = ids.indexOf(selectedId);
  useEffect(() => {
    document.querySelector(".workspace-master .device-card.selected")?.scrollIntoView({ block: "nearest" });
  }, [selectedId]);
  return (
    <nav className="activity-navigation" aria-label="Browse filtered events">
      <button type="button" className="axis-btn" disabled={index <= 0} onClick={() => onSelect(ids[index - 1])}>← Previous</button>
      <span className="muted" aria-live="polite">
        {index < 0 ? "Outside current filter" : `${index + 1} of ${ids.length}`}
      </span>
      <button type="button" className="axis-btn" disabled={index < 0 || index >= ids.length - 1} onClick={() => onSelect(ids[index + 1])}>Next →</button>
    </nav>
  );
}

type ChangeRow = { label: string; before: string; after: string };

function ChangeTable({ rows, requested = false }: {
  rows: ChangeRow[];
  requested?: boolean;
}) {
  return (
    <table className="axis-table activity-changes">
      <thead><tr><th>Property</th><th>Before</th><th>{requested ? "Requested" : "After"}</th></tr></thead>
      <tbody>
        {rows.map((row, index) => (
          <tr key={index}>
            <th scope="row">{row.label}</th>
            <td>{row.before}</td>
            <td>{row.after}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

async function saveJson(name: string, title: string, body: Record<string, unknown>) {
  await saveTextFile({
    contents: JSON.stringify({ generatedAt: new Date().toISOString(), ...body }, null, 2),
    suggestedName: name,
    title,
  });
}

export function WriteActivityView({
  pathname,
  search,
}: {
  pathname: string;
  search: URLSearchParams;
}) {
  const source: ActivitySource = search.get("source") === "intune" ? "intune" : "axis";
  return source === "intune" ? (
    <IntuneAuditActivity pathname={pathname} search={search} />
  ) : (
    <AxisWriteActivity pathname={pathname} search={search} />
  );
}

/* ── Axis local write log ─────────────────────────────────────────── */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function objectName(entry: WriteLogEntry): string | null {
  for (const source of [entry.before, entry.requestBody, entry.after]) {
    if (isRecord(source)) {
      // Exchange (Defender for Office) objects are PascalCase.
      const name = source.displayName ?? source.name ?? source.Name ?? source.DomainName ?? source.Identity;
      if (typeof name === "string" && name.trim()) return name;
    }
  }
  return null;
}

const looksLikeId = (value: string) => /^[0-9a-f-]{20,}$/i.test(value) || value.includes("'");

/** "Update configurationPolicies", "Delete mobileApps", "wipe managedDevices" … from method + path. */
function entryTitle(entry: WriteLogEntry): string {
  if (entry.recovery?.kind === "settings") return `Removed ${entry.recovery.rows.length} setting${entry.recovery.rows.length === 1 ? "" : "s"}`;
  if (entry.path === "/$batch") return "Batch request";
  // Exchange and Security & Compliance writes are logged as /{exchange|compliance}/{cmdlet}/{identity}.
  if (entry.version === "exchange" || entry.version === "compliance") return entry.path.split("/")[2] ?? entry.path;
  const segments = entry.path.split("?")[0].split("/").filter(Boolean);
  const named = segments.filter((segment) => !looksLikeId(segment) && segment !== "$ref");
  const last = named[named.length - 1] ?? entry.path;
  if (entry.method === "DELETE") return `Delete ${last}`;
  if (entry.method === "PATCH" || entry.method === "PUT") return `Update ${last}`;
  // POST to a path ending in an object id plus a verb is an action on that object.
  const parentIsId = segments.length >= 2 && looksLikeId(segments[segments.length - 2]);
  if (parentIsId && named.length >= 2) return `${last} · ${named[named.length - 2]}`;
  return `Create ${last}`;
}

function entryHaystack(entry: WriteLogEntry): string {
  return [entryTitle(entry), objectName(entry), entry.id, entry.path, entry.method, entry.actor, entry.operation, entry.error,
    ...(isRecord(entry.requestBody) ? Object.keys(entry.requestBody) : [])]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

function display(value: unknown): string {
  if (value === undefined) return "Not recorded";
  if (typeof value !== "string") return JSON.stringify(value, null, 2);
  if (/^\s*[[{]/.test(value)) {
    try { return JSON.stringify(JSON.parse(value), null, 2); } catch { /* Truncated or plain text. */ }
  }
  return value || '""';
}

function catalogDiff(before: unknown, after: unknown): ChangeRow[] {
  if (!Array.isArray(before) || !Array.isArray(after)) return [];
  const index = (values: unknown[]) => {
    const rows = formatCatalogSettingRows(values.filter(isRecord));
    const map = new Map(rows.map((row) => [row.definitionId, row]));
    // Repeated or unrecognised instances need the original arrays to avoid mismatching settings.
    return map.size === values.length && !map.has("") ? map : null;
  };
  const oldSettings = index(before);
  const newSettings = index(after);
  if (!oldSettings || !newSettings) return [];
  const changes: ChangeRow[] = [];
  for (const id of new Set([...oldSettings.keys(), ...newSettings.keys()])) {
    const oldRow = oldSettings.get(id);
    const newRow = newSettings.get(id);
    if (oldRow?.valueSummary === newRow?.valueSummary) continue;
    changes.push({
      label: newRow?.displayName || oldRow?.displayName || id,
      before: oldRow?.valueSummary ?? "Not configured",
      after: newRow?.valueSummary ?? "Removed",
    });
  }
  return changes;
}

function fieldDiff(entry: WriteLogEntry) {
  const recorded: ChangeRow[] = [];
  const requested: ChangeRow[] = [];
  const before = isRecord(entry.before) ? entry.before : {};
  const after = entry.ok && isRecord(entry.after) ? entry.after : {};
  if (!entry.recovery && isRecord(entry.requestBody)) {
    for (const [key, value] of Object.entries(entry.requestBody)) {
      if (key.startsWith("@odata")) continue;
      const confirmed = Object.prototype.hasOwnProperty.call(after, key);
      const next = confirmed ? after[key] : value;
      if (JSON.stringify(before[key]) === JSON.stringify(next) && JSON.stringify(next) === JSON.stringify(value)) continue;
      const rows = confirmed ? recorded : requested;
      const settings = key === "settings" ? catalogDiff(before[key], next) : [];
      if (settings.length) rows.push(...settings);
      else rows.push({ label: key, before: display(before[key]), after: display(next) });
    }
  }
  return { recorded, requested };
}

function JsonBlock({ title, value }: { title: string; value: unknown }) {
  if (value === null || value === undefined) return null;
  return (
    <details>
      <summary style={{ cursor: "pointer", fontSize: "0.8rem" }}>{title}</summary>
      <pre className="inspector-code" style={{ maxHeight: "22rem", overflow: "auto" }}>
        {JSON.stringify(value, null, 2)}
      </pre>
    </details>
  );
}

/** What undo will write, in plain words. */
function undoSummary(entry: WriteLogEntry): string {
  if (entry.recovery?.kind === "settings") {
    return "Restore only the removed settings to the current policy. Later edits stay in place. Recovery stops if any removed setting is already configured again.";
  }
  if (entry.recovery?.kind === "recreate") {
    if (entry.recovery.collection === "/identity/conditionalAccess/policies") {
      return "Create a disabled Conditional Access policy with a new ID. Review its saved conditions and controls before enabling it.";
    }
    return "Create an unassigned copy with a new ID. Assignments, policy set membership and links to the deleted object must be restored separately.";
  }
  if (entry.createdId) return "Undo deletes the object this write created.";
  if (entry.path.split("?")[0].endsWith("/assign")) {
    const previous = isRecord(entry.before) && Array.isArray(entry.before.value)
      ? entry.before.value.filter((row) => isRecord(row) && !fromPolicySet(row)).length : 0;
    return previous
      ? `Undo puts back the ${previous} direct assignment${previous === 1 ? "" : "s"} the object had before.`
      : "Undo clears direct assignments. Policy set assignments stay in place.";
  }
  const fields = isRecord(entry.requestBody)
    ? Object.keys(entry.requestBody).filter((key) => !key.startsWith("@odata")).length
    : 0;
  return `Undo puts back the previous value of ${fields} field${fields === 1 ? "" : "s"}.`;
}

function UndoPanel({
  entry,
  onSelect,
  onUndone,
}: {
  entry: WriteLogEntry;
  onSelect: (id: string) => void;
  onUndone: () => void;
}) {
  const readOnly = useReadOnly();
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<UndoOutcome | null>(null);
  const [done, setDone] = useState(false);
  const [review, setReview] = useState(false);
  const recovery = entry.recovery;

  async function run(force: boolean) {
    setBusy(true);
    try {
      const result = await undoWrite(entry.id, force);
      setOutcome(result);
      if (result.ok) {
        setDone(true);
        if (recovery?.kind === "settings" && isRecord(entry.before) && typeof entry.before.id === "string") {
          requestObjectRefresh(entry.before.id);
        }
        onUndone();
      }
    } catch (error) {
      setOutcome({
        ok: false,
        conflicts: [],
        unverified: false,
        error: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setBusy(false);
    }
  }

  const links = (
    <>
      {entry.undoes ? (
        <p className="muted" style={{ margin: 0, fontSize: "0.8125rem" }}>
          This write undid{" "}
          <button type="button" className="axis-link" onClick={() => onSelect(entry.undoes!)}>
            an earlier write
          </button>
          .
        </p>
      ) : null}
      {entry.undoneBy ? (
        <p className="muted" style={{ margin: 0, fontSize: "0.8125rem" }}>
          Undone by{" "}
          <button type="button" className="axis-link" onClick={() => onSelect(entry.undoneBy!)}>
            a later write
          </button>
          .
        </p>
      ) : null}
    </>
  );

  if (done) {
    return (
      <div className="axis-alert axis-alert-info">
        {review ? "Recovery completed. The new write is linked in the activity log." : "Undone. The reverse write is at the top of the list."}
      </div>
    );
  }
  if (entry.undoBlocked) {
    return (
      <section className="stack">
        {links}
        {!entry.undoneBy ? (
          <p className="muted" style={{ margin: 0, fontSize: "0.8125rem" }}>
            {entry.undoBlocked}
          </p>
        ) : null}
      </section>
    );
  }

  if (recovery) {
    const payload = recovery.kind === "settings" ? recovery.rows : recovery.body;
    const rows = recovery.kind === "settings" ? recovery.rows
      : Array.isArray(recovery.body.settings) ? recovery.body.settings.filter(isRecord) : [];
    return (
      <section className="stack">
        {links}
        <strong>{recovery.kind === "settings" ? "Restore removed settings" : "Recreate deleted object"}</strong>
        <p style={{ margin: 0 }}>{undoSummary(entry)}</p>
        {review && <>
          {rows.length > 0 && <div style={{ maxHeight: "18rem", overflow: "auto", overflowWrap: "anywhere" }}>
            <SettingValueDiff added lines={formatCatalogSettingRows(rows).map((row) => ({
              label: row.displayName, before: "Not configured", after: row.valueSummary,
            }))} />
          </div>}
          <JsonBlock title={recovery.kind === "settings" ? "Saved settings to restore" : "New object request"} value={payload} />
          {recovery.kind === "recreate" && <p className="muted">Axis checks for an existing object with the same name or ID before creating a copy.</p>}
        </>}
        {outcome?.error && <p role="alert" className="setting-field-error">{outcome.error}</p>}
        <div className="device-actions">
          {review && <button type="button" className="axis-btn" disabled={busy} onClick={() => {
            setReview(false);
            setOutcome(null);
          }}>Cancel</button>}
          <button type="button" className="axis-btn axis-btn-primary" disabled={busy || readOnly}
            title={readOnly ? READ_ONLY_WRITE_HINT : undefined}
            onClick={() => review ? void run(false) : setReview(true)}>
            {busy ? "Recovering…" : !review ? "Review recovery" : recovery.kind === "settings"
              ? `Restore ${rows.length} setting${rows.length === 1 ? "" : "s"}` : "Create copy"}
          </button>
        </div>
      </section>
    );
  }

  const needsForce = outcome && !outcome.ok && (outcome.conflicts.length > 0 || outcome.unverified);
  return (
    <section className="stack">
      {links}
      <p style={{ margin: 0, fontSize: "0.8125rem" }}>{undoSummary(entry)}</p>
      {needsForce ? (
        <div className="axis-alert axis-alert-warning">
          {outcome?.unverified
            ? "Axis could not read the object after this write, so it cannot confirm nothing changed it since."
            : `Changed since this write: ${outcome?.conflicts.join(", ")}. Undo would overwrite those changes.`}
        </div>
      ) : null}
      {outcome?.error ? <p className="setting-field-error" style={{ margin: 0 }}>{outcome.error}</p> : null}
      <div className="device-actions">
        {needsForce ? (
          <>
            <button type="button" className="axis-btn" disabled={busy} onClick={() => setOutcome(null)}>
              Keep current
            </button>
            <button
              type="button"
              className="axis-btn axis-btn-danger"
              disabled={busy || readOnly}
              title={readOnly ? READ_ONLY_WRITE_HINT : undefined}
              onClick={() => void run(true)}
            >
              {busy ? "Undoing…" : "Undo anyway"}
            </button>
          </>
        ) : (
          <button
            type="button"
            className="axis-btn"
            disabled={busy || readOnly}
            title={readOnly ? READ_ONLY_WRITE_HINT : "Checks the object has not changed since, then reverses this write."}
            onClick={() => void run(false)}
          >
            {busy ? "Checking…" : "Undo this write"}
          </button>
        )}
      </div>
    </section>
  );
}

function AxisWriteActivity({ pathname, search }: { pathname: string; search: URLSearchParams }) {
  const { query, setQuery } = useListSearchState();
  const deviceId = search.get("device");
  useEffect(() => { setQuery(deviceId ?? ""); }, [deviceId, setQuery]);
  const [entries, setEntries] = useState<WriteLogEntry[]>([]);
  const [folder, setFolder] = useState<string | null>(null);
  const [signedIn, setSignedIn] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [resultFilter, setResultFilter] = useState("all");
  const selectedId = search.get("event");

  const reload = useCallback(() => {
    setLoading(true);
    void listWriteLog()
      .then((response) => {
        setEntries(response.entries ?? []);
        setFolder(response.folder);
        setSignedIn(Boolean(response.tenantId));
        setTruncated(response.truncated);
        setError(null);
      })
      .catch((err) => {
        setEntries([]);
        setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return entries.filter((entry) => {
      if (resultFilter === "recoverable" && !entry.recovery) return false;
      if (resultFilter === "success" && !entry.ok) return false;
      if (resultFilter === "failed" && entry.ok) return false;
      if (needle && !entryHaystack(entry).includes(needle)) return false;
      return true;
    });
  }, [entries, query, resultFilter]);

  const selected = entries.find((entry) => entry.id === selectedId) ?? null;
  const diff = useMemo(() => selected ? fieldDiff(selected) : null, [selected]);
  const select = (id: string) => navigate(hrefWithParam(pathname, search, "event", id || null));

  return (
    <WorkspaceSplit
      master={
        <CompactObjectList
          title="Write activity"
          description={
            signedIn
              ? `Every create, update, delete, and action Axis sent to Graph for this tenant, recorded on this device as it happened.${
                  folder ? ` Stored in ${folder}.` : ""
                }`
              : "Sign in to see the writes Axis made against a tenant."
          }
          items={filtered.map((entry) => ({
            id: entry.id,
            title: [!entry.ok && "Failed", entry.undoneBy && "Undone", entry.undoes && "Undo", objectName(entry), entryTitle(entry)].filter(Boolean).join(" · "),
            meta: [entry.recovery ? "Recoverable" : null, formatRelative(entry.at), entry.actor, entry.operation,
              isRecord(entry.requestBody) ? Object.keys(entry.requestBody).filter((k) => !k.startsWith("@odata")).join(", ") : null]
              .filter(Boolean)
              .join(" · "),
            group: entry.at.slice(0, 10),
          }))}
          selectedId={selected?.id ?? null}
          onSelect={select}
          onRefresh={reload}
          loading={loading}
          error={error}
          query={query}
          onQueryChange={setQuery}
          countLabel={
            truncated
              ? `${filtered.length} shown · newest ${entries.length}`
              : `${filtered.length} write${filtered.length === 1 ? "" : "s"}`
          }
          searchPlaceholder="Search object, field, path, actor or error…"
          filters={[
            sourceFilter(pathname, search, "axis"),
            { label: "Result", value: resultFilter, onChange: setResultFilter, options: [...RESULT_OPTIONS, { value: "recoverable", label: "Recoverable" }] },
          ]}
          actions={
            <button
              type="button"
              className="axis-btn"
              onClick={() => void saveJson("axis-write-log.json", "Save write log", { entries: filtered })}
              disabled={filtered.length === 0}
            >
              Save JSON
            </button>
          }
        />
      }
      inspector={
        selected ? (
          <div className="stack activity-inspector">
            <PageHeader
              platformChips={false}
              eyebrow={selected.ok ? "Succeeded" : "Failed"}
              title={objectName(selected) ?? entryTitle(selected)}
              description={`${entryTitle(selected)} · ${formatRelative(selected.at)} · ${new Date(selected.at).toLocaleString()}`}
              onRefresh={reload}
              refreshing={loading}
              actions={<>
                <button className="axis-btn" disabled={loading} onClick={reload}>Refresh</button>
                <CloseButton onClick={() => navigate(hrefWithParam(pathname, search, "event", null))} />
              </>}
            />
            <EventNavigation ids={filtered.map((entry) => entry.id)} selectedId={selected.id} onSelect={select} />
            <div className="stack inspector-scroll" key={selected.id}>
              <dl className="stat-rows">
                <div>
                  <dt className="muted">Request</dt>
                  <dd style={{ margin: 0, wordBreak: "break-all" }}>
                    <code>
                      {selected.method} /{selected.version}
                      {selected.path}
                    </code>
                  </dd>
                </div>
                <div>
                  <dt className="muted">Signed in as</dt>
                  <dd style={{ margin: 0 }}>{selected.actor || "—"}</dd>
                </div>
                {selected.operation ? (
                  <div>
                    <dt className="muted">Started from</dt>
                    <dd style={{ margin: 0 }}>{selected.operation}</dd>
                  </div>
                ) : null}
                {selected.status ? (
                  <div>
                    <dt className="muted">HTTP status</dt>
                    <dd style={{ margin: 0 }}>{selected.status}</dd>
                  </div>
                ) : null}
                <div><dt className="muted">Write ID</dt><dd>{selected.id}</dd></div>
              </dl>
              {selected.error ? (
                <p className="setting-field-error" style={{ margin: 0, fontSize: "0.8125rem", wordBreak: "break-word" }}>
                  {selected.error}
                </p>
              ) : null}
              {diff?.recorded.length ? (
                <section>
                  <h3>Recorded values</h3>
                  <ChangeTable rows={diff.recorded} />
                </section>
              ) : null}
              {diff?.requested.length ? (
                <section>
                  <h3>{selected.ok ? "Sent to Graph · no recorded result for these fields" : "Requested changes · write failed"}</h3>
                  <ChangeTable rows={diff.requested} requested />
                </section>
              ) : null}
              {selected.recovery?.kind === "settings" && (
                <ChangeTable rows={formatCatalogSettingRows(selected.recovery.rows).map((row) => ({
                  label: row.displayName, before: row.valueSummary, after: "Removed",
                }))} />
              )}
              <UndoPanel
                key={selected.id}
                entry={selected}
                onSelect={select}
                onUndone={reload}
              />
              <JsonBlock title="Sent to Graph" value={selected.requestBody} />
              <JsonBlock title="Before this write" value={selected.before} />
              <JsonBlock title="After this write" value={selected.after} />
              <p className="muted" style={{ margin: 0, fontSize: "0.75rem" }}>
                Secrets such as passwords and pre-shared keys are redacted before the entry is saved.
              </p>
            </div>
          </div>
        ) : selectedId && !loading ? (
          <p role="status" className="muted">That write is unavailable in the current log. Select another entry.</p>
        ) : (
          <InspectorEmpty label="Select a write to see the request Axis sent, the object as it was before, and any error Graph returned." />
        )
      }
    />
  );
}

/* ── Intune audit log ─────────────────────────────────────────────── */

function eventHaystack(event: IntuneAuditEvent): string {
  return [
    event.id,
    event.activityDisplayName,
    event.category,
    event.result,
    event.operationType,
    auditActor(event),
    ...(event.targetResources ?? []),
    ...(event.changes ?? []).map((change) => change.displayName),
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

function IntuneAuditActivity({ pathname, search }: { pathname: string; search: URLSearchParams }) {
  const { query, setQuery } = useListSearchState();
  const [events, setEvents] = useState<IntuneAuditEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [resultFilter, setResultFilter] = useState("all");
  const selectedId = search.get("event");

  const reload = useCallback(() => {
    setLoading(true);
    void listIntuneAuditEvents()
      .then((response) => {
        setEvents(response.events ?? []);
        setTruncated(Boolean(response.truncated));
        setError(response.error);
      })
      .catch((err) => {
        setEvents([]);
        setError(err instanceof Error ? err.message : "Failed to load Intune audit events.");
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return events.filter((event) => {
      if (resultFilter === "success" && event.result?.toLowerCase() !== "success") return false;
      if (resultFilter === "failed" && event.result?.toLowerCase() === "success") return false;
      if (needle && !eventHaystack(event).includes(needle)) return false;
      return true;
    });
  }, [events, query, resultFilter]);

  const selected = events.find((event) => auditEventKey(event) === selectedId) ?? null;
  const select = (id: string) => navigate(hrefWithParam(pathname, search, "event", id || null));

  return (
    <WorkspaceSplit
      master={
        <CompactObjectList
          title="Write activity"
          description="Intune audit log · Changes from all tools and actors in this tenant."
          items={filtered.map((event) => ({
            id: auditEventKey(event),
            title: [event.result?.toLowerCase() !== "success" && event.result,
              event.targetResources?.[0], event.activityDisplayName].filter(Boolean).join(" · "),
            meta: [formatRelative(event.activityDateTime), auditActor(event),
              event.changes?.map((change) => change.displayName).join(", ")]
              .filter(Boolean)
              .join(" · "),
            group: event.activityDateTime.slice(0, 10),
          }))}
          selectedId={selectedId}
          onSelect={select}
          onRefresh={reload}
          loading={loading}
          error={error}
          query={query}
          onQueryChange={setQuery}
          countLabel={
            truncated
              ? `${filtered.length} shown · first 250 from last 30 days`
              : `${filtered.length} event${filtered.length === 1 ? "" : "s"}`
          }
          searchPlaceholder="Search activity, actor, object or field…"
          filters={[
            sourceFilter(pathname, search, "intune"),
            { label: "Result", value: resultFilter, onChange: setResultFilter, options: RESULT_OPTIONS },
          ]}
          actions={
            <button
              type="button"
              className="axis-btn"
              onClick={() => void saveJson("axis-write-activity.json", "Save write activity", { events: filtered })}
              disabled={filtered.length === 0}
            >
              Save JSON
            </button>
          }
        />
      }
      inspector={
        selected ? (
          <div className="stack activity-inspector">
            <PageHeader
              platformChips={false}
              eyebrow={selected.category || selected.operationType || "Intune"}
              title={selected.targetResources?.[0] || selected.activityDisplayName}
              description={(selected.targetResources?.[0] ? selected.activityDisplayName + " · " : "") +
                formatRelative(selected.activityDateTime) +
                (selected.activityDateTime ? ` · ${new Date(selected.activityDateTime).toLocaleString()}` : "")}
              onRefresh={reload}
              refreshing={loading}
              actions={<>
                <button className="axis-btn" disabled={loading} onClick={reload}>Refresh</button>
                <CloseButton onClick={() => navigate(hrefWithParam(pathname, search, "event", null))} />
              </>}
            />
            <EventNavigation ids={filtered.map(auditEventKey)} selectedId={auditEventKey(selected)} onSelect={select} />
            <div className="stack inspector-scroll" key={selected.id}>
              <dl className="stat-rows">
                <div>
                  <dt className="muted">Actor</dt>
                  <dd style={{ margin: 0 }}>{auditActor(selected)}</dd>
                </div>
                <div>
                  <dt className="muted">Result</dt>
                  <dd style={{ margin: 0 }}>{selected.result || "—"}</dd>
                </div>
                {selected.operationType ? (
                  <div>
                    <dt className="muted">Operation</dt>
                    <dd style={{ margin: 0 }}>{selected.operationType}</dd>
                  </div>
                ) : null}
                {selected.targetResources?.length ? (
                  <div>
                    <dt className="muted">Objects</dt>
                    <dd style={{ margin: 0 }}>{selected.targetResources.join(", ")}</dd>
                  </div>
                ) : null}
                <div><dt className="muted">Event ID</dt><dd>{selected.id}</dd></div>
              </dl>
              {selected.changes?.length ? (
                <section>
                  <h3>Property changes</h3>
                  <ChangeTable rows={selected.changes.map((change) => ({
                    label: change.displayName,
                    before: display(change.oldValue ?? undefined),
                    after: display(change.newValue ?? undefined),
                  }))} />
                  {selected.changes.length >= 40 || selected.changes.some((change) =>
                    change.oldValue?.endsWith("…") || change.newValue?.endsWith("…")) ? (
                    <p className="muted">This audit summary may be partial. Axis includes up to 40 changes and shortens long values.</p>
                  ) : null}
                </section>
              ) : <p className="muted">No before or after values are available for this event.</p>}
              <JsonBlock title="Recorded event JSON" value={selected} />
            </div>
          </div>
        ) : selectedId && !loading ? (
          <p role="status" className="muted">That event is unavailable in the current Intune log. Select another entry or refresh.</p>
        ) : (
          <InspectorEmpty label="Select an audit event to see who changed what, and the property diffs Intune stored." />
        )
      }
    />
  );
}
