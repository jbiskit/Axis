import { useEffect, useRef, useState } from "react";
import { actionFields, comparePriority, priority } from "../lib/reportActions";
import { ActionDetails, Priority, SeverityFilter } from "./ReportAction";
import { assessmentSources, assessmentStamp as stamp, describeRecord, incomplete, recordsToVerify, outcomes, type Assessment } from "../lib/assessment";
import { categories, tenantCsv, type Category, type Customer } from "../lib/tenantReports";
import type { ReportGroup } from "./TenantReports";
import { CloseButton } from "./ui/CloseButton";
import { WorkspaceSplit } from "./workbench/shared";
import { coreCoverage, coreKey, coreTitle, exceptionState, framework, isControlTarget, profileDetails } from "../lib/axisCore";
import { profileKey, profileSources, profileTitle, type ProfileVersion } from "../lib/assessmentProfiles";
import { needsAttention, type AssessmentView } from "./assessment/AssessmentViews";
import { consolidateFindings, contributingChecks, isFinding, reportCheck, reviewedFinding } from "../lib/assessmentFindings";
import { LinkedChecks } from "./assessment/LinkedChecks";
import { allChecksKey, isAssessmentProfile } from "./assessment/useAssessmentEvidence";
import type { ReportSubset } from "../lib/reportCatalog";
import { BaselineEvidence } from "./BaselineEvidence";
import { BaselineReferences } from "./BaselineReferences";

type Props = {
  view: AssessmentView;
  hidden: boolean;
  summary: () => void;
  initialArea?: string;
  profiles: { versions: ProfileVersion[]; error: string };
  library?: () => void;
  source: { criteria: string; check: string };
  choose: (criteria: string, check: string) => void;
  selectResults?: (keys: string[]) => void;
  rows: Assessment[];
  reports: ReportGroup[];
  busy: boolean;
  running?: ReadonlySet<string>;
  scan: (rows: Assessment[]) => void;
  generate: (rows: Assessment[]) => void;
  records?: (category: Category, subset?: ReportSubset) => void;
  connect?: (tenant: Customer) => void;
  save: (contents: string, filename: string) => Promise<void>;
  open?: (row: Assessment) => void;
  reviewed: Set<string>;
  setReviewed: (value: Set<string>) => void;
};

type Expansion = { limit: number; outcome?: Assessment["outcome"] };

const symbols = {
  "Manual evidence": "M8 6v-2h8v2M8 6H5v14h14V6h-3M9 11h6m-6 4h4",
  Failed: "M8 8l8 8M8 16l8-8", Passed: "M7 12l3 3 7-7", Investigate: "M12 6v7m0 4v.1", "Verify evidence": "M9 9a3 3 0 1 1 4 3l-1 1v1m0 3v.1",
  "Unable to assess": "M9 9a3 3 0 1 1 4 3l-1 1v1m0 3v.1", "Not run": "M12 6v6l4 2", "Not applicable": "M7 12h10",
};

function Outcome({ value, count }: { value: Assessment["outcome"]; count?: number }) {
  return <span className="assessment-result" data-outcome={value}>
    <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <circle cx="12" cy="12" r="10" /><path d={symbols[value]} />
    </svg>{count == null ? value : count + " " + value}
  </span>;
}

function ObservedRecords({ rows, verify }: { rows: ReturnType<typeof recordsToVerify>; verify?: boolean }) {
  const [limit, setLimit] = useState(50);
  if (!rows.length) return null;
  return <>
    {verify && <strong>To verify ({rows.length})</strong>}
    <ul className="assessment-accounts" aria-label={verify ? "Records to verify" : "Matching records"}>
      {rows.slice(0, limit).map(row => {
        const { key, name, upn, detail } = describeRecord(row);
        return <li key={key}>
          <strong>{name}</strong>
          {name && upn && name !== upn && <span>{upn}</span>}
          <span className="muted">{detail}</span>
          <Priority action={row.action} /><ActionDetails action={row.action} compact />
        </li>;
      })}
    </ul>
    {limit < rows.length && <button type="button" className="axis-btn" onClick={() => setLimit(limit + 50)}>
      Show more · {rows.length - limit} remaining
    </button>}
  </>;
}

