import { useRef, useState } from "react";
import { comparePriority, priorityGuide, type ReportAction } from "../lib/reportActions";
import { ActionDetails, Priority } from "./ReportAction";
import { assessmentSources, describeRecord, incomplete, outcomes, recordsToVerify, type Assessment } from "../lib/assessment";
import { consolidateFindings, contributingChecks, isFinding, reportCheck, reviewedFinding } from "../lib/assessmentFindings";
import { LinkedChecks } from "./assessment/LinkedChecks";
import { profileSources, profileTitle, type ProfileVersion } from "../lib/assessmentProfiles";
import type { ReportGroup } from "./TenantReports";
import { BooleanToggle } from "./workbench/BooleanToggle";
import styles from "../styles/assessmentReport.css?inline";
import { coreCoverage, criteriaTitle, isControlTarget, profileDetails } from "../lib/axisCore";
import { BaselineReferences } from "./BaselineReferences";

type Props = {
  rows: Assessment[];
  core?: Assessment[];
  version?: ProfileVersion;
  client?: boolean;
  reports: ReportGroup[];
  selection: string[];
  reviewed: Set<string>;
  busy: boolean;
  save: (contents: string, filename: string) => Promise<void>;
};

function reportActions(row: Assessment, group?: ReportGroup) {
  if (!row.action) return row.outcome === "Not run" ? "Run this check in Axis." : "—";
  const actions = new Map<string, { action: ReportAction; count: number }>();
  for (const { action } of group?.byTenant.get(row.tenant.id) ?? []) {
    if (!action) continue;
    const key = [action.severity, action.confidence, action.task].join("|");
    const item = actions.get(key);
    if (item) item.count++;
    else actions.set(key, { action, count: 1 });
  }
  if (actions.size < 2) return <ActionDetails action={row.action} showPriority={false} />;
  return [...actions].map(([key, item], i) =>
    <ActionDetails key={key} action={item.action} count={item.count} showPriority={i > 0} />);
}

function CoverageSummary({ rows }: { rows: Assessment[] }) {
  const groups = new Map<string, Assessment[]>();
  for (const row of rows) {
    const workload = row.baseline?.workload;
    if (!workload) continue;
    if (!groups.has(workload)) groups.set(workload, []);
    groups.get(workload)!.push(row);
  }
  if (groups.size < 2) return null;
  const count = (group: Assessment[], outcome: Assessment["outcome"]) => group.filter(r => r.outcome === outcome).length;
  return <details className="workload-coverage" open>
    <summary>Workload breakdown · {rows.length} results shown</summary>
    <table><thead><tr><th>Workload</th><th>Failed</th><th>Investigate</th><th>Passed</th><th>Verify</th><th>Blocked</th>
      <th>Manual</th><th>N/A</th><th>Not run</th></tr></thead>
      <tbody>{[...groups].map(([name, checks]) => <tr key={name}>
        <th scope="row">{name}</th>
        {(["Failed", "Investigate", "Passed", "Verify evidence", "Unable to assess", "Manual evidence", "Not applicable", "Not run"] as const)
          .map(result => <td key={result}><b data-outcome={result}>{count(checks, result) || "–"}</b></td>)}
      </tr>)}</tbody>
    </table>
  </details>;
}

function reportRecords(group: ReportGroup, id: string) {
  const matches = group.findings.filter(r => r.tenant.id === id);
  const uncertain = recordsToVerify(group, id);
  if (!matches.length && !uncertain.length) return null;
  return <ul>{[...matches, ...uncertain].map((row, index) => {
    const { key, name, upn, detail } = describeRecord(row);
    return <li key={key}>{index >= matches.length && "To verify · "}{name}
      {upn && upn !== name && " · " + upn}{detail && " · " + detail}
      {row.gap ? " · " + row.gap : <ActionDetails action={row.action} />}</li>;
  })}</ul>;
}

