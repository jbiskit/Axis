import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { DiscoveryContext } from "../lib/readOnly";
import { analyse, capacityBasis, categories, costSummary, productName, reportSources, tenantCsv, type Category, type Customer, type Finding, type Prices, type ReportData, type ReportRuns } from "../lib/tenantReports";
import { accessPolicySummary, coverageSummary, reportAssessment } from "../lib/assessment";
import { actionFields, comparePriority, priority } from "../lib/reportActions";
import { ActionDetails, Priority, SeverityFilter } from "./ReportAction";
import { ExclusionReasons, useExclusionReasons } from "./ExclusionReasons";
import { Panel } from "./ui/PageChrome";
import { BooleanToggle } from "./workbench/BooleanToggle";
import { archiveUsage, auditSearchRecords } from "../lib/tauri";
import { sourcesFor, usageSources, type ReportSubset } from "../lib/reportCatalog";

export function useReportModel(tenants: Customer[], runs: ReportRuns, category?: Category,
  profile?: import("../lib/assessmentProfiles").ProfileVersion) {
  const [currencies, setCurrencies] = useState<Record<string, string>>({});
  const [prices, setPrices] = useState<Record<string, Prices>>({});
  const [waived, setWaived] = useState<Record<string, string[]>>({});
  const [modelUsage, setModelUsage] = useState(false);
  const [reviewed, setReviewed] = useState<Set<string>>(new Set());
  const reasons = useExclusionReasons();
  const modelling = category === "Licence optimisation";
  const groups = useMemo(() => categories.map(name => {
    const byTenant = new Map<string, Finding[]>();
    const data: Record<string, ReportData> = {};
    const errors: Record<string, string> = {};
    for (const tenant of tenants) {
      const { id } = tenant;
      const run = runs[id]?.[name];
      if (!run) continue;
      if ("error" in run) {
        errors[id] = run.error + (run.previousAt
          ? " · Last complete read " + new Date(run.previousAt).toLocaleString() + ". Previous results excluded." : "");
        continue;
      }
      data[id] = run.data;
      const modelPlans = name !== "Licence optimisation" || modelling || !!prices[id];
      let records = run.records ?? analyse(tenant, run.data, name, prices[id] ?? {}, waived, modelUsage, modelPlans);
      const severity = profile?.overrides[reportSources[name].id]?.severity;
      if (severity) records = records.map(row => row.action && row.action.severity !== "Unrated"
        ? { ...row, action: { ...row.action, severity } } : row).sort(comparePriority);
      if (reportSources[name].costField) {
        const code = currencies[id];
        for (const row of records) row.extra.Currency = code?.length === 3 ? code : "";
      }
      byTenant.set(id, records);
    }
    const ready = tenants.filter(t => byTenant.has(t.id));
    const rows = [...byTenant.values()].flat().sort(comparePriority);
    const findings = rows.filter(r => r.attention);
    const verify = rows.filter(r => r.verify);
    const inventory = rows.filter(r => r.inventoryOnly);
    const counts = new Map(ready.map(t => [t.id, 0]));
    for (const r of findings) {
      counts.set(r.tenant.id, (counts.get(r.tenant.id) ?? 0) + 1);
    }
    return { name, data, errors, ready, byTenant, rows, findings, verify, inventory, counts };
  }), [tenants, runs, modelling, prices, currencies, waived, modelUsage, profile]);
  return { groups, reasons, currencies, setCurrencies, prices, setPrices, waived, setWaived, modelUsage, setModelUsage, reviewed, setReviewed };
}

export type ReportModel = ReturnType<typeof useReportModel>;
export type ReportGroup = ReportModel["groups"][number];

const actionColumns = new Set(Object.keys(actionFields()));
const sourceLabel = (key: string) => actionColumns.has(key) ? "Source " + key : key;

