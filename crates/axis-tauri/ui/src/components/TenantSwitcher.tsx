import { useEffect, useRef, useState } from "react";
import type { useSession } from "../hooks/useSession";
import type { useTenantRegistry } from "../hooks/useTenantRegistry";
import { hasUnsavedInspectorChanges, requestLeave } from "../lib/inspectorDrafts";
import { navigate, PORTFOLIO_PATH, PORTFOLIO_TENANTS } from "../lib/route";
import { listStoredSignIns } from "../lib/tauri";
import type { StoredSignIn } from "../types/glance";
import { storedSignInLabel, type ConnectionRequest } from "./TenantConnections";

export function TenantSwitcher({ session, tenants, onConnect, portfolio }: {
  portfolio: boolean;
  session: ReturnType<typeof useSession>;
  tenants: ReturnType<typeof useTenantRegistry>["tenants"];
  onConnect: (request: ConnectionRequest) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [accounts, setAccounts] = useState<StoredSignIn[] | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const current = session.glanceTenantId;
  const tenantName = session.glance?.organizationName || tenants.find(t => t.id === current)?.name;
  const action = session.signedIn ? "Switch tenant" : "Open tenant";
  const title = portfolio ? action : tenantName || action;
  const label = portfolio || !tenantName ? action : action + " · " + tenantName;

  useEffect(() => {
    if (!open) return;
    const el = dialog.current!;
    let disposed = false;
    el.showModal();
    el.querySelector("input")?.focus();
    void listStoredSignIns().then(rows => {
      if (!disposed) setAccounts(rows);
    }).catch(e => {
      if (!disposed) { setError(String(e)); setAccounts([]); }
    });
    return () => { disposed = true; el.close(); };
  }, [open]);

  function connect(request: ConnectionRequest) {
    setOpen(false);
    requestLeave(() => onConnect(request));
  }

  async function switchAccount(client: StoredSignIn, tenant: { id: string; name: string }) {
    setError("");
    setBusy(client.clientId);
    try {
      const renewal = await session.useStored(client);
      if (renewal) connect({ tenant, renew: { ...client, ...renewal } });
      else setOpen(false);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy("");
    }
  }

  const term = search.trim().toLowerCase();
  const matches = tenants.map(tenant => ({
    ...tenant, clients: accounts?.filter(c => c.tenantId?.trim().toLowerCase() === tenant.id) ?? [],
  })).filter(t => [t.name, t.id, ...t.tags, ...t.clients.flatMap(c => [c.accountName, c.tenantDomain])]
    .some(s => s?.toLowerCase().includes(term))).sort((a, b) => a.name.localeCompare(b.name));
  return <>
    <button className="axis-btn tenant-switch-trigger" aria-haspopup="dialog" title={label}
      aria-label={label} disabled={session.contextSwapActive}
      onClick={() => { setSearch(""); setError(""); setAccounts(null); setOpen(true); }}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
        <path d="M3 7H20L16 3M21 17H4L8 21" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span>{title}</span> ▾
    </button>
    {open && <dialog className="axis-modal tenant-connections tenant-switch" ref={dialog} aria-labelledby="switch-title"
      closedby={busy ? "none" : "any"}
      onCancel={e => { e.preventDefault(); if (!busy) setOpen(false); }}>
      <header>
        <div className="tenant-tools"><h2 id="switch-title">{action}</h2>
          <button className="axis-btn" disabled={!!busy} onClick={() => { setOpen(false); navigate(PORTFOLIO_PATH); }}>Portfolio overview</button>
        </div>
        <input className="axis-input" type="search" placeholder="Search tenants, tags, domains or accounts" aria-label="Search connections"
          value={search} disabled={!!busy} onChange={e => setSearch(e.target.value)} />
        {error && <div role="alert" className="tenant-issue">{error}</div>}
      </header>
      <div className="connection-body">
        {!accounts ? <span role="status">Reading saved connections…</span> : !matches.length ?
          <p>{tenants.length ? "No tenants match this search." : "Add a tenant or import a saved sign-in to get started."}</p> :
          matches.map(({ id, name, clients, tags }) => <section className="tenant-switch-row" key={id}>
            <div><strong>{name}</strong>{id === current && <span className="tenant-current">Current</span>}
              <div className="muted">{clients.find(c => c.tenantDomain)?.tenantDomain || id}</div>
              {!!tags.length && <small>{tags.join(" · ")}</small>}
            </div>
            <div>{clients.map(c => {
              const active = id === current && c.clientId.toLowerCase() === session.clientId?.toLowerCase();
              return <button key={c.clientId} className="axis-btn" disabled={!!busy} title={c.clientId}
                onClick={() => {
                  if (active) { setOpen(false); navigate("/intune"); }
                  else {
                    if (hasUnsavedInspectorChanges()) setOpen(false);
                    requestLeave(() => { setOpen(true); void switchAccount(c, { id, name }); });
                  }
                }}>
                {busy === c.clientId ? "Opening…" : (active ? "Open workspace" : storedSignInLabel(c)) + " · " + (c.accountName || c.clientId)}
              </button>;
            })}
              {!clients.length && <button className="axis-btn" disabled={!!busy} onClick={() => connect({ tenant: { id, name }, add: true })}>Connect</button>}
            </div>
          </section>)}
      </div>
      <footer>
        <button className="axis-btn" disabled={!!busy} onClick={() => { setOpen(false); navigate(PORTFOLIO_TENANTS); }}>Manage tenants</button>
        <button className="axis-btn axis-btn-primary" disabled={!!busy} onClick={() => connect({ add: true })}>+ Add tenant</button>
        <button className="axis-btn" disabled={!!busy} onClick={() => setOpen(false)}>Close</button>
      </footer>
    </dialog>}
  </>;
}
