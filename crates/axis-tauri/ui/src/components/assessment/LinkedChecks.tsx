import { assessmentStamp, type Assessment } from "../../lib/assessment";
import { profileDetails } from "../../lib/axisCore";

export function LinkedChecks({ row, reviewed }: { row: Assessment; reviewed: Set<string> }) {
  if (!row.linkedChecks) return null;
  return <details>
    <summary>One finding · {row.linkedChecks.length} contributing checks</summary>
    <ul>{row.linkedChecks.map(check => <li key={check.key}>
      <strong>{check.baseline?.controlId} · {check.title}</strong>
      <div>{check.outcome} · {check.action?.severity}{reviewed.has(assessmentStamp(check)) && " · Reviewed"}</div>
      <div>{check.observed}</div>
      <small>{check.expected}</small>
      {profileDetails(check).map(line => <div key={line}>{line}</div>)}
    </li>)}</ul>
  </details>;
}
