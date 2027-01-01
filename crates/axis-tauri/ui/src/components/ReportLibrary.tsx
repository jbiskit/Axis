import { useEffect, useMemo, useState } from "react";
import { categories, reportSources, type Category } from "../lib/tenantReports";
import { sourcesFor, type ReportSubset } from "../lib/reportCatalog";
import type { Assessment, CheckInventory } from "../lib/assessment";
import { assessInventory, saveTextFile, tenantInsights } from "../lib/tauri";
import { navigate } from "../lib/route";
import { TenantReports, type ReportGroup } from "./TenantReports";
import { GenerateReport } from "./GenerateReport";
import { comparePriority, priorityGuide } from "../lib/reportActions";
import { ActionDetails, Priority, SeverityFilter } from "./ReportAction";
import { PageHeader } from "./ui/PageChrome";
import { CheckProgress, startCheckRun, type CheckRun } from "./CheckProgress";
import { AssessmentWorkspace } from "./AssessmentWorkspace";
import { AssessmentViews, useAssessmentViews, type AssessmentView } from "./assessment/AssessmentViews";
import { consolidateFindings, isFinding } from "../lib/assessmentFindings";
import { useAssessmentEvidence } from "./assessment/useAssessmentEvidence";
import { PortfolioEvidence } from "./PortfolioEvidence";
import { coreKey, coreRequests, evaluateCore, localEvidence } from "../lib/axisCore";

const areas = [...new Set(categories.map(name => reportSources[name].area))].sort();
const purposes = ["All", "Cost", "Security", "Operations", "Audit"];

type LibraryProps = {
  groups: ReportGroup[];
  assessments: Assessment[];
  tenantCount: number;
  initialArea?: string;
  active: boolean;
  back: () => void;
  busy: boolean;
  running?: ReadonlySet<string>;
  open: (name: Category, subset?: ReportSubset) => void;
  run: (rows: Assessment[]) => void;
  generate: (rows: Assessment[]) => void;
};

