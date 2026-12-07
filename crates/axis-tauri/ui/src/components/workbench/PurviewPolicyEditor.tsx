import { useEffect, useRef, useState } from "react";
import { useInventory } from "../../hooks/useInventory";
import { useMdoCatalog, type MdoKindCatalog, type MdoParam } from "../../lib/defender/mdoCatalog";
import { requestObjectRefresh } from "../../lib/inspectorCache";
import { useInspectorDirty } from "../../lib/inspectorDrafts";
import { useReadOnly } from "../../lib/readOnly";
import { saveExchangeObject, type ExchangeCall } from "../../lib/tauri";
import { ToggleSet } from "../ui/PurviewFields";
import { asRecord, loaderFor } from "../modules/ReviewWorkbench";
import { BooleanToggle } from "./BooleanToggle";
import { groupParams, MdoParamField } from "./DefenderPolicyEditor";
import { ExchangeCallsDialog } from "./ExchangeCallsDialog";
import { useInspectorSaveAction } from "./inspectorSave";

type Row = Record<string, unknown>;
type Params = Record<string, MdoParam>;

const inUse = (value: unknown) =>
  value != null && value !== "" && !(Array.isArray(value) && value.length === 0) && !(typeof value === "object" && !Array.isArray(value) && Object.keys(value as Row).length === 0);

/** Settings with a value first; the rest of a group waits under "More", as conditions do in the portal. */
function split(params: Array<[string, MdoParam]>, row: Row) {
  return [params.filter(([name]) => inUse(row[name])), params.filter(([name]) => !inUse(row[name]))] as const;
}

/** Published label names for label policies: every label except label groups, which can't be published. */
function useLabelChoices(enabled: boolean) {
  const labels = useInventory(loaderFor("purview:label"), enabled, enabled).items.filter((row) => !row.IsLabelGroup);
  const names = Object.fromEntries(labels.map((row) => [String(row.Name), String(row.DisplayName ?? row.Name)]));
  return { options: Object.keys(names), names };
}

function ParamGroups({
  params,
  row,
  cmdlet,
  createCmdlet,
  locked,
  labels,
  onChange,
}: {
  params: Params;
  row: Row;
  cmdlet: string;
  createCmdlet: string;
  locked: boolean;
  labels: { options: string[]; names: Record<string, string> };
  onChange: (name: string, value: unknown) => void;
}) {
  const documented = Object.fromEntries(Object.entries(params).filter(([, param]) => !param.undocumented));
  const undocumented = Object.entries(params).filter(([, param]) => param.undocumented);
  const field = ([name, param]: [string, MdoParam]) =>
    name === "Labels" && param.add ? (
      <div key={name} className="mdo-field">
        <span className="mdo-field-label">Labels</span>
        <ToggleSet options={labels.options} names={labels.names} value={row[name]} disabled={locked} onChange={(next) => onChange(name, next)} />
      </div>
    ) : (
      <MdoParamField
        key={name}
        name={name}
        param={param}
        value={row[name]}
        cmdlet={param.createOnly ? createCmdlet : cmdlet}
        // Only New- takes these, so they show what the object was created with.
        disabled={locked || Boolean(param.createOnly)}
        quarantineTags={[]}
        onChange={(next) => onChange(name, next)}
      />
    );
  return (
    <>
      {groupParams(documented, row).map(([group, entries]) => {
        const [used, unused] = split(entries, row);
        return (
          <section key={group}>
            <h3>{group}</h3>
            <div className="mdo-fields">{used.map(field)}</div>
            {unused.length ? (
              <details className="mdo-powershell">
                <summary>
                  {used.length ? "More" : "Add"} ({unused.length})
                </summary>
                <div className="mdo-fields">{unused.map(field)}</div>
              </details>
            ) : null}
          </section>
        );
      })}
      {undocumented.length ? (
        <details className="mdo-powershell">
          <summary>Not described on Microsoft Learn ({undocumented.length})</summary>
          <p className="muted">Learn lists these parameters without saying what they do. They are sent as they are.</p>
          <div className="mdo-fields">{undocumented.map(field)}</div>
        </details>
      ) : null}
    </>
  );
}

