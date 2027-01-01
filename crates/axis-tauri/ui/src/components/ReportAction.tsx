import { priority, priorityGuide, severities, type ReportAction } from "../lib/reportActions";

export function Priority({ action }: { action?: ReportAction }) {
  if (!action) return null;
  return <span className="report-priority" data-severity={action.severity} title={priorityGuide}>
    <strong>{priority(action)}{action.severity !== "Unrated" && " · " + action.severity}</strong>
    <small>{action.confidence} confidence</small>
  </span>;
}

export function ActionDetails({ action, compact = false, showPriority = true, count }: {
  action?: ReportAction; compact?: boolean; showPriority?: boolean; count?: number;
}) {
  if (!action) return null;
  const explanation = <>
    <div><strong>Business impact</strong> {action.impact}</div>
    <div><strong>Recommended remediation</strong> {action.remediation}</div>
  </>;
  if (compact) return <div className="report-action">
    {action.task}
    <details><summary>View guidance</summary>{explanation}</details>
  </div>;
  return <div className="report-action">
    <div>{showPriority && <Priority action={action} />} <strong>{action.task}</strong>{count != null && " · " + count}</div>
    {explanation}
  </div>;
}

export function SeverityFilter({ value, change }: { value: string; change: (next: string) => void }) {
  return <select className="axis-input" value={value} onChange={e => change(e.target.value)} aria-label="Filter by severity">
    <option value="">All severities</option>
    {severities.map(s => <option key={s}>{s}</option>)}
  </select>;
}
