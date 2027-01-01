import { useEffect, useId, useRef, useState } from "react";
import { useInventory } from "../../hooks/useInventory";
import {
  learnUrl,
  MDO_RULE_KINDS,
  mdoReadOnlyReason,
  mdoShown,
  paramLabel,
  scopeKeys,
  useMdoCatalog,
  type MdoParam,
} from "../../lib/defender/mdoCatalog";
import { requestObjectRefresh } from "../../lib/inspectorCache";
import { useInspectorDirty } from "../../lib/inspectorDrafts";
import { useReadOnly } from "../../lib/readOnly";
import {
  fetchVerifiedDomains,
  rotateDkim,
  saveExchangeObject,
  searchDirectoryGroups,
  searchReadinessUsers,
  type ExchangeCall,
} from "../../lib/tauri";
import { isAddress, Picker } from "../ui/Picker";
import { JsonInput, KeyValuesInput, RECIPIENT_LIST, SensitiveInfoInput, ToggleSet } from "../ui/PurviewFields";
import { asList, asRecord, loaderFor } from "../modules/ReviewWorkbench";
import { BooleanToggle } from "./BooleanToggle";
import { ExchangeCallsDialog } from "./ExchangeCallsDialog";
import { IncludeExcludeToggle } from "./IncludeExcludeToggle";
import { useInspectorSaveAction } from "./inspectorSave";

type Row = Record<string, unknown>;

const parseList = (text: string) =>
  text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

/** One entry per line. Keeps the typed text so a new empty line survives until it has content. */
export function ListInput({
  value,
  onChange,
  disabled,
  label,
  placeholder = "One per line",
}: {
  value: unknown;
  onChange: (next: string[]) => void;
  disabled?: boolean;
  label: string;
  placeholder?: string;
}) {
  const joined = asList(value).join("\n");
  const [text, setText] = useState(joined);
  useEffect(() => setText((current) => (parseList(current).join("\n") === joined ? current : joined)), [joined]);
  return (
    <textarea
      className="axis-input"
      aria-label={label}
      rows={Math.min(8, Math.max(2, asList(value).length + 1))}
      placeholder={placeholder}
      value={text}
      disabled={disabled}
      onChange={(event) => {
        setText(event.target.value);
        onChange(parseList(event.target.value));
      }}
    />
  );
}

type Mode = "include" | "exclude";
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

const searchMailUsers = (query: string) =>
  searchReadinessUsers(query).then(({ users }) =>
    users.flatMap((user) => (user.mail ? [{ id: user.mail, label: user.displayName, detail: user.mail }] : [])),
  );
const searchMailGroups = (query: string) =>
  searchDirectoryGroups(query, true).then(({ groups }) =>
    groups.flatMap((group) => (group.mail ? [{ id: group.mail, label: group.displayName, detail: group.mail }] : [])),
  );

/** Who a rule covers. Each target is an include parameter (from `scopeKeys`) and its `ExceptIf*` twin. */
export const SCOPE_TARGETS = [
  ["users", "Users"],
  ["groups", "Groups"],
  ["domains", "Domains"],
] as const;
export type ScopeTarget = (typeof SCOPE_TARGETS)[number][0];

/** Include and exclude lists for one target. Users and groups are searched by name and Exchange is
 * sent their addresses; domains are the tenant's verified domains, filtered as you type. */