function asCsv(category: Category, rows: Finding[], data: Record<string, ReportData>) {
  const items = rows.map(row => ({
    Report: category, Tenant: row.tenant.name, "Tenant ID": row.tenant.id, "Collected UTC": data[row.tenant.id].at,
    "Report source": reportSources[category].source, Subject: row.subject, Status: row.status,
    Review: row.attention ? "Finding" : row.verify ? "Verify" : row.inventoryOnly ? "Inventory only" : "Record",
    "Evidence gap": row.gap ?? "", ...actionFields(row.action),
    ...Object.fromEntries(Object.entries({ ...row.fields, ...row.extra }).map(([key, value]) => [sourceLabel(key), value])),
    "Source warnings": [...Object.keys(data[row.tenant.id].errors), ...Object.values(data[row.tenant.id].warnings ?? {})].join(", "),
  } as Record<string, string>));
  const cols = [...new Set(items.flatMap(item => Object.keys(item)))];
  return tenantCsv([cols, ...items.map(row => cols.map(col => row[col]))]);
}

function AuditSearchRecords({ row, client, save }: {
  row: Finding; client: string | null; save: (contents: string, filename: string) => Promise<void>;
}) {
  const [result, setResult] = useState<Awaited<ReturnType<typeof auditSearchRecords>>>();
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [term, setTerm] = useState("");
  const [selected, setSelected] = useState(new Set<string>());
  const id = row.extra["Search ID"];
  async function load() {
    setBusy(true);
    setNotice("");
    setResult(undefined);
    setSelected(new Set());
    try { setResult(await auditSearchRecords(row.tenant.id, client, id)); }
    catch (error) { setNotice(String(error)); }
    finally { setBusy(false); }
  }
  const query = term.trim().toLowerCase();
  const shown = (result?.records ?? []).filter(r => !query || Object.values(r).some(v => v?.toLowerCase().includes(query)));
  const checked = shown.filter(r => selected.has(r.id));
  const records = checked.length ? checked : shown;
  function download(json: boolean) {
    if (!result) return;
    const metadata = { tenantId: row.tenant.id, tenant: row.tenant.name, searchId: id, search: row.subject,
      from: row.extra["Start UTC"], until: row.extra["End UTC"], collectedAt: result.at, partial: result.limited };
    const cols = ["createdDateTime", "service", "operation", "userPrincipalName", "userType", "objectId", "auditLogRecordType", "id"] as const;
    const contents = json ? JSON.stringify({ ...metadata, records }, null, 2) :
      tenantCsv([[...Object.keys(metadata), ...cols], ...records.map(r => [...Object.values(metadata), ...cols.map(k => r[k])])]);
    void save(contents, "Axis-audit-" + id + (json ? ".json" : ".csv"));
  }
  return <section aria-label="Audit records">
    <div className="tenant-tools">
      <button type="button" className="axis-btn" disabled={busy} onClick={load}>
        {busy ? "Reading events…" : result ? "Refresh events" : "Read audit events"}
      </button>
      {result && <>
        <input className="axis-input" type="search" placeholder="Filter by operation, user, service or object" aria-label="Filter audit events"
          value={term} onChange={e => { setTerm(e.target.value); setSelected(new Set()); }} />
        <button className="axis-btn" disabled={!records.length} onClick={() => download(false)}>Event CSV ({records.length})</button>
        <button className="axis-btn" disabled={!records.length} onClick={() => download(true)}>Event JSON ({records.length})</button>
      </>}
    </div>
    {notice && <p className="tenant-issue" role="alert">{notice}</p>}
    {result && <>
      <p className={result.limited ? "tenant-issue" : "muted"} role="status">
        {shown.length} of {result.records.length} events · {new Date(result.at).toLocaleString()}
        {result.limited && " · Partial results. The search exceeded a Microsoft limit or the 1,000-event display limit."}
      </p>
      {shown.length > 0 && <div className="axis-table-wrap audit-records"><table className="axis-table">
        <thead><tr><th><input className="axis-check" type="checkbox" aria-label="Select all filtered events"
          checked={checked.length === shown.length} onChange={e => setSelected(new Set(e.target.checked ? shown.map(r => r.id) : []))} /></th>
          <th>Time UTC</th><th>Service</th><th>Operation</th><th>Actor</th><th>Object</th><th>Record ID</th></tr></thead>
        <tbody>{shown.map(r => <tr key={r.id}>
          <td><input className="axis-check" type="checkbox" aria-label={"Select event " + r.id} checked={selected.has(r.id)}
            onChange={e => { const next = new Set(selected); if (e.target.checked) next.add(r.id); else next.delete(r.id); setSelected(next); }} /></td>
          <td>{r.createdDateTime?.replace("T", " ").slice(0, 19)}</td><td>{r.service}</td><td>{r.operation}</td>
          <td>{r.userPrincipalName || r.userType || "Unknown"}</td><td>{r.objectId || "—"}</td><td>{r.id}</td>
        </tr>)}</tbody>
      </table></div>}
    </>}
  </section>;
}

