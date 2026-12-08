import { useEffect, useMemo, useState } from "react";
import { requestObjectRefresh } from "../../lib/inspectorCache";
import { useInspectorDirty } from "../../lib/inspectorDrafts";
import { READ_ONLY_WRITE_HINT, useReadOnly } from "../../lib/readOnly";
import {
  fetchPolicySetCandidates,
  savePolicySet,
  type PolicySetCandidates,
  type PolicySetInput,
  type PolicySetItemInput,
  type RoleScopeTag,
} from "../../lib/tauri";
import { SelectCheckbox } from "./PolicyBulkAssign";
import { useInspectorSaveAction } from "./inspectorSave";

export type SetItem = PolicySetItemInput & { name: string };
export type SetDraft = Omit<PolicySetInput, "id" | "items"> & { items: SetItem[] };

/** App intents, named as on the app assignment editor (Graph `installIntent`). */
const INTENTS: Array<[string, string]> = [
  ["available", "Available"],
  ["required", "Required"],
  ["uninstall", "Uninstall"],
];

const shortType = (odata: unknown) => String(odata ?? "").replace(/^#?microsoft\.graph\./, "");
const str = (value: unknown) => (typeof value === "string" ? value : "");

export function setDraft(object: Record<string, unknown> | null, items: unknown[]): SetDraft {
  return {
    displayName: str(object?.displayName),
    description: str(object?.description),
    roleScopeTags: [],
    items: items.map((raw) => {
      const row = (raw ?? {}) as Record<string, unknown>;
      const itemType = shortType(row["@odata.type"]);
      return {
        itemType,
        payloadId: str(row.payloadId),
        name: str(row.displayName) || str(row.payloadId),
        ...(itemType === "mobileAppPolicySetItem" ? { intent: str(row.intent) || "required" } : {}),
      };
    }),
  };
}

export const toInput = (draft: SetDraft): Omit<PolicySetInput, "id"> => ({
  ...draft,
  items: draft.items.map(({ itemType, payloadId, intent }) => ({ itemType, payloadId, intent })),
});

export function usePolicySetCandidates() {
  const [data, setData] = useState<PolicySetCandidates | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetchPolicySetCandidates()
      .then((value) => !cancelled && setData(value))
      .catch((err) => !cancelled && setError(err instanceof Error ? err.message : String(err)));
    return () => {
      cancelled = true;
    };
  }, []);
  return { data, error };
}