export function ScopeTargets({
  target,
  label,
  include,
  exclude,
  disabled,
  onChange,
}: {
  target: ScopeTarget;
  label: string;
  include: unknown;
  exclude: unknown;
  disabled?: boolean;
  onChange: (include: string[], exclude: string[]) => void;
}) {
  const [mode, setMode] = useState<Mode>("include");
  const [filter, setFilter] = useState("");
  const verified = useInventory(fetchVerifiedDomains, target === "domains", true);
  const lists = { include: asList(include), exclude: asList(exclude) };
  const modeOf = (value: string): Mode | null =>
    lists.include.some((item) => same(item, value)) ? "include" : lists.exclude.some((item) => same(item, value)) ? "exclude" : null;
  const set = (values: string[], next: Mode | null) => {
    const drop = (list: string[]) => list.filter((item) => !values.some((value) => same(item, value)));
    onChange(
      next === "include" ? [...drop(lists.include), ...values] : drop(lists.include),
      next === "exclude" ? [...drop(lists.exclude), ...values] : drop(lists.exclude),
    );
  };
  const picked = [...lists.include, ...lists.exclude];
  const isVerified = (value: string) => verified.items.some((domain) => same(domain, value));

  if (target === "domains" && (verified.error || (verified.fetchedAt && verified.items.length === 0))) {
    // Without the tenant's list, domains are typed one per line.
    return (
      <div className="mdo-picks">
        <ListInput value={lists.include} label={`${label} to include`} disabled={disabled} onChange={(next) => onChange(next, lists.exclude)} />
        <ListInput value={lists.exclude} label={`${label} to exclude`} disabled={disabled} onChange={(next) => onChange(lists.include, next)} />
      </div>
    );
  }
  const domains = target === "domains" ? [...verified.items, ...picked.filter((value) => !isVerified(value))] : [];
  const needle = filter.trim().toLowerCase();
  const shown = target === "domains" ? domains.filter((domain) => domain.toLowerCase().includes(needle)) : picked;
  return (
    <div className="mdo-picks">
      {disabled ? null : (
        <div className="mdo-picks-bar">
          <IncludeExcludeToggle value={mode} onChange={setMode} ariaLabel={`Add ${label.toLowerCase()} as include or exclude`} />
          {target === "domains" ? (
            <>
              <input
                className="axis-input"
                aria-label={`Filter ${label.toLowerCase()}`}
                placeholder="Filter domains"
                value={filter}
                onChange={(event) => setFilter(event.target.value)}
              />
              <button type="button" className="axis-btn" disabled={!domains.length} onClick={() => set(domains, mode)}>
                Select all
              </button>
              <button type="button" className="axis-btn" disabled={!needle || !shown.length} onClick={() => set(shown, mode)}>
                Select all filtered
              </button>
            </>
          ) : (
            <Picker
              label={label}
              text=""
              placeholder={mode === "exclude" ? `Search ${label.toLowerCase()} to exclude` : `Search ${label.toLowerCase()} to include`}
              acceptTyped={isAddress}
              search={target === "users" ? searchMailUsers : searchMailGroups}
              onPick={(option) => set([option.id], mode)}
            />
          )}
        </div>
      )}
      {shown.length ? (
        <ul className="assignment-hits">
          {shown.map((value) => {
            const current = modeOf(value);
            return (
              <li key={value} className={current ? "assignment-hit is-assigned" : undefined}>
                <span
                  className="assignment-hit-name"
                  title={target === "domains" && verified.fetchedAt && !isVerified(value) ? "Not verified in this tenant" : undefined}
                >
                  {value}
                </span>
                <span className="assignment-hit-actions">
                  <IncludeExcludeToggle
                    value={current}
                    disabled={disabled}
                    ariaLabel={`Include or exclude ${value}`}
                    onChange={(next) => set([value], next)}
                  />
                  {current && !disabled ? (
                    <button type="button" className="axis-btn" aria-label={`Remove ${value}`} onClick={() => set([value], null)}>
                      Remove
                    </button>
                  ) : null}
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <span className="muted">{needle ? "No domains match." : "None"}</span>
      )}
    </div>
  );
}

/** Placeholders for adding to list settings, from Microsoft Learn's syntax for their values. */
const LIST_HINTS: Record<string, string> = {
  email: "Add email addresses",
  domain: "Add domains such as contoso.com",
  fileType: "Add file types such as exe, without the dot",
  nameEmail: "Display name;email, for someone outside the directory",
};

/** Microsoft Learn: each `TargetedUsersToProtect` entry is "DisplayName;EmailAddress". */
const PROTECTED_USER = /^(.*\S.*);\s*[^;\s@]+@[^;\s@]+\s*$/;
const addressOf = (entry: string) => entry.slice(entry.lastIndexOf(";") + 1).trim();

/** Typed or pasted entries. A user to protect is one per line, because a display name can hold spaces and commas. */
const splitEntries = (text: string, format?: MdoParam["format"]) =>
  text
    .split(format === "nameEmail" ? /\r?\n/ : /[\s,]+/)
    .map((part) => part.trim())
    .filter(Boolean);

/** A list setting's current entries, one row each. Enter adds what's typed (a paste can hold many), and
 * Edit as text changes many at once. Users to protect are also found by name in the directory. */
function EntryList({
  value,
  label,
  format,
  recipients,
  placeholder,
  disabled,
  onChange,
}: {
  value: unknown;
  label: string;
  format?: MdoParam["format"];
  /** People and groups are also found by name and added by address. */
  recipients?: boolean;
  placeholder: string;
  disabled: boolean;
  onChange: (next: string[]) => void;
}) {
  const entries = asList(value);
  const [text, setText] = useState("");
  const named = format === "nameEmail";
  const keyOf = (entry: string) => (named ? addressOf(entry) : entry);
  // An entry for an address already listed replaces it, so a name can be added to a bare address.
  const merge = (added: string[]) => {
    const unique = added.filter((item, index) => added.findIndex((other) => same(keyOf(other), keyOf(item))) === index);
    onChange([...entries.filter((entry) => !unique.some((item) => same(keyOf(item), keyOf(entry)))), ...unique]);
  };
  const add = () => {
    const added = splitEntries(text, format);
    if (added.length) merge(added);
    setText("");
  };
  const unnamed = named ? entries.filter((entry) => !PROTECTED_USER.test(entry)) : [];
  return (
    <div className="mdo-picks">
      {disabled ? null : (
        <div className="mdo-picks-bar">
          {named ? (
            <Picker
              label="Add user"
              text=""
              placeholder="Search users to protect"
              acceptTyped={isAddress}
              search={searchMailUsers}
              // A typed address has no name yet; the note below asks for one.
              onPick={(option) => merge([option.label === option.id ? option.id : `${option.label};${option.id}`])}
            />
          ) : null}
          {recipients ? (
            <Picker
              label="Add"
              text=""
              placeholder="Search users and groups"
              acceptTyped={isAddress}
              search={(query) => Promise.all([searchMailUsers(query), searchMailGroups(query)]).then(([users, groups]) => [...users, ...groups])}
              onPick={(option) => merge([option.id])}
            />
          ) : null}
          <textarea
            className="axis-input"
            rows={1}
            data-prevent-dismiss={!!text}
            aria-label={`Add to ${label}`}
            placeholder={placeholder}
            value={text}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                add();
              }
            }}
          />
          <button type="button" className="axis-btn" disabled={!text.trim()} onClick={add}>
            Add
          </button>
        </div>
      )}
      {entries.length ? (
        <ul className="assignment-hits">
          {entries.map((entry, index) => (
            <li key={`${index}:${entry}`}>
              <span className="assignment-hit-name">
                {named && entry.includes(";") ? (
                  <>
                    <strong>{entry.slice(0, entry.lastIndexOf(";")).trim()}</strong>
                    <span className="muted">{addressOf(entry)}</span>
                  </>
                ) : (
                  entry
                )}
              </span>
              {disabled ? null : (
                <span className="assignment-hit-actions">
                  <button
                    type="button"
                    className="axis-btn"
                    aria-label={`Remove ${entry}`}
                    onClick={() => onChange(entries.filter((item) => item !== entry))}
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
      {unnamed.length ? (
        <div className="axis-alert axis-alert-warning">
          Exchange needs a display name with each address, written as Display name;email. Add one to {unnamed.join(", ")} under
          Edit as text.
        </div>
      ) : null}
      {disabled ? null : (
        <details className="mdo-list-text" open={unnamed.length > 0 || undefined}>
          <summary>Edit as text</summary>
          <ListInput value={entries} label={label} onChange={onChange} />
        </details>
      )}
    </div>
  );
}

/** Microsoft Learn: the Limited access permission group is 43 (allow sender, request release, preview, delete). */
const LIMITED_ACCESS = 43;
/** Release and request release are either/or (Learn), so the portal offers them as one choice. */
const RELEASE_BITS = 4 | 8;

/** Quarantine permissions as the portal's Recipient message access page shows them. Bits the portal has
 * no control for (View header, Download) are kept as they are. */
function RecipientAccess({
  param,
  value,
  disabled,
  onChange,
}: {
  param: MdoParam;
  value: unknown;
  disabled: boolean;
  onChange: (next: number) => void;
}) {
  const name = useId();
  const bits = Number(value ?? 0);
  const shown = (param.bits ?? []).filter((flag) => flag.portal);
  const portalBits = shown.reduce((all, flag) => all | flag.bit, 0);
  // State, not derived: choosing specific access keeps the Limited access bits as a starting point.
  const [specific, setSpecific] = useState((bits & portalBits) !== LIMITED_ACCESS);
  const mode = (advanced: boolean, title: string, copy: string) => (
    <label className="packs-kits-mode-option">
      <input
        type="radio"
        name={name}
        checked={specific === advanced}
        disabled={disabled}
        onChange={() => {
          setSpecific(advanced);
          if (!advanced) onChange((bits & ~portalBits) | LIMITED_ACCESS);
        }}
      />
      <span>
        <span className="packs-kits-mode-option-title">{title}</span>
        <span className="packs-kits-mode-option-copy">{copy}</span>
      </span>
    </label>
  );
  return (
    <div className="mdo-picks">
      <div className="packs-kits-mode-options" role="radiogroup" aria-label={param.portal}>
        {mode(false, "Limited access", "Recipients can view quarantined messages, but they cannot release messages from the quarantine state")}
        {mode(true, "Set specific access (Advanced)", "Specify exactly what recipients can do with quarantined messages")}
      </div>
      {specific ? (
        <>
          <span className="mdo-field-label">Select release action preference</span>
          <select
            className="axis-input"
            aria-label="Select release action preference"
            value={String(bits & RELEASE_BITS)}
            disabled={disabled}
            onChange={(event) => onChange((bits & ~RELEASE_BITS) | Number(event.target.value))}
          >
            <option value="0">Users can't release or request the release of their messages from quarantine</option>
            {shown
              .filter((flag) => flag.bit & RELEASE_BITS)
              .map((flag) => (
                <option key={flag.name} value={flag.bit}>
                  {flag.portal}
                </option>
              ))}
          </select>
          <span className="mdo-field-label">Select additional actions recipients can take on quarantined messages</span>
          <div className="mdo-flags">
            {shown
              .filter((flag) => !(flag.bit & RELEASE_BITS))
              .map((flag) => (
                <label key={flag.name} className="wufb-toggle-row">
                  <BooleanToggle
                    checked={(bits & flag.bit) !== 0}
                    disabled={disabled}
                    ariaLabel={flag.portal ?? flag.name}
                    onChange={(on) => onChange(on ? bits | flag.bit : bits & ~flag.bit)}
                  />
                  {flag.portal}
                </label>
              ))}
          </div>
        </>
      ) : (
        <p className="muted" style={{ margin: 0 }}>
          Limited access recipients can preview messages, request message releases, delete messages, and allow senders.
          Limited access recipients can't release messages from quarantine.
        </p>
      )}
    </div>
  );
}

/** A labelled control for one cmdlet parameter; the label links to the parameter on Microsoft Learn. */
export function MdoParamField({
  name,
  param,
  value,
  cmdlet,
  disabled,
  quarantineTags,
  onChange,
}: {
  name: string;
  param: MdoParam;
  value: unknown;
  cmdlet: string;
  disabled: boolean;
  quarantineTags: string[];
  onChange: (next: unknown) => void;
}) {
  const label = param.portal ?? paramLabel(name);
  const control = (() => {
    switch (param.type) {
      case "bool":
        return <BooleanToggle checked={value === true} disabled={disabled} ariaLabel={label} onChange={onChange} />;
      case "int":
        if (param.slider && param.min != null && param.max != null) {
          const unset = value == null || value === "";
          const level = unset ? param.min : Number(value);
          const name = param.levels?.[level - param.min];
          const text = unset ? "Not set" : name ? `${level} · ${name}` : String(level);
          return (
            <div className="mdo-slider">
              <span className="muted">{param.min}</span>
              <input
                type="range"
                aria-label={label}
                aria-valuetext={text}
                min={param.min}
                max={param.max}
                step={1}
                value={level}
                disabled={disabled}
                onChange={(event) => onChange(Number(event.target.value))}
              />
              <span className="muted">{param.max}</span>
              <span className="mdo-slider-value">{text}</span>
            </div>
          );
        }
        return (
          <input
            type="number"
            className="axis-input"
            aria-label={label}
            min={param.min}
            max={param.max}
            value={value == null || value === "" ? "" : String(value)}
            disabled={disabled}
            onChange={(event) => onChange(event.target.value === "" ? null : Number(event.target.value))}
          />
        );
      case "enum":
      case "quarantineTag": {
        const options = param.type === "enum" ? (param.options ?? []) : quarantineTags;
        const offered = param.portalOptions;
        const current = value == null ? "" : String(value);
        const item = (option: string) => (
          <option key={option} value={option}>
            {param.type === "enum" ? (param.values?.[option] ?? paramLabel(option)) : option}
          </option>
        );
        return (
          <select
            className="axis-input"
            aria-label={label}
            value={current}
            disabled={disabled}
            onChange={(event) => onChange(event.target.value || null)}
          >
            {current === "" ? <option value="">Not set</option> : null}
            {current && !options.includes(current) ? <option value={current}>{current}</option> : null}
            {options.filter((option) => !offered || offered.includes(option)).map(item)}
            {offered && options.some((option) => !offered.includes(option)) ? (
              <optgroup label="PowerShell only">{options.filter((option) => !offered.includes(option)).map(item)}</optgroup>
            ) : null}
          </select>
        );
      }
      case "list":
        // A short fixed set of values (Learn) is a switch each; long ones, such as language codes, are typed.
        if (param.allowed && param.allowed.length <= 12) {
          return <ToggleSet options={param.allowed} value={value} disabled={disabled} onChange={onChange} />;
        }
        return (
          <EntryList
            value={value}
            label={label}
            format={param.format}
            recipients={!param.format && RECIPIENT_LIST.test(name)}
            disabled={disabled}
            placeholder={
              param.allowed
                ? `Add codes such as ${param.allowed.slice(0, 3).join(", ")}`
                : (LIST_HINTS[param.format ?? ""] ?? "Add entries")
            }
            onChange={onChange}
          />
        );
      case "multi":
        return <ToggleSet options={param.options ?? []} value={value} disabled={disabled} onChange={onChange} />;
      case "keyValues":
        return <KeyValuesInput value={value} keys={param.keys} label={label} disabled={disabled} onChange={onChange} />;
      case "json":
      case "hashtables":
        return <JsonInput value={value} label={label} disabled={disabled} asText={param.type === "json"} onChange={onChange} />;
      case "sensitiveInfo":
        return <SensitiveInfoInput value={value} label={label} disabled={disabled} onChange={onChange} />;
      case "date":
        return (
          <input
            type="date"
            className="axis-input"
            aria-label={label}
            value={typeof value === "string" ? value.slice(0, 10) : ""}
            disabled={disabled}
            onChange={(event) => onChange(event.target.value || null)}
          />
        );
      case "flags":
        return <RecipientAccess param={param} value={value} disabled={disabled} onChange={onChange} />;
      default:
        return (
          <input
            className="axis-input"
            aria-label={label}
            maxLength={param.maxLength}
            placeholder={param.format === "email" ? "Email address" : undefined}
            value={value == null ? "" : String(value)}
            disabled={disabled}
            onChange={(event) => onChange(event.target.value)}
          />
        );
    }
  })();
  return (
    <div className="mdo-field">
      <span className="mdo-field-label">
        {label}{" "}
        {cmdlet ? (
          <a href={learnUrl(cmdlet, name)} target="_blank" rel="noreferrer" title={`${name} on Microsoft Learn`}>
            ?
          </a>
        ) : null}
        {param.portal ? <span className="mdo-field-param">{name}</span> : null}
        {param.undocumented ? <span className="mdo-field-param">Not described on Microsoft Learn</span> : null}
      </span>
      {control}
    </div>
  );
}

/** Quarantine policy names for `*QuarantineTag` selects (shares the quarantine page's cached list). */
export function useQuarantineTags(enabled: boolean): string[] {
  const inventory = useInventory(loaderFor("mdo:quarantine"), enabled, enabled);
  return inventory.items.map((row) => String(row.Name ?? "")).filter(Boolean);
}

/** The settings the portal shows for this row, by group. PowerShell-only ones are listed apart. */
export function groupParams(params: Record<string, MdoParam>, row: Row): Array<[string, Array<[string, MdoParam]>]> {
  const groups = new Map<string, Array<[string, MdoParam]>>();
  for (const [name, param] of Object.entries(params)) {
    if (param.powershellOnly || !mdoShown(params, row, name)) continue;
    const group = param.group ?? "Settings";
    groups.set(group, [...(groups.get(group) ?? []), [name, param]]);
  }
  return [...groups];
}

/** Edits a Defender for Office object on the inspector overview. Save plans first, and the review
 * dialog shows the exact Exchange calls before anything is sent. */
export function DefenderPolicyEditor({ kind, id, object }: { kind: string; id: string; object: Row }) {
  const catalog = useMdoCatalog();
  const entry = catalog?.[kind];
  const readOnly = useReadOnly();
  const lockedReason = mdoReadOnlyReason(kind, object);
  const locked = readOnly || Boolean(lockedReason);
  const [draft, setDraft] = useState<Row>(object);
  const [review, setReview] = useState<{ title: string; calls: ExchangeCall[]; run: () => Promise<void> } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  // The editor is long; an error at its top is scrolled to so it isn't missed.
  const errorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [error]);
  // Reset on content, not identity: the inspector may hand over an equal object on each render.
  const baseline = JSON.stringify(object);
  useEffect(() => {
    setDraft(JSON.parse(baseline) as Row);
    setReview(null);
  }, [baseline]);

  const isPreset = kind === "mdo:presetPolicies";
  const settingParams = entry && !isPreset ? entry.params : {};
  const scopeParams = (isPreset ? entry?.params : entry?.ruleParams) ?? {};
  const hasScope = isPreset || (MDO_RULE_KINDS.has(kind) && draft.rule != null);
  const scope = isPreset ? draft : asRecord(draft.rule);
  const scopeCmdlet = isPreset
    ? object.ProtectionLayer === "Defender for Office 365"
      ? (entry?.ruleCmdlet ?? "")
      : (entry?.cmdlet ?? "")
    : (entry?.ruleCmdlet ?? "");
  const keys = scopeKeys(kind);
  const targets = SCOPE_TARGETS.filter(([target]) => keys[target] in scopeParams);
  const targetKeys = new Set(targets.flatMap(([target]) => [keys[target], `ExceptIf${keys[target]}`]));
  const needsTags = Object.values(settingParams).some((param) => param.type === "quarantineTag");
  const quarantineTags = useQuarantineTags(needsTags);
  const dirty = JSON.stringify(draft) !== baseline;
  useInspectorDirty(`mdo:${id}`, dirty);

  const set = (key: string, value: unknown) => setDraft((current) => ({ ...current, [key]: value }));
  const setScope = (key: string, value: unknown) =>
    setDraft((current) => (isPreset ? { ...current, [key]: value } : { ...current, rule: { ...asRecord(current.rule), [key]: value } }));

  async function run(action: () => Promise<{ error: string | null; done: number; calls: ExchangeCall[]; warnings: string[] }>) {
    setBusy(true);
    setError(null);
    try {
      const result = await action();
      if (result.error) {
        // The review stays open, so the error shows where Send was clicked.
        setError(result.done ? `${result.done} of ${result.calls.length} calls ran, then: ${result.error}` : result.error);
      } else {
        setReview(null);
        setMessage(["Saved to Exchange Online.", ...result.warnings].join(" "));
      }
      requestObjectRefresh(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function plan() {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const planned = await saveExchangeObject({ kind, id, object: draft, dryRun: true });
      if (planned.error) setError(planned.error);
      else if (planned.calls.length === 0) setMessage("Nothing to change: Exchange already has these values.");
      else
        setReview({
          title: "Save changes",
          calls: planned.calls,
          run: () => run(() => saveExchangeObject({ kind, id, object: draft, dryRun: false })),
        });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  useInspectorSaveAction({
    onSave: () => void plan(),
    disabled: busy || !dirty || locked,
    busy,
    label: "Review changes",
  });

  if (!entry) return null;
  const powershellOnly = Object.entries(settingParams).filter(([, param]) => param.powershellOnly);
  const setting = ([name, param]: [string, MdoParam]) => (
    <MdoParamField
      key={name}
      name={name}
      param={param}
      value={draft[name]}
      cmdlet={entry.cmdlet}
      disabled={locked}
      quarantineTags={quarantineTags}
      onChange={(next) => set(name, next)}
    />
  );
  return (
    <div className="stack mdo-editor">
      {lockedReason ? <div className="axis-alert">{lockedReason}</div> : null}
      {error ? (
        <div ref={errorRef} className="axis-alert axis-alert-danger" role="alert">
          {error}
        </div>
      ) : null}
      {message ? <div className="axis-alert axis-alert-info">{message}</div> : null}
      {hasScope ? (
        <section>
          <h3>Applies to</h3>
          <div className="mdo-fields">
            <div className="mdo-field">
              <span className="mdo-field-label">On</span>
              <BooleanToggle
                checked={scope.State !== "Disabled"}
                disabled={locked}
                ariaLabel="On"
                onChange={(on) => setScope("State", on ? "Enabled" : "Disabled")}
              />
            </div>
            {targets.map(([target, caption]) => (
              <div key={target} className="mdo-field">
                <span className="mdo-field-label">
                  {caption}{" "}
                  <a href={learnUrl(scopeCmdlet, keys[target])} target="_blank" rel="noreferrer" title={`${keys[target]} on Microsoft Learn`}>
                    ?
                  </a>
                </span>
                <ScopeTargets
                  target={target}
                  label={caption}
                  include={scope[keys[target]]}
                  exclude={scope[`ExceptIf${keys[target]}`]}
                  disabled={locked}
                  onChange={(include, exclude) => {
                    setScope(keys[target], include);
                    setScope(`ExceptIf${keys[target]}`, exclude);
                  }}
                />
              </div>
            ))}
            {Object.entries(scopeParams)
              .filter(([name]) => !targetKeys.has(name))
              .map(([name, param]) => (
                <MdoParamField
                  key={name}
                  name={name}
                  param={param}
                  value={scope[name]}
                  cmdlet={scopeCmdlet}
                  disabled={locked}
                  quarantineTags={quarantineTags}
                  onChange={(next) => setScope(name, next)}
                />
              ))}
          </div>
        </section>
      ) : MDO_RULE_KINDS.has(kind) && object.IsDefault ? (
        <p className="muted">The default policy applies to everyone no other policy covers. It has no recipients, priority or off switch.</p>
      ) : null}
      {groupParams(settingParams, draft).map(([group, params]) => (
        <section key={group}>
          <h3>{group}</h3>
          <div className="mdo-fields">{params.map(setting)}</div>
        </section>
      ))}
      {powershellOnly.length ? (
        <details className="mdo-powershell">
          <summary>PowerShell only ({powershellOnly.length})</summary>
          <p className="muted">The Defender portal has no control for these. Exchange Online PowerShell sets them.</p>
          <div className="mdo-fields">{powershellOnly.map(setting)}</div>
        </details>
      ) : null}
      {kind === "mdo:dkim" && !locked ? (
        <div className="device-actions">
          <button
            type="button"
            className="axis-btn"
            disabled={busy}
            onClick={() =>
              setReview({
                title: "Rotate DKIM keys",
                calls: [{ cmdlet: "Rotate-DkimSigningConfig", parameters: { Identity: object.Identity ?? object.Name } }],
                run: () => run(() => rotateDkim(id)),
              })
            }
          >
            Rotate keys
          </button>
        </div>
      ) : null}
      {review ? (
        <ExchangeCallsDialog
          title={review.title}
          calls={review.calls}
          busy={busy}
          error={error}
          confirmLabel="Send to Exchange"
          onConfirm={() => void review.run()}
          onClose={() => setReview(null)}
        />
      ) : null}
    </div>
  );
}
