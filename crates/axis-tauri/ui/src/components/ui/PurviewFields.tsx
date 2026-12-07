import { useEffect, useState } from "react";
import { fetchSensitiveTypes } from "../../lib/tauri";
import { BooleanToggle } from "../workbench/BooleanToggle";
import { Picker } from "./Picker";

type Row = Record<string, unknown>;
const record = (value: unknown): Row => (value && typeof value === "object" && !Array.isArray(value) ? (value as Row) : {});
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/** Purview list settings that take people or groups by address (Learn). Typed entries still work. */
export const RECIPIENT_LIST =
  /^(ExceptIf)?(From|SentTo|FromMemberOf|SentToMemberOf|RedirectMessageTo|NotifyUser|GenerateAlert|GenerateIncidentReport|DocumentCreatedBy|DocumentCreatedByMemberOf|OneDriveSharedBy|OneDriveSharedByMemberOf|ExchangeSenderMemberOf(Exception)?|(Exchange|Teams|EndpointDlp|ModernGroup)Location(Exception)?)$/;

/** One switch per value; the value is the list of values switched on. */
export function ToggleSet({
  options,
  names,
  value,
  disabled,
  onChange,
}: {
  options: string[];
  names?: Record<string, string>;
  value: unknown;
  disabled: boolean;
  onChange: (next: string[]) => void;
}) {
  const on = list(value).map(String);
  const has = (option: string) => on.some((item) => item.toLowerCase() === option.toLowerCase());
  const extra = on.filter((item) => !options.some((option) => option.toLowerCase() === item.toLowerCase()));
  return (
    <div className="mdo-flags">
      {[...options, ...extra].map((option) => (
        <label key={option} className="wufb-toggle-row">
          <BooleanToggle
            checked={has(option)}
            disabled={disabled}
            ariaLabel={names?.[option] ?? option}
            onChange={(next) => onChange(next ? [...on, option] : on.filter((item) => item.toLowerCase() !== option.toLowerCase()))}
          />
          {names?.[option] ?? option}
        </label>
      ))}
    </div>
  );
}

