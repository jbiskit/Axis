import { useRef, useState, type Ref } from "react";
import { checkError, comparisons, condition, describeCustom, evaluateCustom, fieldTitle, operatorTitle, purposes,
  type Condition, type CustomCheck, type PreviewRow } from "../../lib/customChecks";
import { checkSources, findSuggestion, type CustomSource } from "../../lib/customCheckSources";
import { useInspectorDirty } from "../../lib/inspectorDrafts";
import { severities } from "../../lib/reportActions";
import { ConfirmActionDialog } from "../devices/ConfirmActionDialog";
import { DiscardChangesDialog } from "../ui/useDialogDismiss";
import { BooleanToggle } from "../workbench/BooleanToggle";
import { Dropdown } from "../ui/Dropdown";
import { examples, startCheck } from "./customExamples";
import "../../styles/customChecks.css";

const sources = Object.keys(checkSources) as CustomSource[];
type Props = {
  initial: CustomCheck;
  editing: boolean;
  duplicate: (title: string) => boolean;
  save: (check: CustomCheck) => void;
  close: () => void;
};

function Conditions({ source, scope, rows, change }: {
  source: CustomSource; scope?: boolean; rows: Condition[]; change: (rows: Condition[]) => void;
}) {
  const fields = checkSources[source].fields;
  const keys = Object.keys(fields);
  function add() {
    const key = keys.find(k => !rows.some(row => row.field === k)) ?? keys[0];
    change([...rows, condition(source, key)]);
  }
  return <>
    {rows.map((row, i) => {
      const field = fields[row.field];
      const label = (scope ? "Scope filter " : "Condition ") + (i + 1);
      const update = (item: Condition) => change(rows.map((r, index) => i === index ? item : r));
      return <div className="custom-condition" key={i} role="group" aria-label={label}>
        <select className="axis-input" aria-label={label + " field"} title={fieldTitle(field)} value={row.field}
          onChange={e => update(condition(source, e.target.value))}>
          {keys.map(k => <option value={k} key={k}>{fieldTitle(fields[k])}</option>)}
        </select>
        <select className="axis-input" aria-label={label + " comparison"} title={operatorTitle(row.op)} value={row.op}
          onChange={e => update({ ...row, op: e.target.value as Condition["op"] })}>
          {comparisons(field).map(op => <option key={op} value={op}>{operatorTitle(op)}</option>)}
        </select>
        {field.type === "boolean" ? <div className="custom-bool">
          <BooleanToggle ariaLabel={label + " " + field.label} checked={row.value === true} onChange={value => update({ ...row, value })} />
          {row.value ? "Yes" : "No"}</div>
        : field.options ? <select className="axis-input" aria-label={label + " target"} title={String(row.value)} value={String(row.value)}
          onChange={e => update({ ...row, value: e.target.value })}>
          {field.options.map(v => <option key={v}>{v}</option>)}
        </select> : field.type === "number" ? <label className="custom-value">
          <input className="axis-input" type="number" aria-label={label + " threshold"} step="any"
            value={Number.isFinite(row.value) ? String(row.value) : ""} onChange={e => update({ ...row, value: e.target.valueAsNumber })} />
          {field.unit && <small className="muted">{field.unit}</small>}
        </label> : field.suggestions ? <Dropdown key={row.field} label={label + " value"} options={field.suggestions}
          allowCustom showCodes={field.showCodes} maxLength={200}
          value={findSuggestion(field, String(row.value))?.value ?? String(row.value)} onChange={value => update({ ...row, value })} />
        : <input className="axis-input" type="text" maxLength={200} placeholder="Value" aria-label={label + " value"}
          value={String(row.value)} onChange={e => update({ ...row, value: e.target.value })} />}
        <button className="axis-link custom-remove" type="button" disabled={!scope && rows.length === 1}
          aria-label={"Remove " + label} onClick={() => change(rows.filter((_, index) => index !== i))}>×</button>
      </div>;
    })}
    <button type="button" className="axis-link" disabled={rows.length >= 10} onClick={add}>
      {scope ? "+ Add filter" : "+ Add condition"}
    </button>
  </>;
}

