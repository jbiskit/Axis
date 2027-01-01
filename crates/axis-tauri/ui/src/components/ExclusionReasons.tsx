import { useState } from "react";
import { pickJsonFiles } from "../lib/tauri";
import type { ExclusionTarget, PolicyExclusions } from "../lib/reportEvidence";

type Note = { kind: string; id: string; reason: string; owner: string; reviewBy: string };
const sameTarget = (a: ExclusionTarget, b: ExclusionTarget) => a.kind === b.kind && a.id === b.id;
const scope = (tenant: string, policy: PolicyExclusions) => JSON.stringify([tenant, policy.id, policy.revision]);

function readNotes(value: unknown, tenant: string, policy: PolicyExclusions): Note[] {
  if (!value || typeof value !== "object" || !("version" in value) || value.version !== 1 ||
    !("notes" in value) || !Array.isArray(value.notes) || !value.notes.length || value.notes.length > policy.targets.length)
    throw Error("Choose an Axis exclusion reasons file for this policy.");
  if (!("tenantId" in value) || value.tenantId !== tenant || !("policyId" in value) || value.policyId !== policy.id ||
    !("revision" in value) || value.revision !== policy.revision)
    throw Error("These reasons belong to a different tenant, policy or policy version. No reasons loaded.");
  const notes: Note[] = [];
  for (const item of value.notes) {
    const { kind, id, reason, owner, reviewBy } = item ?? {};
    if (!policy.targets.some(t => sameTarget(t, { kind, id })) || notes.some(n => sameTarget(n, { kind, id })) ||
      typeof reason !== "string" || !reason.trim() || reason.length > 1500 || typeof owner !== "string" || owner.length > 160 ||
      typeof reviewBy !== "string" || reviewBy && (!/^\d{4}-\d{2}-\d{2}$/.test(reviewBy) || !Number.isFinite(Date.parse(reviewBy)) ||
        new Date(reviewBy).toISOString().slice(0, 10) !== reviewBy)) throw Error("Invalid reason or excluded target. No reasons loaded.");
    notes.push({ kind, id, reason, owner, reviewBy });
  }
  return notes;
}

export function useExclusionReasons() {
  const [policies, setPolicies] = useState<Record<string, Note[]>>({});
  return {
    get: (tenant: string, policy: PolicyExclusions) => policies[scope(tenant, policy)] ?? [],
    set: (tenant: string, policy: PolicyExclusions, notes: Note[]) =>
      setPolicies(prev => ({ ...prev, [scope(tenant, policy)]: notes })),
  };
}

export function ExclusionReasons({ tenant, policy, reasons, save }: {
  tenant: string;
  policy: PolicyExclusions;
  reasons: ReturnType<typeof useExclusionReasons>;
  save: (contents: string, name: string) => Promise<void>;
}) {
  const [index, setIndex] = useState(0);
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(false);
  const target = policy.targets[index];
  const notes = reasons.get(tenant, policy);
  const note = notes.find(n => sameTarget(n, target));
  const remaining = notes.filter(n => !sameTarget(n, target));
  const today = new Date().setHours(0, 0, 0, 0);
  const state = (n?: Note) => !n ? "No note" : n.reviewBy && new Date(n.reviewBy + "T00:00:00").getTime() <= today ? "Review due" : "Recorded";
  function update(next: Note[]) {
    reasons.set(tenant, policy, next);
    setEditing(false);
    setNotice("Updated in this workspace. Save a reasons file to keep these notes after closing.");
  }
  async function load() {
    setLoading(true);
    setNotice("");
    try {
      const files = await pickJsonFiles("Load exclusion reasons for this policy version");
      if (!files?.length) return;
      if (files.length !== 1 || files[0].error) throw Error("Choose one readable Axis reasons file.");
      const incoming = readNotes(files[0].document, tenant, policy);
      const added = incoming.filter(item => {
        const existing = notes.find(n => sameTarget(n, item));
        if (existing && (existing.reason !== item.reason || existing.owner !== item.owner || existing.reviewBy !== item.reviewBy))
          throw Error("A local reason differs. Save it separately and clear the conflicting note before loading. No reasons loaded.");
        return !existing;
      });
      reasons.set(tenant, policy, [...notes, ...added]);
      setIndex(policy.targets.findIndex(t => sameTarget(t, incoming[0])));
      setNotice(added.length + " new reasons loaded for this policy version.");
    } catch (error) { setNotice(error instanceof Error ? error.message : String(error)); }
    finally { setLoading(false); }
  }
  return <section className="exclusion-reasons" aria-label="Exclusions">
    <div className="tenant-tools">
      <strong>Exclusions · {policy.targets.length}</strong>
      <button type="button" className="axis-btn" disabled={editing || loading} onClick={() => void load()}>Load reasons file</button>
      <button type="button" className="axis-btn" disabled={editing || loading || !notes.length}
        onClick={() => void save(JSON.stringify({ version: 1, tenantId: tenant, policyId: policy.id, revision: policy.revision, notes }, null, 2),
          "Axis-exclusions-" + policy.id.replace(/[^a-z0-9-]/gi, "") + ".json")}>Save reasons file</button>
    </div>
    <p className="muted">Optional local notes explain why an exception exists and when to revisit it. They never change Entra or the rating.
      Files contain plain text and IDs. Keep them private and leave out secrets.</p>
    <div className="tenant-tools">
      <select className="axis-input" aria-label="Excluded target" disabled={editing || loading} value={index}
        onChange={e => { setIndex(Number(e.target.value)); setNotice(""); }}>
        {policy.targets.map((t, i) => <option key={i} value={i}>{t.kind} · {t.label || t.id} · {state(notes.find(n => sameTarget(n, t)))}</option>)}
      </select>
      {!editing && <button type="button" className="axis-btn" disabled={loading}
        onClick={() => { setEditing(true); setNotice(""); }}>{note ? "Edit reason" : "Record reason"}</button>}
    </div>
    <div>{target.kind} · {target.label && target.label + " · "}{target.id}</div>
    {editing ? <form onSubmit={e => {
      e.preventDefault();
      const form = new FormData(e.currentTarget);
      const reason = String(form.get("reason") ?? "").trim();
      if (!reason) { setNotice("Enter a reason or cancel."); return; }
      update([...remaining, { kind: target.kind, id: target.id, reason, owner: String(form.get("owner") ?? "").trim(),
        reviewBy: String(form.get("reviewBy") ?? "") }]);
    }}>
      <label>Reason<textarea className="axis-input" required name="reason" maxLength={1500} rows={2} defaultValue={note?.reason} /></label>
      <div className="tenant-tools">
        <label>Owner (optional)<input className="axis-input" name="owner" maxLength={160} defaultValue={note?.owner} /></label>
        <label>Review by (optional)<input className="axis-input" name="reviewBy" type="date" max="9999-12-31" defaultValue={note?.reviewBy} /></label>
        <button className="axis-btn axis-btn-primary" type="submit">Save in workspace</button>
        <button className="axis-btn" type="button" onClick={() => { setEditing(false); setNotice(""); }}>Cancel</button>
        {note && <button className="axis-btn" type="button" onClick={() => update(remaining)}>Clear local note</button>}
      </div>
    </form> : note && <p><strong>{state(note)}</strong> · {note.reason}{note.owner && " · Owner " + note.owner}
      {note.reviewBy && " · Review by " + note.reviewBy}</p>}
    {notice && <div role="status">{notice}</div>}
  </section>;
}