/** JSON text. Emits the text (`asText`) or the parsed value, and only while it parses. */
export function JsonInput({
  value,
  label,
  disabled,
  asText,
  onChange,
}: {
  value: unknown;
  label: string;
  disabled: boolean;
  asText: boolean;
  onChange: (next: unknown) => void;
}) {
  const shown = (current: unknown) =>
    current == null || current === "" ? "" : typeof current === "string" ? pretty(current) : JSON.stringify(current, null, 2);
  const [text, setText] = useState(() => shown(value));
  const [problem, setProblem] = useState<string | null>(null);
  const incoming = JSON.stringify(value ?? null);
  useEffect(() => {
    setText((current) => (sameJson(current, value) ? current : shown(value)));
  }, [incoming]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="mdo-picks">
      <textarea
        className="axis-input mdo-json"
        aria-label={label}
        rows={Math.min(14, Math.max(3, text.split("\n").length))}
        spellCheck={false}
        value={text}
        disabled={disabled}
        onChange={(event) => {
          const next = event.target.value;
          setText(next);
          if (!next.trim()) {
            setProblem(null);
            onChange(null);
            return;
          }
          try {
            const parsed = JSON.parse(next);
            setProblem(null);
            onChange(asText ? JSON.stringify(parsed) : parsed);
          } catch (err) {
            setProblem(err instanceof Error ? err.message : "Not valid JSON");
          }
        }}
      />
      {problem ? <span className="axis-alert axis-alert-warning">Not valid JSON yet, so it isn't kept: {problem}</span> : null}
    </div>
  );
}

function pretty(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}

function sameJson(text: string, value: unknown): boolean {
  try {
    const parsed = text.trim() ? JSON.parse(text) : null;
    const other = typeof value === "string" ? (value.trim() ? JSON.parse(value) : null) : (value ?? null);
    return JSON.stringify(parsed) === JSON.stringify(other);
  } catch {
    return false;
  }
}

/** A single hashtable as key/value rows. Microsoft Learn's documented keys are offered first. */
export function KeyValuesInput({
  value,
  keys = [],
  label,
  disabled,
  onChange,
}: {
  value: unknown;
  keys?: string[];
  label: string;
  disabled: boolean;
  onChange: (next: Row) => void;
}) {
  const object = typeof value === "string" ? record(safeParse(value)) : record(value);
  const [key, setKey] = useState("");
  const [text, setText] = useState("");
  const listId = `kv-${label.replace(/\W/g, "")}`;
  const add = () => {
    if (!key.trim()) return;
    onChange({ ...object, [key.trim()]: text });
    setKey("");
    setText("");
  };
  return (
    <div className="mdo-picks">
      {Object.keys(object).length ? (
        <ul className="assignment-hits">
          {Object.entries(object).map(([name, item]) => (
            <li key={name}>
              <span className="assignment-hit-name">
                <strong>{name}</strong>
              </span>
              <input
                className="axis-input"
                aria-label={`${label}: ${name}`}
                value={typeof item === "string" ? item : JSON.stringify(item)}
                disabled={disabled}
                onChange={(event) => onChange({ ...object, [name]: event.target.value })}
              />
              {disabled ? null : (
                <span className="assignment-hit-actions">
                  <button
                    type="button"
                    className="axis-btn"
                    aria-label={`Remove ${name}`}
                    onClick={() => onChange(Object.fromEntries(Object.entries(object).filter(([other]) => other !== name)))}
                  >
                    Remove
                  </button>
                </span>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <span className="muted">None</span>
      )}
      {disabled ? null : (
        <div className="mdo-picks-bar">
          <input className="axis-input" aria-label={`${label} key`} placeholder="Key" list={listId} value={key} onChange={(event) => setKey(event.target.value)} />
          <datalist id={listId}>
            {keys.map((item) => (
              <option key={item} value={item} />
            ))}
          </datalist>
          <input
            className="axis-input"
            aria-label={`${label} value`}
            placeholder="Value"
            value={text}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => event.key === "Enter" && add()}
          />
          <button type="button" className="axis-btn" disabled={!key.trim()} onClick={add}>
            Add
          </button>
        </div>
      )}
    </div>
  );
}

function safeParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return {};
  }
}

const CONFIDENCE = ["Low", "Medium", "High"];
const field = (entry: Row, key: string) => {
  const found = Object.keys(entry).find((name) => name.toLowerCase() === key);
  return found ? entry[found] : undefined;
};

/** DLP sensitive information types: what to look for, how many and how sure. The grouped (And/Or)
 * form is edited as JSON. Learn: maxcount -1 means any number. */
export function SensitiveInfoInput({
  value,
  label,
  disabled,
  onChange,
}: {
  value: unknown;
  label: string;
  disabled: boolean;
  onChange: (next: unknown) => void;
}) {
  const entries = list(value).map(record);
  const grouped = entries.some((entry) => field(entry, "groups") !== undefined);
  const [types, setTypes] = useState<Array<{ Name: string; Publisher?: string; RecommendedConfidenceLevel?: string }>>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const load = () => {
    if (types.length) return;
    fetchSensitiveTypes()
      .then((found) => setTypes(found.filter((type) => type.Name)))
      .catch((err) => setProblem(err instanceof Error ? err.message : String(err)));
  };
  if (grouped) {
    return <JsonInput value={value} label={label} disabled={disabled} asText={false} onChange={onChange} />;
  }
  const update = (index: number, key: string, next: string) =>
    onChange(
      entries.map((entry, at) => {
        if (at !== index) return entry;
        const name = Object.keys(entry).find((existing) => existing.toLowerCase() === key) ?? key;
        return { ...entry, [name]: next };
      }),
    );
  return (
    <div className="mdo-picks" onFocus={load}>
      {entries.length ? (
        <ul className="assignment-hits">
          {entries.map((entry, index) => {
            const name = String(field(entry, "name") ?? "");
            return (
              <li key={`${index}:${name}`} className="purview-sit">
                <span className="assignment-hit-name">
                  <strong>{name}</strong>
                </span>
                <label>
                  Min
                  <input
                    className="axis-input"
                    type="number"
                    aria-label={`${name} minimum count`}
                    value={String(field(entry, "mincount") ?? "1")}
                    disabled={disabled}
                    onChange={(event) => update(index, "mincount", event.target.value)}
                  />
                </label>
                <label>
                  Max
                  <input
                    className="axis-input"
                    type="number"
                    aria-label={`${name} maximum count (-1 for any)`}
                    title="-1 means any number"
                    value={String(field(entry, "maxcount") ?? "-1")}
                    disabled={disabled}
                    onChange={(event) => update(index, "maxcount", event.target.value)}
                  />
                </label>
                <select
                  className="axis-input"
                  aria-label={`${name} confidence level`}
                  value={String(field(entry, "confidencelevel") ?? "High")}
                  disabled={disabled}
                  onChange={(event) => update(index, "confidencelevel", event.target.value)}
                >
                  {CONFIDENCE.map((level) => (
                    <option key={level} value={level}>
                      {level} confidence
                    </option>
                  ))}
                </select>
                {disabled ? null : (
                  <button
                    type="button"
                    className="axis-btn"
                    aria-label={`Remove ${name}`}
                    onClick={() => onChange(entries.filter((_, at) => at !== index))}
                  >
                    Remove
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <span className="muted">None</span>
      )}
      {disabled ? null : (
        <div className="mdo-picks-bar">
          <Picker
            label="Add type"
            text=""
            placeholder="Search sensitive information types"
            local={types.map((type) => ({ id: type.Name, label: type.Name, detail: type.Publisher }))}
            search={async () => []}
            onPick={(option) => {
              const type = types.find((item) => item.Name === option.id);
              onChange([...entries, { name: option.id, mincount: "1", maxcount: "-1", confidencelevel: type?.RecommendedConfidenceLevel ?? "High" }]);
            }}
          />
        </div>
      )}
      {problem ? <span className="axis-alert axis-alert-warning">Sensitive information types didn't load: {problem}</span> : null}
      {disabled ? null : (
        <details className="mdo-list-text">
          <summary>Edit as JSON</summary>
          <JsonInput value={entries} label={label} disabled={disabled} asText={false} onChange={onChange} />
        </details>
      )}
    </div>
  );
}