export function AssessmentWorkspace({ rows, view, hidden, summary, initialArea, reports, busy, running, scan, source, choose, selectResults,
  generate, records, connect, save, open, reviewed, setReviewed, profiles, library }: Props) {
  const custom = profiles.versions.find(v => profileKey(v) === source.criteria);
  const explore = view === "Explore";
  const findings = view === "Findings";
  const core = isAssessmentProfile(source.criteria, custom);
  const { check } = source;
  const [limit, setLimit] = useState(100);
  const [groupBy, setGroupBy] = useState("Requirement");
  const [expanded, setExpanded] = useState(new Map<string, Expansion>());
  const scope = new Set(rows.map(r => r.tenant.id));
  const defaultFilter = findings ? "attention" : "";
  const [filter, setFilter] = useState(defaultFilter);
  const [severity, setSeverity] = useState("");
  const [query, setQuery] = useState("");
  const [workload, setWorkload] = useState(initialArea ?? "");
  const [purpose, setPurpose] = useState("");
  const [publisher, setPublisher] = useState("");
  const [focus, setFocus] = useState("");
  const table = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const inspectorTitle = useRef<HTMLHeadingElement>(null);
  const [selected, setSelection] = useState(new Set<string>());
  function setSelected(keys: Set<string>) {
    setSelection(keys);
    selectResults?.(shown.filter(r => keys.has(r.key)).flatMap(contributingChecks).map(r => r.key));
  }
  const term = query.trim().toLowerCase();
  const inProfile = (r: Assessment) => (!purpose || r.baseline?.purpose === purpose) &&
    (!workload || workload === r.baseline?.workload) &&
    (!publisher || r.baseline?.mappings.some(id => framework(id) === publisher));
  const scoped = rows.filter(r => (!findings || needsAttention(r)) && inProfile(r) &&
    (!severity || (r.action?.severity ?? r.baseline?.custom?.severity) === severity) && (!check || r.title === check));
  const matches = (findings ? consolidateFindings(scoped) : scoped).filter(row => !term ||
    row.title.toLowerCase().includes(term) || contributingChecks(row).some(r =>
    [r.tenant.name, r.tenant.id, r.title, r.expected, r.observed, r.source, r.baseline?.controlId ?? "",
      r.baseline?.workload ?? "", r.baseline?.purpose ?? "", r.guidance, ...r.baseline?.mappings ?? [],
      ...r.baseline?.references.map(ref => ref.title) ?? [], ...profileDetails(r), ...Object.values(actionFields(r.action))].some(s => s.toLowerCase().includes(term))));
  const pending = (r: Assessment) => r.outcome === "Not run" && running?.has(r.key);
  const notApplicable = matches.filter(r => r.outcome === "Not applicable").length;
  const totals = findings ? [
    { key: "attention", label: "All findings", count: matches.filter(isFinding).length },
    ...["Failed", "Investigate", "Verify evidence", "Unable to assess", "Manual evidence"].map(key =>
      ({ key, label: key, count: matches.filter(r => r.outcome === key).length })).filter(item => item.count),
  ] : [
    { key: "", label: notApplicable ? "All checks · " + notApplicable + " not applicable" : "All checks", count: matches.length },
    { key: "Failed", label: "Failed", count: matches.filter(r => r.outcome === "Failed").length },
    { key: "Investigate", label: "Investigate", count: matches.filter(r => r.outcome === "Investigate").length },
    { key: "incomplete", label: matches.some(pending) ? "Incomplete or pending" : "Incomplete", count: matches.filter(incomplete).length },
    { key: "Passed", label: "Passed", count: matches.filter(r => r.outcome === "Passed").length },
  ];
  const results = (filter === "attention" ? consolidateFindings(matches.filter(isFinding)) :
    matches.filter(r => filter === "incomplete" ? incomplete(r)
      : filter === "exceptions" ? contributingChecks(r).some(c => c.baseline?.custom?.exception) : !filter || r.outcome === filter))
    .sort((a, b) => comparePriority(a, b) || outcomes.indexOf(a.outcome) - outcomes.indexOf(b.outcome));
  const byTenant = groupBy === "Tenant";
  const byWorkload = groupBy === "Workload";
  const keyFor = (row: Assessment, layout: string) => layout === "Tenant" ? row.tenant.id :
    layout === "Workload" ? row.baseline!.workload :
    JSON.stringify([row.linkedChecks ? row.title : row.baseline?.controlId || row.title, row.expected]);
  const grouped = new Map<string, Assessment[]>();
  for (const row of results) {
    const key = keyFor(row, groupBy);
    const group = grouped.get(key);
    if (group) group.push(row);
    else grouped.set(key, [row]);
  }
  const groups = [...grouped].map(([key, all]) => {
    const open = expanded.get(key);
    const outcome = open?.outcome;
    const checks = outcome ? all.filter(r => r.outcome === outcome) : all;
    return { key, all, checks, outcome, visible: open?.limit ?? (byWorkload ? 100 : 0) };
  });
  const folded = byWorkload && groups.every(g => !g.visible);
  const shown = groups.flatMap(g => g.checks);
  const focused = shown.find(r => r.key === focus);
  useEffect(() => { inspectorTitle.current?.focus({ preventScroll: true }); }, [focused?.key]);
  useEffect(() => {
    const row = table.current?.querySelector(".is-focused");
    if (row) {
      trigger.current = row.querySelector(".assessment-name");
      row.scrollIntoView({ block: "nearest" });
    } else table.current?.scrollTo(0, 0);
  }, [groupBy]);
  const origin = focused && assessmentSources(focused);
  const report = focused && reports.find(g => g.name === reportCheck(focused).target);
  const evidence = focused && report?.data[focused.tenant.id];
  const warnings = evidence ? Object.entries({ ...evidence.errors, ...evidence.warnings }) : [];
  const checked = shown.filter(r => selected.has(r.key));
  const targets = checked.length ? checked : shown;
  const targetChecks = targets.flatMap(contributingChecks);
  const exported = [...targets].sort(comparePriority).map(r => ({
    ...r, ...assessmentSources(r), priority: priority(r.action), reviewed: reviewedFinding(r, reviewed),
    ...(r.baseline?.custom?.exception && { exceptionStatus: exceptionState(r) }),
  }));
  const reviewable = checked.flatMap(contributingChecks).filter(r => r.at && (isFinding(r) || r.outcome === "Verify evidence" || r.outcome === "Manual evidence"));
  const reopen = reviewable.every(r => reviewed.has(stamp(r)));

  function changeLayout(layout: string) {
    if (layout === groupBy) return;
    const limit = Math.max(100, focused ? results.indexOf(focused) + 1 : 0);
    setGroupBy(layout);
    setLimit(limit);
    setExpanded(focused ? new Map([[keyFor(focused, layout), { limit }]]) : new Map());
  }

  function reset() {
    setLimit(100);
    setExpanded(new Map());
    setSelected(new Set());
    setFocus("");
    table.current?.scrollTo(0, 0);
  }

  function selectRows(rows: Assessment[], include: boolean) {
    const next = new Set(selected);
    for (const row of rows) {
      if (include) next.add(row.key);
      else next.delete(row.key);
    }
    setSelected(next);
  }

  function expand(key: string, checks: Assessment[], next?: Expansion) {
    const updated = new Map(expanded);
    if (next) updated.set(key, next);
    else if (byWorkload) updated.set(key, { limit: 0 });
    else updated.delete(key);
    if (focus && checks.some(r => r.key === focus)) setFocus("");
    if (next?.outcome) selectRows(checks.filter(r => r.outcome !== next.outcome), false);
    setExpanded(updated);
  }

  function inspect(row: Assessment, button: HTMLButtonElement) {
    trigger.current = button;
    setFocus(focused === row ? "" : row.key);
  }

  function closeDetails() {
    setFocus("");
    requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
  }

  function runChecks(rows: Assessment[], label: string, text: string) {
    const checks = rows.flatMap(contributingChecks);
    if (checks.length > rows.length) {
      text = "Run " + checks.length + " checks";
      label = text + " · " + rows[0].title;
    }
    return <button type="button" className="axis-btn" disabled={busy || !rows.length} title={label} aria-label={label}
      onClick={() => scan(checks)}>{text}</button>;
  }

  function resultRow(row: Assessment, nested = false) {
    const name = row.title;
    const label = name + " for " + row.tenant.name;
    const active = focused === row;
    const more = (active ? "Hide " : "View ") + (row.action ? "guidance" : "details");
    const category = (!nested || byTenant || byWorkload) && categories.find(c => c === reportCheck(row).target);
    const inventory = row.target === "Devices" && (row.deviceCounts || (row.detail && row.at && row.outcome !== "Unable to assess"));
    const observed = pending(row) ? "Collecting evidence…" : row.observed;
    return <tr key={row.key} className={(nested ? "assessment-child" : "assessment-group") + (active ? " is-focused" : "")}>
      <td><input type="checkbox" className="axis-check" aria-label={"Select " + label}
        checked={selected.has(row.key)} onChange={e => selectRows([row], e.target.checked)} /></td>
      <td>
        <button type="button" className="axis-link assessment-name" aria-expanded={active} title={label}
          aria-label={label} onClick={e => inspect(row, e.currentTarget)}>
          {nested && !byTenant && !byWorkload ? row.tenant.name : name}
        </button>
        {nested && byWorkload && scope.size > 1 && <div className="muted">{row.tenant.name}</div>}
        {row.baseline && (!nested || byTenant || byWorkload) && <div className="assessment-meta muted"
          title={row.linkedChecks?.map(check => check.baseline?.controlId).join(" · ") ?? row.baseline.controlId}>
          {!byWorkload && row.baseline.workload + " · "}{row.baseline.purpose}
          {row.linkedChecks ? " · " + row.linkedChecks.length + " checks" : row.target === "Custom check" ? " · Custom" :
            row.target === "Axis Core" && " · " + row.baseline.controlId}
        </div>}
        {row.linkedChecks?.some(check => check.baseline?.custom?.exception)
          ? <div className="muted">Check exceptions documented</div>
          : row.baseline?.custom?.exception && <div className="muted">{exceptionState(row)} exception</div>}
        {reviewedFinding(row, reviewed) && <div className="muted">Reviewed</div>}
      </td>
      <td className="assessment-priority">{row.action ? <Priority action={row.action} /> : "—"}</td>
      <td>{pending(row) ? "Pending" : <Outcome value={row.outcome} />}</td>
      <td className="assessment-observed">
        <span className="assessment-text" title={observed}>{observed}</span>
        {nested && !byWorkload && row.at && <div className="muted">{new Date(row.at).toLocaleString()}</div>}
      </td>
      <td className="assessment-recommendation"><span className="assessment-text" title={row.action?.task}>{row.action?.task ?? "—"}</span></td>
      <td><div className="assessment-controls">
        <button type="button" className="axis-link" aria-expanded={active} aria-label={more + " · " + label}
          onClick={e => inspect(row, e.currentTarget)}>{more}</button>
        {category && records && <button type="button" className="axis-link assessment-records" onClick={() => records(category)}>All records</button>}
        {inventory && open && <button type="button" className="axis-link assessment-records" onClick={() => open(row)}>
          {row.detail === "policies" ? "Policies" : row.detail === "conflicts" ? "Conflicts" : "Devices"}
        </button>}
        {runChecks([row], "Run read-only check · " + label, "Run check")}
      </div></td>
    </tr>;
  }

  function review() {
    const next = new Set(reviewed);
    for (const row of reviewable) {
      if (reopen) next.delete(stamp(row));
      else next.add(stamp(row));
    }
    setReviewed(next);
    setSelected(new Set());
  }

  function exportCsv() {
    const columns = custom ? ["Custom profile ID", "Custom profile name", "Custom version", "Finding severity",
      "Default severity", "Threshold", "Value", "Unit", "Default value", "Exception status", "Owner", "Reason", "Expires UTC"] : [];
    function values(row: Assessment) {
      const c = row.baseline?.custom;
      if (!c) return [];
      const t = c.threshold, e = c.exception;
      return [c.id, c.name, c.version, c.severity ?? "Per finding", c.defaultSeverity ?? "Per finding", t?.label, t?.value, t?.unit, t?.standard,
        exceptionState(row), e?.owner, e?.reason, e?.expires];
    }
    void save(tenantCsv([["Tenant", "Tenant ID", "Check", "Result", ...Object.keys(actionFields()), "Observed", "Expected", "Guidance", "Source", "Collected UTC", "Reviewed",
      "Criteria", "Evidence source", "Profile ID", "Profile version", "Control ID", "Control revision",
        "Evaluator version", "Run ID", "Workload", "Purpose", "Source mappings", "Scope", "Required access", "References", "Reference URLs", "Contributing checks", ...columns],
      ...exported.map(r => [r.tenant.name, r.tenant.id, r.title, r.outcome, ...Object.values(actionFields(r.action)), r.observed, r.expected, r.guidance,
        r.source, r.at, r.reviewed ? "Yes" : "No", r.criteria, r.evidenceSource,
        ...(r.baseline ? [r.baseline.id, r.baseline.version, r.baseline.controlId, r.baseline.revision, r.baseline.evaluatorVersion,
          r.runId, r.baseline.workload, r.baseline.purpose, r.baseline.mappings.join(" | "), r.baseline.scope, r.baseline.access,
          r.baseline.references.map(ref => ref.title + " · " + ref.revision).join(" | "),
          r.baseline.references.map(ref => ref.url).join(" | "),
          r.linkedChecks?.map(c => [c.baseline?.controlId, c.title, c.outcome, c.action?.severity, ...profileDetails(c)].join(" · ")).join(" | "),
          ...values(r)] : [])])]), "Axis-assessment.csv");
  }

  function exportSettings() {
    void save(tenantCsv([["Tenant", "Tenant ID", "Profile version", "Control ID", "Revision", "Run ID", "Workload",
      "Setting", "Definition", "Result", "Observed", "Expected", "Scope", "Reference URLs", ...(custom ? ["Custom profile ID", "Custom profile", "Custom version"] : [])],
      ...exported.flatMap(r => (r.comparisons ?? []).map(s => [r.tenant.name, r.tenant.id, r.baseline?.version,
        r.baseline?.controlId, r.baseline?.revision, r.runId, r.baseline?.workload, s.name, s.id, s.status,
        s.observed, s.expected, r.baseline?.scope, r.baseline?.references.map(ref => ref.url).join(" | "),
        ...(custom ? [custom.id, custom.name, custom.version] : [])]))]),
      "Axis-baseline-settings.csv");
  }

  const inspector = focused ? <section key={focused.key} className="assessment-detail" aria-label="Check evidence">
    <header className="tenant-tools">
      {pending(focused) ? <span>Pending</span> : <Outcome value={focused.outcome} />}
      <Priority action={focused.action} />
      {reviewedFinding(focused, reviewed) && <span className="muted">Reviewed</span>}
      <CloseButton onClick={closeDetails} />
    </header>
    <div className="assessment-evidence">
      <h2 ref={inspectorTitle} tabIndex={-1}>{focused.title}</h2>
      <div className="muted">{focused.tenant.name}{focused.baseline && " · " + focused.baseline.workload} · Read only</div>
      <dl>
        <dt>Observed{open && focused.deviceCounts?.some(part => part.count > 0) && " · View devices by status"}</dt>
        <dd>{focused.deviceCounts && open ? <div className="assessment-device-counts">
          {focused.deviceCounts.map(part => part.count > 0 ? <button key={part.filter} type="button" className="axis-btn"
            aria-label={"View devices · " + part.label} onClick={() => open({ ...focused, detail: part.filter })}>
            {part.label} <span aria-hidden="true">→</span>
          </button> : <span key={part.filter} className="muted">{part.label}</span>)}
        </div> : focused.observed}</dd>
        <dt>Expected</dt><dd>{focused.expected}</dd>
        {focused.action && <><dt>Recommendation</dt><dd><ActionDetails action={focused.action} showPriority={false} /></dd></>}
        {focused.guidance !== focused.action?.remediation && <>
          <dt>{focused.target === "Custom check" ? "If this check fails" : "Guidance"}</dt><dd>{focused.guidance}</dd></>}
        <dt>Criteria</dt><dd>{origin?.criteria}</dd>
        {focused.baseline?.custom && !focused.linkedChecks && <><dt>Profile settings</dt><dd>{profileDetails(focused).map(line => <div key={line}>{line}</div>)}</dd></>}
        {focused.baseline && isControlTarget(focused.target) && <>
          <dt>{focused.target === "Custom check" ? "Custom check" : "Source mappings"}</dt><dd>{focused.baseline.mappings.join(" · ")}</dd>
          <dt>Scope</dt><dd>{focused.baseline.scope}</dd>
          {!!focused.baseline.references.length && <><dt>References</dt><dd><BaselineReferences baseline={focused.baseline} /></dd></>}
          <dt>Required access</dt><dd>{focused.baseline.access}</dd>
        </>}
      </dl>
      <LinkedChecks row={focused} reviewed={reviewed} />
      {!!focused.comparisons?.length && <BaselineEvidence rows={focused.comparisons} />}
      {!!focused.affected?.length && <details><summary>Matching records ({focused.affected.length})</summary>
        <ul className="assessment-accounts">{focused.affected.slice(0, 100).map((r, i) =>
          <li key={i}><strong>{r.name}</strong> {r.status}</li>)}</ul>
        {focused.affected.length > 100 && "First 100 shown. Evidence JSON includes every matching record."}
      </details>}
      {report?.counts.has(focused.tenant.id) && <>
        <ObservedRecords rows={report.findings.filter(r => r.tenant.id === focused.tenant.id)} />
        <ObservedRecords rows={recordsToVerify(report, focused.tenant.id)} verify />
      </>}
      {warnings.map(([source, reason]) => <p className="tenant-issue" key={source}>{source} · {reason}</p>)}
      <details className="assessment-source"><summary>Source and evidence</summary>
        <strong>{origin?.evidenceSource}</strong>
        {focused.baseline && <div className="muted">Evaluator v{focused.baseline.evaluatorVersion}
          {focused.baseline.reviewed && " · Guidance reviewed " + focused.baseline.reviewed}{focused.runId && " · Run " + focused.runId}</div>}
        <div className="muted">{focused.at ? (focused.target === "Axis Core" && focused.baseline?.sources.length === 0 ? "Evaluated " : "Collected ") +
          new Date(focused.at).toLocaleString() : "No collection time"}</div>
        <details><summary>Evidence JSON</summary>
          <pre>{JSON.stringify({ tenantId: focused.tenant.id, evidence: focused.evidence ?? focused.observed,
            linkedChecks: focused.linkedChecks?.map(check => ({ control: check.baseline?.controlId, outcome: check.outcome, evidence: check.evidence })),
            affected: focused.affected, comparisons: focused.comparisons }, null, 2)}</pre>
        </details>
      </details>
      <div className="tenant-tools">
        {runChecks([focused], "Run read-only check · " + focused.title + " for " + focused.tenant.name, "Run check")}
        {connect && (report?.errors[focused.tenant.id] || warnings.length > 0 || focused.baseline && focused.outcome === "Unable to assess") &&
          <button className="axis-btn" disabled={busy} onClick={() => connect(focused.tenant)}>Connections</button>}
        {records && report && <>
          <button className="axis-btn" onClick={() => records(report.name)}>All records</button>
          {!!report.findings.length && <button className="axis-btn" onClick={() => records(report.name, "Findings")}>
            Findings ({report.findings.length})</button>}
          {!!report.verify.length && <button className="axis-btn" onClick={() => records(report.name, "To verify")}>
            To verify ({report.verify.length})</button>}
        </>}
        {report && open && scope.size > 1 && <button className="axis-btn" disabled={busy} onClick={() => open(reportCheck(focused))}>
          Open records for {focused.tenant.name} only
        </button>}
        {open && !report && !isControlTarget(focused.target) && (!focused.deviceCounts || !focused.detail) && <button className="axis-btn" disabled={busy} onClick={() => open(focused)}>
          Open {focused.detail === "conflicts" ? "conflicts" : focused.detail === "policies" ? "compliance policies" : focused.target} →
        </button>}
      </div>
    </div>
  </section> : null;

  return <section className="assessment-workspace" hidden={hidden} data-core={source.criteria === coreKey || undefined} aria-label="Assessment results" onKeyDown={e => {
    if (focused && e.key === "Escape" && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement)) {
      e.preventDefault();
      closeDetails();
    }
  }}>
    <div className="assessment-actions tenant-tools">
      {explore ? <button className="axis-btn" onClick={summary} title="Investigate report coverage, findings and records to verify">Record counts</button> : <label>Criteria
        <select className="axis-input" value={source.criteria} disabled={busy}
          onChange={e => { choose(e.target.value, ""); setSeverity(""); setFilter(defaultFilter); setQuery(""); setWorkload(""); setPublisher(""); setPurpose(""); setGroupBy("Requirement"); reset(); }}>
          {source.criteria && !core && <option value={source.criteria} disabled>Profile unavailable</option>}
          {findings && <option value={allChecksKey}>All built-in checks</option>}
          <option value="">Tenant checks · Axis rules</option>
          <option value={coreKey}>{coreTitle}</option>
          {!!profiles.versions.length && <optgroup label="Saved profiles">
            {profiles.versions.slice().reverse().map(v => <option key={profileKey(v)} value={profileKey(v)}>
              {profileTitle(v)} · {profileSources(v)}
            </option>)}
          </optgroup>}
        </select>
      </label>}
      {library && <button className="axis-btn" disabled={busy} onClick={library}>Assessment library</button>}
      {new Set(rows.map(r => r.baseline?.purpose)).size > 1 && <select className="axis-input" aria-label="Purpose" value={purpose}
        onChange={e => { setPurpose(e.target.value); choose(source.criteria, ""); reset(); }}>
        <option value="">All purposes</option>
        {[...new Set(rows.map(r => r.baseline!.purpose))].sort().map(p => <option key={p}>{p}</option>)}
      </select>}
      <select className="axis-input" aria-label="Baseline workload" disabled={busy} value={workload}
        onChange={e => { setWorkload(e.target.value); choose(source.criteria, ""); reset(); }}>
        <option value="">All workloads</option>
        {[...new Set(rows.map(r => r.baseline!.workload))].sort().map(w => <option key={w}>{w}</option>)}
      </select>
      {core && <select className="axis-input" aria-label="Baseline source" disabled={busy} value={publisher}
        onChange={e => { setPublisher(e.target.value); choose(source.criteria, ""); reset(); }}>
        <option value="">All sources</option>
        {[...new Set(rows.flatMap(r => r.baseline!.mappings.map(framework)))].sort().map(s => <option key={s}>{s}</option>)}
      </select>}
      {!explore && <label>Check
        <select className="axis-input" disabled={busy} value={check}
          onChange={e => { choose(source.criteria, e.target.value); setSeverity(""); setQuery(""); setFilter(defaultFilter); reset(); }}>
          <option value="">All checks</option>
          {[...new Set(rows.filter(inProfile).map(r => r.title))].sort().map(title => <option key={title}>{title}</option>)}
        </select>
      </label>}
      <div className="assessment-run-actions">
        <button className="axis-btn" disabled={busy || !targets.length} onClick={() => generate(targetChecks)}>Generate report</button>
        <button className="axis-btn axis-btn-primary" disabled={busy || !targets.length}
          title={check ? "Run " + check : undefined}
          onClick={() => scan(targetChecks)}>
          {checked.length ? "Run selected" : check ? core ? "Run check" : "Run " + check : targetChecks.length === rows.length ? "Run all" : "Run filtered"} ({targetChecks.length})
        </button>
      </div>
    </div>
    {profiles.error && <p role="alert" className="tenant-issue">{profiles.error}</p>}
    <div className="assessment-filters" role="group" aria-label="Filter by result">
      {totals.map(item => <button key={item.key} aria-pressed={filter === item.key} data-filter={item.key}
        onClick={() => { setFilter(item.key === filter ? defaultFilter : item.key); reset(); }}>
        <span>{item.label}</span><strong>{item.count}</strong>
      </button>)}
      <span className="muted">Read only{!findings && " · " + coreCoverage(matches)}{busy && " · Results update after each batch"}</span>
    </div>
    <div className="assessment-toolbar axis-panel tenant-tools">
      <div className="assessment-layout" role="group" aria-label="Group assessment results">
        <button className="axis-btn" aria-pressed={!byTenant && !byWorkload} onClick={() => changeLayout("Requirement")}>List</button>
        <button className="axis-btn" aria-pressed={byWorkload} onClick={() => changeLayout("Workload")}>By workload</button>
        <button className="axis-btn" aria-pressed={byTenant} onClick={() => changeLayout("Tenant")}>By tenant</button>
      </div>
      {byWorkload && groups.length > 0 && <button className="axis-link" onClick={() => {
        setExpanded(folded ? new Map() : new Map(groups.map(g => [g.key, { limit: 0 }])));
        if (!folded) setFocus("");
      }}>{folded ? "Expand all" : "Collapse all"}</button>}
      {checked.length ? <>
        <strong>{checked.length} selected</strong>
        <button className="axis-link" onClick={() => setSelected(new Set())}>Clear selection</button>
        <button className="axis-btn" disabled={busy || !reviewable.length} onClick={review}>
          {reopen && reviewable.length ? "Reopen" : "Mark reviewed"} ({reviewable.length})
        </button>
      </> : <input type="search" className="axis-input" aria-label="Search assessment" placeholder="Search checks, tenants or evidence"
        value={query} onChange={e => { setQuery(e.target.value); reset(); }} />}
      {!checked.length && <SeverityFilter value={severity} change={value => { setSeverity(value); reset(); }} />}
      {!checked.length && <select className="axis-input" aria-label="Result" value={filter}
        onChange={e => { setFilter(e.target.value); reset(); }}>
        <option value="">{findings ? "Findings and gaps" : "All results"}</option>
        <option value="attention">Failed or investigate</option><option value="incomplete">Incomplete</option>
        {custom && <option value="exceptions">Documented exceptions</option>}
        {outcomes.filter(o => !findings || !["Not run", "Passed", "Not applicable"].includes(o)).map(o => <option key={o}>{o}</option>)}
      </select>}
      <select className="axis-input" aria-label="Export assessment" disabled={busy || !exported.length} value=""
        onChange={e => {
          if (e.target.value === "csv") exportCsv();
          if (e.target.value === "settings") exportSettings();
          if (e.target.value === "json") void save(JSON.stringify(exported, null, 2), "Axis-assessment.json");
        }}>
        <option value="" disabled>Export {checked.length ? "selected" : "results"} ({exported.length})</option>
          <option value="csv">CSV</option>
          {exported.some(r => r.comparisons?.length) && <option value="settings">Setting comparisons CSV</option>}
          <option value="json">{core ? "Evidence JSON · may include identities" : "Evidence JSON"}</option>
      </select>
    </div>
    <WorkspaceSplit widthKey="axis.assessmentInspectorWidth" maxShare={0.52} inspector={inspector} master={
      <div ref={table} className="axis-table-wrap assessment-list">
        <table className="axis-table">
          <colgroup>
            <col /><col /><col className="assessment-priority" /><col className="assessment-status" />
            <col className="assessment-observed" /><col className="assessment-recommendation" /><col className="assessment-actions-col" />
          </colgroup>
          <thead><tr><th><input type="checkbox" className="axis-check" aria-label="Select all filtered checks"
            ref={el => { if (el) el.indeterminate = checked.length > 0 && checked.length < shown.length; }}
            disabled={!shown.length} checked={!!shown.length && checked.length === shown.length}
            onChange={e => setSelected(new Set(e.target.checked ? shown.map(r => r.key) : []))} /></th>
            <th>{byWorkload ? "Workload / requirement" : byTenant ? "Tenant / requirement" : scope.size > 1 ? "Requirement / tenant" : "Requirement"}</th>
            <th className="assessment-priority">Priority</th><th>Result</th>
            <th className="assessment-observed">Observed</th><th className="assessment-recommendation">Recommendation</th>
            <th>Actions</th>
          </tr></thead>
          {groups.slice(0, limit).map(({ key, all, checks, outcome, visible }) => {
            const first = all[0];
            if (!byWorkload && !byTenant && scope.size === 1 && all.length === 1) {
              return <tbody key={key}>{resultRow(first)}</tbody>;
            }
            const title = byWorkload ? key : byTenant ? first.tenant.name : first.title;
            const sizeOf = (rows: Assessment[]) => byTenant || byWorkload ? rows.length : new Set(rows.map(r => r.tenant.id)).size;
            const size = sizeOf(all);
            const picked = checks.filter(r => selected.has(r.key));
            const report = !byTenant && !byWorkload && categories.find(name => name === reportCheck(first).target);
            const groupTargets = picked.length ? picked : checks;
            const waiting = all.filter(pending).length;
            const runLabel = byTenant || byWorkload ? "Run " + groupTargets.length + " checks for " + title :
              "Run " + title + " for " + groupTargets.length + (groupTargets.length === 1 ? " tenant" : " tenants");
            const toggle = <button type="button" className="assessment-toggle" aria-expanded={visible > 0}
              onClick={() => expand(key, all, visible ? undefined : { limit: 100 })}>
              <span aria-hidden="true">{visible ? "▾" : "▸"}</span>
              <strong title={title}>{title}</strong>
            </button>;
            const run = runChecks(groupTargets, runLabel, (picked.length ? "Run selected" : "Run") + " (" + groupTargets.length + ")");
            const findingCount = byWorkload ? consolidateFindings(all.filter(isFinding)).length : 0;
            return <tbody key={key}>
              <tr className={byWorkload ? "assessment-workload" : "assessment-group"}>
                <td><input type="checkbox" className="axis-check" aria-label={"Select all filtered checks for " + title}
                  ref={el => { if (el) el.indeterminate = picked.length > 0 && picked.length < checks.length; }}
                  disabled={!checks.length} checked={!!checks.length && picked.length === checks.length}
                  onChange={e => selectRows(checks, e.target.checked)} /></td>
                {byWorkload ? <td colSpan={6}><div className="assessment-group-bar">
                  {toggle}
                  <span className="muted">{size} {size === 1 ? "check" : "checks"} · {findingCount} {findingCount === 1 ? "finding" : "findings"}
                    {waiting > 0 && " · " + waiting + " pending"}</span>
                  {run}
                </div></td> : <>
                <td>
                  {toggle}
                  <div className="muted">{first.baseline && !byTenant && first.baseline.workload + " · " + first.baseline.purpose + " · "}
                    {outcome && sizeOf(checks) + " of "}{size} {byTenant ? "check" : "tenant"}{size === 1 ? "" : "s"}
                    {checks.some(c => c.baseline?.custom?.exception) && " · Exceptions " + checks.filter(c => c.baseline?.custom?.exception).length}
                  </div>
                </td>
                <td className="assessment-priority"><Priority action={checks[0]?.action} /></td>
                <td colSpan={4}><div className="assessment-group-bar">
                  <div className="assessment-counts">
                    {waiting > 0 && <span className="assessment-result">{waiting} pending</span>}
                    {outcomes.map(value => {
                      const count = all.filter(r => r.outcome === value && !pending(r)).length;
                      const active = outcome === value;
                      if (!count && !active) return null;
                      const action = (active ? "Show all results" : "Show " + count + " " + value) + " for " + title;
                      return <button type="button" key={value} className="assessment-count" aria-pressed={active}
                        title={action} aria-label={count + " " + value + " for " + title}
                        onClick={() => expand(key, all, { limit: 100, outcome: active ? undefined : value })}>
                        <Outcome value={value} count={count} />{active && <span aria-hidden="true">×</span>}
                      </button>;
                    })}
                  </div>
                  <div className="assessment-controls">
                    {report && records && <button type="button" className="axis-link assessment-records" onClick={() => records(report)}>All records</button>}
                    {run}
                  </div>
                </div></td>
                </>}
              </tr>
              {!checks.length && <tr><td colSpan={7} className="muted">No matching results remain.{" "}
                <button className="axis-link" onClick={() => expand(key, all, { limit: 100 })}>Show all in this group</button>
              </td></tr>}
              {checks.slice(0, visible).map(r => resultRow(r, true))}
              {visible > 0 && visible < checks.length && <tr><td colSpan={7}>
                <button className="axis-btn" onClick={() => setExpanded(new Map(expanded).set(key, { outcome, limit: visible + 100 }))}>
                  Show more checks · {checks.length - visible} remaining
                </button>
              </td></tr>}
            </tbody>;
          })}
        </table>
        {groups.length > limit && <button className="axis-btn" onClick={() => setLimit(limit + 100)}>Show more groups · {groups.length - limit} remaining</button>}
        {!results.length && <p className="muted" role="status">
          {findings && filter === "attention" && matches.length
            ? "No failed checks or investigations in this selection. Choose an evidence filter to review " + matches.length + " unresolved results."
            : findings && !rows.some(needsAttention) ? rows.some(r => r.outcome === "Not run")
            ? "No findings yet. Run checks in Assessments or Explore to see results here."
            : "No findings or evidence gaps in these results." : "No checks match these filters."}
        </p>}
      </div>
    } />
    <details className="muted assessment-notes"><summary>How checks and reviews work</summary>{core
      ? "Axis updates include reviewed changes to the baseline. Running checks refreshes tenant evidence. Open a check for its scope, references, review date and setting comparisons. Filter by workload or source, then tick rows to run a selection for this session. Run all for a single snapshot. Passed, failed and investigate outcomes count as assessed. Manual evidence lists what to collect. Marking a check reviewed does not change its outcome."
      : "Axis defines the built-in checks and thresholds. Microsoft services supply tenant evidence. Choose a check or tick rows to run a selection. Run all collects every tenant check in scope. A result count filters its group. Refreshing a check resets its review marks for those tenants."}
      {" "}Reviews last for this session.
    </details>
  </section>;
}