export function GenerateReport({ rows, core = [], version, reports, selection, reviewed, save, busy, client = false }: Props) {
  const preview = useRef<HTMLElement>(null);
  const [source, setSource] = useState(selection.length ? "selection" : "all");
  const [filter, setFilter] = useState("");
  const [records, setRecords] = useState(false);
  const [clientId, setClientId] = useState("");
  const available = [...rows, ...core];
  const standard = version ? available : rows;
  const keys = new Set(selection);
  const selected = available.filter(r => keys.has(r.key));
  const single = source.slice("check:".length);
  const input = source === "selection" ? selected : source === "core" ? core :
    source === "all" ? standard : standard.filter(r => r.title === single);
  const customers = new Map(available.map(r => [r.tenant.id, r.tenant.name]));
  const covered = input.filter(r => !clientId || r.tenant.id === clientId).filter(r => filter === "attention" ? isFinding(r) :
    filter === "incomplete" ? incomplete(r) : !filter || r.outcome === filter);
  const results = consolidateFindings(covered).sort(comparePriority);
  const findingCount = results.filter(isFinding).length;
  const baseline = input[0]?.baseline;
  const runIds = new Set(results.flatMap(row => row.runId ?? []));
  const coreInfo = input.find(r => r.baseline?.id === "axis-core")?.baseline;
  const authored = input.find(r => r.baseline?.id === "axis-custom")?.baseline;
  const hasRules = input.find(r => r.baseline?.id === "axis-rules")?.baseline;
  const subject = version && baseline?.custom ? profileTitle(version) + " · " + profileSources(version) +
    (input.length < available.length ? " · Selected checks" : "") :
    coreInfo && hasRules ? "Selected Axis Core and tenant checks" :
    coreInfo ? criteriaTitle(coreInfo) + (input.length < core.length ? " · Selected checks" : "") :
    source === "all" ? "All tenant checks" :
    source === "selection" ? (input.every(r => r.title === input[0]?.title) ? input[0]?.title : "Selected checks") : single;
  const coverage = filter === "attention" ? "Findings" : filter === "incomplete" ? "Incomplete" : filter || "All outcomes";
  const tenants = new Map<string, Assessment[]>();
  for (const row of results) {
    const list = tenants.get(row.tenant.id);
    if (list) list.push(row);
    else tenants.set(row.tenant.id, [row]);
  }
  const now = new Date();
  const includeRecords = covered.some(r => r.affected?.length || reports.some(g => g.name === r.target && g.counts.has(r.tenant.id)));

  function download() {
    if (!preview.current) return;
    const html = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
      "<title>Axis assessment report</title><style>" + styles + "</style></head><body>" + preview.current.outerHTML + "</body></html>";
    const scopeName = tenants.size === 1 ? results[0].tenant.id.replace(/[^a-z0-9-]/gi, "") : "portfolio";
    void save(html, "Axis-assessment-" + scopeName + "-" + now.toISOString().slice(0, 10) + ".html");
  }

  return <>
    <style>{styles}</style>
    <div className="tenant-tools axis-panel axis-panel-padded">
      {customers.size > 1 && <label>Audience <select className="axis-input" value={clientId}
        onChange={e => { setClientId(e.target.value); setRecords(false); }}>
        <option value="">Portfolio · all in scope</option>
        {[...customers].map(([id, name]) => <option key={id} value={id}>{name} · {id}</option>)}
      </select></label>}
      <label>Results <select className="axis-input" value={source} onChange={e => { setSource(e.target.value); setRecords(false); }}>
        {!!selection.length && <option value="selection">Selected checks ({selected.filter(r => !clientId || r.tenant.id === clientId).length})</option>}
        <option value="all">{version ? profileTitle(version) : "All tenant checks"}</option>
        {!version && !!core.length && <option value="core">{criteriaTitle(core[0].baseline)}</option>}
        <optgroup label="Individual checks">
          {[...new Set(standard.map(r => r.title))].sort().map(name => <option key={name} value={"check:" + name}>{name}</option>)}
        </optgroup>
      </select></label>
      <label>Outcome <select className="axis-input" value={filter} onChange={e => { setFilter(e.target.value); setRecords(false); }}>
        <option value="">All outcomes</option>
        <option value="attention">Findings</option><option value="incomplete">Incomplete</option>
        {outcomes.map(name => <option key={name}>{name}</option>)}
      </select></label>
      {includeRecords && <><BooleanToggle checked={records} onChange={setRecords} ariaLabel="Include matching records and identities" />
        <span>Include matching records and identities</span></>}
      <button className="axis-btn axis-btn-primary" style={{ marginLeft: "auto" }} disabled={busy || !results.length} onClick={download}>Save HTML</button>
    </div>
    <p className={tenants.size > 1 ? "tenant-issue" : "muted"}>
      {tenants.size > 1 ? "Internal portfolio report with multiple customers. Select one audience for a client copy." :
        "Saving includes the results shown below."} Refresh evidence in {client ? "the client assessment" : "Assessment"}.
    </p>
    {!results.length ? <p role="status">No results match this selection in the current tenant scope.</p> :
      <article ref={preview} className="axis-assessment-report">
        <header>
          <div>AXIS · {tenants.size > 1 ? "PORTFOLIO" : "CLIENT REPORT"}</div>
          <h1>Assessment report</h1>
          <p>{subject} · {coverage} · {tenants.size} {tenants.size === 1 ? "tenant" : "tenants"} · {covered.length} {covered.length === 1 ? "check" : "checks"}</p>
          {covered.length !== results.length && <small>{findingCount} distinct {findingCount === 1 ? "finding" : "findings"}. Counts below include every contributing check.</small>}
          <small>Generated {now.toLocaleString()}. Collection times appear with each result.</small>
          <small>{priorityGuide}</small>
          {baseline ? <>
            {baseline.custom && <small>Custom criteria apply. Documented exceptions leave outcomes and totals unchanged.</small>}
            {coreInfo && <small>Axis Core criteria informed by Microsoft and CISA guidance. Shared requirements count once. Manual evidence and unresolved checks remain open.
              This selection cannot certify compliance with an entire framework.</small>}
            {hasRules && <small>Axis rules use operational and tenant evidence. Cost scenarios may overlap. Verify savings against the contract.</small>}
            {authored && <small>Custom checks use the requirements saved in this profile version.</small>}
            <small>{[coreInfo && "Core evaluator v" + coreInfo.evaluatorVersion + " · Guidance reviewed " + coreInfo.reviewed,
              hasRules && "Axis rules v" + hasRules.version, authored && "Custom evaluator v" + authored.evaluatorVersion].filter(Boolean).join(" · ")}
              {runIds.size === 1 ? " · Run " + [...runIds][0] : runIds.size > 1 ? " · Combined results from " + runIds.size + " runs" : ""}</small>
          </> : <small>Unavailable or partial evidence does not establish compliance. Cost scenarios may overlap and must be checked against the contract.</small>}
          <div className="outcomes">{outcomes.map(outcome => {
            const count = covered.filter(r => r.outcome === outcome).length;
            return count > 0 && <b key={outcome} data-outcome={outcome}>{count} {outcome}</b>;
          })}</div>
        </header>
        {[...tenants].map(([id, checks]) => <section key={id}>
          <h2>{checks[0].tenant.name}</h2>
          <small>{id}</small>
          {baseline && <small>{coreCoverage(input.filter(r => r.tenant.id === id))} before outcome filtering</small>}
          {baseline && <CoverageSummary rows={checks.flatMap(contributingChecks)} />}
          <table>
            <thead><tr><th>Requirement</th><th>Priority / result</th><th>Observed</th><th>Action and impact</th></tr></thead>
            <tbody>{checks.map(row => {
              const group = reports.find(g => g.name === reportCheck(row).target);
              const origin = assessmentSources(row);
              return <tr key={row.key}>
                <td><strong>{row.title}</strong><small>{row.expected}</small>
                  <small>Criteria · {origin.criteria}</small>
                  {!row.linkedChecks && profileDetails(row).map(line => <small key={line}>{line}</small>)}
                  {row.baseline && <small>{row.baseline.workload} · {row.baseline.purpose}</small>}
                  {isControlTarget(row.target) && row.baseline && <>
                    <small>{row.baseline.mappings.join(" · ")}</small><small>{row.baseline.scope}</small>
                    {!!row.baseline.references.length && <small><BaselineReferences baseline={row.baseline} /></small>}</>}
                  {origin.evidenceSource !== row.observed && <small>Evidence · {origin.evidenceSource}</small>}</td>
                <td><Priority action={row.action} /><b data-outcome={row.outcome}>{row.outcome}</b>
                  {reviewedFinding(row, reviewed) && <small>Reviewed</small>}
                  {row.at && <small>{row.target === "Axis Core" && row.baseline?.sources.length === 0 && "Evaluated "}{row.baseline ? row.at : new Date(row.at).toLocaleString()}</small>}
                  {row.runId && runIds.size > 1 && <small>Run {row.runId}</small>}</td>
                <td>{row.observed}{!!row.baseline?.sources.length && row.outcome === "Unable to assess" && <small>Source · {row.baseline.sources.join(", ")}</small>}
                  <LinkedChecks row={row} reviewed={reviewed} />
                  {records && group && group.counts.has(id) && reportRecords(group, id)}
                  {!!row.comparisons?.length && <details><summary>Setting comparisons ({row.comparisons.length})</summary>
                    {row.comparisons.map((s, i) => <small key={i}><strong>{s.name}</strong> · {s.status}
                      {s.observed && " · " + s.observed}<br />Expected · {s.expected}</small>)}
                  </details>}
                  {records && row.affected?.map((r, i) => <small key={i}>{r.name} · {r.status}</small>)}</td>
                <td>{reportActions(row, row.linkedChecks ? undefined : group)}</td>
              </tr>;
            })}</tbody>
          </table>
        </section>)}
      </article>}
  </>;
}
