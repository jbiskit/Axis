import { useEffect, useRef, useState } from "react";
import { navigate } from "../lib/route";
import { portfolioPath } from "./TenantPortfolio";
import { planPackCompare } from "../lib/tauri";
import { tenantCsv, type Customer } from "../lib/tenantReports";
import { assignmentStatus, assignmentSummary, packOutcome, readPortfolioPacks, savePortfolioPacks, summarizePlan, type PackCoverage, type PortfolioPack } from "../lib/portfolioPacks";
import { packImportNavigateHref } from "../lib/baselines/packArtifacts";
import type { StoredSignIn } from "../types/glance";
import { PortfolioPackEditor } from "./PortfolioPackEditor";
import { SavedPackContents } from "./PackContents";
import { storedSignInLabel } from "./TenantConnections";
import { TenantDeployment, type DeploymentTarget } from "./TenantDeployment";
import { Panel } from "./ui/PageChrome";
import { CheckProgress, startCheckRun, type CheckRun } from "./CheckProgress";

const outcomes = ["Matched", "Different", "Missing", "Held"] as const;

export function TenantPacks({ visible, tenants, accounts, clients, readOnly, disabled, coverage, onCoverage, save, onConnect, openPolicy }: {
  openPolicy: (tenant: Customer, path: string) => void;
  visible: boolean; tenants: Customer[]; accounts: StoredSignIn[]; clients: Record<string, string>;
  readOnly: boolean; disabled: boolean;
  coverage: PackCoverage | null; onCoverage: (value: PackCoverage | null) => void;
  save: (contents: string, filename: string) => Promise<void>;
  onConnect: (tenant: Customer) => void;
}) {
  const [packs, setPacks] = useState<PortfolioPack[]>([]);
  const [selected, setSelected] = useState(coverage?.id ?? "");
  const [compare, setCompare] = useState(false);
  const [drill, setDrill] = useState<{ id: string; outcome: string } | null>(null);
  const [editing, setEditing] = useState<"new" | "edit" | null>(null);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState("");
  const [progress, setProgress] = useState<{ run: CheckRun; title: string }>();
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [deployment, setDeployment] = useState<DeploymentTarget[] | null>(null);
  const active = useRef(true);
  const stop = useRef(false);

  useEffect(() => {
    active.current = true;
    return () => { active.current = false; stop.current = true; };
  }, []);

  useEffect(() => {
    if (!visible) return;
    try { setPacks(readPortfolioPacks()); setError(""); }
    catch (e) { setPacks([]); setError(String(e)); }
  }, [visible]);

  const pack = packs.find(p => p.id === selected) ?? packs[0];
  const busy = !!progress;
  const connections = (id: string) => accounts.filter(c => c.tenantId?.trim().toLowerCase() === id)
    .sort((a, b) => Number(a.mode === "admin") - Number(b.mode === "admin"));
  function connection(id: string) {
    const options = connections(id);
    const preferred = choices[id] ?? coverage?.compared[id]?.clientId ?? clients[id];
    return options.find(c => c.clientId === preferred) ?? options[0];
  }

  function choose(id: string) {
    setSelected(id);
    setCompare(false);
    setRemoving(false);
    onCoverage(null);
  }
  function persist(next: PortfolioPack[]) {
    savePortfolioPacks(next);
    setPacks(next);
    setEditing(null);
    choose(next[0]?.id ?? "");
  }

  async function evaluate() {
    if (!pack || busy || !tenants.length) return;
    setDrill(null);
    stop.current = false;
    const result: PackCoverage = { id: pack.id, name: pack.name, at: new Date().toISOString(), compared: {}, errors: {} };
    let revision: string | undefined;
    onCoverage(null);
    const run = startCheckRun(tenants.length, "tenants");
    for (const tenant of tenants) {
      if (!active.current || stop.current) break;
      const { id, name } = tenant;
      setProgress({ run, title: "Evaluating " + pack.name + " · " + name });
      run.begin("Comparing policies");
      try {
        const account = connection(id);
        if (!account) throw new Error("No compatible connection. Add a sign-in in Portfolio → Tenants.");
        const plan = await planPackCompare({
          packRoot: pack.root, selectedKeys: pack.keys, target: { tenantId: id, clientId: account.clientId },
        });
        if (!plan.revision || (revision && plan.revision !== revision)) {
          throw new Error("The pack changed during evaluation. Run the evaluation again.");
        }
        revision = plan.revision;
        result.compared[id] = summarizePlan(plan, account.clientId);
      } catch (e) { result.errors[id] = String(e); }
      run.complete(1, result.errors[id] ? 1 : 0);
    }
    run.finish();
    if (active.current) {
      onCoverage(result);
      setProgress(undefined);
    }
  }

  const status = progress && <CheckProgress {...progress}>
    <button className="axis-btn" disabled={stop.current} onClick={() => {
      stop.current = true;
      setProgress({ ...progress, title: "Stopping after this tenant…" });
    }}>Stop</button>
  </CheckProgress>;
  if (!visible) return status || null;
  const results = coverage?.id === pack?.id ? coverage : null;
  return <>
    {editing && <PortfolioPackEditor original={editing === "edit" ? pack : undefined} onClose={() => setEditing(null)}
      onSave={next => {
        if (packs.some(p => p.id !== next.id && p.name.toLowerCase() === next.name.toLowerCase())) {
          throw new Error("Choose a unique name for this policy pack.");
        }
        persist([next, ...packs.filter(p => p.id !== next.id)]);
      }} />}
    {deployment && pack && <TenantDeployment pack={pack} accounts={accounts} tenants={deployment}
      onApplied={() => onCoverage(null)} onClose={() => setDeployment(null)} />}
    <Panel className="portfolio-card">
      <header>
        <div><h2>{pack ? pack.name : "Define your first policy pack"}</h2>
          <p className="muted">{pack ? pack.keys.length + " policies · Saved on this device" : "Start with a pack from the library or a local folder."}</p>
        </div>
        <div className="tenant-tools">
          <button className="axis-btn" disabled={busy} onClick={() => navigate(portfolioPath("Pack library"))}>Open pack library</button>
          <button className={pack ? "axis-btn" : "axis-btn axis-btn-primary"} disabled={busy || !!error} onClick={() => setEditing("new")}>+ Define pack</button>
        </div>
      </header>
      {error && <div role="alert" className="tenant-issue">{error}</div>}
      {pack ? <>
        <div className="tenant-tools">
          <select className="axis-input" aria-label="Policy pack" value={pack.id} disabled={busy} onChange={e => choose(e.target.value)}>
            {packs.map(p => <option key={p.id} value={p.id}>{p.name} · {p.keys.length} policies</option>)}
          </select>
          <button className="axis-btn" disabled={busy} onClick={() => setEditing("edit")}>Edit policies</button>
          <button className="axis-btn" disabled={busy} onClick={() => setRemoving(true)}>Remove</button>
        </div>
        {removing && <div className="tenant-tools">
          Remove {pack.name} from Portfolio? The source files will stay in place.
          <button className="axis-btn axis-btn-danger" onClick={() => {
            try { persist(packs.filter(p => p.id !== pack.id)); }
            catch (e) { setError(String(e)); }
          }}>Remove definition</button>
          <button className="axis-btn" onClick={() => setRemoving(false)}>Cancel</button>
        </div>}
      </> : <p>Choose policies, inspect their settings and save your selection for deployment comparison across tenants.</p>}
    </Panel>
    {status}
    {pack && <div className="tenant-tools portfolio-queue">
      <button className="axis-btn" aria-pressed={!compare} onClick={() => setCompare(false)}>Policies and settings</button>
      <button className="axis-btn" aria-pressed={compare} disabled={!tenants.length} onClick={() => { setDrill(null); setCompare(true); }}>Deployment comparison</button>
    </div>}
    {pack && !compare && <SavedPackContents key={pack.id} pack={pack} save={save} />}
    {compare && pack && !!tenants.length && <Panel className="portfolio-health">
      <header>
        <div><h2>Deployment comparison</h2>
          <span className="muted">{results && "Last run · " + new Date(results.at).toLocaleString() + " · "}Counts compare content. Review assignment targets separately below.</span>
        </div>
        <button className="axis-btn axis-btn-primary" disabled={disabled || busy || removing} onClick={() => void evaluate()}>Evaluate {tenants.length} {tenants.length === 1 ? "tenant" : "tenants"}</button>
      </header>
      <div className="axis-table-wrap"><table className="axis-table">
        <thead><tr><th>Tenant</th><th>Connection</th>{outcomes.map(o => <th key={o}>{o}</th>)}</tr></thead>
        <tbody>{tenants.map(t => {
          const options = connections(t.id);
          const result = results?.compared[t.id];
          return <tr key={t.id}>
            <td><strong>{t.name}</strong>
              {result && !!result.plan.warnings.length && <details className="tenant-issue"><summary>Read warnings</summary>
                {result.plan.warnings.map((w, i) => <p key={i}>{w}</p>)}</details>}</td>
            <td>{options.length ? <select className="axis-input" aria-label={"Connection for " + t.name}
              disabled={busy} value={connection(t.id)?.clientId} onChange={e => {
                setChoices({ ...choices, [t.id]: e.target.value });
                onCoverage(null);
              }}>{options.map(a => <option key={a.clientId} value={a.clientId}>{storedSignInLabel(a)} · {a.accountName || a.clientId}</option>)}</select> :
              <button className="axis-link" disabled={busy} onClick={() => onConnect(t)}>Connect tenant</button>}</td>
            {result ? outcomes.map((outcome, i) => {
              const count = [result.matched, result.different, result.missing, result.held][i];
              return <td key={outcome}>{count ? <button className="axis-link" aria-label={t.name + " · " + outcome + " · " + count}
                onClick={() => setDrill({ id: t.id, outcome })}>{count}</button> : 0}</td>;
            })
              : <td colSpan={4} className={results?.errors[t.id] ? "tenant-issue" : "muted"}>{results?.errors[t.id] || "Not evaluated"}</td>}
          </tr>;
        })}</tbody>
      </table></div>
    </Panel>}
    {compare && results && <EvaluationDetails key={results.at + tenants.map(t => t.id).join()} coverage={results} tenants={tenants}
      readOnly={readOnly} save={save} drill={drill} onReview={setDeployment} openPolicy={openPolicy} />}
  </>;
}

