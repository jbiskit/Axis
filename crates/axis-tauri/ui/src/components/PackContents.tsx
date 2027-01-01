import { useEffect, useState } from "react";
import { labelFromOfficialDescription } from "../lib/complianceSettings";
import { fetchCompliancePropertyDocs, listPackItems, previewPackPolicy, type PackSettingLabel } from "../lib/tauri";
import { tenantCsv } from "../lib/tenantReports";
import type { PortfolioPack } from "../lib/portfolioPacks";
import type { RestoreCandidate } from "../types/clientContainer";
import { humanizeSettingToken, preferredLabel } from "../lib/catalogSettingDisplay";

async function conditionDocs(policy: Awaited<ReturnType<typeof previewPackPolicy>>) {
  const docs = new Map<string, PackSettingLabel>();
  if (policy.kind !== "compliancePolicy" || !policy.odataType) return docs;
  const result = await fetchCompliancePropertyDocs(policy.odataType).catch(() => null);
  for (const p of result?.properties ?? []) {
    docs.set(p.name, { title: p.label || labelFromOfficialDescription(p.description) || humanizeSettingToken(p.name),
      description: p.description, choices: Object.fromEntries((p.options ?? []).map(o => [o.value, o.label])) });
  }
  return docs;
}

function describeCondition(row: Awaited<ReturnType<typeof previewPackPolicy>>["rows"][number], docs: Map<string, PackSettingLabel>) {
  const id = row.condition.split("/").pop() ?? "";
  const portal = docs.get(id);
  const label = row.label ?? portal;
  function display(value: unknown): string {
    if (value == null) return "Unavailable";
    if (typeof value === "object" && "configurationType" in value && "enabled" in value && "values" in value &&
        value.values && typeof value.values === "object" && !Object.keys(value.values).length) {
      return value.enabled ? "Enabled" : "Disabled";
    }
    if (typeof value === "object" && "values" in value && "type" in value && Array.isArray(value.values)) {
      return value.values.map(display).join(", ") || "Empty collection";
    }
    return typeof value === "object" ? JSON.stringify(value) : label?.choices?.[String(value)] ?? String(value);
  }
  return {
    title: preferredLabel(row.label?.title, portal?.title) || humanizeSettingToken(id),
    description: preferredLabel(row.label?.description, portal?.description),
    expected: row.operator + " " + display(row.expected),
  };
}

function PolicySettings({ root, item }: { root: string; item: RestoreCandidate }) {
  const [settings, setSettings] = useState<Array<{
    id: string; title: string; description: string | null; expected: string;
  }> | null>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    let active = true;
    void previewPackPolicy(root, item.key).then(async policy => {
      if (!active) return;
      const docs = await conditionDocs(policy);
      if (active) setSettings(policy.rows.map(row => {
        const cached = policy.definitions?.[row.condition.split("/").pop() ?? ""];
        const label = cached ? {
          title: preferredLabel(row.label?.title, cached.title) ?? "",
          description: preferredLabel(row.label?.description, cached.description),
          choices: { ...cached.choices, ...row.label?.choices },
        } : row.label;
        const { title, description, expected } = describeCondition({ ...row, label }, docs);
        return { id: row.condition, title, description, expected };
      }));
    }).catch(e => { if (active) setError(String(e)); });
    return () => { active = false; };
  }, [root, item.key]);
  const shown = settings?.filter(s => [s.id, s.title, s.description, s.expected].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  return <section className="pack-definitions" aria-label="Setting definitions">
    <header>
      <div className="axis-kicker">{humanizeSettingToken(item.kind)}</div>
      <h3>{item.displayName}</h3>
      {item.note && <div className="tenant-issue">{item.note}</div>}
      {!!settings?.length && <input type="search" className="axis-input" placeholder={`Search ${settings.length} settings`}
        aria-label="Search settings in policy" value={query} onChange={e => setQuery(e.target.value)} />}
    </header>
    {error ? <p role="alert" className="tenant-issue">{error}</p> :
      !settings ? <p role="status">Reading settings…</p> :
      !settings.length ? <p>No active conditions in this policy.</p> :
      !shown?.length ? <p>No settings match this search.</p> :
      shown.map(setting => <article key={setting.id}>
        <div><strong>{setting.title}</strong><code>{setting.expected}</code></div>
        {setting.description && <p>{setting.description}</p>}
        <details><summary>{setting.description ? "Definition ID" : "No help text available · Definition ID"}</summary>
          <code>{setting.id}</code>
        </details>
      </article>)}
    <details className="pack-files"><summary>Source files</summary>{item.relPaths.map(path => <div key={path}>{path}</div>)}</details>
  </section>;
}

