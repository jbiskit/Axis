import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useReadOnly } from "../lib/readOnly";
import { invokeWithTasks } from "../lib/tasks";
import { saveTextFile, searchDirectoryGroups } from "../lib/tauri";
import type { DirectoryGroup } from "../types/inventory";
import { PageHeader } from "./ui/PageChrome";
import { BooleanToggle } from "./workbench/BooleanToggle";
import { TrashIcon } from "./workbench/ObjectListMenu";
import { SelectCheckbox, useCheckedIds } from "./workbench/PolicyBulkAssign";

type Audience = { assignments: { groupId: string }[] };
type Item = {
  id: string;
  "@odata.type": string;
  displayName: string;
  description?: string;
  approvalRules?: unknown[];
  includedGroupAssignment?: Audience;
  excludedGroupAssignment?: Audience;
  deferralInDays?: number;
  isPaused?: boolean;
  isHotpatchEnabled?: boolean;
  isOfferOptional?: boolean;
  offerIntervalInDays?: number;
  offerDurationInDays?: number;
};

const families = ["quality", "feature", "driver"];
const familyOf = (item: Item) => families.find(f => item["@odata.type"]?.endsWith(`.${f}UpdatePolicy`) ||
  item["@odata.type"]?.endsWith(`.${f}UpdateRing`));
const actions = { display: "flex", flexWrap: "wrap", gap: "0.5rem", alignItems: "center" } as const;
const call = <T,>(request: object) => invokeWithTasks<T>("autopatch_cmd", { request });

type AutopatchProps = { sources: ReactNode; accessHint: string };

export function AutopatchView(props: AutopatchProps) {
  const [policy, setPolicy] = useState<Item>();
  return <AutopatchList key={policy?.id ?? "policies"} policy={policy} open={setPolicy} {...props} />;
}

