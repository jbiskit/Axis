import { useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { DiscoveryContext } from "../lib/readOnly";
import type { Tenant } from "../hooks/useTenantRegistry";
import { saveTextFile, tenantInsights, type TenantOverviewData, type TenantSettingsData } from "../lib/tauri";
import { TenantReports } from "./TenantReports";
import { matchesScope, reportPermissions } from "../lib/reportPermissions";
import { AssessmentViews, isAssessmentView, useAssessmentViews } from "./assessment/AssessmentViews";
import { consolidateFindings, isFinding } from "../lib/assessmentFindings";
import { useAssessmentEvidence } from "./assessment/useAssessmentEvidence";
import { ReportLibrary } from "./ReportLibrary";
import { CheckProgress, startCheckRun, type CheckRun } from "./CheckProgress";
import { adminSources, sourcesFor, usageSources, type ReportSubset } from "../lib/reportCatalog";
import { categories, tenantCsv, type Category, type Customer, type ReportSource } from "../lib/tenantReports";
import { coreRequests, evaluateCore, isControlTarget, localEvidence } from "../lib/axisCore";
import { PortfolioEvidence, type InventoryDetail } from "./PortfolioEvidence";
import { PortfolioAlerts } from "./PortfolioAlerts";
import { inventoryMetrics, PortfolioNav, TenantPortfolio, type PortfolioView } from "./TenantPortfolio";
import { assessInventory } from "../lib/tauri";
import type { StoredSignIn } from "../types/glance";
import type { ClientContainerStatus } from "../types/clientContainer";
import { LocalCatalogView } from "./LocalCatalogView";
import { GenerateReport } from "./GenerateReport";
import { AssessmentWorkspace } from "./AssessmentWorkspace";
import { AssessmentLibrary } from "./AssessmentLibrary";
import { profileKey } from "../lib/assessmentProfiles";
import type { Assessment, CheckInventory, InventoryCheck } from "../lib/assessment";
import type { EnvironmentReport } from "../types/inventory";
import { Panel } from "./ui/PageChrome";
import { TenantSettingMatrix } from "./TenantSettingMatrix";
import { PortfolioLibrary } from "./packs/PortfolioLibrary";

type RunSection = "settings" | "report" | "checks" | "health";
type EvidenceRequest = { name: string; needs: ReportSource[]; category?: Category; row?: Assessment };
type Props = {
  view: PortfolioView;
  tenants: Tenant[];
  registry: Tenant[];
  overview: Record<string, TenantOverviewData>;
  clients: Record<string, string>;
  current: string | null;
  failures: Record<string, string>;
  reading: string[];
  onFocus: (id: string) => void;
  onView: (view: PortfolioView, subset?: ReportSubset) => void;
  drillDown: ReportSubset;
  refresh: () => void;
  refreshing: boolean;
  openWorkspace: (tenant: Customer, path: string) => void;
  onConnect: (tenant: Customer, openClientId?: string) => void;
  accounts: StoredSignIn[];
  loadingAccounts: boolean;
  clientContainer?: ClientContainerStatus | null;
  children: (busy: boolean, save: (contents: string, filename: string) => Promise<void>) => ReactNode;
};

export function TenantInsights({ view, tenants, registry, overview, clients, current, failures, reading, onFocus, onView, drillDown, refresh, refreshing, openWorkspace, onConnect, accounts, loadingAccounts, clientContainer, children }: Props) {
  const discovery = useContext(DiscoveryContext);
  const dashboard = useRef<HTMLDivElement>(null);
  useEffect(() => {
    dashboard.current?.scrollTo(0, 0);
  }, [view]);
  const [settings, setSettings] = useState<Record<string, TenantSettingsData>>({});
  const [reports, setReports] = useState<Record<string, EnvironmentReport>>({});
  const [healthReads, setHealthReads] = useState<Record<string, TenantOverviewData["health"]>>({});
  const [reportKeys, setReportKeys] = useState<string[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState("");
  const [checkRun, setCheckRun] = useState<{ run: CheckRun; keys: Set<string> }>();
  const [notice, setNotice] = useState("");
  const [detail, setDetail] = useState<{ id: string; kind: InventoryDetail; check?: InventoryCheck } | null>(null);
  const focused = tenants.find(t => t.id === detail?.id);
  const [assessmentReviews, setAssessmentReviews] = useState(new Set<string>());
  const category = categories.find(name => name === view);
  const navigation = useAssessmentViews(view, "", !!category);
  const { source, view: section } = navigation;
  const evidence = useAssessmentEvidence(tenants, source.criteria, category);
  const { model, version, profiles, reads } = evidence;
  const group = model.groups.find(g => g.name === category);
  const scopeKey = tenants.map(t => t.id).join(",");
  useEffect(() => { setDetail(null); }, [view, scopeKey]);
  useEffect(() => { setNotice(""); }, [scopeKey, source.criteria]);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  function connections(id: string) {
    const available = accounts.filter(a => a.tenantId?.trim().toLowerCase() === id && (!discovery || a.mode === "discovery"))
      .sort((a, b) => Number(a.mode === "admin") - Number(b.mode === "admin"));
    return { available, client: id === current ? null : clients[id] ?? available[0]?.clientId };
  }

  async function readReports(id: string, name: string, available: StoredSignIn[], preferred: string | null,
    requested: EvidenceRequest[], progress?: CheckRun) {
    const sources = [...new Set(requested.flatMap(r => r.needs))];
    const candidates = new Set([preferred]);
    for (const account of available) candidates.add(account.clientId);
    const failures: string[] = [];
    for (const client of candidates) {
      if (!active.current) return;
      try {
        // Source-level failures are part of a successful response. Keep that evidence together.
        const data = await tenantInsights(id, client, "insights", sources, progress?.evidence(requested, failures.length > 0));
        if (!active.current) return;
        if (failures.length) setNotice("Used another connection for " + name + ". Check saved sign-ins in Tenants.");
        return { ...data, client };
      } catch (e) { failures.push(String(e)); }
    }
    return { error: [...new Set(failures)].join(" · ") };
  }

  async function run(section: RunSection, targets: Customer[], requested: Assessment[] = []) {
    if (busy || !targets.length) return;
    const progress = section === "checks" ? startCheckRun(requested.length, "checks") : undefined;
    setCheckRun(progress && { run: progress, keys: new Set(requested.map(row => row.key)) });
    try {
      await collect(section, targets, requested, progress);
    } finally {
      const summary = progress?.finish();
      if (active.current) {
        if (summary) setNotice(previous => [previous, summary].filter(Boolean).join(" · "));
        setCheckRun(undefined);
        setBusy("");
      }
    }
  }

  async function collect(section: RunSection, targets: Customer[], requested: Assessment[], progress?: CheckRun) {
    const runId = requested.some(r => r.baseline) ? crypto.randomUUID() : "";
    setNotice("");
    setBusy("connections");
    if (section === "checks") setReportKeys(requested.map(row => row.key));
    for (const [index, { id, name }] of targets.entries()) {
      if (!active.current) return;
      const selected = requested.filter(row => row.tenant.id === id);
      const task = section === "checks" ? "Collecting evidence" :
        section === "health" ? "Checking connectors" : section === "settings" ? "Comparing settings" : "Generating documents";
      const position = "Tenant " + (index + 1) + " of " + targets.length;
      const title = targets.length === 1 ? task : section === "checks" ? position : task + " · " + position;
      setBusy(title + " · " + name);
      const key = section + id;
      if (section === "settings" || section === "report") setErrors(prev => ({ ...prev, [key]: "" }));
      try {
        const { available, client = null } = connections(id);
        const missing = !client && id !== current ? failures[id] || "No connection. Refresh or reconnect in Tenants." : "";
        if (section === "checks") {
          const checks = selected.flatMap(r => r.check ? [r.check] : []);
          const names = categories.filter(category => selected.some(r => r.target === category));
          if (checks.length) {
            const failed = (error: unknown) => ({ at: new Date().toISOString(), warnings: [String(error)] });
            const data: CheckInventory = missing ? failed(missing) :
              await assessInventory(id, client, checks, progress?.begin("Reading inventory")).catch(failed);
            if (!active.current) return;
            progress?.complete(checks.length, data.devices || data.inventory || data.conflicts ? 0 : checks.length);
            evidence.saveInventory(id, checks, data, runId);
          }
          // Group by the connection that can read each report. Keep a report's evidence together.
          const batches = new Map<string | null, EvidenceRequest[]>();
          const requests: EvidenceRequest[] = names.map(category => ({ name: category, needs: sourcesFor([category]), category }));
          for (const request of [...requests, ...coreRequests(selected)]) {
            const sources = request.needs;
            const permission = reportPermissions.find(p => p.sources.some(s => sources.includes(s)));
            const preferred = available.find(a => {
              if (permission) return a.extraScopes.some(s => matchesScope(s, permission.name) ||
                sources.includes("auditSearches") && /(?:^|\/)AuditLogsQuery-\w+\.Read\.All$/i.test(s));
              if (sources.some(s => adminSources.includes(s))) return a.mode !== "discovery" && !a.graphCommandLine;
              if (sources.some(s => usageSources.includes(s))) return a.mode === "discovery" ||
                a.extraScopes.some(s => matchesScope(s, "Reports.Read.All"));
              return false;
            })?.clientId ?? client;
            const batch = batches.get(preferred) ?? [];
            batch.push(request);
            batches.set(preferred, batch);
          }
          for (const [preferred, requests] of batches) {
            const data = !requests.some(r => r.needs.length) ? localEvidence() :
              missing ? { error: missing } : await readReports(id, name, available, preferred, requests, progress);
            if (!data || !active.current) return;
            const core = requests.flatMap(r => r.row ?? []);
            if (core.length) {
              const rows = evaluateCore({ id, name }, core, data, runId, version);
              progress?.complete(rows.length, rows.filter(r => r.outcome === "Unable to assess").length);
              evidence.saveCore(rows);
            }
            const batch = requests.flatMap(r => r.category ?? []);
            if (!batch.length) continue;
            let mailboxData = data;
            if (!discovery && "mailboxWarning" in data && data.mailboxWarning) {
              // Retry only this report so other checks keep their original connection and evidence.
              for (const account of available) {
                if (account.mode === "discovery" || account.graphCommandLine || account.clientId === data.client) continue;
                progress?.begin("Retrying mailbox evidence", batch.length - 1);
                const retry = await tenantInsights(id, account.clientId, "insights", ["mailboxes"]).catch(() => null);
                if (!active.current) return;
                if (retry?.mailboxes?.length && !retry.mailboxWarning) {
                  mailboxData = { ...retry, client: account.clientId };
                  break;
                }
              }
            }
            progress?.completeReports(batch, data, mailboxData);
            evidence.saveReports({ id, name }, batch, data, runId, mailboxData);
          }
          continue;
        }
        if (missing) throw new Error(missing);
        if (section === "health") {
          const health = await tenantInsights(id, client, "health");
          setHealthReads(prev => ({ ...prev, [id]: health }));
        } else if (section === "settings") {
          const data = await tenantInsights(id, client, "settings");
          setSettings(prev => ({ ...prev, [id]: data }));
        } else {
          const report = await tenantInsights(id, client, "report");
          setReports(prev => ({ ...prev, [id]: report }));
        }
      } catch (e) {
        if (section === "health") {
          const health = { items: [], fetchedAt: new Date().toISOString(), error: String(e) };
          setHealthReads(prev => ({ ...prev, [id]: health }));
        } else if (section === "checks") setNotice(name + " · " + String(e));
        else setErrors(prev => ({ ...prev, [key]: String(e) }));
      }
    }
  }

  async function save(contents: string, suggestedName: string) {
    try {
      const path = await saveTextFile({ contents, suggestedName });
      if (path) setNotice("Saved " + path);
    } catch (e) { setNotice(String(e)); }
  }

  function healthFor(id: string) {
    if (reading.includes(id)) return undefined;
    const full = failures[id] ? undefined : overview[id]?.health;
    const read = healthReads[id];
    return read && (!full || Date.parse(read.fetchedAt) >= Date.parse(full.fetchedAt)) ? read : full;
  }

  useEffect(() => {
    // A full refresh must also invalidate successful connector reads if a sign-in has since failed.
    if (loadingAccounts) {
      setHealthReads({});
      evidence.resetInventory();
    }
  }, [loadingAccounts]);

  useEffect(() => {
    if (view !== "Alerts" || busy || refreshing) return;
    // A signed-in overview can still be waiting for its own connector read.
    const missing = tenants.filter(({ id }) => !healthReads[id] && (!overview[id] || failures[id]));
    if (!missing.length) return;
    const timer = window.setTimeout(() => void run("health", missing), 0);
    return () => window.clearTimeout(timer);
  }, [view, busy, refreshing, tenants, overview, healthReads, current, failures]);

  function inventoryFor(id: string) {
    const data = overview[id];
    if (!data || reading.includes(id) || (failures[id] && (current === id || data.devices.complete))) return undefined;
    return { ...data, health: healthFor(id) };
  }

  function checkInventory(id: string, check: InventoryCheck) {
    if (reading.includes(id)) return undefined;
    const checkRead = reads?.[id]?.[check];
    if (version) return checkRead;
    const inventory = inventoryFor(id);
    return checkRead && (!inventory || Date.parse(checkRead.at) >= Date.parse(inventory.at)) ? checkRead : inventory;
  }

  function exportOverview() {
    const rows = [["Tenant", "Tenant ID", "Read at", "Devices", "Noncompliant", "Other compliance states",
      "Stale", "Encryption off", "Encryption unreported", "Conflicts", "Connectors checked at", "Connector alerts", "Unknown checks", "Read notes"],
      ...tenants.map(t => {
        const data = inventoryFor(t.id);
        const m = inventoryMetrics(data);
        const notes = [failures[t.id], ...(data?.warnings ?? []), data?.conflicts.warning, data?.health?.error].filter(Boolean);
        return [t.name, t.id, data?.at, m.devices, m.noncompliant, m.other, m.stale, m.unencrypted, m.unreported,
          m.conflicts, data?.health?.fetchedAt, m.connectors, m.unknown, notes.join(" | ") || (data ? "" : "Not read")];
      })];
    void save(tenantCsv(rows), "Axis-tenant-overview.csv");
  }

  const pending = tenants.some(t => reading.includes(t.id));
  const broken = tenants.reduce((count, tenant) =>
    count + (healthFor(tenant.id)?.items.filter(item => item.status === "error").length ?? 0), 0);
  const workspace = isAssessmentView(view);
  const activeChecks = workspace || !!group || view === "Generate report";
  const assessment = activeChecks
    ? tenants.flatMap(t => evidence.tenantRows(t, check => checkInventory(t.id, check),
      version ? undefined : reading.includes(t.id) ? "Refreshing inventory…" : failures[t.id])) : [];
  const { core, rows: criteria } = activeChecks ? evidence.checks(assessment) : { core: [], rows: [] };
  const selection = reportKeys.length ? reportKeys : criteria.filter(r => !source.check || r.title === source.check).map(r => r.key);
  const findings = consolidateFindings(criteria.filter(isFinding)).length;
  function generate(rows: Assessment[]) {
    setReportKeys(rows.map(r => r.key));
    onView("Generate report");
  }
  const detailCheck = detail?.check ? assessment.find(r => r.tenant.id === detail.id && r.check === detail.check) : undefined;
  function scan(rows: Assessment[]) {
    if (!rows.length || busy) return;
    const ids = new Set(rows.map(r => r.tenant.id));
    void run("checks", tenants.filter(t => ids.has(t.id)), rows);
  }
  return <div className="tenant-dashboard">
    <PortfolioNav view={view} onView={onView} broken={broken} section={section} findings={findings} />
    {detail && focused && <PortfolioEvidence key={focused.id + detail.kind} tenant={focused} kind={detail.kind}
      data={detail.check ? checkInventory(focused.id, detail.check) : inventoryFor(focused.id)} check={detailCheck}
      health={healthFor(focused.id)}
      refresh={detail.kind === "health" ? () => void run("health", [focused]) : detailCheck ? () => scan([detailCheck]) : refresh}
      refreshing={refreshing || !!busy} error={failures[focused.id]} close={() => setDetail(null)}
      openWorkspace={path => { setDetail(null); openWorkspace(focused, path); }} />}
    <div className="stack portfolio-workspace" ref={dashboard}>
    {children(!!busy, save)}
    {checkRun ? <CheckProgress run={checkRun.run} title={busy} /> :
      busy && <div className="portfolio-progress" role="status">{busy}…</div>}
    {view === "App catalogue" && <LocalCatalogView globalOnly container={clientContainer ?? null} />}
    {view === "Pack library" && <PortfolioLibrary />}
    {view === "Assessment library" && <AssessmentLibrary library={profiles} tenants={registry} initialId={version?.id}
      busy={!!busy} open={saved => {
        navigation.setProfile({ criteria: profileKey(saved), check: "" });
        setReportKeys([]);
        setNotice("");
        onView("Assessment");
      }} />}
    {notice && view !== "Assessment library" && <div role="status">{notice}</div>}
    {view !== "Tenants" && view !== "App catalogue" && view !== "Pack library" && view !== "Assessment library" && !tenants.length && <Panel padded>
      No tenants in scope. Change the filters or <button className="axis-link" onClick={() => onView("Tenants")}>manage tenants</button>.
    </Panel>}
    {!!tenants.length && <>
    {view === "Overview" && <TenantPortfolio tenants={tenants} inventoryFor={inventoryFor}
      failures={failures} reading={reading} current={current} onView={onView} open={(id, kind) => setDetail({ id, kind })}
      onConnect={onConnect} accounts={accounts} busy={loadingAccounts || !!busy} exportOverview={exportOverview} />}
    {view === "Alerts" && <PortfolioAlerts key={scopeKey} tenants={tenants} healthFor={healthFor}
      busy={refreshing || !!busy} refresh={() => void run("health", tenants)}
      open={id => setDetail({ id, kind: "health" })} onConnect={onConnect} />}
    {workspace && <AssessmentViews view={section} change={onView} count={findings} />}
    {section === "Explore" && activeChecks && <ReportLibrary key={scopeKey} active={workspace && navigation.summary}
      assessments={assessment} tenantCount={tenants.length} busy={!!busy || loadingAccounts} groups={model.groups}
      running={checkRun?.keys} open={onView} run={scan} generate={generate} back={() => navigation.setSummary(false)} />}
    {activeChecks && !navigation.summary && <AssessmentWorkspace key={section + scopeKey} busy={!!busy || loadingAccounts || pending}
      view={section} hidden={!workspace} summary={() => navigation.setSummary(true)}
      profiles={profiles} library={() => onView("Assessment library")}
      running={checkRun?.keys}
      reviewed={assessmentReviews} setReviewed={setAssessmentReviews} reports={model.groups}
      source={source} choose={navigation.choose} selectResults={setReportKeys}
      rows={criteria} records={onView} connect={onConnect} generate={generate}
      scan={scan} save={save} open={row => {
        if (isControlTarget(row.target)) return;
        if (row.target === "Devices") setDetail({ id: row.tenant.id, kind: row.detail ?? "", check: row.check });
        else {
          onFocus(row.tenant.id);
          onView(row.target);
        }
      }} />}
    {(view === "Generate report" || view === "Documentation") && <div className="tenant-tools">
      <label>Report type <select className="axis-input" value={view} onChange={e => onView(e.target.value === "Documentation" ? "Documentation" : "Generate report")}>
        <option value="Generate report">Assessment results</option>
        <option value="Documentation">Environment documentation</option>
      </select></label>
      <button className="axis-link" onClick={() => onView(section)}>Back to {section}</button>
    </div>}
    {view === "Generate report" && <GenerateReport key={scopeKey} rows={assessment} core={core} version={version}
      selection={selection} reports={model.groups} reviewed={assessmentReviews} save={save} busy={!!busy || pending} />}
    {view === "Settings comparison" && <>
      <div className="tenant-tools">
        <button className="axis-btn axis-btn-primary" disabled={pending || !!busy} onClick={() => void run("settings", tenants)}>Read settings for {tenants.length} tenants</button>
        <span className="muted">Find which catalog policies set a value and who they target. Use Assessment to check a standard.</span>
      </div>
      <TenantSettingMatrix key={scopeKey} tenants={tenants} settings={settings} errors={errors} save={save}
        openWorkspace={openWorkspace} />
    </>}
    {group && <>
      <div className="tenant-tools">
        <button className="axis-link" onClick={() => onView(section)}>← {section}</button>
        <button className="axis-btn" disabled={!!busy || !group.ready.length}
          onClick={() => { setReportKeys(assessment.filter(r => r.target === group.name).map(r => r.key)); onView("Generate report"); }}>Generate report</button>
      </div>
      <TenantReports key={view + group.name + drillDown + scopeKey} group={group} model={model} drillDown={drillDown}
        tenants={tenants} busy={!!busy || loadingAccounts} openWorkspace={openWorkspace}
        scan={() => scan(assessment.filter(row => row.target === group.name))} save={save} />
    </>}
    {view === "Documentation" && <>
      <Panel padded>
      <h3>Environment documentation</h3>
      <div className="tenant-tools">
        <button className="axis-btn axis-btn-primary" disabled={pending || !!busy} onClick={() => void run("report", tenants)}>Generate {tenants.length} as-built {tenants.length === 1 ? "report" : "reports"}</button>
      </div>
      <p className="muted">Generate a separate document for each client covering inventory, policies, apps, enrollment, Entra and Purview. Generating reports reads live data and can take several minutes. Files stay local.</p>
      {tenants.map(t => {
        const report = reports[t.id];
        return <div key={t.id}>
          <div className="tenant-tools"><strong>{t.name}</strong><span className="muted">{t.id}</span>
            <button className="axis-btn" disabled={pending || !!busy} onClick={() => void run("report", [t])}>Generate</button>
            {report && !errors["report" + t.id] && <>
              <span>{report.objectCount} objects · {new Date(report.generatedAt).toLocaleString()}</span>
              <button className="axis-btn" onClick={() => void save(report.html, report.suggestedName)}>Save HTML</button>
              <button className="axis-btn" onClick={() => void save(report.markdown, report.suggestedMarkdownName)}>Save Markdown</button>
            </>}
          </div>
          {errors["report" + t.id] ? <p role="alert">{errors["report" + t.id]}</p> :
            !!report?.warnings.length && <details><summary>{report.warnings.length} report warnings</summary>{report.warnings.map((w, i) => <p key={i}>{w}</p>)}</details>}
        </div>;
      })}
    </Panel></>}
    </>}
    </div>
  </div>;
}
