import { useMemo, useState } from "react";
import { assignmentFilterLabel, assignmentTargetLabel } from "../lib/assignmentSummary";
import type { TenantSettingsData } from "../lib/tauri";
import { Panel } from "./ui/PageChrome";

type Tenant = { id: string; name: string };
type Cell = { policy: string; policyId: string; values: string[]; displayed: string; assignments: string[] };
type Row = { key: string; title: string; platform: string; definition: string; cells: Map<string, Cell[]> };

export function TenantSettingMatrix({ tenants, settings, errors, save, openWorkspace }: {
  openWorkspace: (tenant: Tenant, path: string) => void;
  tenants: Tenant[];
  settings: Record<string, TenantSettingsData>;
  errors: Record<string, string>;
  save: (contents: string, name: string) => Promise<void>;
}) {
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState("search");
  const [selected, setSelected] = useState<string[]>([]);
  const [limit, setLimit] = useState(100);
  const rows = useMemo(() => {
    const result = new Map<string, Row>();
    for (const { id } of tenants) {
      if (errors["settings" + id] || !settings[id]) continue;
      const { index, labels } = settings[id];
      const policies = new Map(index.policies.map(p => [p.id, p]));
      for (const { definitionId, usages } of index.settings) {
        const label = labels[definitionId];
        for (const usage of usages) {
          const policy = policies.get(usage.policyId);
          if (!policy) continue;
          const platform = policy.platforms || "Unknown platform";
          const key = platform + "/" + definitionId;
          const row = result.get(key) ?? { key, title: definitionId, definition: definitionId, platform, cells: new Map<string, Cell[]>() };
          if (label?.title) row.title = label.title;
          const cell = row.cells.get(id) ?? [];
          const assignments = !policy.assignmentsLoaded ? ["Targets unknown"] : !policy.assignments.length ? ["Unassigned"] :
            policy.assignments.map(a => [assignmentTargetLabel(a), assignmentFilterLabel(a)].filter(Boolean).join(" · "));
          cell.push({ policy: policy.name, policyId: policy.id, values: usage.values,
            displayed: usage.values.map(v => label?.choices[v] ?? v).join(", ") || "Configured", assignments });
          row.cells.set(id, cell);
          result.set(key, row);
        }
      }
    }
    return [...result.values()].map(row => {
      const uses = [...row.cells.values()];
      const values = uses.map(cell => [...new Set(cell.map(c => JSON.stringify(c.values)))].sort());
      const varies = new Set(values.map(v => JSON.stringify(v))).size > 1;
      const mixed = values.some(v => v.length > 1);
      const multiple = uses.some(cell => cell.length > 1);
      return { ...row, varies, mixed, multiple };
    }).sort((a, b) => Number(b.varies) - Number(a.varies) || a.title.localeCompare(b.title));
  }, [tenants, settings, errors]);

  function missing(id: string) {
    if (errors["settings" + id]) return "Read failed";
    const data = settings[id];
    if (!data) return "Not read";
    return data.index.truncated || data.index.warnings.length ? "Unknown · partial read" : "Not found in catalog policies";
  }

  const term = query.trim().toLowerCase();
  const complete = tenants.filter(t => {
    const index = settings[t.id]?.index;
    return index && !errors["settings" + t.id] && !index.truncated && !index.warnings.length;
  });
  const filtered = rows.filter(row => (mode === "all" || (mode === "search" && term) || (mode === "different" && row.varies)
    || (mode === "multiple" && row.multiple) || (mode === "mixed" && row.mixed)
    || (mode === "coverage" && complete.some(t => !row.cells.has(t.id))))
    && (!term || [row.title, row.definition, row.platform, ...[...row.cells.values()].flat().map(c => c.policy + " " + c.displayed)]
      .some(v => v.toLowerCase().includes(term))));
  const checked = filtered.filter(row => selected.includes(row.key));
  const all = filtered.length > 0 && checked.length === filtered.length;
  function exportSelected() {
    const evidence = checked.map(row => ({
      definitionId: row.definition, title: row.title, platform: row.platform,
      tenants: tenants.map(t => ({ ...t, observations: row.cells.get(t.id) ?? [], note: row.cells.has(t.id) ? undefined : missing(t.id),
        warnings: settings[t.id]?.index.warnings, truncated: settings[t.id]?.index.truncated })),
    }));
    void save(JSON.stringify(evidence, null, 2), "Axis-settings-comparison.json");
  }
  return <Panel>
    <div className="tenant-tools axis-panel-padded">
      <input className="axis-input" type="search" placeholder="Search setting, value or policy" aria-label="Search settings"
        value={query} onChange={e => { setQuery(e.target.value); setLimit(100); setSelected([]); }} />
      <select className="axis-input" value={mode} aria-label="Show settings" onChange={e => { setMode(e.target.value); setSelected([]); setLimit(100); }}>
        <option value="search">Search settings</option><option value="all">Browse all settings</option>
        <option value="different">Different values across tenants</option>
        <option value="mixed">Different values within a tenant</option>
        <option value="multiple">Multiple policies in one tenant</option><option value="coverage">Absent from a complete inventory</option>
      </select>
      <span>{filtered.length} settings</span>
      <button className="axis-btn" disabled={!checked.length} onClick={exportSelected}>Export selected ({checked.length})</button>
    </div>
    {tenants.map(({ id, name }) => {
      const error = errors["settings" + id];
      const index = settings[id]?.index;
      if (error) return <p key={id} className="tenant-issue">{name} · {error}</p>;
      if (index && !index.settings.length && !index.warnings.length && !index.truncated) {
        return <p key={id} className="muted">{name} · No configured catalog settings found.</p>;
      }
      if (!index?.warnings.length && !index?.truncated) return null;
      return <details key={id}><summary>{name} · Partial results</summary>
        {index.truncated && <p>Policy limit reached.</p>}{index.warnings.map((w, i) => <p key={i}>{w}</p>)}</details>;
    })}
    <div className="axis-table-wrap tenant-matrix"><table className="axis-table">
      <thead><tr><th><input type="checkbox" className="axis-check" aria-label="Select all filtered settings" disabled={!filtered.length}
        checked={all} onChange={() => setSelected(all ? [] : filtered.map(r => r.key))} /></th><th>Setting</th>
        {tenants.map(t => <th key={t.id} title={t.id}>{t.name} · {errors["settings" + t.id] ? "Failed" : settings[t.id] ? "Read" : "Not read"}</th>)}
      </tr></thead>
      <tbody>{filtered.slice(0, limit).map(row => <tr key={row.key}>
        <td><input className="axis-check" type="checkbox" aria-label={"Select " + row.title} checked={selected.includes(row.key)}
          onChange={e => setSelected(e.target.checked ? [...selected, row.key] : selected.filter(k => k !== row.key))} /></td>
        <td><strong title={row.definition}>{row.title}</strong><div className="muted">{row.platform}</div>
          {row.varies && <div>Values vary across tenants</div>}
          {row.mixed ? <div>Values vary within a tenant</div> : row.multiple && <div>Multiple policies</div>}</td>
        {tenants.map(t => <td key={t.id}>{row.cells.get(t.id)?.map(c => <div key={c.policyId}>
          <strong>{c.displayed}</strong><details><summary>{c.policy}</summary>
            <div>{c.policyId}</div>{c.assignments.map((a, i) => <div key={i}>{a}</div>)}
            <button className="axis-link" onClick={() => openWorkspace(t, "/intune/policies/settings-catalog?policy=" + encodeURIComponent(c.policyId))}>
              Open policy in {t.name} ↗
            </button>
          </details>
        </div>) ?? <span className="muted">{missing(t.id)}</span>}</td>)}
      </tr>)}</tbody>
    </table></div>
    {limit < filtered.length && <button className="axis-btn" onClick={() => setLimit(n => n + 100)}>Show 100 more</button>}
    {!filtered.length && <p className="axis-panel-padded muted">{!rows.length ? "Read settings to compare the policies in scope. Failed reads remain unknown."
      : mode === "search" && !term ? "Enter a setting, value or policy above, or choose a comparison filter." : "No settings match."}</p>}
  </Panel>;
}