/** Name, description, scope tags (when `tags` is given, i.e. creating) and items of a set. */
export function PolicySetFields({
  draft,
  candidates,
  candidatesError,
  tags,
  disabled,
  onChange,
}: {
  draft: SetDraft;
  candidates: PolicySetCandidates | null;
  candidatesError: string | null;
  tags?: RoleScopeTag[] | null;
  disabled: boolean;
  onChange: (next: SetDraft) => void;
}) {
  const set = (patch: Partial<SetDraft>) => onChange({ ...draft, ...patch });
  const title = disabled ? READ_ONLY_WRITE_HINT : undefined;
  const sections = useMemo(() => [...new Set((candidates?.sections ?? []).map((section) => section.name))], [candidates]);
  const sectionOf = (itemType: string) => candidates?.sections.find((section) => section.itemType === itemType)?.name ?? itemType;
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [adding, setAdding] = useState<Set<string>>(new Set());
  const [section, setSection] = useState("");
  const [query, setQuery] = useState("");
  const active = section || sections[0] || "";
  const inSet = new Set(draft.items.map((item) => item.payloadId.toLowerCase()));
  const needle = query.trim().toLowerCase();
  const available = (candidates?.items ?? []).filter(
    (row) => row.section === active && !inSet.has(row.id.toLowerCase()) && (!needle || row.name.toLowerCase().includes(needle)),
  );
  const ordered = [...draft.items].sort(
    (a, b) =>
      (sections.indexOf(sectionOf(a.itemType)) + 1 || 999) - (sections.indexOf(sectionOf(b.itemType)) + 1 || 999) ||
      a.name.localeCompare(b.name),
  );
  const toggle = (ids: Set<string>, id: string) => {
    const next = new Set(ids);
    if (!next.delete(id)) next.add(id);
    return next;
  };

  function addChecked() {
    const rows = (candidates?.items ?? []).filter((row) => adding.has(row.id) && !inSet.has(row.id.toLowerCase()));
    set({
      items: [
        ...draft.items,
        ...rows.map((row) => ({
          itemType: row.itemType,
          payloadId: row.id,
          name: row.name || row.id,
          ...(row.itemType === "mobileAppPolicySetItem" ? { intent: "required" } : {}),
        })),
      ],
    });
    setAdding(new Set());
  }

  return (
    <div className="stack" style={{ gap: "0.75rem" }}>
      <label className="device-field">
        Policy set name
        <input className="axis-input" value={draft.displayName} disabled={disabled} title={title} onChange={(event) => set({ displayName: event.target.value })} />
      </label>
      <label className="device-field">
        Description
        <textarea className="axis-input" rows={2} value={draft.description} disabled={disabled} title={title} onChange={(event) => set({ description: event.target.value })} />
      </label>
      {tags !== undefined ? (
        <div className="device-field">
          Scope tags
          {tags === null ? <span className="muted">Loading scope tags…</span> : null}
          {tags?.map((tag) => (
            <label key={tag.id} className="scope-tag-row">
              <input
                type="checkbox"
                checked={draft.roleScopeTags.includes(tag.id)}
                disabled={disabled}
                onChange={() =>
                  set({
                    roleScopeTags: draft.roleScopeTags.includes(tag.id)
                      ? draft.roleScopeTags.filter((id) => id !== tag.id)
                      : [...draft.roleScopeTags, tag.id],
                  })
                }
              />
              <span>{tag.displayName || tag.id}</span>
            </label>
          ))}
        </div>
      ) : null}

      <div className="stack" style={{ gap: "0.4rem" }}>
        <div style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
          <strong style={{ flex: 1 }}>Items ({draft.items.length})</strong>
          <button
            type="button"
            className="axis-btn"
            disabled={disabled || checked.size === 0}
            title={title}
            onClick={() => {
              set({ items: draft.items.filter((item) => !checked.has(item.payloadId)) });
              setChecked(new Set());
            }}
          >
            Remove{checked.size ? ` (${checked.size})` : ""}
          </button>
        </div>
        {ordered.length === 0 ? <p className="muted">No items yet.</p> : null}
        {ordered.length > 0 ? (
          <table className="axis-table">
            <thead>
              <tr>
                <th className="axis-table-check">
                  <SelectCheckbox
                    checked={checked.size === draft.items.length}
                    indeterminate={checked.size > 0}
                    disabled={disabled}
                    label="Select all items"
                    onChange={() => setChecked(checked.size === draft.items.length ? new Set() : new Set(draft.items.map((item) => item.payloadId)))}
                  />
                </th>
                <th>Name</th>
                <th>Type</th>
                <th>Intent</th>
              </tr>
            </thead>
            <tbody>
              {ordered.map((item) => (
                <tr key={item.payloadId}>
                  <td className="axis-table-check">
                    <SelectCheckbox
                      checked={checked.has(item.payloadId)}
                      disabled={disabled}
                      label={`Select ${item.name}`}
                      onChange={() => setChecked(toggle(checked, item.payloadId))}
                    />
                  </td>
                  <td>{item.name}</td>
                  <td className="muted">{sectionOf(item.itemType)}</td>
                  <td>
                    {item.itemType === "mobileAppPolicySetItem" ? (
                      <select
                        className="axis-input"
                        value={item.intent ?? "required"}
                        disabled={disabled}
                        title={title}
                        onChange={(event) =>
                          set({ items: draft.items.map((row) => (row.payloadId === item.payloadId ? { ...row, intent: event.target.value } : row)) })
                        }
                      >
                        {INTENTS.some(([value]) => value === item.intent) ? null : <option value={item.intent}>{item.intent}</option>}
                        {INTENTS.map(([value, label]) => (
                          <option key={value} value={value}>
                            {label}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="muted">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
      </div>

      <div className="stack" style={{ gap: "0.4rem" }}>
        <strong>Add items</strong>
        {candidatesError ? <div className="axis-alert axis-alert-danger">{candidatesError}</div> : null}
        {candidates?.warnings.length ? <div className="axis-alert">Graph didn't list: {candidates.warnings.join("; ")}</div> : null}
        {!candidates && !candidatesError ? <p className="muted">Loading apps, policies and profiles…</p> : null}
        {candidates ? (
          <>
            <div style={{ display: "flex", gap: "0.5rem" }}>
              <select
                className="axis-input"
                value={active}
                disabled={disabled}
                onChange={(event) => {
                  setSection(event.target.value);
                  setAdding(new Set());
                }}
              >
                {sections.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
              <input className="axis-input" placeholder="Search" value={query} disabled={disabled} onChange={(event) => setQuery(event.target.value)} />
              <button type="button" className="axis-btn axis-btn-primary" disabled={disabled || adding.size === 0} title={title} onClick={addChecked}>
                Add{adding.size ? ` (${adding.size})` : ""}
              </button>
            </div>
            <div className="scope-tag-list" style={{ maxHeight: "14rem", overflow: "auto" }}>
              {available.length === 0 ? <p className="muted">Nothing else to add from {active}.</p> : null}
              {available.map((row) => (
                <label key={row.id} className="scope-tag-row">
                  <input type="checkbox" checked={adding.has(row.id)} disabled={disabled} onChange={() => setAdding(toggle(adding, row.id))} />
                  <span>{row.name || row.id}</span>
                </label>
              ))}
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}

/** Inspector editor: name, description and items of an existing set. Assignments use the Assignments tab. */
export function PolicySetEditor({ id, object, items }: { id: string; object: Record<string, unknown> | null; items: unknown[] }) {
  const readOnly = useReadOnly();
  const baseline = useMemo(() => setDraft(object, items), [object, items]);
  const [draft, setDraftState] = useState(baseline);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const candidates = usePolicySetCandidates();

  useEffect(() => {
    setDraftState(baseline);
    setError(null);
  }, [baseline, id]);

  const dirty = JSON.stringify(draft) !== JSON.stringify(baseline);
  useInspectorDirty(`policy-set:${id}`, dirty);

  async function save() {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await savePolicySet({ id, ...toInput(draft) });
      setMessage("Saved the policy set to Intune.");
      requestObjectRefresh(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  useInspectorSaveAction({
    onSave: () => void save(),
    disabled: busy || !dirty || readOnly || !draft.displayName.trim(),
    busy,
    label: dirty ? "Save policy set" : undefined,
  });

  return (
    <div className="stack" style={{ marginTop: "1rem", gap: "0.75rem" }}>
      {error ? (
        <div className="axis-alert axis-alert-danger" role="alert" style={{ whiteSpace: "pre-wrap" }}>
          {error}
        </div>
      ) : null}
      {message ? <div className="axis-alert axis-alert-info">{message}</div> : null}
      <PolicySetFields
        draft={draft}
        candidates={candidates.data}
        candidatesError={candidates.error}
        disabled={busy || readOnly}
        onChange={setDraftState}
      />
    </div>
  );
}