/** A DLP rule's parameters. Conditions kept in AdvancedRule are edited there, as the service reads them. */
function ruleParams(params: Params, rule: Row): Params {
  const advanced = rule.IsAdvancedRule === true;
  const hidden = new Set(advanced ? ["Disabled", "ContentContainsSensitiveInformation", "ExceptIfContentContainsSensitiveInformation"] : ["Disabled", "AdvancedRule"]);
  return Object.fromEntries(Object.entries(params).filter(([name]) => !hidden.has(name)));
}

/** A DLP policy's rules: select several to turn on, off or remove; each opens to its conditions and actions. */
function RulesEditor({
  entry,
  rules,
  locked,
  labels,
  onChange,
}: {
  entry: NonNullable<MdoKindCatalog["rules"]>;
  rules: Row[];
  locked: boolean;
  labels: { options: string[]; names: Record<string, string> };
  onChange: (next: Row[]) => void;
}) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [name, setName] = useState("");
  const nameOf = (rule: Row) => String(rule.Name ?? "");
  const setRule = (index: number, key: string, value: unknown) => onChange(rules.map((rule, at) => (at === index ? { ...rule, [key]: value } : rule)));
  const chosen = rules.filter((rule) => selected.has(nameOf(rule)));
  const taken = rules.some((rule) => nameOf(rule).toLowerCase() === name.trim().toLowerCase());
  const setChosen = (change: (rule: Row) => Row | null) =>
    onChange(rules.flatMap((rule): Row[] => {
      if (!selected.has(nameOf(rule))) return [rule];
      const next = change(rule);
      return next ? [next] : [];
    }));
  return (
    <section>
      <h3>Rules</h3>
      {rules.length ? (
        <div className="device-actions">
          <label className="wufb-toggle-row">
            <input
              type="checkbox"
              checked={chosen.length === rules.length}
              aria-label="Select all rules"
              onChange={(event) => setSelected(new Set(event.target.checked ? rules.map(nameOf) : []))}
            />
            {chosen.length ? `${chosen.length} selected` : "Select all"}
          </label>
          <button type="button" className="axis-btn" disabled={locked || !chosen.length} onClick={() => setChosen((rule) => ({ ...rule, Disabled: false }))}>
            Turn on
          </button>
          <button type="button" className="axis-btn" disabled={locked || !chosen.length} onClick={() => setChosen((rule) => ({ ...rule, Disabled: true }))}>
            Turn off
          </button>
          <button
            type="button"
            className="axis-btn"
            disabled={locked || !chosen.length}
            onClick={() => {
              setChosen(() => null);
              setSelected(new Set());
            }}
          >
            Remove
          </button>
        </div>
      ) : (
        <p className="muted">No rules yet. A policy without rules finds nothing.</p>
      )}
      {rules.map((rule, index) => (
        <details key={nameOf(rule) || index} className="purview-rule">
          <summary>
            <input
              type="checkbox"
              aria-label={`Select ${nameOf(rule)}`}
              checked={selected.has(nameOf(rule))}
              onClick={(event) => event.stopPropagation()}
              onChange={(event) =>
                setSelected((current) => {
                  const next = new Set(current);
                  if (event.target.checked) next.add(nameOf(rule));
                  else next.delete(nameOf(rule));
                  return next;
                })
              }
            />
            <strong>{nameOf(rule)}</strong>
            <span className="muted">
              {rule.Disabled === true ? "Off" : "On"}
              {rule.Priority != null ? ` · priority ${String(rule.Priority)}` : ""}
              {rule.Guid ? "" : " · new"}
            </span>
          </summary>
          <div className="stack mdo-editor">
            <div className="mdo-field">
              <span className="mdo-field-label">On</span>
              <BooleanToggle checked={rule.Disabled !== true} disabled={locked} ariaLabel={`${nameOf(rule)} on`} onChange={(on) => setRule(index, "Disabled", !on)} />
            </div>
            <ParamGroups
              params={ruleParams(entry.params, rule)}
              row={rule}
              cmdlet={entry.cmdlet}
              createCmdlet={entry.createCmdlet}
              locked={locked}
              labels={labels}
              onChange={(key, value) => setRule(index, key, value)}
            />
          </div>
        </details>
      ))}
      {locked ? null : (
        <div className="mdo-picks-bar">
          <input className="axis-input" aria-label="New rule name" placeholder="New rule name" value={name} onChange={(event) => setName(event.target.value)} />
          <button
            type="button"
            className="axis-btn"
            disabled={!name.trim() || taken}
            title={taken ? "A rule with this name exists" : undefined}
            onClick={() => {
              onChange([...rules, { Name: name.trim(), Disabled: false }]);
              setName("");
            }}
          >
            Add rule
          </button>
        </div>
      )}
    </section>
  );
}

