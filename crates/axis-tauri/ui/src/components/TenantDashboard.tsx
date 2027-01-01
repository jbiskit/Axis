import type { ReportSubset } from "../lib/reportCatalog";
import { useEffect, useMemo, useRef, useState } from "react";
import { useDialogDismiss } from "./ui/useDialogDismiss";
import { Dropdown } from "./ui/Dropdown";
import type { useSession } from "../hooks/useSession";
import type { Tenant, useTenantRegistry } from "../hooks/useTenantRegistry";
import { navigate } from "../lib/route";
import { requestLeave } from "../lib/inspectorDrafts";
import { listStoredSignIns, tenantInsights, type TenantOverviewData } from "../lib/tauri";
import { TenantInsights } from "./TenantInsights";
import { TenantLaunch, portfolioPath, portfolioView, type PortfolioView } from "./TenantPortfolio";
import type { ClientContainerStatus } from "../types/clientContainer";
import type { StoredSignIn } from "../types/glance";
import { TenantConnections, type ConnectionRequest } from "./TenantConnections";
import { PageHeader, Panel } from "./ui/PageChrome";
import { ContextMenu, type ContextMenuState } from "./ui/ContextMenu";
import type { PackCoverage } from "../lib/portfolioPacks";
import { TenantPacks } from "./TenantPacks";
import "../styles/tenants.css";

const tenantOrder = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

function ScopePicker({ tenants, scope, tags, domains, onApply }: {
  tenants: Tenant[]; scope: Tenant[]; tags: string[]; domains: Map<string, string>;
  onApply: (ids: string[] | null) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [draft, setDraft] = useState<Set<string> | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("");
  const open = draft !== null;
  const dirty = draft !== null && (draft.size !== scope.length || scope.some(t => !draft.has(t.id)));
  const label = scope.length === tenants.length ? "All tenants · " + tenants.length
    : scope.length === 1 ? scope[0].name : scope.length + " of " + tenants.length + " tenants";

  useEffect(() => {
    if (!open || dirty) return;
    const dismiss = (event: Event) => {
      if (!box.current?.contains(event.target as Node)) setDraft(null);
    };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
    };
  }, [open, dirty]);

  function close() {
    setDraft(null);
    button.current?.focus();
  }
  const { requestDismiss, confirmation } = useDialogDismiss(box, close, dirty);

  function apply(ids: string[]) {
    if (!ids.length) return;
    onApply(ids.length === tenants.length ? null : ids);
    close();
  }
  function check(rows: Tenant[], include: boolean) {
    const next = new Set(draft);
    for (const t of rows) {
      if (include) next.add(t.id);
      else next.delete(t.id);
    }
    setDraft(next);
  }

  const term = query.trim().toLowerCase();
  const matches = draft ? tenants.filter(t =>
    (!filter || (filter === "selected" ? draft.has(t.id) : t.tags.includes(filter.slice(4)))) &&
    [t.name, t.id, domains.get(t.id), ...t.tags].some(s => s?.toLowerCase().includes(term))
  ).sort((a, b) => tenantOrder.compare(a.name, b.name)) : [];
  const count = matches.filter(t => draft?.has(t.id)).length;
  const selected = draft ? tenants.filter(t => draft.has(t.id)).map(t => t.id) : [];
  return <div className="portfolio-scope" ref={box} data-dismiss-layer={open ? "" : undefined}>
    <button className="axis-btn portfolio-scope-button" ref={button} aria-haspopup="dialog" aria-expanded={open}
      aria-controls={open ? "portfolio-picker" : undefined} title={label} onClick={() => {
        if (open) return requestDismiss();
        setQuery("");
        setFilter("");
        setDraft(new Set(scope.map(t => t.id)));
      }}>
      Scope <span>{label}</span> ▾
    </button>
    {draft && <div id="portfolio-picker" role="dialog" aria-label="Choose tenants" className="portfolio-picker"
      onContextMenu={e => e.stopPropagation()}
      onKeyDown={e => {
        if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          apply(selected);
        }
        if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
        if (!(e.target instanceof HTMLInputElement)) return;
        const inputs = Array.from(e.currentTarget.querySelectorAll<HTMLInputElement>('input:not(:disabled)'));
        const next = inputs[inputs.indexOf(e.target) + (e.key === "ArrowDown" ? 1 : -1)];
        if (next) { e.preventDefault(); next.focus(); }
      }}>
      <div className="portfolio-picker-search">
        <input className="axis-input" type="search" autoFocus aria-label="Search tenants by name, domain, ID or tag"
          placeholder="Search name, domain, ID or tag" value={query} onChange={e => setQuery(e.target.value)} />
        <select className="axis-input" value={filter} aria-label="Filter tenants" onChange={e => setFilter(e.target.value)}>
          <option value="">All tenants</option>
          <option value="selected">Selected ({selected.length})</option>
          {!!tags.length && <optgroup label="Tags">{tags.map(t => <option key={t} value={"tag:" + t}>{t}</option>)}</optgroup>}
        </select>
      </div>
      <div className="portfolio-picker-actions">
        <label><input type="checkbox" className="axis-check" checked={!!matches.length && count === matches.length}
          ref={el => { if (el) el.indeterminate = !!count && count < matches.length; }} disabled={!matches.length}
          onChange={e => check(matches, e.target.checked)} />
          {term || filter ? "All matches" : "Select all"} ({matches.length})</label>
        {!!matches.length && selected.length > count && <button className="axis-link"
          onClick={() => setDraft(new Set(matches.map(t => t.id)))}>Only matches</button>}
        <button className="axis-link" disabled={!selected.length} onClick={() => setDraft(new Set())}>Clear all</button>
      </div>
      <ul key={filter + "/" + term} className="portfolio-picker-list" aria-label="Tenants">
        {matches.map(t => {
          const domain = domains.get(t.id);
          const detail = domain && domain !== t.name ? domain : t.tags.join(", ");
          return <li key={t.id}>
            <label title={[t.name, domain, t.id, ...t.tags].filter(Boolean).join("\n")}>
              <input type="checkbox" className="axis-check" checked={draft.has(t.id)}
                onChange={e => check([t], e.target.checked)} />
              <span>{t.name}</span>
              {detail && <small>{detail}</small>}
            </label>
            <button className="axis-link" aria-label={"Show only " + t.name} onClick={() => apply([t.id])}>Only</button>
          </li>;
        })}
        {!matches.length && <li className="portfolio-picker-empty">
          <span>No matching tenants</span>
          <button className="axis-link" onClick={() => { setQuery(""); setFilter(""); }}>Reset filters</button>
        </li>}
      </ul>
      <footer>
        <span role="status">{selected.length} of {tenants.length} selected</span>
        <button className="axis-btn" onClick={requestDismiss}>Cancel</button>
        <button className="axis-btn axis-btn-primary" disabled={!selected.length} onClick={() => apply(selected)}
          title="Apply selection (Ctrl+Enter)" aria-keyshortcuts="Control+Enter Meta+Enter">Apply</button>
      </footer>
    </div>}
    {confirmation}
  </div>;
}

