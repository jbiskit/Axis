import { useState } from "react";
import type { SettingComparison } from "../lib/axisCore/evidence";

export function BaselineEvidence({ rows }: { rows: SettingComparison[] }) {
  const [status, filter] = useState("");
  const [term, search] = useState("");
  const [limit, show] = useState(30);
  const query = term.toLowerCase().trim();
  const results = rows.filter(r => (!status || status === r.status) &&
    (!query || [r.id, r.name, r.expected, r.observed].some(v => v?.toLowerCase().includes(query))));
  return <details className="baseline-settings">
    <summary>Setting comparisons ({rows.length})</summary>
    <div className="tenant-tools">
      <input className="axis-input" type="search" aria-label="Search baseline settings" placeholder="Setting, ID or value"
        value={term} onChange={e => { search(e.target.value); show(30); }} />
      <select className="axis-input" aria-label="Setting status" value={status} onChange={e => { filter(e.target.value); show(30); }}>
        <option value="">All settings ({rows.length})</option>
        {[...new Set(rows.map(r => r.status))].sort().map(s =>
          <option key={s} value={s}>{s} ({rows.filter(r => r.status === s).length})</option>)}
      </select>
    </div>
    <ul className="assessment-accounts">
      {results.slice(0, limit).map((s, i) => <li key={i}>
        <strong>{s.name}</strong>
        <span data-status={s.status}>{s.status}{s.observed && " · " + s.observed}</span>
        <span>Expected · {s.expected}</span>
        {s.name !== s.id && <small className="muted">{s.id}</small>}
      </li>)}
      {!results.length && <li>No settings match these filters.</li>}
      {results.length > limit && <li><button className="axis-link" onClick={() => show(limit + 50)}>
        Show more ({results.length - limit} remaining)</button></li>}
    </ul>
  </details>;
}