function AutopatchList({ policy, open, sources, accessHint }: AutopatchProps & { policy?: Item; open: (item?: Item) => void }) {
  const parent = policy?.id;
  const kind = policy ? "ring" : "policy";
  const readOnly = useReadOnly();
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState("");
  const [failure, setFailure] = useState("");
  const [selected, select] = useState<string>();
  const [deleting, setDeleting] = useState<Item[]>([]);
  const selection = useCheckedIds(items.map(item => item.id));
  const checked = items.filter(item => selection.checkedIds.has(item.id));
  const current = items.find(item => item.id === selected);
  const disabled = busy || loading;

  useEffect(() => {
    let ignore = false;
    setLoading(true);
    setError("");
    call<Item[]>({ action: "list", parent }).then(rows => {
      if (!ignore) setItems(rows);
    }).catch(err => {
      if (!ignore) {
        setItems([]);
        setError(String(err));
      }
    }).finally(() => { if (!ignore) setLoading(false); });
    return () => { ignore = true; };
  }, [parent, revision]);

  function refresh() {
    setDeleting([]);
    setRevision(n => n + 1);
  }

  async function save(draft: object) {
    setBusy(true);
    setFailure("");
    try {
      const created = await call<Item | null>({ action: "save", parent, id: current?.id, draft });
      select(created?.id ?? current?.id);
      refresh();
    } catch (err) {
      setFailure(String(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    setFailure("");
    let completed = 0;
    try {
      for (const item of deleting) {
        await call({ action: "delete", parent, id: item.id });
        completed++;
      }
    } catch (err) {
      setFailure(`Deleted ${completed} of ${deleting.length}. Stopped at ${deleting[completed]?.displayName}. ${err}`);
    } finally {
      selection.clear();
      select(undefined);
      refresh();
      setBusy(false);
    }
  }

  function trash(rows: Item[]) {
    if (readOnly) return null;
    const label = rows.length === 1 ? `Delete ${rows[0].displayName}` : `Delete ${rows.length} selected`;
    return <button type="button" className="axis-btn axis-btn-icon object-delete-icon" disabled={disabled}
      title={label} aria-label={label} onClick={() => setDeleting(rows)}><TrashIcon /></button>;
  }

  function exportRows(rows: Item[]) {
    void saveTextFile({ title: "Export Autopatch JSON", suggestedName: "autopatch.json",
      contents: JSON.stringify(rows, null, 2) }).catch(err => setFailure(String(err)));
  }

  const refreshButton = <button className="axis-btn" disabled={disabled} onClick={refresh}>Refresh</button>;
  return <div className="stack">
    <PageHeader eyebrow="Windows Update · Graph beta" title={policy ? policy.displayName : "Windows Autopatch"}
      description={policy ? "Deployment rings for this policy" : "Manage quality, feature and driver policies created through the Windows Autopatch API."}
      onRefresh={busy ? undefined : refresh} refreshing={loading} actions={<>
        {policy && <button className="axis-btn" disabled={busy} onClick={() => open()}>Back to policies</button>}
        {!readOnly && !error && <button className="axis-btn axis-btn-primary" disabled={disabled}
          onClick={() => select("new")}>Create {kind}</button>}
        {refreshButton}
      </>} />
    {sources}
    {error && <div role="alert" className="axis-alert axis-alert-danger">
      {error.includes("HTTP 403") && <p>{accessHint}</p>}
      <pre style={{ whiteSpace: "pre-wrap" }}>{error}</pre>
    </div>}
    {failure && <div role="alert" className="axis-alert axis-alert-danger" style={{ whiteSpace: "pre-wrap" }}>{failure}</div>}
    {deleting.length > 0 && <section className="axis-panel axis-panel-padded stack" role="alert">
      <strong>Delete from Windows Autopatch?</strong>
      <ul>{deleting.map(row => <li key={row.id}>{row.displayName}</li>)}</ul>
      This can interrupt update delivery to assigned devices. This action cannot be undone.
      <div style={actions}>
        <button className="axis-btn axis-btn-danger" disabled={disabled || readOnly} onClick={remove}>Delete {deleting.length}</button>
        <button className="axis-btn" disabled={busy} onClick={() => setDeleting([])}>Cancel</button>
      </div>
    </section>}
    {loading ? <p role="status">Loading Autopatch…</p> : !error && <>
      {items.length === 0 ? <p>{policy ? "No deployment rings in this policy." :
        "No direct Graph policies found. Select Intune profiles to see rings and profiles created by Autopatch groups."}</p> : <section className="axis-panel">
        <div className="axis-panel-padded" style={actions}>
          <button className="axis-btn" onClick={() => exportRows(checked.length ? checked : items)}>
            Export {checked.length || items.length} as JSON
          </button>
          {checked.length > 0 && trash(checked)}
        </div>
        <table className="axis-table">
          <thead><tr>
            <th className="axis-table-check"><SelectCheckbox checked={selection.allSelected} indeterminate={checked.length > 0}
              label="Select all" onChange={selection.toggleAll} /></th>
            <th>Name</th><th>{policy ? "Deferral" : "Type"}</th><th>{policy ? "Offers" : "Approval rules"}</th><th>Actions</th>
          </tr></thead>
          <tbody>{items.map(row => <tr key={row.id}>
            <td><SelectCheckbox checked={selection.checkedIds.has(row.id)} label={`Select ${row.displayName}`} onChange={() => selection.toggle(row.id)} /></td>
            <td><button className="axis-btn" disabled={busy} onClick={() => select(row.id)}>{row.displayName}</button></td>
            <td>{policy ? `${row.deferralInDays ?? 0} days` : familyOf(row) ?? "Unknown"}</td>
            <td>{policy ? (row.isPaused ? "Paused" : "Active") : row.approvalRules?.length ?? "—"}</td>
            <td>{!policy && familyOf(row) && <button className="axis-btn" disabled={busy} onClick={() => open(row)}>Rings</button>} {trash([row])}</td>
          </tr>)}</tbody>
        </table>
      </section>}
      {(current || selected === "new") && <section className="axis-panel axis-panel-padded stack">
        <div style={actions}>
          <strong>{current?.displayName ?? `New ${kind}`}</strong>
          {current && <>{refreshButton}{trash([current])}</>}
          <button className="axis-btn" disabled={busy} onClick={() => select(undefined)}>Close</button>
        </div>
        {current && <details><summary>Raw Graph JSON</summary><pre style={{ overflow: "auto" }}>{JSON.stringify(current, null, 2)}</pre></details>}
        {(!current || familyOf(current)) && <Editor key={selected} item={current} policy={policy}
          disabled={busy || readOnly || deleting.length > 0} save={save} />}
      </section>}
    </>}
  </div>;
}

function Editor({ item, policy, disabled, save }: {
  item?: Item;
  policy?: Item;
  disabled: boolean;
  save: (draft: object) => Promise<void>;
}) {
  const source = policy ?? item;
  const [family, setFamily] = useState(source ? familyOf(source) : "quality");
  const [replaceRules, setReplaceRules] = useState(false);
  const [automatic, setAutomatic] = useState(false);
  const [paused, setPaused] = useState(item?.isPaused ?? true);
  const [hotpatch, setHotpatch] = useState(item?.isHotpatchEnabled ?? false);
  const [optional, setOptional] = useState(item?.isOfferOptional ?? false);
  const [included, setIncluded] = useState(item?.includedGroupAssignment?.assignments?.map(g => g.groupId).join("\n") ?? "");
  const [excluded, setExcluded] = useState(item?.excludedGroupAssignment?.assignments?.map(g => g.groupId).join("\n") ?? "");
  const [draft, setDraft] = useState<object>();
  const [query, setQuery] = useState("");
  const [groups, setGroups] = useState<DirectoryGroup[]>([]);
  const [problem, setProblem] = useState("");
  const [searching, setSearching] = useState(false);

  async function search() {
    setSearching(true);
    setGroups([]);
    setProblem("");
    try {
      const result = await searchDirectoryGroups(query.trim());
      const matches = result.groups.filter(g => g.membership !== "dynamicUser");
      if (result.error) setProblem(result.error);
      else if (!matches.length) setProblem("No matching device groups found.");
      else setGroups(matches);
    } catch (err) {
      setProblem(String(err));
    } finally {
      setSearching(false);
    }
  }

  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const ids = (text: string) => text.trim().split(/[\s,;]+/).filter(Boolean);
    setDraft({
      family,
      displayName: fields.get("displayName"),
      description: fields.get("description"),
      replaceApprovalRules: !policy && item ? replaceRules : undefined,
      approvalDelay: fields.has("approvalDelay") ? Number(fields.get("approvalDelay")) : undefined,
      ring: policy && {
        included: ids(included), excluded: ids(excluded),
        deferralInDays: Number(fields.get("deferral")),
        isPaused: paused,
        isHotpatchEnabled: family === "quality" ? hotpatch : undefined,
        isOfferOptional: family === "feature" ? optional : undefined,
        offerIntervalInDays: family === "feature" ? Number(fields.get("interval")) : undefined,
        offerDurationInDays: family === "feature" ? Number(fields.get("duration")) : undefined,
      },
    });
  }

  function toggle(label: string, checked: boolean, change: (next: boolean) => void) {
    return <div style={actions}><BooleanToggle checked={checked} ariaLabel={label} onChange={change} />{label}</div>;
  }
  function days(name: string, label: string, value = 0, max = 30) {
    return <label className="device-field">{label} (days)
      <input className="axis-input" name={name} type="number" required min={0} max={max} defaultValue={value} />
    </label>;
  }

  if (policy && item && (!item.includedGroupAssignment?.assignments || !item.excludedGroupAssignment?.assignments)) {
    return <p role="alert">Graph omitted group assignments. Editing is disabled to protect existing targeting.</p>;
  }

  return <form className="stack" onSubmit={review}>
    <fieldset className="stack" disabled={disabled || !!draft} style={{ border: 0, padding: 0, minWidth: 0 }}>
      <label className="device-field">Update type
        <select className="axis-input" value={family} disabled={!!item || !!policy} onChange={e => {
          setFamily(e.target.value);
          setAutomatic(false);
        }}>
          <option value="quality">Quality updates</option>
          <option value="feature">Feature updates</option>
          <option value="driver">Drivers and firmware</option>
        </select>
      </label>
      <label className="device-field">Display name
        <input className="axis-input" required maxLength={200} name="displayName" defaultValue={item?.displayName} />
      </label>
      <label className="device-field">Description
        <textarea className="axis-input" required={!item} maxLength={1500} name="description" defaultValue={item?.description ?? ""} />
      </label>
      {!policy && item && <div>
        <strong>Current approval rules</strong>
        <pre style={{ overflow: "auto" }}>{JSON.stringify(item.approvalRules ?? [], null, 2)}</pre>
        {family !== "feature" && toggle("Replace all approval rules", replaceRules, setReplaceRules)}
      </div>}
      {!policy && (!item || replaceRules) && <>
        {family !== "feature" && toggle(family === "quality" ? "Automatically approve monthly security updates" :
          "Automatically approve drivers and firmware", automatic, setAutomatic)}
        {family !== "feature" && automatic ? days("approvalDelay", "Delay before approval") :
          <p className="muted">No automatic approvals. Approve content separately through Graph before expecting deployment.</p>}
      </>}
      {policy && <>
        <div style={actions}>
          {days("deferral", "Deferral after approval", item?.deferralInDays)}
          {toggle("Pause offers", paused, setPaused)}
          {family === "quality" && toggle("Enable hotpatch", hotpatch, setHotpatch)}
          {family === "feature" && <>
            {toggle("Optional offer", optional, setOptional)}
            {days("interval", "Offer interval", item?.offerIntervalInDays, 2147483647)}
            {days("duration", "Rollout duration", item?.offerDurationInDays ?? 1, 2147483647)}
          </>}
        </div>
        {family === "feature" && <p className="muted">An interval of zero offers the update to the whole ring at once. Otherwise the interval must fit within the duration.</p>}
        <strong>Entra device groups</strong>
        <div style={actions}>
          <input className="axis-input" style={{ maxWidth: "26rem" }} aria-label="Search Entra groups" placeholder="Group name"
            value={query} onChange={e => setQuery(e.target.value)} disabled={searching}
            onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); if (query.trim()) void search(); } }} />
          <button type="button" className="axis-btn" disabled={searching || !query.trim()} onClick={search}>Search groups</button>
        </div>
        {problem && <p role="alert">{problem}</p>}
        {groups.map(g => <div key={g.id} style={actions}>
          {g.displayName} <small>{g.id}</small>
          <button type="button" className="axis-btn" onClick={() => setIncluded([included, g.id].filter(Boolean).join("\n"))}>Include</button>
          <button type="button" className="axis-btn" onClick={() => setExcluded([excluded, g.id].filter(Boolean).join("\n"))}>Exclude</button>
        </div>)}
        <label className="device-field">Included group IDs · one per line
          <textarea className="axis-input" required value={included} onChange={e => setIncluded(e.target.value)} />
        </label>
        <label className="device-field">Excluded group IDs · one per line
          <textarea className="axis-input" value={excluded} onChange={e => setExcluded(e.target.value)} />
        </label>
        <div className="axis-alert axis-alert-info">Assigning groups can enroll devices in Autopatch and change which updates they receive.
          Verify device membership and check for overlapping Intune policies before saving. Pausing stops offers, not enrollment.</div>
      </>}
    </fieldset>
    {draft ? <>
      <strong>Review changes for {policy?.displayName ?? "Windows Autopatch"}</strong>
      {!policy && (!item || replaceRules) && <p>{automatic
        ? family === "quality" ? "Automatically approve monthly security updates." : "Automatically approve driver and firmware updates."
        : "Save without any automatic approval rules."}</p>}
      <pre style={{ overflow: "auto" }}>{JSON.stringify(draft, null, 2)}</pre>
      <div style={actions}>
        <button type="button" className="axis-btn axis-btn-primary" disabled={disabled}
          onClick={() => void save(draft)}>{item ? "Save changes" : policy ? "Create ring" : "Create policy"}</button>
        <button type="button" className="axis-btn" disabled={disabled} onClick={() => setDraft(undefined)}>Back to edit</button>
      </div>
    </> : !disabled && <div><button type="submit" className="axis-btn axis-btn-primary">Review changes</button></div>}
  </form>;
}