// Keep only navigation and scope when a tenant sign-in changes. Live data stays session-scoped.
export function usePortfolioScope() {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("");
  const [selection, setSelection] = useState<string[]>([]);
  // Registry filters and bulk checkboxes stay local until an explicit review or evaluation.
  const [scopeIds, setScopeIds] = useState<string[] | null>(null);
  return { search, setSearch, filter, setFilter, selection, setSelection, scopeIds, setScopeIds };
}

export function TenantDashboard({ registry, session, viewParam, scopeState, clientContainer, connection, onConnectionStarted }: {
  scopeState: ReturnType<typeof usePortfolioScope>;
  registry: ReturnType<typeof useTenantRegistry>;
  session: ReturnType<typeof useSession>;
  viewParam: string | null;
  clientContainer?: ClientContainerStatus | null;
  connection: ConnectionRequest | null;
  onConnectionStarted: () => void;
}) {
  const { tenants, sync, update, storageError } = registry;
  const { glanceTenantId: current, glance, glanceLoading, glanceError } = session;
  const { search, setSearch, filter, setFilter, selection, setSelection, scopeIds, setScopeIds } = scopeState;
  const [tag, setTag] = useState("");
  const [removing, setRemoving] = useState(false);
  const [connections, setConnections] = useState<(ConnectionRequest & { workspacePath?: string }) | null>(null);
  const [directoryMenu, setDirectoryMenu] = useState<ContextMenuState>(null);
  const [connectionRevision, setConnectionRevision] = useState(0);
  const [accounts, setAccounts] = useState<StoredSignIn[] | null>(null);
  const [importing, setImporting] = useState(false);
  const [coverage, setCoverage] = useState<PackCoverage | null>(null);
  const [accountError, setAccountError] = useState("");
  const loading = accounts === null;
  const { signedIn, restoring } = session;
  const registered = tenants.some(row => row.id === current);
  const tags = [...new Set(tenants.flatMap(row => row.tags))].sort();
  const term = search.trim().toLowerCase();
  const domains = useMemo(() => {
    const result = new Map<string, string>();
    for (const client of accounts ?? []) {
      const id = client.tenantId?.trim().toLowerCase();
      if (id && client.tenantDomain) result.set(id, client.tenantDomain);
    }
    return result;
  }, [accounts]);
  const visible = useMemo(() => tenants.filter(row =>
    (!filter || row.tags.includes(filter)) &&
    [row.name, row.id, domains.get(row.id), ...row.tags].some(value => value?.toLowerCase().includes(term))
  ).sort((a, b) => Number(b.id === current) - Number(a.id === current) || a.name.localeCompare(b.name)), [tenants, filter, term, current, domains]);
  const view = portfolioView(viewParam, !!tenants.length);
  const global = view === "App catalogue" || view === "Pack library" || view === "Assessment library";
  const inventoryView = view === "Overview" || view === "Tenants" || view === "Policy packs" || view === "Settings comparison";
  const [inventoryStarted, setInventoryStarted] = useState(inventoryView);
  useEffect(() => { if (inventoryView) setInventoryStarted(true); }, [inventoryView]);
  const [drillDown, setDrillDown] = useState<ReportSubset>("All records");
  const selectedRows = visible.filter(t => selection.includes(t.id));
  const selected = selectedRows.map(t => t.id);
  const scope = useMemo(() => {
    if (view === "Tenants") return visible;
    if (scopeIds === null) return tenants;
    return tenants.filter(t => scopeIds.includes(t.id));
  }, [view, tenants, visible, scopeIds]);
  function changeView(next: PortfolioView, subset: ReportSubset = "All records") {
    navigate(portfolioPath(next));
    setDrillDown(subset);
    setRemoving(false);
  }
  function connect(request: ConnectionRequest & { workspacePath?: string }) {
    requestLeave(() => {
      if (!request.tenant || request.add || request.edit) changeView("Tenants");
      setConnections(request);
    });
  }

  useEffect(() => {
    if (!connection) return;
    setConnections(connection);
    onConnectionStarted();
  }, [connection, onConnectionStarted]);

  useEffect(() => {
    if (!loading) return;
    let cancelled = false;
    void listStoredSignIns().then(saved => {
      if (!cancelled) { setAccounts(saved); setAccountError(""); }
    }).catch(error => {
      if (!cancelled) { setAccounts([]); setAccountError(String(error)); }
    });
    return () => { cancelled = true; };
  }, [loading]);

  const incoming = new Map<string, string>();
  for (const client of accounts ?? []) {
    const id = client.tenantId?.trim().toLowerCase();
    if (!id) continue;
    if (!tenants.some(row => row.id === id)) {
      incoming.set(id, client.tenantName || client.tenantDomain || id);
    }
  }
  const showImport = incoming.size > 0 && (importing || !tenants.length);

  const eligibleAccounts = signedIn && session.mode === "discovery"
    ? accounts?.filter(a => a.mode === "discovery") : accounts;

  function updateConnection(client: StoredSignIn, remove = false) {
    setConnectionRevision(value => value + 1);
    setAccounts(previous => {
      const others = (previous ?? []).filter(a => a.clientId.toLowerCase() !== client.clientId.toLowerCase());
      return remove ? others : [client, ...others];
    });
    setImporting(false);
    setCoverage(null);
    if (remove) return true;
    const synced = sync(false, [client]);
    if (synced) {
      setFilter("");
      setSearch("");
      select([]);
    }
    return synced;
  }

  function select(ids: string[]) {
    setSelection(ids);
    setRemoving(false);
  }

  function applyScope(ids: string[] | null) {
    setScopeIds(ids);
    setFilter("");
    setSearch("");
    select([]);
  }

  function changeSelection(action: "add" | "untag" | "remove") {
    const value = tag.trim().toLowerCase();
    if (action !== "remove" && !value) return;
    const ok = update(rows => rows.flatMap(row => {
      if (!selected.includes(row.id)) return [row];
      if (action === "remove") return [];
      const tags = action === "add" ? [...new Set([...row.tags, value])] : row.tags.filter(t => t !== value);
      return [{ ...row, tags }];
    }));
    if (ok) {
      select(action === "remove" ? [] : selected);
      setTag("");
      if (action === "remove") {
        setCoverage(null);
        const remaining = scopeIds?.filter(id => !selected.includes(id));
        setScopeIds(remaining?.length ? remaining : null);
      }
      if (action === "remove" || (action === "untag" && filter === value)) setFilter("");
    }
  }

  const [overview, setOverview] = useState<Record<string, TenantOverviewData>>({});
  const [clients, setClients] = useState<Record<string, string>>({});
  const inventoryScope = view === "Tenants" ? tenants : scope;
  const inventoryIds = inventoryScope.map(t => t.id).sort().join(",");
  const includeCurrent = inventoryScope.some(t => t.id === current);
  useEffect(() => {
    if (!includeCurrent || !signedIn || !current || !glance || glanceError) return;
    let cancelled = false;
    const snapshot = { ...glance, at: glance.fetchedAt };
    setOverview(prev => ({ ...prev, [current]: snapshot }));
    void tenantInsights(current, null, "health").then(health => {
      if (!cancelled) setOverview(prev => ({ ...prev, [current]: { ...snapshot, health } }));
    }).catch(e => {
      const health = { items: [], fetchedAt: new Date().toISOString(), error: String(e) };
      if (!cancelled) setOverview(prev => ({ ...prev, [current]: { ...snapshot, health } }));
    });
    return () => { cancelled = true; };
  }, [includeCurrent, signedIn, current, glance, glanceError]);
  const [reading, setReading] = useState<string[]>([]);
  const [failures, setFailures] = useState<Record<string, string>>({});
  const ids = tenants.map(t => t.id).sort().join(",");
  const waitingForIdentity = signedIn && !current && glanceLoading;
  useEffect(() => {
    if (!inventoryStarted || restoring || !inventoryIds || waitingForIdentity || !accounts) {
      setReading([]);
      return;
    }
    let cancelled = false;
    const included = new Set(inventoryIds.split(","));
    const pending = [...included].filter(id => id !== current);
    setOverview(prev => Object.fromEntries(Object.entries(prev).filter(([id]) => included.has(id))));
    setClients({});
    setReading(pending);
    setFailures({});
    const queue = [...pending];
    async function read(accounts: StoredSignIn[]) {
      while (queue.length) {
        const id = queue.shift()!;
        if (cancelled) return;
        const clients = accounts.filter(a => a.tenantId?.trim().toLowerCase() === id &&
          (!signedIn || session.mode !== "discovery" || a.mode === "discovery"))
          .sort((a, b) => Number(a.mode === "admin") - Number(b.mode === "admin"));
        let issue = accountError || (signedIn && session.mode === "discovery"
          ? "Add a Discovery connection to read this tenant in Discovery mode."
          : "No saved sign-in. Open Connections in Tenants to add one.");
        for (const client of clients) {
          try {
            const data = await tenantInsights(id, client.clientId, "overview");
            if (cancelled) return;
            setOverview(prev => ({ ...prev, [id]: data }));
            setClients(prev => ({ ...prev, [id]: client.clientId }));
            if (!data.devices.complete) {
              issue = data.warnings.join(" ") || "Device inventory incomplete";
              continue;
            }
            const summary = { at: data.at, devices: data.devices.total, noncompliant: data.compliance.noncompliant, rate: data.compliance.ratePercent };
            update(rows => rows.map(t => t.id === id ? { ...t, summary, issue: undefined } : t));
            issue = "";
            break;
          } catch (e) {
            if (cancelled) return;
            issue = String(e);
          }
        }
        if (issue) {
          setFailures(prev => ({ ...prev, [id]: issue }));
          update(rows => rows.map(t => t.id === id ? { ...t, issue: "Refresh failed" } : t));
        }
        setReading(prev => prev.filter(value => value !== id));
      }
    }
    // Defer until the dashboard has mounted, including React's development remount.
    const timer = window.setTimeout(() => {
      // Each inventory already fans out to multiple Graph calls.
      for (let i = 0; i < Math.min(2, pending.length); i++) void read(accounts);
    }, 0);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [inventoryIds, current, restoring, signedIn, session.mode, accounts, accountError, update, waitingForIdentity, inventoryStarted]);
  const refreshing = loading || restoring || glanceLoading || reading.length > 0;
  function connectionStatus(id: string) {
    if (restoring || waitingForIdentity) return "Checking…";
    if (id === current && signedIn) {
      if (glanceLoading) return "Checking…";
      if (glanceError || !glance) return "Refresh failed";
      return glance.devices.complete ? "Connected" : "Partial inventory";
    }
    if (loading || reading.includes(id)) return "Checking…";
    if (accountError) return "Refresh failed";
    if (!accounts?.some(a => a.tenantId?.trim().toLowerCase() === id)) return "Not connected";
    if (overview[id] && !overview[id].devices.complete && failures[id]) return "Partial inventory";
    if (!eligibleAccounts?.some(a => a.tenantId?.trim().toLowerCase() === id)) return "Access limited";
    if (failures[id]) return "Refresh failed";
    return overview[id] ? "Connected" : "Saved connection";
  }
  const refresh = () => {
    if (refreshing) return;
    if (signedIn && includeCurrent) void session.reloadGlance();
    setAccounts(null);
  };
  const pendingReads = loading ? tenants.map(t => t.id) : current && glanceLoading ? [...reading, current] : reading;
  const [clock, setClock] = useState(Date.now);
  const expiries = scope.flatMap(t => {
    const data = overview[t.id];
    if (pendingReads.includes(t.id) || failures[t.id] || (t.id === current && glanceError) || !data?.devices.complete) return [];
    const expires = Date.parse(data.at) + 86_400_000;
    return expires > Date.now() ? [expires] : [];
  });
  const nextExpiry = Math.min(...expiries);
  useEffect(() => {
    if (view !== "Overview" || !Number.isFinite(nextExpiry)) return;
    const tick = () => setClock(Date.now());
    const timer = window.setTimeout(tick, Math.max(1, nextExpiry - Date.now()));
    window.addEventListener("focus", tick);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", tick);
    };
  }, [view, nextExpiry, clock]);
  const controls = <>
    <input className="axis-input" type="search" placeholder="Search name, domain, tenant ID or tag" aria-label="Search tenants"
      value={search} onChange={e => { setSearch(e.target.value); select([]); }} />
    {(!!tags.length || filter) && <select className="axis-input" aria-label="Filter by tag" value={filter} onChange={e => { setFilter(e.target.value); select([]); }}>
      <option value="">All tags</option>
      {tags.map(t => <option key={t}>{t}</option>)}
    </select>}
    <strong>{visible.length === tenants.length ? tenants.length : visible.length + " of " + tenants.length} {tenants.length === 1 ? "tenant" : "tenants"}</strong>
    {(filter || term) && <button className="axis-btn" onClick={() => { select([]); setFilter(""); setSearch(""); }}>Clear filters</button>}
  </>;
  const selectAll = <input type="checkbox" className="axis-check" aria-label="Select all visible tenants"
    ref={el => { if (el) el.indeterminate = !!selected.length && selected.length < visible.length; }}
    checked={!!visible.length && selected.length === visible.length} disabled={!visible.length}
    onChange={e => select(e.target.checked ? visible.map(t => t.id) : [])} />;
  function checkbox(id: string, name: string) {
    return <input type="checkbox" className="axis-check" aria-label={"Select " + name} checked={selected.includes(id)}
      onChange={e => select(e.target.checked ? [...selected, id] : selected.filter(v => v !== id))} />;
  }
  return <>
    {connections && accounts && <TenantConnections request={connections} accounts={accounts}
      tenants={tenants} currentClientId={session.clientId} onOpen={client => session.useStored(client,
        client.tenantId?.toLowerCase() === connections.tenant?.id ? connections.workspacePath : undefined)}
      onActiveChanged={client => session.showConnection(client, "portfolio")}
      onSaved={updateConnection} onRemoved={client => updateConnection(client, true)}
      onClose={() => setConnections(null)} />}
    <TenantInsights key={ids + "/" + current + "/" + session.mode + "/" + connectionRevision} view={view} tenants={scope} overview={overview}
      registry={tenants}
      clients={clients} current={current} failures={current && glanceError ? { ...failures, [current]: glanceError } : failures}
      reading={pendingReads} onFocus={id => applyScope([id])} onView={changeView}
      drillDown={drillDown} refresh={refresh} refreshing={refreshing}
      openWorkspace={(tenant, path) => {
        if (tenant.id === current) navigate(path);
        else connect({ tenant, openClientId: clients[tenant.id], workspacePath: path });
      }} onConnect={(tenant, openClientId) => connect({ tenant, openClientId })}
      clientContainer={clientContainer} accounts={accounts ?? []} loadingAccounts={loading}>
      {(busy, save) => <>
      {!global && <PageHeader title={view === "Overview" ? "Portfolio overview" : view === "Documentation" ? "Generate report" : view}
        platformChips={false}
        description={view === "Overview" ? `${expiries.length} of ${scope.length} device inventories complete within 24 hours · Select a count to inspect the records` : undefined}
        onRefresh={!busy && (view === "Overview" || view === "Tenants") ? refresh : undefined} refreshing={refreshing}
        actions={<>
          {view !== "Tenants" && !!tenants.length && <ScopePicker key={view} tenants={tenants} scope={scope} tags={tags}
            domains={domains} onApply={applyScope} />}
          {(view === "Assessment" || view === "Explore" || view === "Findings") && <button type="button" className="axis-btn"
            onClick={() => changeView("Documentation")}>Environment documentation</button>}
          {view === "Overview" && !!tenants.length &&
            <button className="axis-btn" disabled={busy || refreshing || !scope.length} onClick={refresh}>{refreshing ? "Refreshing…" : `Refresh scope (${scope.length})`}</button>}
          {view === "Tenants" && <>
            <button className="axis-btn" aria-label="Tenant options" aria-haspopup="menu" aria-expanded={!!directoryMenu}
              onClick={e => {
                const rect = e.currentTarget.getBoundingClientRect();
                setDirectoryMenu({ x: rect.left, y: rect.bottom, items: [
                  { id: "refresh", label: "Refresh all registered tenants", run: refresh, disabled: busy || refreshing },
                  { id: "saved", label: "Saved sign-ins", run: () => connect({}), disabled: !accounts?.length },
                  { id: "import", label: `Import saved tenants (${incoming.size})`, run: () => setImporting(true), disabled: !incoming.size || showImport },
                ] });
              }}>•••</button>
            <ContextMenu state={directoryMenu} onClose={() => setDirectoryMenu(null)} />
            <button className="axis-btn axis-btn-primary" disabled={loading} onClick={() => connect({ add: true })}>
              {loading ? "Reading sign-ins…" : "+ Add tenant"}
            </button>
          </>}
        </>}
      />}
      {!global && storageError && <div role="alert" className="axis-alert axis-alert-warning">Cannot read or save the local registry. Check desktop storage before making changes.</div>}
      {!global && accountError && <div role="alert" className="axis-alert axis-alert-warning">Could not read saved sign-ins. {accountError}{" "}
        <button className="axis-btn" disabled={loading} onClick={() => setAccounts(null)}>Retry</button>
      </div>}
      {view === "Overview" && !!incoming.size && <div className="tenant-tools">
        <span>{incoming.size} saved {incoming.size === 1 ? "tenant is" : "tenants are"} outside your registry.</span>
        <button className="axis-link" onClick={() => { setImporting(true); changeView("Tenants"); }}>Review for import →</button>
      </div>}
      {view === "Tenants" && showImport && <Panel padded className="tenant-tools">
        <strong>Saved tenants</strong>
        <span>{[...incoming.values()].join(" · ")}</span>
        <button className="axis-btn axis-btn-primary" onClick={() => {
          if (sync(false, accounts ?? [])) { changeView("Tenants"); setImporting(false); setSearch(""); setFilter(""); select([]); }
        }}>Import {incoming.size} saved {incoming.size === 1 ? "tenant" : "tenants"}</button>
        {importing && <button className="axis-btn" onClick={() => setImporting(false)}>Cancel</button>}
      </Panel>}
      {!global && glanceError && <div role="alert" className="axis-alert axis-alert-warning">Current tenant refresh failed. {glanceError}</div>}
      {!global && signedIn && !registered && !(view === "Tenants" && showImport && current && incoming.has(current)) && <Panel padded className="tenant-tools">
        <div>
          <strong>{glance?.organizationName || "Current tenant"}</strong>
          <div className="muted">{current ?? (glanceLoading ? "Loading tenant identity…" : "Tenant ID unavailable. Refresh or sign in again.")}</div>
        </div>
        <button className="axis-btn axis-btn-primary" disabled={!current || glanceLoading}
          onClick={() => { sync(true); }}>Register current tenant</button>
      </Panel>}
      <TenantPacks visible={view === "Policy packs"} tenants={scope} accounts={eligibleAccounts ?? []}
        openPolicy={(tenant, path) => {
          if (tenant.id === current) navigate(path);
          else connect({ tenant, openClientId: coverage?.compared[tenant.id]?.clientId, workspacePath: path });
        }}
        clients={clients} readOnly={signedIn && session.isReadOnly} disabled={loading || restoring || busy}
        coverage={coverage} onCoverage={setCoverage} save={save} onConnect={tenant => connect({ tenant })} />
      {view === "Tenants" && !tenants.length && !loading && !showImport && !signedIn &&
        <Panel padded className="portfolio-card connection-welcome">
          <h2>Connect your first tenant</h2>
          <p>Choose an access level, sign in with Microsoft, then check the directory and account.
            You can review inventory and reports here without opening a tenant workspace.</p>
          {!!accounts?.length && <p>Have an older sign-in? Choose <strong>Saved sign-ins → Renew</strong> to confirm its directory.</p>}
          <button className="axis-btn axis-btn-primary" onClick={() => connect({ add: true })}>Get started</button>
        </Panel>}
      {view === "Tenants" && !!tenants.length && <section className="tenant-directory-panel" aria-label="Tenant directory">
        <div className="tenant-tools axis-panel">{controls}</div>
        <div className="tenant-tools tenant-review-actions">
          <label>{selectAll} Select visible</label>
          <span className="tenant-review-count" role="status">{selected.length} selected</span>
          <button className="axis-link" disabled={!selected.length} onClick={() => select([])}>Clear selection</button>
          {(["Overview", "Alerts", "Settings comparison", "Policy packs", "Assessment", "Generate report"] as const).map(next =>
            <button key={next} className="axis-btn" disabled={!selected.length || busy} onClick={() => {
              setScopeIds(selected);
              changeView(next);
            }}>{next === "Settings comparison" ? "Compare settings" : next}</button>)}
        </div>
        <ul className="tenant-directory">
          {visible.map(({ id, name, tags }) => <li key={id}>
            <TenantLaunch tenant={{ id, name }} current={current} accounts={accounts ?? []} disabled={loading || restoring || busy}
              card={{ domain: domains.get(id), tags, status: connectionStatus(id), checkbox: checkbox(id, name) }}
              onConnect={(tenant, openClientId) => connect({ tenant, openClientId })}
              edit={() => connect({ tenant: { id, name }, edit: true })} />
          </li>)}
          {!visible.length && <li className="tenant-directory-empty muted">No matching tenants.</li>}
        </ul>
        {selected.length > 0 && <details className="axis-panel-padded"><summary>{selected.length} selected · Manage tags and registry</summary><div className="tenant-tools tenant-bulk">
          <strong>{selected.length} selected</strong>
          {removing ? <>
            <span>Remove {selectedRows.map(t => t.name).join(", ")} and erase local totals and tags? Saved sign-ins stay intact.</span>
            <button className="axis-btn axis-btn-danger" onClick={() => changeSelection("remove")}>Confirm removal</button>
            <button className="axis-btn" onClick={() => setRemoving(false)}>Cancel</button>
          </> : <>
            <Dropdown label="Tag name" placeholder="Tag name" maxLength={48} allowCustom value={tag} onChange={setTag}
              options={tags.map(t => ({ value: t, label: t }))} />
            <button className="axis-btn" disabled={!tag.trim()} onClick={() => changeSelection("add")}>Add tag</button>
            <button className="axis-btn" disabled={!tag.trim()} onClick={() => changeSelection("untag")}>Remove tag</button>
            <button className="axis-btn axis-btn-danger" onClick={() => setRemoving(true)}>Remove from registry</button>
          </>}
        </div></details>}
      </section>}
      </>}
    </TenantInsights>
  </>;
}