export function ReportLibrary({ groups, assessments, tenantCount, initialArea = "", active, back, busy, running, open, run, generate }: LibraryProps) {
  const [area, setArea] = useState(initialArea);
  const [purpose, setPurpose] = useState("All");
  const [severity, setSeverity] = useState("");
  const [query, setQuery] = useState("");
  const [selection, setSelection] = useState(new Set<Category>());
  if (!active) return null;
  const byName = new Map<string, Assessment[]>();
  for (const row of assessments) {
    const list = byName.get(row.title) ?? [];
    list.push(row);
    byName.set(row.title, list);
  }
  for (const checks of byName.values()) checks.sort(comparePriority);
  const top = (name: Category) => byName.get(name)?.[0]?.action;
  const term = query.toLowerCase().trim();
  const matches = groups.filter(({ name }) => {
    const info = reportSources[name];
    const action = top(name);
    return (!area || info.area === area) && (!severity || action?.severity === severity) && (!term ||
      [name, info.area, info.source, info.expected, info.guidance, ...Object.values(action ?? {})].some(s => s.toLowerCase().includes(term)));
  });
  const shown = matches.filter(g => purpose === "All" || reportSources[g.name].purpose === purpose)
    .sort((a, b) => comparePriority({ action: top(a.name) }, { action: top(b.name) }));
  const checked = shown.filter(g => selection.has(g.name));
  const targets = new Set((checked.length ? checked : shown).map(g => g.name));
  const selected = [...targets].flatMap(name => byName.get(name) ?? []);
  const canGenerate = selected.some(r => r.outcome !== "Not run");
  const selectionLabel = checked.length ? "selected" : targets.size === groups.length ? "all" : "filtered";

  return <section className="report-library" aria-label="Report catalogue">
    <div className="tenant-tools">
      <button type="button" className="axis-btn" onClick={back}>← All checks</button>
      <div className="report-purposes" role="group" aria-label="Filter by purpose">
        {purposes.map(key => <button key={key} type="button" className={"platform-chip" + (purpose === key ? " is-active" : "")} aria-pressed={purpose === key}
          onClick={() => { setPurpose(key); setSelection(new Set()); }}>
          {key} <span>{key === "All" ? matches.length : matches.filter(g => reportSources[g.name].purpose === key).length}</span>
        </button>)}
      </div>
      <select className="axis-input" aria-label="Filter by workload" value={area}
        onChange={e => { setArea(e.target.value); setSelection(new Set()); }}>
        <option value="">All workloads</option>
        {areas.map(a => <option key={a}>{a}</option>)}
      </select>
      <SeverityFilter value={severity} change={s => { setSeverity(s); setSelection(new Set()); }} />
      <input type="search" className="axis-input" value={query} aria-label="Find reports" placeholder="Search reports and evidence…"
        onChange={e => { setQuery(e.target.value); setSelection(new Set()); }} />
    </div>
    <div className="tenant-tools report-library-actions">
      <span className="muted" role="status">{tenantCount} {tenantCount === 1 ? "tenant" : "tenants"} · Read only · {targets.size} {targets.size === 1 ? "report" : "reports"} in scope</span>
      <details className="priority-key"><summary>How priority works</summary>{priorityGuide}</details>
      <button type="button" className="axis-btn" disabled={!canGenerate || busy} onClick={() => generate(selected)}>Generate report</button>
      <button type="button" className="axis-btn axis-btn-primary" disabled={!selected.length || busy} onClick={() => run(selected)}>
        Run {selectionLabel} ({targets.size})
      </button>
    </div>
    <div className="axis-table-wrap report-library-table">
      <table className="axis-table">
        <thead><tr>
          <th><input className="axis-check" type="checkbox" aria-label="Select all visible reports"
            checked={!!shown.length && shown.length === checked.length} disabled={!shown.length}
            onChange={e => setSelection(new Set(e.target.checked ? shown.map(g => g.name) : []))} /></th>
          <th>Report</th><th>Priority</th><th>Recommendation</th><th>Reporting</th><th>Findings</th><th>To verify</th><th>Result</th>
          <th aria-label="Run report" />
        </tr></thead>
        <tbody>{shown.map(group => {
          const { name, ready, findings, verify } = group;
          const { area, purpose, expected } = reportSources[name];
          const checks = byName.get(name) ?? [];
          const collecting = checks.some(r => running?.has(r.key));
          const unavailable = checks.filter(r => r.outcome === "Unable to assess");
          const ran = checks.some(r => r.outcome !== "Not run");
          const prices = unavailable.filter(r => r.needsPrices).length;
          const partial = ran && (ready.length < tenantCount || checks.some(r => r.partial) ||
            unavailable.length > 0 && unavailable.length < checks.length);
          const action = top(name);
          const status = collecting ? (ran ? "Refreshing" : "Collecting") : !ran ? "Not run" : !ready.length ? "Unavailable" : partial ? "Partial" :
            prices ? "Needs prices" : unavailable.length ? "Incomplete" : action ? (action.severity === "Unrated" ? "Verify" : "Findings") :
              checks.every(r => r.outcome === "Not applicable") ? (group.inventory.length ? "Inventory only" : "No records") : "Complete";
          const counts = checks.some(r => r.outcome !== "Unable to assess" && r.outcome !== "Not run");
          const summary = ran && checks.length === 1 ? checks[0].observed : expected;
          return <tr key={name} className={selection.has(name) ? "is-selected" : undefined}>
            <td><input className="axis-check" type="checkbox" aria-label={"Select " + name} checked={selection.has(name)}
              onChange={e => {
                const next = new Set(selection);
                if (e.target.checked) next.add(name); else next.delete(name);
                setSelection(next);
              }} /></td>
            <td><button type="button" className="axis-link" onClick={() => open(name)}>{name}</button>
              <div className="muted" title={summary}>{area} · {purpose}{ran && " · " + summary}</div></td>
            <td>{action ? <Priority action={action} /> : "—"}</td>
            <td>{action ? <ActionDetails action={action} compact /> : ran ? "—" : <span className="muted">{expected}</span>}</td>
            <td>{ran ? ready.length + " / " + tenantCount : "—"}</td>
            <td>{findings.length ? <button type="button" className="axis-link" aria-label={name + " findings · " + findings.length}
              onClick={() => open(name, "Findings")}>{findings.length}</button> : counts ? 0 : "—"}</td>
            <td>{verify.length ? <button type="button" className="axis-link" aria-label={name + " to verify · " + verify.length}
              onClick={() => open(name, "To verify")}>{verify.length}</button> : counts ? 0 : "—"}</td>
            <td><button type="button" className="axis-link report-result" data-state={status} onClick={() => open(name)}
              title={checks.map(r => r.tenant.name + " · " + r.observed + (r.at ? " · " + new Date(r.at).toLocaleString() : "")).join("\n")}>{status}</button></td>
            <td><button type="button" className="axis-btn" disabled={busy || !checks.length}
              aria-label={(ran ? "Refresh " : "Run ") + name} onClick={() => run(checks)}>{ran ? "Refresh" : "Run"}</button></td>
          </tr>;
        })}</tbody>
      </table>
      {!shown.length && <p className="muted">No reports match the current filters.</p>}
    </div>
  </section>;
}

