import { useEffect, useMemo, useState } from "react";
import { requestObjectRefresh } from "../../lib/inspectorCache";
import { useInspectorDirty } from "../../lib/inspectorDrafts";
import { READ_ONLY_WRITE_HINT, useReadOnly } from "../../lib/readOnly";
import {
  FILTER_OPERATORS,
  FILTER_PROPERTIES,
  filterProperty,
  LIST_OPS,
  parseFilterRule,
  propertyValues,
  serializeFilterRule,
  type FilterRuleRow,
} from "../../lib/filterRules";
import { saveAssignmentFilter, type AssignmentFilterInput } from "../../lib/tauri";
import { ToggleSet } from "../ui/PurviewFields";
import { useInspectorSaveAction } from "./inspectorSave";

/** Platforms the Intune portal offers per filter type, with its names (Graph `devicePlatformType`). */
export const FILTER_PLATFORMS: Record<string, Array<[string, string]>> = {
  devices: [
    ["androidForWork", "Android Enterprise"],
    ["android", "Android device administrator"],
    ["androidAOSP", "Android (AOSP)"],
    ["iOS", "iOS/iPadOS"],
    ["macOS", "macOS"],
    ["windows10AndLater", "Windows 10 and later"],
  ],
  apps: [
    ["androidMobileApplicationManagement", "Android"],
    ["iOSMobileApplicationManagement", "iOS/iPadOS"],
    ["windowsMobileApplicationManagement", "Windows"],
  ],
};

export type FilterDraft = Omit<AssignmentFilterInput, "id">;

export function filterDraft(object: Record<string, unknown> | null): FilterDraft {
  const text = (key: string) => (typeof object?.[key] === "string" ? (object[key] as string) : "");
  return {
    displayName: text("displayName"),
    description: text("description"),
    managementType: text("assignmentFilterManagementType") || "devices",
    platform: text("platform") || "windows10AndLater",
    rule: text("rule"),
  };
}