export function PackContents({ root, rows, keys, setKeys, save }: {
  root: string; rows: RestoreCandidate[]; keys: Set<string>; setKeys: (keys: Set<string>) => void;
  save?: (contents: string, name: string) => Promise<void>;
}) {
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState("");
  const [focus, setFocus] = useState("");
  const shown = rows.filter(row => (!kind || row.kind === kind) &&
    [row.displayName, row.kind, ...row.relPaths].join(" ").toLowerCase().includes(search.trim().toLowerCase()));
  const selected = shown.find(item => item.key === focus) ?? shown[0];
  const checked = shown.filter(item => keys.has(item.key)).length;
  function check(items: RestoreCandidate[], include: boolean) {
    const next = new Set(keys);
    for (const item of items) {
      if (include) next.add(item.key);
      else next.delete(item.key);
    }
    setKeys(next);
  }
  return <div className="pack-browser axis-panel">
    <div className="pack-browser-list">
      <div className="tenant-tools">
        <input type="search" className="axis-input" aria-label="Search policies" placeholder="Find a policy"
          value={search} onChange={e => setSearch(e.target.value)} />
        <select className="axis-input" aria-label="Policy type" value={kind} onChange={e => setKind(e.target.value)}>
          <option value="">All types</option>
          {[...new Set(rows.map(row => row.kind))].sort().map(k => <option key={k} value={k}>{humanizeSettingToken(k)}</option>)}
        </select>
      </div>
      <div className="tenant-tools">
        <input className="axis-check" type="checkbox" aria-label="Select all matching policies" disabled={!shown.length}
          checked={!!shown.length && checked === shown.length} ref={el => { if (el) el.indeterminate = !!checked && checked < shown.length; }}
          onChange={e => check(shown, e.target.checked)} />
        <strong>{keys.size} selected</strong>
        {!!keys.size && <button className="axis-link" onClick={() => setKeys(new Set())}>Clear</button>}
        {save && <button className="axis-btn" disabled={!keys.size} onClick={() => void save(tenantCsv([
          ["Policy", "Type", "Files"], ...rows.filter(r => keys.has(r.key)).map(r => [r.displayName, r.kind, r.relPaths.join(", ")])
        ]), "Axis-pack-policies.csv")}>Export list</button>}
      </div>
      <div className="pack-policy-list">
        {shown.map(item => <div key={item.key} className={item === selected ? "is-focused" : ""}>
          <input type="checkbox" className="axis-check" checked={keys.has(item.key)} aria-label={"Select " + item.displayName}
            onChange={e => check([item], e.target.checked)} />
          <button aria-pressed={item === selected} onClick={() => setFocus(item.key)}>
            {item.displayName}<small>{humanizeSettingToken(item.kind)}</small>
          </button>
        </div>)}
        {!shown.length && <p>No matching policies.</p>}
      </div>
    </div>
    {selected && <PolicySettings key={selected.key} root={root} item={selected} />}
  </div>;
}

export function SavedPackContents({ pack, save }: {
  pack: PortfolioPack; save: (contents: string, name: string) => Promise<void>;
}) {
  const [keys, setKeys] = useState(new Set<string>());
  const [rows, setRows] = useState<RestoreCandidate[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    const included = new Set(pack.keys);
    void listPackItems(pack.root).then(items => {
      if (active) setRows(items.filter(item => included.has(item.key)));
    }).catch(e => { if (active) setError(String(e)); });
    return () => { active = false; };
  }, [pack]);
  if (error) return <p className="tenant-issue" role="alert">{error}</p>;
  if (!rows) return <p role="status">Reading pack…</p>;
  return <>
    {rows.length !== pack.keys.length && <p className="tenant-issue">The source has changed. Edit the pack to reconcile its policies.</p>}
    {!!rows.length && <PackContents root={pack.root} rows={rows} keys={keys} setKeys={setKeys} save={save} />}
  </>;
}