// A client run uses the active session only. Portfolio may choose saved connections for its explicit scope.
export function ClientReports({ tenantId, tenantName, path, report, viewParam }: {
  tenantId: string; tenantName: string; path: string | null; report: string | null; viewParam: string | null;
}) {
  const tenants = useMemo(() => [{ id: tenantId, name: tenantName || tenantId }], [tenantId, tenantName]);
  const [reviewed, setReviewed] = useState(new Set<string>());
  const [printing, setPrinting] = useState<string[] | null>(null);
  const [busy, setBusy] = useState<{ run: CheckRun; keys: Set<string> }>();
  const [notice, setNotice] = useState("");
  const [subset, setSubset] = useState<ReportSubset>("All records");
  const [detail, setDetail] = useState<Assessment>();
  const category = categories.find(name => name === report);
  const page = report === "axis-core" || viewParam === "assessment" ? "Assessment" :
    viewParam === "findings" ? "Findings" : "Explore";
  const navigation = useAssessmentViews(page, coreKey);
  const { source, view } = navigation;
  useEffect(() => {
    setPrinting(null);
    setNotice("");
    setDetail(undefined);
    if (!report) setSubset("All records");
  }, [path, report, page, source.criteria]);
  const evidence = useAssessmentEvidence(tenants, source.criteria, category);
  const { profiles, model, version, reads } = evidence;
  const group = model.groups.find(g => g.name === category);
  const assessments = path ? evidence.tenantRows(tenants[0], id => reads?.[tenantId]?.[id]) : [];
  const { core, rows } = path ? evidence.checks(assessments) : { core: [], rows: [] };
  async function run(selected: Assessment[]) {
    if (busy || !selected.length) return;
    const names = categories.filter(name => selected.some(r => r.target === name));
    const inventory = selected.flatMap(r => r.check ?? []);
    const requests = [...coreRequests(selected), ...names.map(name => ({ name, needs: sourcesFor([name]) }))];
    const runId = crypto.randomUUID();
    const progress = startCheckRun(selected.length, "checks");
    setBusy({ run: progress, keys: new Set(selected.map(row => row.key)) });
    setNotice("");
    try {
      if (inventory.length) {
        const data: CheckInventory = await assessInventory(tenantId, null, inventory, progress.begin("Reading inventory"))
          .catch(error => ({ at: new Date().toISOString(), warnings: [String(error)] }));
        evidence.saveInventory(tenantId, inventory, data, runId);
        progress.complete(inventory.length, data.devices || data.inventory || data.conflicts ? 0 : inventory.length);
      }
      if (requests.length) {
        const sources = [...new Set(requests.flatMap(r => r.needs))];
        const data = sources.length ? await tenantInsights(tenantId, null, "insights", sources, progress.evidence(requests))
          .then(read => ({ ...read, client: null })).catch(e => ({ error: String(e) })) : localEvidence();
        if (names.length) {
          progress.completeReports(names, data);
          evidence.saveReports(tenants[0], names, data, runId);
        }
        if (requests.length > names.length) {
          const checks = evaluateCore(tenants[0], selected, data, runId, version);
          progress.complete(checks.length, checks.filter(r => r.outcome === "Unable to assess").length);
          evidence.saveCore(checks);
        }
      }
    } finally {
      setNotice(progress.finish());
      setBusy(undefined);
    }
  }
  async function save(contents: string, suggestedName: string) {
    try {
      const file = await saveTextFile({ contents, suggestedName });
      if (file) setNotice("Saved " + file);
    } catch (e) { setNotice(String(e)); }
  }
  // Stay mounted across client drill-downs. The parent keys this state to both session and tenant.
  if (!path) return null;
  const section = path.split("/")[1];
  const initialArea = areas.find(a => a.toLowerCase() === section && section !== "intune");
  const current = detail && assessments.find(row => row.key === detail.key);
  function open(name: Category, next: ReportSubset = "All records") {
    setSubset(next);
    navigate(path + "?report=" + encodeURIComponent(name) + (view === "Explore" ? "" : "&view=" + view.toLowerCase()));
  }
  function change(next: AssessmentView) {
    setPrinting(null);
    setNotice("");
    navigate(path + (next === "Explore" ? "" : "?view=" + next.toLowerCase()));
  }
  const generate = (selected: Assessment[]) => setPrinting(selected.map(row => row.key));
  return <div className="stack client-reports">
    <PageHeader title={printing ? "Generate report" : group?.name || view}
      platformChips={false} description={tenants[0].name}
      actions={printing ? <button type="button" className="axis-btn" onClick={() => setPrinting(null)}>← Back to {group?.name ?? view}</button>
        : group ? <>
          <button type="button" className="axis-btn" disabled={!!busy || !group.ready.length}
            onClick={() => generate(assessments.filter(r => r.target === group.name))}>Generate report</button>
          <button type="button" className="axis-btn" onClick={() => change(view)}>← {view}</button>
        </> : <AssessmentViews view={view} change={change} count={consolidateFindings(rows.filter(isFinding)).length} />} />
    {busy ? <CheckProgress run={busy.run} title="Collecting evidence" /> : notice && <div role="status">{notice}</div>}
    {view === "Explore" && <ReportLibrary key={path} groups={model.groups} assessments={assessments} initialArea={initialArea} tenantCount={1}
      active={!group && !printing && navigation.summary} back={() => navigation.setSummary(false)}
      busy={!!busy} running={busy?.keys} run={run} open={open} generate={generate} />}
    {!navigation.summary && <AssessmentWorkspace key={path + view} rows={rows} reports={model.groups}
      busy={!!busy} running={busy?.keys} view={view} hidden={!!group || !!printing}
      summary={() => navigation.setSummary(true)} initialArea={view === "Explore" ? initialArea : undefined}
      profiles={profiles} source={source} choose={navigation.choose} reviewed={reviewed} setReviewed={setReviewed}
      records={open} open={row => { if (row.check) setDetail(row); }}
      scan={run} save={save} generate={generate} />}
    {detail?.check && current && <PortfolioEvidence tenant={current.tenant} kind={detail.detail ?? ""}
      data={reads?.[tenantId]?.[detail.check]} check={current} refresh={() => void run([current])}
      refreshing={!!busy} openWorkspace={navigate} close={() => setDetail(undefined)} />}
    {printing ? <GenerateReport rows={assessments} core={core} reports={model.groups} selection={printing} version={version}
      reviewed={reviewed} busy={!!busy} save={save} client /> : group &&
      <TenantReports key={group.name + subset} tenants={tenants} group={group} model={model}
        busy={!!busy} drillDown={subset} save={save} openWorkspace={(_, target) => navigate(target)}
        scan={() => void run(assessments.filter(row => row.target === group.name))} />}
  </div>;
}