/** The filter's fields. Filter type and platform are only chosen when creating: Intune fixes them afterwards. */
export function AssignmentFilterFields({
  draft,
  creating,
  disabled,
  onChange,
}: {
  draft: FilterDraft;
  creating: boolean;
  disabled: boolean;
  onChange: (next: FilterDraft) => void;
}) {
  const set = (patch: Partial<FilterDraft>) => onChange({ ...draft, ...patch });
  const platforms = FILTER_PLATFORMS[draft.managementType] ?? [];
  const title = disabled ? READ_ONLY_WRITE_HINT : undefined;
  return (
    <div className="stack" style={{ gap: "0.75rem" }}>
      <label className="device-field">
        Filter name
        <input className="axis-input" value={draft.displayName} disabled={disabled} title={title} onChange={(event) => set({ displayName: event.target.value })} />
      </label>
      <label className="device-field">
        Description
        <textarea className="axis-input" rows={2} value={draft.description} disabled={disabled} title={title} onChange={(event) => set({ description: event.target.value })} />
      </label>
      <label className="device-field">
        Filter for
        <select
          className="axis-input"
          value={draft.managementType}
          disabled={disabled || !creating}
          title={creating ? title : "Intune can't change this on an existing filter."}
          onChange={(event) => set({ managementType: event.target.value, platform: FILTER_PLATFORMS[event.target.value]?.[0]?.[0] ?? "" })}
        >
          <option value="devices">Managed devices</option>
          <option value="apps">Managed apps</option>
        </select>
      </label>
      <label className="device-field">
        Platform
        <select
          className="axis-input"
          value={draft.platform}
          disabled={disabled || !creating}
          title={creating ? title : "Intune can't change this on an existing filter."}
          onChange={(event) => set({ platform: event.target.value })}
        >
          {platforms.some(([value]) => value === draft.platform) ? null : <option value={draft.platform}>{draft.platform}</option>}
          {platforms.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <FilterRuleField
        rule={draft.rule}
        entity={draft.managementType === "apps" ? "app" : "device"}
        platform={draft.platform}
        disabled={disabled}
        onChange={(rule) => set({ rule })}
      />
    </div>
  );
}

/** Rule builder (chained expressions) with a syntax view for rules the builder can't show, such as nested groups. */
function FilterRuleField({
  rule,
  entity,
  platform,
  disabled,
  onChange,
}: {
  rule: string;
  entity: "device" | "app";
  platform: string;
  disabled: boolean;
  onChange: (rule: string) => void;
}) {
  const rows = useMemo(() => parseFilterRule(rule), [rule]);
  const [syntax, setSyntax] = useState(rows === null);
  const showSyntax = syntax || rows === null;
  const properties = FILTER_PROPERTIES.filter((p) => p.entity === entity && p.platforms.includes(platform));
  const title = disabled ? READ_ONLY_WRITE_HINT : undefined;
  const write = (next: FilterRuleRow[]) => onChange(serializeFilterRule(next));
  const update = (index: number, patch: Partial<FilterRuleRow>) =>
    rows && write(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  const addRow = () => {
    const first = properties.find((p) => !p.deprecated) ?? properties[0];
    if (!rows || !first) return;
    write([...rows, { join: "and", entity, property: first.key, operator: first.operators[0], values: [""] }]);
  };

  return (
    <div className="device-field">
      <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
        <span style={{ flex: 1 }}>Rules</span>
        <button type="button" className={`axis-btn${showSyntax ? "" : " axis-btn-primary"}`} disabled={rows === null} title={rows === null ? "This rule uses nested groups, which only the rule syntax can show." : undefined} onClick={() => setSyntax(false)}>
          Rule builder
        </button>
        <button type="button" className={`axis-btn${showSyntax ? " axis-btn-primary" : ""}`} onClick={() => setSyntax(true)}>
          Rule syntax
        </button>
      </div>
      {showSyntax ? (
        <textarea
          className="axis-input"
          rows={4}
          spellCheck={false}
          style={{ fontFamily: "var(--axis-font-mono, monospace)" }}
          placeholder='(device.manufacturer -eq "Microsoft") and (device.model -contains "Surface")'
          value={rule}
          disabled={disabled}
          title={title}
          onChange={(event) => onChange(event.target.value)}
        />
      ) : (
        <div className="stack" style={{ gap: "0.4rem" }}>
          {rows!.map((row, index) => {
            const property = filterProperty(row.entity, row.property);
            const operators = property?.operators ?? Object.keys(FILTER_OPERATORS);
            const allowed = propertyValues(property, platform);
            const list = LIST_OPS.has(row.operator);
            const options = property && properties.includes(property) ? properties : [...properties, ...(property ? [property] : [])];
            return (
              <div key={index} style={{ display: "grid", gridTemplateColumns: "5rem 1fr 10rem 1.4fr auto", gap: "0.4rem", alignItems: "start" }}>
                {index === 0 ? (
                  <span style={{ alignSelf: "center", opacity: 0.7 }}>Where</span>
                ) : (
                  <select className="axis-input" value={row.join} disabled={disabled} title={title} onChange={(e) => update(index, { join: e.target.value as "and" | "or" })}>
                    <option value="and">And</option>
                    <option value="or">Or</option>
                  </select>
                )}
                <select
                  className="axis-input"
                  value={row.property}
                  disabled={disabled}
                  title={title}
                  onChange={(e) => {
                    const next = filterProperty(entity, e.target.value);
                    update(index, {
                      entity,
                      property: e.target.value,
                      operator: next?.operators.includes(row.operator) ? row.operator : next?.operators[0] ?? "eq",
                      values: [""],
                    });
                  }}
                >
                  {property ? null : <option value={row.property}>{row.property}</option>}
                  {options.map((p) => (
                    <option key={p.key} value={p.key}>
                      {p.label}
                      {p.deprecated ? " (deprecated)" : ""}
                    </option>
                  ))}
                </select>
                <select
                  className="axis-input"
                  value={row.operator}
                  disabled={disabled}
                  title={title}
                  onChange={(e) => {
                    const operator = e.target.value;
                    update(index, { operator, values: LIST_OPS.has(operator) ? row.values.filter(Boolean) : [row.values[0] ?? ""] });
                  }}
                >
                  {operators.map((op) => (
                    <option key={op} value={op}>
                      {FILTER_OPERATORS[op] ?? op}
                    </option>
                  ))}
                </select>
                {allowed && list ? (
                  <ToggleSet options={allowed} value={row.values} disabled={disabled} onChange={(values) => update(index, { values })} />
                ) : allowed ? (
                  <select className="axis-input" value={row.values[0] ?? ""} disabled={disabled} title={title} onChange={(e) => update(index, { values: [e.target.value] })}>
                    {allowed.includes(row.values[0] ?? "") ? null : <option value={row.values[0] ?? ""}>{row.values[0] || "Select…"}</option>}
                    {allowed.map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    className="axis-input"
                    value={list ? row.values.join(", ") : row.values[0] ?? ""}
                    placeholder={list ? "Value 1, Value 2" : property?.version ? "10.0.22631.0" : "Value"}
                    disabled={disabled}
                    title={title}
                    onChange={(e) => update(index, { values: list ? e.target.value.split(",").map((v) => v.trimStart()) : [e.target.value] })}
                  />
                )}
                <button type="button" className="axis-btn" disabled={disabled} title="Remove this expression" onClick={() => write(rows!.filter((_, i) => i !== index))}>
                  Remove
                </button>
              </div>
            );
          })}
          <div>
            <button type="button" className="axis-btn" disabled={disabled || properties.length === 0} title={title} onClick={addRow}>
              Add expression
            </button>
          </div>
          {rule ? (
            <code style={{ fontSize: "0.75rem", opacity: 0.75, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>{rule}</code>
          ) : null}
        </div>
      )}
    </div>
  );
}

/** Inspector editor: name, description and rule of an existing filter. */
export function AssignmentFilterEditor({ id, object }: { id: string; object: Record<string, unknown> | null }) {
  const readOnly = useReadOnly();
  const baseline = useMemo(() => filterDraft(object), [object]);
  const [draft, setDraft] = useState(baseline);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    setDraft(baseline);
    setError(null);
  }, [baseline, id]);

  const dirty = JSON.stringify(draft) !== JSON.stringify(baseline);
  useInspectorDirty(`assignment-filter:${id}`, dirty);

  async function save() {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await saveAssignmentFilter({ id, ...draft });
      setMessage("Saved the filter to Intune.");
      requestObjectRefresh(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  useInspectorSaveAction({ onSave: () => void save(), disabled: busy || !dirty || readOnly, busy, label: dirty ? "Save filter" : undefined });

  return (
    <div className="stack" style={{ marginTop: "1rem", gap: "0.75rem" }}>
      {error ? (
        <div className="axis-alert axis-alert-danger" role="alert">
          {error}
        </div>
      ) : null}
      {message ? <div className="axis-alert axis-alert-info">{message}</div> : null}
      <AssignmentFilterFields draft={draft} creating={false} disabled={busy || readOnly} onChange={setDraft} />
    </div>
  );
}
