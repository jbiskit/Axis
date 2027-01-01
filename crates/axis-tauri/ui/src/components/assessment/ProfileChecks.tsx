import { useEffect, useRef, useState } from "react";
import type { Tenant } from "../../hooks/useTenantRegistry";
import { configuredRule, today, type CheckOverride, type ProfileCheck, type ProfileDraft, type ProfileException } from "../../lib/assessmentProfiles";
import { rulesVersion } from "../../lib/tenantChecks";
import { severities } from "../../lib/reportActions";
import { customId, describeCustom, purposes, type CustomCheck } from "../../lib/customChecks";
import { BaselineReferences } from "../BaselineReferences";
import { CloseButton } from "../ui/CloseButton";
import { SelectCheckbox } from "../workbench/PolicyBulkAssign";
import { WorkspaceSplit } from "../workbench/shared";

const layoutKey = "axis.assessmentLibrary.groupByWorkload";

type Props = {
  draft: ProfileDraft;
  rules: readonly ProfileCheck[];
  tenants: Tenant[];
  change: (draft: ProfileDraft) => void;
  exception: (controlId: string, entry?: ProfileException) => void;
  customOnly: boolean;
  editCheck: (check: CustomCheck) => void;
  removeCheck: (check: CustomCheck) => void;
};

function Severity({ value }: { value: ProfileCheck["severity"] }) {
  if (!value) return <span className="muted">Per finding</span>;
  return <span className="profile-severity" data-severity={value}>{value}</span>;
}

const authored = (r: ProfileCheck) => "purpose" in r ? undefined : r.customCheck;
const purposeOf = (r: ProfileCheck) => "purpose" in r ? r.purpose : r.customCheck?.purpose ?? "Security";

