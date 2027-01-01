import { useState } from "react";
import { adoptRelease, releaseChanges, releaseFor, type ProfileDraft } from "../../lib/assessmentProfiles";
import { currentRelease } from "../../lib/axisCore/release";
import type { Rule } from "../../lib/axisCore/rules";
import { BaselineReferences } from "../BaselineReferences";
import { SelectCheckbox } from "../workbench/PolicyBulkAssign";

function Requirement({ rule, differences = [] }: { rule: Rule; differences?: string[] }) {
  return <div>
    <strong>{rule.title} · {rule.severity} · Revision {rule.revision}</strong>
    <p>{rule.expected}</p>
    <p className="muted">{rule.scope}</p>
    <p>{rule.access}</p>
    {differences.includes("Evidence") && <p>{rule.evidence} · {rule.sources.join(", ")}</p>}
    {differences.includes("Guidance") && <p>{rule.impact} {rule.remediation}</p>}
    {differences.includes("Mappings") && <p>Mapped to {rule.mappings.join(", ")}</p>}
    <BaselineReferences baseline={rule} />
  </div>;
}

export function BaselineUpdates({ draft, adopt, back }: {
  draft: ProfileDraft; adopt: (next: ProfileDraft) => void; back: () => void;
}) {
  const [selected, setSelected] = useState(new Set<string>());
  const [query, setQuery] = useState("");
  const { profile } = currentRelease;
  const previous = releaseFor(draft.release);
  if (previous === currentRelease) return <section className="profile-page">
    <h2>Baseline updates</h2>
    <p>Axis Core {profile.version} is the latest installed baseline. Guidance reviewed {profile.reviewed} · Evaluator v{profile.evaluatorVersion}.</p>
    <p className="muted">New baselines arrive with Axis updates. Existing saved versions keep their original baseline.</p>
  </section>;
  const { added, removed, changed } = releaseChanges(draft.release);
  const term = query.trim().toLowerCase();
  const matches = added.filter(r => [r.id, ...r.mappings, r.workload, r.title, r.expected].some(s => s.toLowerCase().includes(term)));
  const included = matches.filter(r => selected.has(r.id)).length;
  const next = adoptRelease(draft, [...selected]);
  function toggle(rules: Rule[], include: boolean) {
    const ids = new Set(selected);
    for (const r of rules) {
      if (include) ids.add(r.id);
      else ids.delete(r.id);
    }
    setSelected(ids);
  }
  return <section className="profile-page">
    <div className="profile-line">
      <h2>Axis Core {draft.release} → {profile.version}</h2>
      <span className="muted">Guidance reviewed {profile.reviewed} · Evaluator v{profile.evaluatorVersion}</span>
    </div>
    <p>{added.length} new · {changed.length} changed · {removed.length} removed · {next.checks.length} checks in the proposed version</p>
    <p className="muted">The update carries over retained checks, overrides and exceptions. New checks are optional.
      Review any changes to the evidence or scope behind an exception. Saved versions stay unchanged.</p>
    {!!removed.length && <div className="profile-note">
      <strong>Removed checks</strong>
      {removed.map(r => <p key={r.id}>{r.id} · {r.title}{draft.checks.includes(r.id) && " · This check and its settings will be left out."}</p>)}
    </div>}
    {!!changed.length && <h3>Changed requirements and sources</h3>}
    {changed.map(({ before, after, differences }) => <details key={before.id} className="profile-diff">
      <summary>{before.title} · {before.id} · {draft.checks.includes(before.id) ? "Included" : "Excluded"}
        {draft.overrides[before.id] && " · Customised"}
        {draft.exceptions.some(e => e.controlId === before.id) && " · Has exceptions"}
        <span className="muted"> · {differences.join(", ")}</span></summary>
      <div><section><h3>Current · {draft.release}</h3><Requirement rule={before} differences={differences} /></section>
        <section><h3>Proposed · {profile.version}</h3><Requirement rule={after} differences={differences} /></section></div>
    </details>)}
    <div className="profile-line profile-update-tools">
      <h3>New checks · {selected.size} included</h3>
      <input type="search" className="axis-input" value={query} aria-label="Find new checks" placeholder="Filter new checks…"
        onChange={e => setQuery(e.target.value)} />
      <button className="axis-btn" onClick={back}>Keep current baseline</button>
      <button className="axis-btn axis-btn-primary" disabled={!next.checks.length} onClick={() => adopt(next)}>Adopt in draft</button>
    </div>
    <table className="axis-table">
      <thead><tr><th><SelectCheckbox label="Include all filtered additions" disabled={!matches.length}
        checked={!!included && included === matches.length} indeterminate={!!included && included < matches.length}
        onChange={() => toggle(matches, included !== matches.length)} /></th>
        <th>New check</th><th>Workload</th><th>Severity</th></tr></thead>
      <tbody>{matches.map(r => <tr key={r.id}>
        <td><SelectCheckbox label={"Include " + r.title} checked={selected.has(r.id)} onChange={() => toggle([r], !selected.has(r.id))} /></td>
        <td><details><summary>{r.title} · {r.id}</summary><Requirement rule={r} /></details></td>
        <td>{r.workload}</td><td>{r.severity}</td>
      </tr>)}</tbody>
    </table>
    {!matches.length && <p className="muted">No new checks match.</p>}
  </section>;
}