function Preview({ check, panel, edit }: { check: CustomCheck; panel: Ref<HTMLElement>; edit: () => void }) {
  const sample = examples[check.source];
  const problem = checkError({ ...check, title: "Preview", impact: "Preview", remediation: "Preview" });
  const rows: PreviewRow[] = [];
  const result = !problem && evaluateCustom(check, sample.records, rows);
  const description = describeCustom(check);
  const counts = (state: PreviewRow["state"]) => rows.filter(r => r.state === state).length;
  const outside = counts("Outside scope");
  const [showAll, setAll] = useState(false);
  return <aside className="custom-preview profile-page" ref={panel} tabIndex={-1} aria-label="Custom check preview">
    <div className="profile-line"><h3>Live preview</h3><span className="custom-sample">Sample data</span>
      <button type="button" className="axis-link custom-jump" onClick={edit}>Back to editor ↑</button></div>
    <p className="muted">Fictional records · No tenant reads</p>
    {result ? <>
      <div className="custom-verdict" aria-live="polite" aria-atomic="true">
        <div className="profile-line"><strong data-verdict={result.outcome}>{result.outcome}</strong>
          <span className="profile-severity" data-severity={check.severity}>Failure severity · {check.severity}</span></div>
        {!!check.scope.length && <p className="muted">{description.scope}</p>}
        <p>{description.expected}</p>
        <div className="custom-counts">
          <span data-verdict="Failed">{counts("Failed")} failed</span>
          <span data-verdict="Passed">{counts("Passed")} passed</span>
          <span data-verdict="Unknown">{counts("Unknown")} unknown</span>
          <span className="muted">{outside} outside scope</span>
        </div>
        <div className="custom-meter" aria-hidden="true">{(["Failed", "Passed", "Unknown"] as const).map(state =>
          <i key={state} data-verdict={state} style={{ flex: counts(state) }} />)}</div>
      </div>
      <table className="axis-table">
        <thead><tr><th>Record</th><th>Observed</th><th>Result</th></tr></thead>
        <tbody>{rows.filter(r => showAll || r.state !== "Outside scope").map((r, i) => <tr key={i}>
          <td>{r.name}</td><td>{r.observed}</td><td data-verdict={r.state}>{r.state}</td>
        </tr>)}</tbody>
      </table>
      {!!outside && <button type="button" className="axis-link" onClick={() => setAll(!showAll)}>
        {showAll ? "Hide" : "Show"} {outside} outside scope</button>}
      <section><h3>Why this result</h3>
        <p>{result.observed}</p><p className="muted">{sample.note}</p>
        {!!counts("Unknown") && <p className="muted">Missing values cannot establish a pass.</p>}
      </section>
    </> : <p role="status" className="tenant-issue">{problem}</p>}
    <section><h3>Business impact</h3><p>{check.impact || "—"}</p>
      <h3>Recommended remediation</h3><p>{check.remediation || "—"}</p></section>
  </aside>;
}

