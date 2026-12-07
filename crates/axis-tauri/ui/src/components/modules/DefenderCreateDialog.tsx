import { useState, type ReactNode } from "react";
import { useInventory } from "../../hooks/useInventory";
import { MDO_RULE_KINDS, scopeKeys, useMdoCatalog } from "../../lib/defender/mdoCatalog";
import { pickJsonFiles, saveExchangeObject, type ExchangeCall, type ReviewKind } from "../../lib/tauri";
import { CloseButton } from "../ui/CloseButton";
import { BooleanToggle } from "../workbench/BooleanToggle";
import { groupParams, ListInput, MdoParamField, SCOPE_TARGETS, ScopeTargets } from "../workbench/DefenderPolicyEditor";
import { ExchangeCallsDialog } from "../workbench/ExchangeCallsDialog";
import { asList, asRecord, loaderFor, type ReviewHelpers } from "./ReviewWorkbench";

type Row = Record<string, unknown>;

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));
const rowName = (row: Row) =>
  String(row.Name ?? row.DomainName ?? row.Domain ?? row.Value ?? asList(row.Entries)[0] ?? "Item");

/** Plans every row with a dry run, shows the calls, then creates the rows in order. */
export function useCreateRun(kind: string, helpers: ReviewHelpers, onClose: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [review, setReview] = useState<{ rows: Row[]; calls: ExchangeCall[] } | null>(null);

  async function plan(rows: Row[]) {
    setBusy(true);
    setError(null);
    try {
      const calls: ExchangeCall[] = [];
      const problems: string[] = [];
      for (const row of rows) {
        const planned = await saveExchangeObject({ kind, object: row, dryRun: true });
        if (planned.error) problems.push(`${rowName(row)}: ${planned.error}`);
        else calls.push(...planned.calls);
      }
      if (problems.length) setError(problems.join(" "));
      else setReview({ rows, calls });
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }

  async function create() {
    if (!review) return;
    setBusy(true);
    setError(null);
    const problems: string[] = [];
    let created: string | null = null;
    for (const row of review.rows) {
      try {
        const result = await saveExchangeObject({ kind, object: row, dryRun: false });
        if (result.error) problems.push(`${rowName(row)}: ${[result.error, ...result.warnings].join(" ")}`);
        else created = result.id ?? created;
      } catch (err) {
        problems.push(`${rowName(row)}: ${message(err)}`);
      }
    }
    setBusy(false);
    setReview(null);
    helpers.reload();
    if (problems.length) {
      setError(problems.join(" "));
      return;
    }
    if (created) helpers.select(created);
    onClose();
  }

  const dialog = review ? (
    <ExchangeCallsDialog
      title={review.rows.length === 1 ? `Create ${rowName(review.rows[0])}` : `Create ${review.rows.length} items`}
      calls={review.calls}
      busy={busy}
      error={error}
      confirmLabel="Create"
      onConfirm={() => void create()}
      onClose={() => setReview(null)}
    />
  ) : null;
  return { busy, error, plan, dialog };
}

export function Modal({
  kicker,
  title,
  busy,
  error,
  onClose,
  footer,
  children,
}: {
  kicker: string;
  title: string;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  footer: ReactNode;
  children: ReactNode;
}) {
  return (
    <div
      className="axis-modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <div className="axis-modal object-action-pane" role="dialog" aria-modal="true">
        <div className="assignment-dialog-head">
          <div>
            <p className="axis-kicker">{kicker}</p>
            <h2>{title}</h2>
          </div>
          <CloseButton onClick={onClose} disabled={busy} />
        </div>
        {error ? <div className="axis-alert axis-alert-danger">{error}</div> : null}
        <div className="stack" style={{ gap: "0.75rem" }}>
          {children}
        </div>
        <div className="object-action-footer">
          <span />
          <div className="device-actions">
            <button type="button" className="axis-btn" disabled={busy} onClick={onClose}>
              Cancel
            </button>
            {footer}
          </div>
        </div>
      </div>
    </div>
  );
}

/** New policy (Blank, Microsoft's Standard or Strict values, or a copy), quarantine policy, DKIM
 * domain or Tenant Allow/Block List entries. */
export function DefenderCreateDialog({
  kind,
  title,
  helpers,
  onClose,
}: {
  kind: string;
  title: string;
  helpers: ReviewHelpers;
  onClose: () => void;
}) {
  const entry = useMdoCatalog()?.[kind];
  const existing = useInventory(loaderFor(kind as ReviewKind), true, true).items.filter((row) => typeof row.id === "string");
  const ruleKind = MDO_RULE_KINDS.has(kind);
  const keys = scopeKeys(kind);
  const [name, setName] = useState("");
  const [start, setStart] = useState("blank");
  const [scope, setScope] = useState<Record<string, string[]>>({});
  const [enabled, setEnabled] = useState(false);
  const [listType, setListType] = useState("Sender");
  const [action, setAction] = useState("Block");
  const [entries, setEntries] = useState<string[]>([]);
  const [expires, setExpires] = useState("");
  const [notes, setNotes] = useState("");
  /** Quarantine settings changed here, over the starting point's. */
  const [settings, setSettings] = useState<Row>({});
  const run = useCreateRun(kind, helpers, onClose);
  const source = existing.find((row) => `copy:${row.id}` === start);
  const copyable = ruleKind || kind === "mdo:quarantine";
  const starts: Array<[string, string]> = [
    ["blank", "Blank (Microsoft's defaults)"],
    ...(entry?.standard ? ([["standard", "Standard protection values"]] as Array<[string, string]>) : []),
    ...(entry?.strict ? ([["strict", "Strict protection values"]] as Array<[string, string]>) : []),
    ...(copyable ? existing.map((row): [string, string] => [`copy:${row.id}`, `Copy of ${rowName(row)}`]) : []),
  ];

  function pickStart(value: string) {
    setStart(value);
    setSettings({});
    const rule = asRecord(existing.find((row) => `copy:${row.id}` === value)?.rule);
    if (value.startsWith("copy:")) {
      const scopeParams = SCOPE_TARGETS.flatMap(([target]) => [keys[target], `ExceptIf${keys[target]}`]);
      setScope(Object.fromEntries(scopeParams.map((key) => [key, asList(rule[key])])));
    }
  }

  const quarantine = kind === "mdo:quarantine";
  const base: Row = start === "standard" ? { ...entry?.standard } : start === "strict" ? { ...entry?.strict } : { ...source };
  // A blank quarantine policy shows no access (Learn: 0) and sends it, since Learn documents no default.
  const values: Row = { ...(quarantine ? { EndUserQuarantinePermissionsValue: 0 } : {}), ...base, ...settings };

  function row(): Row {
    if (kind === "mdo:dkim") return { DomainName: name.trim(), Enabled: enabled };
    if (kind === "mdo:allowBlock") {
      return { ListType: listType, Action: action, Entries: entries, ExpirationDate: expires || null, Notes: notes.trim() || null };
    }
    const created: Row = { ...values, Name: name.trim() };
    if (ruleKind) {
      created.rule = { ...asRecord(source?.rule), Priority: undefined, State: "Enabled", ...scope };
    }
    return created;
  }

  const ready = kind === "mdo:allowBlock" ? entries.length > 0 : name.trim() !== "";
  return (
    <Modal
      kicker="New"
      title={title}
      busy={run.busy}
      error={run.error}
      onClose={onClose}
      footer={
        <button type="button" className="axis-btn axis-btn-primary" disabled={run.busy || !ready} onClick={() => void run.plan([row()])}>
          {run.busy ? "Checking…" : "Review"}
        </button>
      }
    >
      {kind === "mdo:allowBlock" ? (
        <>
          <label className="device-field">
            List
            <select className="axis-input" value={listType} onChange={(event) => setListType(event.target.value)}>
              <option value="Sender">Senders (addresses or domains)</option>
              <option value="Url">URLs</option>
              <option value="FileHash">File hashes (SHA256)</option>
            </select>
          </label>
          <label className="device-field">
            Action
            <select className="axis-input" value={action} onChange={(event) => setAction(event.target.value)}>
              <option value="Block">Block</option>
              <option value="Allow">Allow</option>
            </select>
          </label>
          <label className="device-field">
            Entries
            <ListInput value={entries} label="Entries" onChange={setEntries} />
          </label>
          <label className="device-field">
            Expires
            <input type="date" className="axis-input" value={expires} onChange={(event) => setExpires(event.target.value)} />
          </label>
          <p className="muted" style={{ margin: 0 }}>
            With no date, block entries never expire and allow entries are removed 45 days after they were last used.
          </p>
          <label className="device-field">
            Notes
            <input className="axis-input" value={notes} onChange={(event) => setNotes(event.target.value)} />
          </label>
        </>
      ) : (
        <label className="device-field">
          {kind === "mdo:dkim" ? "Domain" : "Name"}
          <input className="axis-input" autoFocus value={name} onChange={(event) => setName(event.target.value)} />
        </label>
      )}
      {kind === "mdo:dkim" ? (
        <label className="wufb-toggle-row">
          <BooleanToggle checked={enabled} ariaLabel="Sign with DKIM now" onChange={setEnabled} />
          Sign with DKIM now. Publish the two CNAME records first, or turn it on later.
        </label>
      ) : null}
      {kind !== "mdo:dkim" && kind !== "mdo:allowBlock" && starts.length > 1 ? (
        <label className="device-field">
          Start from
          <select className="axis-input" value={start} onChange={(event) => pickStart(event.target.value)}>
            {starts.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {quarantine && entry ? (
        // Keyed by the starting point, so the access choice is read again from the policy copied.
        <div key={start} className="stack mdo-editor">
          {groupParams(entry.params, values).map(([group, params]) => (
            <section key={group}>
              <h3>{group}</h3>
              <div className="mdo-fields">
                {params.map(([param, spec]) => (
                  <MdoParamField
                    key={param}
                    name={param}
                    param={spec}
                    value={values[param]}
                    cmdlet={entry.createCmdlet ?? entry.cmdlet}
                    disabled={false}
                    quarantineTags={[]}
                    onChange={(next) => setSettings((current) => ({ ...current, [param]: next }))}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      ) : null}
      {ruleKind ? (
        <>
          <p className="muted" style={{ margin: 0 }}>
            {kind === "mdo:outboundSpam" ? "Senders" : "Recipients"} this policy applies to. Add at least one.
          </p>
          {SCOPE_TARGETS.map(([target, caption]) => (
            <div key={target} className="device-field">
              {caption}
              <ScopeTargets
                target={target}
                label={caption}
                include={scope[keys[target]]}
                exclude={scope[`ExceptIf${keys[target]}`]}
                onChange={(include, exclude) =>
                  setScope((current) => ({ ...current, [keys[target]]: include, [`ExceptIf${keys[target]}`]: exclude }))
                }
              />
            </div>
          ))}
        </>
      ) : null}
      {run.dialog}
    </Modal>
  );
}

/** Creates objects from JSON: one exported row, the list page's "Export JSON" array, or a pack file. */
export function DefenderImportDialog({
  kind,
  title,
  helpers,
  onClose,
}: {
  kind: string;
  title: string;
  helpers: ReviewHelpers;
  onClose: () => void;
}) {
  const existing = useInventory(loaderFor(kind as ReviewKind), true, true).items;
  const [rows, setRows] = useState<Row[]>([]);
  const [skipped, setSkipped] = useState<string[]>([]);
  const run = useCreateRun(kind, helpers, onClose);
  const named = kind !== "mdo:dkim" && kind !== "mdo:allowBlock";

  async function choose() {
    const files = await pickJsonFiles(`Import ${title}`);
    if (!files) return;
    const taken = new Set(existing.map((row) => String(row.Name ?? "").toLowerCase()));
    const found: Row[] = [];
    const notes: string[] = [];
    const renamed = new Map<string, string>();
    for (const file of files) {
      if (file.error || !file.document) {
        notes.push(`${file.fileName}: ${file.error ?? "not a JSON document"}`);
        continue;
      }
      for (const item of Array.isArray(file.document) ? file.document : [file.document]) {
        const document = asRecord(item);
        const exported = asRecord(document.axisExport).kind;
        if (exported && exported !== kind) {
          notes.push(`${file.fileName} holds ${String(exported)}, not this page's items.`);
          continue;
        }
        const row = document.object && typeof document.object === "object" ? asRecord(document.object) : document;
        if (Object.keys(row).length === 0) continue;
        // Importing back into the same tenant needs a free name; DLP rule names are unique tenant-wide too.
        const clash = named && taken.has(String(row.Name ?? "").toLowerCase());
        if (!clash) {
          found.push(row);
          continue;
        }
        renamed.set(String(row.Name), `${String(row.Name)} (imported)`);
        const rules = Array.isArray(row.rules)
          ? { rules: row.rules.map((rule) => ({ ...asRecord(rule), Name: `${String(asRecord(rule).Name)} (imported)` })) }
          : {};
        found.push({ ...row, ...rules, Name: `${String(row.Name)} (imported)` });
      }
    }
    // Sublabels follow their renamed parent, and parents are created first.
    const parented = (row: Row) => Boolean(row.ParentName ?? row.ParentId);
    const ordered = found
      .map((row) => (typeof row.ParentName === "string" && renamed.has(row.ParentName) ? { ...row, ParentName: renamed.get(row.ParentName) } : row))
      .sort((a, b) => Number(parented(a)) - Number(parented(b)));
    setRows(ordered);
    setSkipped(notes);
  }

  return (
    <Modal
      kicker="Import"
      title={title}
      busy={run.busy}
      error={run.error}
      onClose={onClose}
      footer={
        <button
          type="button"
          className="axis-btn axis-btn-primary"
          disabled={run.busy || rows.length === 0}
          onClick={() => void run.plan(rows)}
        >
          {run.busy ? "Checking…" : "Review"}
        </button>
      }
    >
      <p className="muted" style={{ margin: 0 }}>
        Pick JSON exported from Axis: a single item, an Export JSON list, or a pack file. Only settings the service accepts
        are sent; who a policy applies to comes from the file.
      </p>
      <div className="device-actions">
        <button type="button" className="axis-btn" disabled={run.busy} onClick={() => void choose()}>
          Choose JSON files…
        </button>
      </div>
      {skipped.length ? <div className="axis-alert">{skipped.join(" ")}</div> : null}
      {rows.map((row, index) =>
        named ? (
          <label key={index} className="device-field">
            Name
            <input
              className="axis-input"
              value={String(row.Name ?? "")}
              onChange={(event) =>
                setRows((current) => current.map((item, at) => (at === index ? { ...item, Name: event.target.value } : item)))
              }
            />
          </label>
        ) : (
          <p key={index} style={{ margin: 0 }}>
            {rowName(row)}
          </p>
        ),
      )}
      {run.dialog}
    </Modal>
  );
}