export function TenantReports({ tenants, busy, scan, save, group, model, drillDown, openWorkspace }: {
  tenants: Customer[];
  busy: boolean; scan: () => void; save: (contents: string, suggestedName: string) => Promise<void>;
  group: ReportGroup; model: ReportModel; drillDown: ReportSubset;
  openWorkspace: (tenant: Customer, path: string) => void;
}) {
  const discovery = useContext(DiscoveryContext);
  const { name: category, data, errors, ready } = group;
  const definition = reportSources[category];
  const usage = sourcesFor([category]).some(source => usageSources.includes(source));
  const { currencies, setCurrencies, prices, setPrices, waived, setWaived, modelUsage, setModelUsage, reviewed, setReviewed } = model;
  const [subset, setSubset] = useState<string>(drillDown);
  const [query, setQuery] = useState("");
  const [severity, setSeverity] = useState("");
  const [filter, setFilter] = useState("");
  const [limit, setLimit] = useState(75);
  const [focus, setFocus] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [showPrices, setPricing] = useState<boolean>();
  const pricing = showPrices ?? (category === "Licence optimisation" && group.verify.some(r => r.status === "Price needed") &&
    !tenants.some(t => Object.values(prices[t.id] ?? {}).some(price => price.trim())));
  const [archives, setArchives] = useState<Record<string, Record<string, string>>>({});
  const [checking, setChecking] = useState(false);
  async function loadArchive(row: Finding) {
    setChecking(true);
    try {
      const result = await archiveUsage(row.tenant.id, data[row.tenant.id].client, row.extra.UPN);
      const values = Object.fromEntries(Object.entries(result).map(([key, value]) =>
        [key, value == null ? "Unknown" : typeof value === "object" ? JSON.stringify(value) : String(value)]));
      setArchives(prev => ({ ...prev, [row.key]: values }));
    } catch (e) {
      setArchives(prev => ({ ...prev, [row.key]: { "Archive read failed": String(e) } }));
    } finally { setChecking(false); }
  }
  const reviewKey = (row: Finding) => JSON.stringify([category, data[row.tenant.id].at, row.key, row.status, row.fields, row.excluded]);
  const closed = subset === "Reviewed";
  const rows = subset === "All records" ? group.rows : subset === "Findings" ? group.findings : subset === "To verify" ? group.verify :
    subset === "Inventory only" ? group.inventory : group.findings.filter(r => reviewed.has(reviewKey(r)) === closed);
  const term = query.trim().toLowerCase();
  const shown = rows.filter(row => (!filter || filter === row.status) && (!severity || row.action?.severity === severity) && (!term ||
    [row.tenant.name, row.subject, row.status, row.gap, ...Object.values(row.fields), ...Object.values(row.extra), ...Object.values(actionFields(row.action)),
      ...(row.policy?.targets.flatMap(t => [t.kind, t.id, t.label]) ?? [])]
      .some(text => text?.toLowerCase().includes(term))));
  const focused = shown.find(row => row.key === focus);
  const inspector = useRef<HTMLElement>(null);
  useEffect(() => {
    if (focus) inspector.current?.scrollIntoView({ block: "nearest" });
  }, [focus]);
  const href = focused?.href ?? (focused?.extra["User ID"] ? "/entra/directory/users?object=" + encodeURIComponent(focused.extra["User ID"]) : null);
  const checked = shown.filter(row => selected.has(row.key));
  const exportRows = checked.length ? checked : shown;
  const headers = useMemo(() => [...new Set(group.rows.flatMap(r => Object.keys(r.fields)))], [group.rows]);
  const { costField } = definition;
  const priceLists = costField ? ready.map(t => ({
    ...t, products: (data[t.id].products ?? []).filter(p =>
      category !== "Subscription capacity" || capacityBasis(p, data[t.id].subscriptions) === "Standard"),
  })).filter(t => t.products.length) : [];
  const totals = costField ? tenants.map(t => ({ ...t, summary: costSummary(shown.filter(row => row.tenant.id === t.id), costField) }))
    .filter(t => t.summary) : [];
  const missing = tenants.filter(t => !group.byTenant.get(t.id)?.length && (errors[t.id] || data[t.id]))
    .map(t => reportAssessment(t, group)).filter(check => check.action);
  const coverage = ready.flatMap(t => {
    const records = group.byTenant.get(t.id) ?? [];
    const summary = coverageSummary(category, records, data[t.id]);
    return summary ? [{ ...t, summary, action: records.find(r => r.gap)?.action }] : [];
  });
  const problems = tenants.flatMap(t => {
    const problem = errors[t.id];
    if (problem) return [t.name + " · " + problem];
    const d = data[t.id];
    if (!d) return [];
    const notes = Object.entries({ ...d.errors, ...d.warnings }).map(([source, reason]) => t.name + " · " + source + " · " + reason);
    if (category === "Mailbox capacity" && d.mailboxWarning) {
      notes.push(t.name + " · Named mailbox lookup requires an Exchange-enabled connection. " + d.mailboxWarning);
    }
    if (category === "Mailbox capacity" && d.mailboxes?.some(r => r.Source === "Exchange Online" && !r["Storage Used (Byte)"])) {
      notes.push(t.name + " · Exchange could not return usage for some mailboxes. Their usage is unknown.");
    }
    if (category === "Mailbox capacity" && d.mailboxes?.some(r => r.Source !== "Exchange Online" && !r["User Principal Name"]?.includes("@"))) {
      notes.push(t.name + " · Microsoft omitted some mailbox addresses. If names are hidden, ask a tenant admin to review Microsoft 365 admin center → Settings → Org settings → Services → Reports. The privacy setting affects all reports. Refresh after any change.");
    }
    if (category === "Inactive licences" && group.byTenant.get(t.id)?.some(r => r.gap)) return notes;
    for (const list of [d.activity, d.apps, d.copilot, d.siteSharing, d.driveSharing]) {
      if (list?.length && !list.some(r => r["User Principal Name"]?.includes("@"))) {
        notes.push(t.name + " · Microsoft usage identities appear concealed. Unmatched users have unknown activity.");
        break;
      }
    }
    return notes;
  });

  function reset() {
    setSelected(new Set());
    setFocus("");
    setLimit(75);
  }

  function exportEvidence(json: boolean) {
    const records = exportRows.map(row => ({ ...row, extra: { ...row.extra, ...archives[row.key] } }));
    const name = "Axis-" + category.replace("&", "and");
    if (!json) return save(asCsv(category, records, data), name + ".csv");
    return save(JSON.stringify({
      report: category, source: definition.source, expected: definition.expected, guidance: definition.guidance,
      generatedAt: new Date().toISOString(),
      records: records.map(row => ({
        tenant: row.tenant.name, tenantId: row.tenant.id, collectedAt: data[row.tenant.id].at,
        warnings: [...Object.keys(data[row.tenant.id].errors), ...Object.values(data[row.tenant.id].warnings ?? {})],
        subject: row.subject, status: row.status, finding: row.attention, verify: !!row.verify,
        inventoryOnly: !!row.inventoryOnly, evidenceGap: row.gap,
        priority: priority(row.action), action: row.action,
        fields: row.fields, details: row.extra,
      })),
    }, null, 2), name + ".json");
  }

  function markReviewed() {
    const next = new Set(reviewed);
    for (const row of checked) {
      const key = reviewKey(row);
      if (closed) next.delete(key);
      else next.add(key);
    }
    setReviewed(next);
    reset();
    setFilter("");
  }

  return <Panel className="report-space">
    <section className="report-body">
      <div className="tenant-tools">
        <button className="axis-btn axis-btn-primary" onClick={() => { reset(); setSubset("All records"); setFilter(""); setSeverity(""); setArchives({}); scan(); }} disabled={busy || checking}>
          {ready.length ? "Refresh" : "Run"} {category} ({tenants.length})
        </button>
        {costField &&
          <button className="axis-btn" disabled={!priceLists.length} aria-expanded={pricing} onClick={() => setPricing(!pricing)}>Seat prices</button>}
      </div>
      {category === "Conditional Access posture" && !!group.rows.length &&
        <strong>{accessPolicySummary(group.rows)}</strong>}
      <p className="muted">{discovery && category === "Mailbox capacity"
        ? "Primary mailbox usage and limits. Near limit starts at 85%. Exchange archive sizes are unavailable in Discovery."
        : definition.guidance}</p>
      <div className="report-source muted">{definition.area} · {definition.source}
        {ready.length === 1 && " · Collected " + new Date(data[ready[0].id].at).toLocaleString()}
      </div>
      {category === "Licence optimisation" && <>
        <p className="muted">Compares one or two products using enabled user features. Company-wide services are excluded. Verify prerequisites, quotas, contract rights and security controls before switching.</p>
        <div className="tenant-tools">
          <BooleanToggle checked={modelUsage} ariaLabel="Model unused Teams and desktop apps" onChange={value => {
            setModelUsage(value); setWaived({}); reset(); setFilter("");
          }} />
          <strong>Model unused Teams and desktop apps</strong>
        </div>
        <p className="muted">Use matched 90-day reports to model removing Teams without activity or desktop apps for web and mobile users. Switching modes resets manual feature choices. No licences change.</p>
      </>}
      {pricing && priceLists.length > 0 && <div className="price-list">
        <strong>Monthly price per seat · up to two decimal places</strong>
        <p>Use one currency per tenant. Enter zero for free products and leave unknown rates blank. Axis keeps prices in this workspace and performs no currency conversion.</p>
        {priceLists.map(t => <details key={t.id} open={priceLists.length === 1}>
          <summary>{t.name} · {t.products.length} products</summary>
          <label>Currency code
            <input className="axis-input" aria-label={"Currency code for " + t.name} maxLength={3}
              placeholder="e.g. AUD" pattern="[A-Z]{3}" value={currencies[t.id] ?? ""}
              onChange={e => setCurrencies({ ...currencies, [t.id]: e.target.value.toUpperCase().replace(/[^A-Z]/g, "") })} />
          </label>
          {t.products.map(p => <label key={p.skuId}><span>{productName(p)} · {p.skuPartNumber}</span>
            <input className="axis-input" type="number" min="0" step="0.01" placeholder="Unpriced" value={prices[t.id]?.[p.skuId] ?? ""}
              onChange={e => setPrices({ ...prices, [t.id]: { ...prices[t.id], [p.skuId]: e.target.value } })} />
          </label>)}
        </details>)}
      </div>}
      {problems.length > 0 && <details className="tenant-issue" open={!ready.length || category === "Mailbox capacity" || category === "Inactive licences"}><summary>{problems.length} source {problems.length === 1 ? "warning" : "warnings"}</summary>
        {problems.map((p,i) => <p key={i}>{p}</p>)}</details>}
      {coverage.map(t => <div className="report-coverage" key={t.id}>
        {ready.length > 1 && <strong>{t.name} · </strong>}{t.summary}
        <ActionDetails action={t.action} compact />
      </div>)}
      {missing.map(check => <div className="report-gap" key={check.key}>
        <strong>{check.tenant.name}</strong> · {check.observed}<ActionDetails action={check.action} />
      </div>)}
      {!ready.length ? <div className="report-start">
        <h3>Analyse {tenants.length} {tenants.length === 1 ? "tenant" : "tenants"}</h3>
        <p>{definition.expected} Open a record to inspect the evidence and export the rows you need.</p>
        {usage && <p className="muted">{discovery ? "Discovery includes Reports.Read.All. Usage data also requires a supported reporting role." : "For usage data, enable Mailbox and usage reports when signing in. Reports.Read.All and a supported reporting role are required."}</p>}
      </div> : <>
        <div className="tenant-tools tenant-bulk">
          {["All records", "Findings", "To verify", ...(group.inventory.length || subset === "Inventory only" ? ["Inventory only"] : []), "Open", "Reviewed"].map(name => {
            const count = name === "All records" ? group.rows.length : name === "Findings" ? group.findings.length : name === "To verify" ? group.verify.length :
              name === "Inventory only" ? group.inventory.length : group.findings.filter(r => reviewed.has(reviewKey(r)) === (name === "Reviewed")).length;
            return <button key={name} className="axis-btn" aria-pressed={subset === name}
              onClick={() => { setSubset(name); reset(); setFilter(""); setQuery(""); setSeverity(""); }}>{name} · {ready.length ? count : "—"}</button>;
          })}
          {(closed || subset === "Open") && <button className="axis-btn axis-btn-primary" disabled={!checked.length || busy} onClick={markReviewed}>
            {closed ? "Reopen" : "Mark reviewed"} ({checked.length})
          </button>}
          <span className="muted">{ready.length}/{tenants.length} reporting · Review marks last until refresh or exit.</span>
        </div>
        <div className="tenant-tools">
          <input type="search" className="axis-input" aria-label="Search report" placeholder="Search records, evidence or tenants"
            value={query} onChange={e => { setQuery(e.target.value); reset(); }} />
          <SeverityFilter value={severity} change={s => { setSeverity(s); reset(); }} />
          <select className="axis-input" aria-label="Filter report status" value={filter} onChange={e => { setFilter(e.target.value); reset(); }}>
            <option value="">All statuses</option>
            {[...new Set(rows.map(row => row.status))].map(s => <option key={s}>{s}</option>)}
          </select>
          <button className="axis-btn" disabled={!exportRows.length || busy} onClick={() => void exportEvidence(false)}>
            CSV · {checked.length ? "selected" : "filtered"} ({exportRows.length})
          </button>
          <button className="axis-btn" disabled={!exportRows.length || busy} onClick={() => void exportEvidence(true)}>
            JSON ({exportRows.length})
          </button>
        </div>
        {costField && totals.length > 0 && <div className="report-sums">
          <strong>{category === "Licence optimisation" ? "Modelled saving" : category === "Subscription capacity" ? "Estimated idle cost" : "Potential cost to review"} · filtered rows</strong>
          {totals.map(t => <span key={t.id}>{t.name} · {t.summary}</span>)}
          <span className="muted">Annualised at 12 months. Reports can overlap. Check contract terms before counting savings.</span>
        </div>}
        {focused && <section className="report-detail" ref={inspector} aria-label="Report evidence">
          <div className="tenant-tools"><strong>{focused.subject} · {focused.tenant.name}</strong>
            {href && <button className="axis-btn" onClick={() => openWorkspace(focused.tenant, href)}>
              {category === "Intune changes" ? "Open event" : "Open in workspace"} →
            </button>}
            <button className="axis-btn" onClick={() => setFocus("")}>Close details</button></div>
          {focused.gap && <strong>{focused.gap}</strong>}
          <ActionDetails action={focused.action} />
          {focused.policy && <ExclusionReasons key={focused.key} tenant={focused.tenant.id} policy={focused.policy} reasons={model.reasons} save={save} />}
          <dl>{Object.entries({ ...focused.fields, ...focused.extra, ...archives[focused.key] }).map(([k,v]) => <div key={k}><dt>{sourceLabel(k)}</dt><dd>{v || "—"}</dd></div>)}</dl>
          {!discovery && category === "Mailbox capacity" && focused.fields.Archive === "Enabled" &&
            <button className="axis-btn" disabled={checking || !focused.extra.UPN} onClick={() => void loadArchive(focused)}>
              {checking ? "Reading Exchange…" : "Read archive size and quota"}
            </button>}
          {category === "Purview audit searches" && focused.extra.State === "succeeded" &&
            <AuditSearchRecords key={focused.key + data[focused.tenant.id].at} row={focused} client={data[focused.tenant.id].client} save={save} />}
          {focused.plans && <details><summary>Model feature requirements · {focused.plans.size} enabled plans</summary>
            <p>Turn off only features you have confirmed are unnecessary for this user. This changes the comparison only.</p>
            {[...focused.plans].map(([id, name]) => <label key={id} title={id}>
              <BooleanToggle ariaLabel={name} checked={!focused.excluded?.includes(id)} onChange={enabled => {
                const existing = waived[focused.key] ?? focused.excluded ?? [];
                setWaived({ ...waived, [focused.key]: enabled ? existing.filter(x => x !== id) : [...existing, id] });
              }} /> {name}</label>)}
          </details>}
        </section>}
        <div className="axis-table-wrap report-table"><table className="axis-table">
          <thead><tr><th><input type="checkbox" className="axis-check" aria-label="Select all filtered results" checked={!!shown.length && checked.length === shown.length}
            disabled={!shown.length} onChange={e => setSelected(new Set(e.target.checked ? shown.map(r => r.key) : []))}/></th>
            <th>Subject / tenant</th><th>Priority</th><th>Recommendation</th>
            <th>Status</th>{headers.map(k => <th key={k}>{sourceLabel(k)}</th>)}</tr></thead>
          <tbody>{shown.slice(0, limit).map(row => <tr key={row.key} className={row.key === focus ? "is-focused" : ""}>
            <td><input type="checkbox" className="axis-check" aria-label={"Select " + row.subject} checked={selected.has(row.key)}
              onChange={e => { const next = new Set(selected); if (e.target.checked) next.add(row.key); else next.delete(row.key); setSelected(next); }} /></td>
            <td><button className="axis-link" aria-expanded={row.key === focus} onClick={() => setFocus(row.key === focus ? "" : row.key)}>{row.subject}</button>
              {row.extra.UPN && row.extra.UPN !== row.subject && <div className="muted">{row.extra.UPN}</div>}
              <div className="muted">{row.tenant.name}</div></td>
            <td>{row.action ? <Priority action={row.action} /> : "—"}</td>
            <td>{row.action ? <>{row.action.task}
              <button className="axis-link" aria-expanded={row.key === focus}
                onClick={() => setFocus(row.key === focus ? "" : row.key)}>{row.key === focus ? "Hide guidance" : "View guidance"}</button></> : "—"}
              {row.policy && <div className="muted">{row.policy.targets.length} excluded{model.reasons.get(row.tenant.id, row.policy).length > 0 && " · Local notes"}</div>}</td>
            <td className={row.attention ? "tenant-issue" : row.verify ? "report-verify" : ""}>{row.status}
              {row.percent != null && <div><meter min={0} max={100} value={Math.min(row.percent,100)} /> {row.percent.toFixed(1)}%</div>}</td>
            {headers.map(k => <td key={k}>{row.fields[k] ?? "—"}</td>)}
          </tr>)}</tbody>
        </table></div>
        {!shown.length && <p className="muted">{rows.length ? "No rows match these filters." : "No matching records in the available data."}</p>}
        {limit < shown.length && <button className="axis-btn" onClick={() => setLimit(n => n + 75)}>Show more · {shown.length - limit} remaining</button>}
        <details><summary>Collection times and scope</summary>
          {tenants.map(t => <div key={t.id}>{t.name} · {t.id} · {data[t.id] ? new Date(data[t.id].at).toLocaleString() : errors[t.id] ? "Unavailable" : "Not run"}</div>)}
        </details>
      </>}
    </section>
  </Panel>;
}