export function ProfileChecks({ draft, rules, tenants, change, exception, customOnly, editCheck, removeCheck }: Props) {
  const available = customOnly ? rules.filter(authored) : rules;
  const [query, setQuery] = useState("");
  const [purpose, setPurpose] = useState("");
  const [workload, setWorkload] = useState("");
  const [filter, setFilter] = useState("");
  const [grouped, setGrouped] = useState(() => {
    try { return localStorage.getItem(layoutKey) === "true"; }
    catch { return false; }
  });
  const list = useRef<HTMLDivElement>(null);
  const [focus, setFocus] = useState(customOnly ? available[0]?.id : draft.checks[0] || rules[0]?.id);
  const selected = new Set(draft.checks);
  const readOnly = !draft.id;
  const term = query.trim().toLowerCase();
  const workloads = [...new Set(available.map(r => r.workload))].sort();
  const [folded, setFolded] = useState<string[] | null>(null);
  const activeWorkload = rules.find(r => r.id === focus)?.workload;
  const collapsed = folded ?? (grouped && !term && !workload && !filter && !purpose
    ? workloads.filter(name => name !== activeWorkload) : []);
  useEffect(() => {
    setFolded(null);
    list.current?.scrollTo(0, 0);
  }, [workload, filter, query, purpose]);
  useEffect(() => {
    list.current?.querySelector(".is-selected")?.scrollIntoView({ block: "nearest" });
  }, [grouped]);
  const shown = available.filter(r => (!workload || r.workload === workload) &&
    (!purpose || purpose === purposeOf(r)) &&
    (!term || [r.title, r.id, r.workload, r.expected, ...("purpose" in r ? [r.source, r.purpose, r.guidance] :
      [r.scope, r.evidence, purposeOf(r), ...r.mappings, ...r.references.map(s => s.title)])]
      .some(s => s.toLowerCase().includes(term))) &&
    (!filter || (filter === "rules" ? "purpose" in r : filter === "core" ? !("purpose" in r) && !r.customCheck :
      filter === "authored" ? !!authored(r) :
        filter === "included" ? selected.has(r.id) : filter === "excluded" ? !selected.has(r.id) :
      filter === "threshold" ? !!r.threshold || !!authored(r) : filter === "custom" ? !!draft.overrides[r.id] :
      draft.exceptions.some(e => e.controlId === r.id))));
  const groups = new Map<string, ProfileCheck[]>();
  for (const r of shown) {
    const group = grouped ? r.workload : "";
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group)!.push(r);
  }
  const allCollapsed = grouped && groups.size > 0 && [...groups.keys()].every(key => collapsed.includes(key));

  function include(rows: ProfileCheck[], checked: boolean) {
    const ids = new Set(draft.checks);
    for (const r of rows) {
      if (checked) ids.add(r.id);
      else ids.delete(r.id);
    }
    change({ ...draft, checks: rules.filter(r => ids.has(r.id)).map(r => r.id) });
  }

  function selection(rows: ProfileCheck[], label: string) {
    const count = rows.filter(r => selected.has(r.id)).length;
    return <SelectCheckbox label={label} checked={!!rows.length && count === rows.length}
      indeterminate={count > 0 && count < rows.length} disabled={readOnly || !rows.length}
      onChange={() => include(rows, count !== rows.length)} />;
  }

  function configure(r: ProfileCheck, edit: CheckOverride) {
    const overrides = { ...draft.overrides };
    const settings: CheckOverride = {};
    if (edit.severity && edit.severity !== r.severity) settings.severity = edit.severity;
    if (edit.threshold !== undefined && edit.threshold !== r.threshold?.value) settings.threshold = edit.threshold;
    if (Object.keys(settings).length) overrides[r.id] = settings;
    else delete overrides[r.id];
    change({ ...draft, overrides });
  }

  function inspector(r: ProfileCheck) {
    const settings = draft.overrides[r.id];
    const limit = r.threshold;
    const quantity = settings?.threshold ?? limit?.value;
    const invalid = limit && (quantity === undefined || !Number.isInteger(quantity) || quantity < limit.min || quantity > limit.max);
    const included = selected.has(r.id);
    const entries = draft.exceptions.filter(e => e.controlId === r.id);
    const custom = !("purpose" in r) && !invalid && settings?.threshold !== undefined ? configuredRule(r, settings) : null;
    const check = authored(r);
    return <aside key={r.id} className="profile-inspector" aria-label="Check details">
      <div className="profile-line"><code>{r.id}</code><CloseButton onClick={() => { setFolded(collapsed); setFocus(""); }} /></div>
      <h2>{r.title}</h2>
      <div className="muted">{r.workload} · {"purpose" in r ? r.purpose + " · Axis rules v" + rulesVersion :
        check ? check.purpose + " · Custom check" :
        (r.sources.length ? "Live evidence" : r.access) + " · Revision " + r.revision}</div>
      {!readOnly && <label className="profile-include"><input type="checkbox" className="axis-check" checked={included}
        onChange={e => include([r], e.target.checked)} /> Include in this profile</label>}
      <section><h3>{check ? "Custom requirement" : "Baseline requirement"}</h3>
        <p>{r.expected}</p>
        {"purpose" in r ? <>
          <h3>Evidence source</h3><p>{r.source}</p><p className="muted">{r.guidance}</p>
        </> : <><p className="muted">{r.scope}</p>
          {check ? <><h3>Read access</h3><p className="muted">{r.access}</p></> : <BaselineReferences baseline={r} />}</>}
      </section>
      {check ? <section>
        <div className="profile-line">
          <button className="axis-btn axis-btn-primary" onClick={() => editCheck(check)}>Edit check</button>
          <button className="axis-link" onClick={() => editCheck({ ...check, id: customId(), title: check.title.slice(0, 95) + " copy" })}>Duplicate</button>
          <button className="axis-link" onClick={() => removeCheck(check)}>Remove</button>
        </div>
        <p>Severity · <Severity value={check.severity} /></p>
        <h3>Business impact</h3><p>{check.impact}</p>
        <h3>Recommended remediation</h3><p>{check.remediation}</p>
      </section> : <section>
        <div className="profile-line"><h3>Profile settings</h3>
          {!readOnly && settings && <button type="button" className="axis-link" onClick={() => configure(r, {})}>Reset defaults</button>}
        </div>
        <label className="profile-field">Finding severity
          <select className="axis-input" value={settings?.severity ?? r.severity ?? ""} disabled={readOnly || !included}
            onChange={e => configure(r, { ...settings, severity: (e.target.value || undefined) as ProfileCheck["severity"] })}>
            {!("severity" in r) && <option value="">Per finding</option>}
            {severities.filter(s => s !== "Unrated").map(s => <option key={s}>{s}</option>)}
          </select>
        </label>
        <small className="muted">Default · {r.severity ?? "Per finding. Evidence gaps remain unrated."}</small>
        {limit && <>
          <label className="profile-field">{limit.label} ({limit.unit})
            <input className="axis-input" type="number" step="1" min={limit.min} max={limit.max}
              aria-invalid={!!invalid} disabled={!included || readOnly} value={Number.isFinite(quantity) ? quantity : ""}
              onChange={e => configure(r, { ...settings, threshold: e.target.valueAsNumber })} />
          </label>
          <small className={invalid ? "tenant-issue" : "muted"}>{invalid ? "Use a whole number from " + limit.min + " to " + limit.max :
            "Default · " + limit.value + " " + limit.unit}</small>
          {custom && <p>Profile · {custom.expected === r.expected ? custom.scope : custom.expected}</p>}
        </>}
        {!included && <p className="muted">Include this check to save settings and exceptions for it.</p>}
      </section>}
      {!readOnly && <section>
        <div className="profile-line"><h3>Exceptions ({entries.length})</h3>
          <button type="button" className="axis-link" disabled={!included || !tenants.length} onClick={() => exception(r.id)}>+ Add</button>
        </div>
        {entries.map(e => <div key={e.tenantId} className="profile-note">
          <div className="profile-line"><strong>{tenants.find(t => t.id === e.tenantId)?.name ?? e.tenantId}</strong>
            <button className="axis-link" disabled={!included} onClick={() => exception(r.id, e)}>Edit</button></div>
          <p>{e.reason}</p>
          <small className={e.expires < today() ? "tenant-issue" : "muted"}>{e.owner} · {e.expires < today() ? "Expired" : "Until"} {e.expires}</small>
        </div>)}
        {!entries.length && <p className="muted">{tenants.length ? "No exceptions recorded." : "Register a tenant to document exceptions."}</p>}
      </section>}
    </aside>;
  }

  const focused = shown.find(r => r.id === focus && (!grouped || !collapsed.includes(r.workload)));
  return <WorkspaceSplit widthKey="axis.assessmentLibraryWidth" maxShare={0.48} minListWidth={480}
    inspector={focused ? inspector(focused) : null}
    master={<>
      <div className="profile-tools">
        <input className="axis-input" type="search" aria-label="Search checks" placeholder="Search checks or control IDs…"
          value={query} onChange={e => setQuery(e.target.value)} />
        <select className="axis-input" aria-label="Purpose" value={purpose} onChange={e => setPurpose(e.target.value)}>
          <option value="">All purposes</option>
          {purposes.map(p => <option key={p}>{p}</option>)}
        </select>
        <select className="axis-input" aria-label="Workload" value={workload} onChange={e => setWorkload(e.target.value)}>
          <option value="">All workloads</option>{workloads.map(w => <option key={w}>{w}</option>)}
        </select>
        <select className="axis-input" aria-label="Show checks" value={filter} onChange={e => setFilter(e.target.value)}>
          <option value="">{customOnly ? "All custom checks" : "All checks"}</option>
          {!customOnly && <>
            <option value="core">Axis Core</option><option value="rules">Axis rules</option>
            {!!draft.customChecks?.length && <option value="authored">Custom checks</option>}
            <option value="threshold">Adjustable thresholds</option>
            {!readOnly && <option value="custom">Customised defaults</option>}
          </>}
          {!readOnly && <><option value="included">Included</option><option value="excluded">Excluded</option>
            <option value="exception">Exceptions</option></>}
        </select>
        <div className="assessment-layout profile-layout-switch" role="group" aria-label="Group checks">
          {[false, true].map(value => <button key={String(value)} type="button" className="axis-btn" aria-pressed={value === grouped}
            onClick={() => {
              setGrouped(value);
              setFolded(null);
              try { localStorage.setItem(layoutKey, String(value)); }
              catch { /* Keep this layout for the open editor. */ }
            }}>{value ? "By workload" : "List"}</button>)}
        </div>
      </div>
      <div className="axis-table-wrap profile-list" ref={list}>
        <table className="axis-table">
          <colgroup>{!readOnly && <col className="pick" />}<col />
            {!grouped && <col className="workload" />}<col className="purpose" /><col className="severity" /><col className="threshold" />
          </colgroup>
          <thead><tr>{!readOnly && <th>{selection(shown, "Include all filtered checks")}</th>}
            <th>{grouped && groups.size ? <div className="profile-line">
              Workload ({groups.size})
              <button className="axis-link" onClick={() => {
                setFolded(allCollapsed ? [] : [...groups.keys()]);
                list.current?.scrollTo(0, 0);
              }}>{allCollapsed ? "Expand all" : "Collapse all"}</button>
            </div> : "Check"}</th>
            {!grouped && <th className="workload">Workload</th>}
            {allCollapsed ? <th colSpan={3} className="profile-count">Checks included</th> : <><th className="purpose">Purpose</th><th>Severity</th><th>Threshold</th></>}
          </tr></thead>
          {[...groups].map(([key, rows]) => <tbody key={key}>
            {grouped && <tr className="profile-group">
              {!readOnly && <td>{selection(rows, "Include filtered " + key + " checks")}</td>}
              <th scope="rowgroup" colSpan={4}><button className="axis-link" aria-expanded={!collapsed.includes(key)}
                onClick={() => setFolded(collapsed.includes(key) ? collapsed.filter(k => k !== key) : [...collapsed, key])}>
                <span>{collapsed.includes(key) ? "▸" : "▾"} {key}</span>
                <small>{rows.filter(r => selected.has(r.id)).length} of {rows.length} included</small>
              </button></th>
            </tr>}
            {(!grouped || !collapsed.includes(key)) && rows.map(r => {
              const override = draft.overrides[r.id];
              const n = override?.threshold ?? r.threshold?.value;
              const check = authored(r);
              return <tr key={r.id} className={"row-link" + (focus === r.id ? " is-selected" : "")} onClick={() => setFocus(r.id)}>
                {!readOnly && <td>{selection([r], "Include " + r.title)}</td>}
                <td><button className="axis-link profile-name" title={r.title + " · " + r.id}
                  aria-pressed={focus === r.id}>{r.title}</button>
                  {draft.exceptions.some(e => e.controlId === r.id) && <span className="profile-flag" role="img"
                    aria-label="Documented exception" title="Documented exception"> ◇</span>}
                </td>
                {!grouped && <td className="workload muted" title={r.workload}>{r.workload}</td>}
                <td className="purpose muted">{purposeOf(r)}</td>
                <td><Severity value={override?.severity ?? r.severity} /></td>
                <td className={override?.threshold !== undefined ? "profile-override" : "muted"} title={r.expected}>
                  {check ? "Allow " + describeCustom(check).limit : r.threshold ? Number.isFinite(n) ? n + " " + r.threshold.unit : "Invalid" : "—"}
                </td>
              </tr>;
            })}
          </tbody>)}
        </table>
        {!shown.length && <p className="muted profile-empty">No checks match these filters.</p>}
      </div>
      <footer className="profile-line">
        <span className="muted">{shown.length} matched · {available.filter(r => selected.has(r.id)).length} included
          {!customOnly && " · " + draft.checks.filter(id => draft.overrides[id]).length + " customised"}</span>
        {!readOnly && <div><button className="axis-link" disabled={!shown.length} onClick={() => include(shown, true)}>Include filtered</button>
          <button className="axis-link" disabled={!shown.length} onClick={() => include(shown, false)}>Clear filtered</button></div>}
      </footer>
    </>} />;
}