function EvaluationDetails({ coverage, tenants, readOnly, save, drill, onReview, openPolicy }: {
  openPolicy: (tenant: Customer, path: string) => void;
  drill: { id: string; outcome: string } | null;
  coverage: PackCoverage; tenants: Customer[]; readOnly: boolean;
  save: (contents: string, name: string) => Promise<void>;
  onReview: (targets: DeploymentTarget[]) => void;
}) {
  const [filter, setFilter] = useState("");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(new Set<string>());
  const [tenantId, setTenantId] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!drill || !coverage.compared[drill.id] || !tenants.some(t => t.id === drill.id)) return;
    setTenantId(drill.id);
    setFilter(drill.outcome);
    setSelected(new Set());
    setQuery("");
    heading.current?.focus();
  }, [drill]);
  const all = tenants.flatMap(t => (coverage.compared[t.id]?.plan.items ?? []).map(item => {
    const outcome = packOutcome(item);
    const evidence = outcome === "Missing" ? "No matching policy found." :
      outcome === "Different" && item.message?.startsWith("Exists with different settings") ? "Live settings differ from this pack." :
      item.message || item.status;
    return { t, item, key: t.id + "/" + item.key, outcome, evidence, assignments: assignmentSummary(item) };
  }));
  if (!all.length) return null;
  const shown = all.filter(({ t, item, outcome, assignments }) => (!tenantId || t.id === tenantId) &&
    (!filter || filter === outcome || filter === assignmentStatus(item)) &&
    [t.name, item.displayName, item.kind, item.liveId, assignments].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  const checked = shown.filter(row => selected.has(row.key));
  const eligible = checked.filter(row => row.outcome === "Missing" || row.outcome === "Different");
  function review() {
    const targets = tenants.flatMap(t => {
      const items = eligible.filter(row => row.t.id === t.id).map(row => row.item);
      const revision = coverage.compared[t.id]?.plan.revision;
      return items.length && revision ? [{ ...t, items, revision }] : [];
    });
    if (targets.length) onReview(targets);
  }
  function exportResults() {
    const rows = checked.length ? checked : shown;
    const csv = tenantCsv([["Pack", "Read at", "Tenant", "Tenant ID", "Policy", "Type", "Content", "Live ID", "Details", "Assignment targets", "Warnings"],
      ...rows.map(({ t, item, outcome, evidence, assignments }) => [coverage.name, coverage.at, t.name, t.id, item.displayName, item.kind, outcome,
        item.liveId, evidence, assignments, coverage.compared[t.id].plan.warnings.join(" | ")])]);
    void save(csv, "Axis-policy-evaluation.csv");
  }
  return <Panel className="portfolio-health">
    <header>
      <div><h2 ref={heading} tabIndex={-1}>Policy results</h2>
        <span className="muted">Deployments change content only. Unknown targets include incomplete reads, filters, exclusions and inherited assignments. Group IDs are tenant-specific.</span>
      </div>
      <div className="tenant-tools">
        <select className="axis-input" aria-label="Filter policy results by tenant" value={tenantId}
          onChange={e => { setTenantId(e.target.value); setSelected(new Set()); }}>
          <option value="">All in scope</option>
          {tenants.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
        <input type="search" className="axis-input" placeholder="Find a tenant or policy" value={query} aria-label="Filter evaluation results"
          onChange={e => { setQuery(e.target.value); setSelected(new Set()); }} />
        <select className="axis-input" aria-label="Result" value={filter} onChange={e => { setFilter(e.target.value); setSelected(new Set()); }}>
          <option value="">All results</option>
          <optgroup label="Content">{outcomes.map(o => <option key={o}>{o}</option>)}</optgroup>
          <optgroup label="Assignments"><option>Targets differ</option><option>Review targets</option><option>Targets match</option></optgroup>
        </select>
        <button className="axis-btn" disabled={!shown.length} onClick={exportResults}>Export {checked.length || shown.length} CSV rows</button>
        {!readOnly ? <button className="axis-btn axis-btn-primary" disabled={!eligible.length} onClick={review}>
          Review deployment ({eligible.length})</button> : <span className="muted">Read-only session</span>}
      </div>
    </header>
    <div className="axis-table-wrap tenant-evaluation"><table className="axis-table">
      <thead><tr><th><input type="checkbox" className="axis-check" aria-label="Select all shown results"
        checked={!!shown.length && checked.length === shown.length} disabled={!shown.length}
        ref={el => { if (el) el.indeterminate = !!checked.length && checked.length < shown.length; }}
        onChange={e => setSelected(new Set(e.target.checked ? shown.map(row => row.key) : []))} /></th>
        <th>Tenant</th><th>Policy</th><th>Content</th><th>Evidence</th><th>Assignment targets</th></tr></thead>
      <tbody>{shown.map(({ key, t, item, outcome, evidence, assignments }) => <tr key={key}>
        <td><input type="checkbox" className="axis-check" aria-label={t.name + " · " + item.displayName} checked={selected.has(key)}
          onChange={e => {
            const next = new Set(selected);
            if (e.target.checked) next.add(key);
            else next.delete(key);
            setSelected(next);
          }} /></td>
        <td>{t.name}</td><td>{item.displayName}<small>{item.kind}</small></td>
        <td><span className="axis-pill" data-outcome={outcome}>{outcome}</span></td>
        <td>{evidence}{item.liveId && <small>Live ID · {item.liveId}</small>}</td>
        <td>{assignments || "—"}{assignments && item.liveId && <div><button className="axis-link"
          onClick={() => openPolicy(t, packImportNavigateHref(item.kind, item.liveId!))}>Open policy ↗</button></div>}</td>
      </tr>)}
        {!shown.length && <tr><td colSpan={6}>No matching policies.</td></tr>}
      </tbody>
    </table></div>
  </Panel>;
}