/** Edits a Purview object on the inspector overview. Save plans first, and the review shows the exact
 * Security & Compliance PowerShell calls before anything is sent. Insider risk policies have no
 * Microsoft Learn reference, so they're shown, not edited. */
export function PurviewPolicyEditor({ kind, id, object }: { kind: string; id: string; object: Row }) {
  const entry = useMdoCatalog()?.[kind];
  const readOnly = useReadOnly();
  const locked = readOnly || Boolean(entry?.undocumented);
  const [draft, setDraft] = useState<Row>(object);
  const [review, setReview] = useState<{ calls: ExchangeCall[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [error]);
  const baseline = JSON.stringify(object);
  useEffect(() => {
    setDraft(JSON.parse(baseline) as Row);
    setReview(null);
  }, [baseline]);
  const dirty = JSON.stringify(draft) !== baseline;
  useInspectorDirty(`purview:${id}`, dirty);
  const labels = useLabelChoices(kind === "purview:labelPolicy");

  async function plan() {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const planned = await saveExchangeObject({ kind, id, object: draft, dryRun: true });
      if (planned.error) setError(planned.error);
      else if (planned.calls.length === 0) setMessage("Nothing to change: Purview already has these values.");
      else setReview({ calls: planned.calls });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function send() {
    setBusy(true);
    setError(null);
    try {
      const result = await saveExchangeObject({ kind, id, object: draft, dryRun: false });
      if (result.error) {
        // The review stays open with the service's own words.
        setError(result.done ? `${result.done} of ${result.calls.length} calls ran, then: ${result.error}` : result.error);
      } else {
        setReview(null);
        setMessage(["Saved to Purview. Changes can take a while to reach every workload.", ...result.warnings].join(" "));
      }
      requestObjectRefresh(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  useInspectorSaveAction({ onSave: () => void plan(), disabled: busy || !dirty || locked, busy, label: "Review changes" });

  if (!entry) return null;
  const cmdlet = entry.undocumented ? "" : entry.cmdlet;
  return (
    <div className="stack mdo-editor">
      {entry.undocumented ? (
        <div className="axis-alert">
          Microsoft hasn't published a reference for the insider risk cmdlets, so Axis shows these settings without editing them. Copy, export,
          turn on or off and delete work here; change settings in the Purview portal.
        </div>
      ) : null}
      {error ? (
        <div ref={errorRef} className="axis-alert axis-alert-danger" role="alert">
          {error}
        </div>
      ) : null}
      {message ? <div className="axis-alert axis-alert-info">{message}</div> : null}
      <ParamGroups
        params={entry.params}
        row={draft}
        cmdlet={cmdlet}
        createCmdlet={entry.undocumented ? "" : (entry.createCmdlet ?? cmdlet)}
        locked={locked}
        labels={labels}
        onChange={(name, value) => setDraft((current) => ({ ...current, [name]: value }))}
      />
      {entry.rules ? (
        <RulesEditor
          entry={entry.rules}
          rules={Array.isArray(draft.rules) ? draft.rules.map(asRecord) : []}
          locked={locked}
          labels={labels}
          onChange={(rules) => setDraft((current) => ({ ...current, rules }))}
        />
      ) : null}
      {review ? (
        <ExchangeCallsDialog
          title="Save changes"
          calls={review.calls}
          busy={busy}
          error={error}
          confirmLabel="Send to Purview"
          onConfirm={() => void send()}
          onClose={() => setReview(null)}
        />
      ) : null}
    </div>
  );
}
