import { useEffect, useMemo, useState } from "react";
import { popOutObject } from "../../lib/popout";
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

const memberKinds: Record<string, string> = {
  deviceManagementConfigurationPolicyPolicySetItem: "configurationPolicy",
  deviceConfigurationPolicySetItem: "deviceConfiguration",
  deviceCompliancePolicyPolicySetItem: "compliancePolicy",
  windowsAutopilotDeploymentProfilePolicySetItem: "autopilotProfile",
  windows10EnrollmentCompletionPageConfigurationPolicySetItem: "enrollmentConfiguration",
  enrollmentRestrictionsConfigurationPolicySetItem: "enrollmentConfiguration",
  mobileAppPolicySetItem: "mobileApp",
};

export type SetItem = PolicySetItemInput & { name: string; status?: string };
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
    expectedLastModifiedDateTime: str(object?.lastModifiedDateTime) || undefined,
    displayName: str(object?.displayName),
    description: str(object?.description),
    roleScopeTags: [],
    items: items.map((raw) => {
      const row = (raw ?? {}) as Record<string, unknown>;
      const itemType = shortType(row["@odata.type"]);
      return {
        itemType,
        payloadId: str(row.payloadId),
        status: str(row.status),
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
  viewing = false,
  disabled,
  onChange,
}: {
  draft: SetDraft;
  candidates: PolicySetCandidates | null;
  candidatesError: string | null;
  tags?: RoleScopeTag[] | null;
  viewing?: boolean;
  disabled: boolean;
  onChange: (next: SetDraft) => void;
}) {
  const set = (patch: Partial<SetDraft>) => onChange({ ...draft, ...patch });
  const title = disabled ? READ_ONLY_WRITE_HINT : undefined;
  const sections = useMemo(() => [...new Set((candidates?.sections ?? []).map((section) => section.name))], [candidates]);
  const sectionOf = (itemType: string) => candidates?.sections.find((section) => section.itemType === itemType)?.name ?? itemType;
  const [all, setAll] = useState(tags !== undefined);
  const [section, setSection] = useState("");
  const [query, setQuery] = useState("");
  const [openError, setOpenError] = useState("");
  const inSet = new Set(draft.items.map((item) => item.payloadId.toLowerCase()));
  const rows = [...draft.items];
  if (all && !viewing) {
    for (const row of candidates?.items ?? []) {
      if (!inSet.has(row.id.toLowerCase())) {
        rows.push({
          itemType: row.itemType, payloadId: row.id, name: row.name || row.id,
          ...(row.itemType === "mobileAppPolicySetItem" ? { intent: "required" } : {}),
        });
      }
    }
  }
  const needle = query.trim().toLowerCase();
  const visible = rows.filter((item) =>
    (!section || sectionOf(item.itemType) === section) && item.name.toLowerCase().includes(needle)
  ).sort((a, b) => a.name.localeCompare(b.name));
  const included = (item: SetItem) => inSet.has(item.payloadId.toLowerCase());
  const count = visible.filter(included).length;
  function changeMembership(items: SetItem[], add: boolean) {
    const ids = new Set(items.map((item) => item.payloadId));
    set({ items: add ? [...draft.items, ...items.filter((item) => !included(item))]
      : draft.items.filter((item) => !ids.has(item.payloadId)) });
  }

  return (
    <div className="stack policy-set-fields" style={{ gap: "0.75rem" }}>
      {!viewing && <>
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

      </>}
      <div className="policy-set-tools">
        {viewing ? <strong>Members ({draft.items.length})</strong> : (
          <div className="axis-seg">
            <button type="button" className={`axis-seg-btn${!all ? " is-active" : ""}`} aria-pressed={!all} onClick={() => setAll(false)}>In set ({draft.items.length})</button>
            <button type="button" className={`axis-seg-btn${all ? " is-active" : ""}`} aria-pressed={all} onClick={() => setAll(true)}>All items</button>
          </div>
        )}
        <input type="search" className="axis-input" placeholder="Find a policy, app or profile" aria-label="Search items" value={query} onChange={(e) => setQuery(e.target.value)} />
        <select className="axis-input" aria-label="Item type" value={section} onChange={(e) => setSection(e.target.value)}>
          <option value="">All types</option>
          {sections.map((name) => <option key={name}>{name}</option>)}
        </select>
      </div>
      {!viewing && <p className="muted">Checked items belong to this set. Unchecking removes only the membership when you save.</p>}
      {openError && <div role="alert" className="axis-alert axis-alert-danger">{openError}</div>}
      {candidatesError && <div className="axis-alert axis-alert-danger">{candidatesError}</div>}
      {all && !viewing && candidates?.warnings.length ? <div className="axis-alert">{candidates.warnings.join("; ")}</div> : null}
      {all && !viewing && !candidates && !candidatesError && <p className="muted">Loading apps, policies and profiles…</p>}
      {!viewing && visible.length > 0 && (
        <div className="policy-set-row">
          <SelectCheckbox checked={count === visible.length} indeterminate={count > 0 && count < visible.length}
            disabled={disabled} label="Include all visible items" onChange={() => changeMembership(visible, count !== visible.length)} />
          <strong>{count} of {visible.length} visible items included</strong>
        </div>
      )}
      <div className="policy-set-members">
        {!visible.length && (candidates || viewing || !all) && <p className="muted">{!all && !draft.items.length ? "No members in this set." : "No matching items."}</p>}
        {visible.map((item) => {
          const kind = memberKinds[item.itemType];
          return (
            <div className="policy-set-row" key={item.payloadId}>
              {!viewing && <SelectCheckbox checked={included(item)} disabled={disabled} label={`Include ${item.name}`}
                onChange={() => changeMembership([item], !included(item))} />}
              <div className="policy-set-name" title={item.payloadId}>
                {item.name}
                <div className="muted">{sectionOf(item.itemType)}{item.status && item.status !== "success" ? ` · ${item.status}` : ""}</div>
              </div>
              {item.intent && included(item) && (viewing ? <span>{item.intent}</span> : (
                <select className="axis-input" aria-label={`Intent for ${item.name}`} value={item.intent} disabled={disabled}
                  onChange={(e) => set({ items: draft.items.map((row) => row === item ? { ...row, intent: e.target.value } : row) })}>
                  {!INTENTS.some(([value]) => value === item.intent) && <option>{item.intent}</option>}
                  {INTENTS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              ))}
              {kind && viewing && <button type="button" className="axis-btn" onClick={() => {
                setOpenError("");
                void popOutObject(kind, item.payloadId, item.name).catch((err) => setOpenError(String(err)));
              }}>{!disabled && (kind === "configurationPolicy" || kind === "compliancePolicy") ? "Edit policy" : "Open"}</button>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Inspector editor: name, description and items of an existing set. Assignments use the Assignments tab. */
export function PolicySetEditor({ id, object, items }: { id: string; object: Record<string, unknown> | null; items: unknown[] }) {
  const readOnly = useReadOnly();
  const [editing, setEditing] = useState(false);
  const baseline = useMemo(() => setDraft(object, items), [object, items]);
  const [draft, setDraftState] = useState(baseline);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const candidates = usePolicySetCandidates();

  useEffect(() => {
    setDraftState(baseline);
    setEditing(false);
    setError(null);
  }, [baseline, id]);

  const dirty = editing && JSON.stringify(draft) !== JSON.stringify(baseline);
  useInspectorDirty(`policy-set:${id}`, dirty);

  async function save() {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await savePolicySet({ id, ...toInput(draft) });
      setEditing(false);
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
      <div className="device-actions">
        {editing ? <>
          <button type="button" className="axis-btn" disabled={busy} onClick={() => {
            setDraftState(baseline);
            setEditing(false);
            setError(null);
          }}>Cancel</button>
          <button type="button" className="axis-btn axis-btn-primary" disabled={busy || !dirty || readOnly || !draft.displayName.trim()} onClick={() => void save()}>
            {busy ? "Saving…" : "Save policy set"}
          </button>
        </> : <button type="button" className="axis-btn axis-btn-primary" disabled={readOnly} title={readOnly ? READ_ONLY_WRITE_HINT : undefined}
          onClick={() => { setEditing(true); setMessage(null); }}>Edit policy set</button>}
      </div>
      {!editing && draft.description && <p className="muted">{draft.description}</p>}
      <PolicySetFields
        viewing={!editing}
        draft={draft}
        candidates={candidates.data}
        candidatesError={candidates.error}
        disabled={busy || readOnly}
        onChange={setDraftState}
      />
    </div>
  );
}
