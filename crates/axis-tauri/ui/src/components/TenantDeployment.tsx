import { useEffect, useRef, useState } from "react";
import { useNativeDialogDismiss } from "./ui/useDialogDismiss";
import { assignmentSummary, packOutcome, type PortfolioPack } from "../lib/portfolioPacks";
import { applyPackChanges, planPackCompare, type PackApplyChangesResult, type PackComparePlan } from "../lib/tauri";
import type { StoredSignIn } from "../types/glance";
import type { RestorePlanItem } from "../types/clientContainer";

export type DeploymentTarget = { id: string; name: string; revision: string; items: RestorePlanItem[] };
type Review = {
  clientId: string;
  plan?: PackComparePlan;
  selected: string[];
  error?: string;
  result?: PackApplyChangesResult;
  verified?: PackComparePlan;
};

function action(item: RestorePlanItem) {
  const status = packOutcome(item);
  return status === "Missing" ? "Create" : status === "Different" ? "Update" : null;
}

export function TenantDeployment({ tenants, accounts, pack, onClose, onApplied }: {
  tenants: DeploymentTarget[];
  accounts: StoredSignIn[];
  pack: PortfolioPack;
  onClose: () => void;
  onApplied: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const connections = (id: string) => accounts.filter(a => a.tenantId?.trim().toLowerCase() === id && a.mode === "admin");
  const [rows, setRows] = useState<Record<string, Review>>(() => Object.fromEntries(tenants.map(({ id }) => {
    const available = connections(id);
    return [id, { clientId: available.length === 1 ? available[0].clientId : "", selected: [] }];
  })));
  const initialRows = useRef(rows);
  const [previewed, setPreviewed] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [finished, setFinished] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [pilot, setPilot] = useState("");
  const running = useRef(false);

  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);

  function change(id: string, patch: Partial<Review>) {
    setRows(prev => ({ ...prev, [id]: { ...prev[id], ...patch } }));
  }

  const writable = (id: string) => connections(id).some(a => a.clientId === rows[id].clientId);
  const chosen = (id: string) => writable(id) ? rows[id].plan?.items.filter(item => action(item) && rows[id].selected.includes(item.key)) ?? [] : [];
  const selectedTenants = tenants.filter(t => chosen(t.id).length);
  const changes = pilot ? selectedTenants.filter(t => t.id === pilot) : selectedTenants;
  const items = changes.flatMap(t => chosen(t.id));
  const creates = items.filter(item => action(item) === "Create").length;

  async function compare(id: string, revision: string, items: RestorePlanItem[]) {
    const plan = await planPackCompare({
      packRoot: pack.root, target: { tenantId: id, clientId: rows[id].clientId }, selectedKeys: items.map(i => i.key),
    });
    if (plan.revision !== revision) throw new Error("Pack changed. Evaluate again before deploying.");
    return plan;
  }

  async function verify(id: string, revision: string, result: PackApplyChangesResult) {
    const applied = result.items.filter(item => item.status === "applied");
    if (!applied.length) return false;
    change(id, { verified: undefined, error: undefined });
    try {
      const verified = await compare(id, revision, applied);
      change(id, { verified });
      return applied.every(item => verifiedItem(item, verified));
    } catch (e) {
      change(id, { error: "Could not verify written content. " + String(e) });
      return false;
    }
  }

  async function run(apply: boolean) {
    if (running.current || (apply && (!confirm || finished))) return;
    running.current = true;
    setError("");
    setBusy("Opening pack…");
    try {
      const packRoot = pack.root;
      if (apply) onApplied();
      for (const { id, name, revision, items } of apply ? changes : tenants) {
        const row = rows[id];
        if (!row.clientId) continue;
        setBusy((apply ? "Deploying to " : "Comparing ") + name + "…");
        const target = { tenantId: id, clientId: row.clientId };
        try {
          const selection = apply ? chosen(id) : items;
          const plan = await compare(id, revision, selection);
          const previous = new Map(selection.map(i => [i.key, i]));
          if (plan.items.length !== selection.length || plan.items.some(i => {
            const before = previous.get(i.key);
            return !before || action(i) !== action(before) || i.liveId !== before.liveId ||
              assignmentSummary(i) !== assignmentSummary(before) || i.message !== before.message;
          })) throw new Error("Live matches, settings summary or targets changed. Evaluate again.");
          if (!apply) {
            change(id, { plan, selected: [], error: undefined });
          } else {
            const updates = selection.filter(item => action(item) === "Update");
            const result = await applyPackChanges({
              packRoot, target: { ...target, revision: row.plan!.revision! },
              addKeys: selection.filter(item => action(item) === "Create").map(item => item.key),
              updateKeys: updates.map(item => item.key),
              expectedLiveIds: Object.fromEntries(updates.map(item => [item.key, item.liveId!])),
            });
            change(id, { result });
            setBusy("Reading back " + name + "…");
            const verified = await verify(id, revision, result);
            if (!verified || result.failed || result.skipped || result.added + result.updated !== selection.length) {
              setError("Deployment stopped. Review failed, skipped or unverified items before evaluating again.");
              break;
            }
          }
        } catch (e) {
          change(id, { error: String(e), selected: [], plan: undefined });
          if (apply) {
            setError("Deployment stopped. Evaluate again before continuing.");
            break;
          }
        }
      }
      if (apply) setFinished(true);
      else setPreviewed(true);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy("");
      running.current = false;
    }
  }

  const locked = Boolean(busy) || confirm || finished;
  const dirty = !finished && (!!pilot || tenants.some(({ id }) =>
    rows[id].clientId !== initialRows.current[id].clientId || rows[id].selected.length > 0));
  const { requestDismiss, confirmation, dialogProps } = useNativeDialogDismiss(dialog, onClose, dirty, !!busy);
  return (
    <dialog ref={dialog} className="axis-modal tenant-deploy" aria-labelledby="deploy-heading"
      {...dialogProps}>
      {confirmation}
      <div className="stack">
        <div className="tenant-tools">
          <h2 id="deploy-heading">{finished ? "Deployment results" : "Review deployment · " + pack.name}</h2>
          <button className="axis-btn" disabled={!!busy} onClick={requestDismiss}>Close</button>
        </div>
        <div>Deploy content only. Existing assignments stay in place. New Intune policies remain unassigned. Axis reads back each tenant before continuing. A skipped, failed or unverified change stops the rollout.</div>
        <div className="mono-code">{pack.root}</div>
        {error && <div className="tenant-issue" role="alert">{error}</div>}
        {previewed && !locked && tenants.some(t => writable(t.id)) && <div className="tenant-tools">
          {(["Create", "Update"] as const).map(label => (
            <button key={label} className="axis-btn" onClick={() => {
              for (const { id } of tenants) {
                const row = rows[id];
                if (!writable(id)) continue;
                const keys = row.plan?.items.filter(i => action(i) === label).map(i => i.key) ?? [];
                change(id, { selected: [...new Set([...row.selected, ...keys])] });
              }
            }}>Select all {label === "Create" ? "missing" : "updates"}</button>
          ))}
          <button className="axis-btn" onClick={() => {
            setPilot("");
            tenants.forEach(t => change(t.id, { selected: [] }));
          }}>Clear selection</button>
        </div>}
        {tenants.map(({ id, name, revision }) => {
          const { plan, clientId, selected, result, error, verified } = rows[id];
          const available = connections(id);
          const candidates = plan?.items.filter(action) ?? [];
          const matches = plan?.items.filter(item => item.status === "identical") ?? [];
          const held = plan?.items.filter(item => !action(item) && item.status !== "identical") ?? [];
          return <section key={id} className="axis-panel axis-panel-padded">
            <div className="tenant-tools">
              <strong>{name}</strong><span className="muted">{id}</span>
              {available.length ? <select className="axis-input" aria-label={"Connection for " + name}
                value={clientId} disabled={locked || previewed} onChange={e => change(id, { clientId: e.target.value })}>
                <option value="">Skip tenant</option>
                {available.map(a => <option key={a.clientId} value={a.clientId}>Read &amp; Write · {a.accountName} · {a.clientId}</option>)}
              </select> : <span className="tenant-issue">Skipped. Add Read & Write access in Portfolio → Tenants.</span>}
            </div>
            {error && <p role="alert" className="tenant-issue">{error}</p>}
            {(result ?? plan)?.warnings.map((warning, i) => <p key={i} className="tenant-issue">{warning}</p>)}
            {result ? <>
              <p>{result.added} created · {result.updated} updated · {result.skipped} skipped · {result.failed} failed</p>
              {result.items.map(item => {
                const live = verified?.items.find(i => i.key === item.key);
                return <div key={item.key}>{item.displayName} · {item.status} {item.message}
                  {item.status === "applied" && (verifiedItem(item, verified)
                    ? <strong> · Content verified</strong>
                    : <span className="tenant-issue"> · Content unverified {live?.liveId !== item.liveId ? "· Live ID unavailable or changed" : live?.message}</span>)}
                  {live && <div>{assignmentSummary(live)}</div>}
                </div>;
              })}
              {verified?.warnings.map((warning, i) => <p key={i} className="tenant-issue">{warning}</p>)}
              {finished && result.items.some(i => i.status === "applied" && !verifiedItem(i, verified)) &&
                <button className="axis-btn" disabled={!!busy} onClick={async () => {
                  setBusy("Reading back " + name + "…");
                  try { await verify(id, revision, result); } finally { setBusy(""); }
                }}>Recheck content</button>}
            </> : plan && <>
              {finished && !!selected.length && <strong>Not deployed</strong>}
              <p>{matches.length} identical · {held.length} held for review · {candidates.filter(i => action(i) === "Create").length} missing · {candidates.filter(i => action(i) === "Update").length} different</p>
              {held.map(item => <div className="tenant-issue" key={item.key}>
                <strong>{item.displayName}</strong>
                <div style={{ whiteSpace: "pre-line" }}>{item.message || item.status}</div>
              </div>)}
              {matches.map(item => <div key={item.key}>Identical · {item.displayName} · {item.liveId}</div>)}
              {candidates.map(item => <label className="tenant-tools" key={item.key}>
                <input type="checkbox" disabled={locked || !writable(id)} checked={selected.includes(item.key)}
                  onChange={e => {
                    if (!e.target.checked && pilot === id && selected.length === 1) setPilot("");
                    change(id, { selected: e.target.checked ? [...selected, item.key] : selected.filter(k => k !== item.key) });
                  }} />
                <strong>{action(item)}</strong> {item.displayName} <span className="muted">{item.kind} {item.liveId}</span>
                {item.kind === "catalogPolicy" && item.liveId && <span>{item.message}</span>}
                <span>{assignmentSummary(item)}</span>
              </label>)}
            </>}
          </section>;
        })}
        <div className="tenant-tools">
          {busy ? <span role="status">{busy}</span> : finished ? <span role="status">{error ? "Review results above." : pilot ? "Pilot content verified. Evaluate again to review the remaining tenants." : "All selected content verified."}</span> :
            !previewed ? <button className="axis-btn axis-btn-primary" disabled={!tenants.some(t => rows[t.id].clientId)}
              onClick={() => void run(false)}>Verify changes</button> : <>
              {(selectedTenants.length > 1 || pilot) && <select className="axis-input" aria-label="Deployment scope" value={pilot}
                disabled={confirm} onChange={e => setPilot(e.target.value)}>
                <option value="">All selected tenants</option>
                {selectedTenants.map(t => <option key={t.id} value={t.id}>Pilot only · {t.name} · {t.id}</option>)}
              </select>}
              <strong>{creates} creates · {items.length - creates} updates across {changes.length} tenants</strong>
              {confirm && <button className="axis-btn" onClick={() => setConfirm(false)}>Back</button>}
              <button className="axis-btn axis-btn-primary" disabled={!items.length}
                onClick={() => confirm ? void run(true) : setConfirm(true)}>{confirm ? "Confirm deployment" : "Review deployment"}</button>
            </>}
        </div>
      </div>
    </dialog>
  );
}

function verifiedItem(item: RestorePlanItem, plan?: PackComparePlan) {
  return !!item.liveId && !!plan?.items.some(live =>
    live.key === item.key && live.liveId === item.liveId && live.status === "identical");
}