export function CustomCheckBuilder({ initial, editing, duplicate, save, close }: Props) {
  const [draft, setDraft] = useState(initial);
  const [preset, setPreset] = useState(initial);
  const name = useRef<HTMLInputElement>(null);
  const preview = useRef<HTMLElement>(null);
  const [discard, setDiscard] = useState(false);
  const [pending, setPending] = useState<{ title: string; message: string; confirm: string; act: () => void }>();
  const dirty = JSON.stringify(preset) !== JSON.stringify(draft);
  useInspectorDirty("custom-check/" + initial.id, dirty);
  const source = checkSources[draft.source];
  const problem = checkError(draft) || (duplicate(draft.title) ? "Use a unique check name in this profile." : "");
  const change = (patch: Partial<CustomCheck>) => setDraft({ ...draft, ...patch });
  function cancel() {
    if (dirty) setDiscard(true);
    else close();
  }
  function load(value: string) {
    const next = value === "blank" ? startCheck(draft.source, false, draft.id) : startCheck(value as CustomSource, true, draft.id);
    const act = () => { if (!editing) setPreset(next); setDraft(next); };
    if (!dirty && !editing) return act();
    setPending({ title: "Replace this check?", message: "This replaces the name, logic, severity and guidance in the editor.",
      confirm: "Replace check", act });
  }
  function switchSource(key: CustomSource) {
    const blank = startCheck(key, false, draft.id);
    if (!editing && !preset.title && !draft.scope.length && draft.conditions === preset.conditions) {
      setPreset(blank);
      change({ source: key, conditions: blank.conditions });
      return;
    }
    setPending({ title: "Change the evidence source?", message: "This resets the scope and conditions. Review the name and guidance for the new source.",
      confirm: "Change source", act: () => change({ source: key, scope: [], conditions: blank.conditions }) });
  }

  return <div className="custom-builder" onKeyDown={e => {
    if (e.key === "Escape" && !pending && !discard && !e.defaultPrevented && !e.nativeEvent.isComposing) {
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) cancel();
    }
  }}>
    <form className="custom-edit profile-page" onSubmit={e => {
      e.preventDefault();
      if (!problem && (!editing || dirty)) save({ ...draft, title: draft.title.trim(), impact: draft.impact.trim(), remediation: draft.remediation.trim() });
    }}>
      <div className="custom-scroll">
        <div className="profile-line">
          <h2>{editing ? "Edit custom check" : "New custom check"}</h2>
          <select className="axis-input custom-example" value="" aria-label="Start from an example or a blank check" onChange={e => load(e.target.value)}>
            <option value="" disabled>Blank or example…</option>
            <option value="blank">Start blank</option>
            {sources.map(k => <option key={k} value={k}>{checkSources[k].workload} · {examples[k].label}</option>)}
          </select>
        </div>
        <label className="profile-field">Check name
          <input autoFocus required ref={name} className="axis-input" maxLength={100} value={draft.title} placeholder="What should this check verify?"
            onChange={e => change({ title: e.target.value })} />
        </label>
        <div className="custom-pair">
          <label className="profile-field">Evidence source
            <select className="axis-input" value={draft.source} onChange={e => switchSource(e.target.value as CustomSource)}>
              {sources.map(k => <option value={k} key={k}>{checkSources[k].workload} · {checkSources[k].title}</option>)}
            </select>
          </label>
          <label className="profile-field">Purpose
            <select className="axis-input" value={draft.purpose} onChange={e => change({ purpose: e.target.value as CustomCheck["purpose"] })}>
              {purposes.map(p => <option key={p}>{p}</option>)}
            </select>
          </label>
        </div>
        <div className="muted">Read access · {source.access}</div>
        {[...draft.conditions, ...draft.scope].some(r => source.fields[r.field].hardware) &&
          <p className="profile-flag">Running this check reads hardware details for each managed device.</p>}
        <section>
          <div className="profile-line"><h3>Scope</h3><span className="muted">{draft.scope.length ? "Match all filters" : "All records"}</span></div>
          <Conditions scope source={draft.source} rows={draft.scope} change={scope => change({ scope })} />
        </section>
        <section>
          <div className="profile-line"><h3>Pass a record when</h3>
            <select className="axis-input" aria-label="Combine conditions" value={draft.mode} onChange={e => change({ mode: e.target.value as CustomCheck["mode"] })}>
              <option value="all">All conditions match</option><option value="any">Any condition matches</option>
            </select>
          </div>
          <Conditions source={draft.source} rows={draft.conditions} change={conditions => change({ conditions })} />
          <div className="custom-pair">
            <div className="profile-field">
              <label htmlFor="custom-allowance">Allowed failures</label>
              <div className="custom-allowance">
                <input className="axis-input" type="number" min="0" max={draft.unit === "percent" ? 100 : undefined}
                  required id="custom-allowance" value={Number.isFinite(draft.allowance) ? draft.allowance : ""}
                  onChange={e => change({ allowance: e.target.valueAsNumber })} />
                <select className="axis-input" aria-label="Allowed failure unit" value={draft.unit}
                  onChange={e => change({ unit: e.target.value as CustomCheck["unit"] })}>
                  <option value="count">Records</option><option value="percent">% in scope</option>
                </select>
              </div>
            </div>
            <label className="profile-field">Severity
              <select className="axis-input" value={draft.severity} onChange={e => change({ severity: e.target.value as CustomCheck["severity"] })}>
                {severities.filter(s => s !== "Unrated").map(s => <option key={s}>{s}</option>)}
              </select>
            </label>
          </div>
        </section>
        <label className="profile-field">Business impact
          <textarea required className="axis-input" rows={2} maxLength={500} value={draft.impact} onChange={e => change({ impact: e.target.value })} />
        </label>
        <label className="profile-field">Recommended remediation
          <textarea required className="axis-input" rows={3} maxLength={1500} value={draft.remediation} onChange={e => change({ remediation: e.target.value })} />
        </label>
      </div>
      <footer className="profile-line">
        <small role="status" className={problem ? "tenant-issue" : "muted"}>{problem || "Save a profile version to run this check."}</small>
        <button type="button" className="axis-link custom-jump" onClick={() => {
          preview.current?.focus();
          preview.current?.scrollIntoView({ block: "start" });
        }}>Preview ↓</button>
        <button type="button" className="axis-btn" onClick={cancel}>Cancel</button>
        <button type="submit" className="axis-btn axis-btn-primary" disabled={!!problem || editing && !dirty}>{editing ? "Update draft" : "Add to draft"}</button>
      </footer>
    </form>
    <Preview key={draft.source} check={draft} panel={preview} edit={() => name.current?.focus()} />
    {discard && <DiscardChangesDialog onContinue={() => setDiscard(false)} onDiscard={close} />}
    {pending && <ConfirmActionDialog open danger title={pending.title} message={pending.message} confirmLabel={pending.confirm}
      onCancel={() => setPending(undefined)} onConfirm={() => { setPending(undefined); pending.act(); }} />}
  </div>;
}
