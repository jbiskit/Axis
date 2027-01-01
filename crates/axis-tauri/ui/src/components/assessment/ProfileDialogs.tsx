import { useState, type ReactNode } from "react";
import type { Tenant } from "../../hooks/useTenantRegistry";
import { tenantChecks } from "../../lib/tenantChecks";
import { currentRelease, releases } from "../../lib/axisCore/release";
import { newProfile, profileSources, selectedProfile, today, validException, type ProfileCheck, type ProfileDraft, type ProfileException } from "../../lib/assessmentProfiles";
import { ModalBackdrop, ModalClose } from "../ui/ModalBackdrop";

function Editor({ title, action, draft, children, close, submit, disabled, busy, extra }: {
  title: string; action: string; draft: unknown; children: ReactNode; close: () => void; submit: () => void;
  disabled?: boolean; busy?: boolean; extra?: ReactNode;
}) {
  return <ModalBackdrop onDismiss={close} disabled={busy} draft={draft}>
    <form className="axis-modal profile-dialog" role="dialog" aria-modal="true" aria-labelledby="profile-dialog-title"
      onSubmit={e => { e.preventDefault(); if (!disabled && !busy) submit(); }}>
      <div className="profile-line"><h2 id="profile-dialog-title">{title}</h2><ModalClose /></div>
      {children}
      <div className="axis-modal-actions">
        {extra}
        <ModalClose>Cancel</ModalClose>
        <button type="submit" className="axis-btn axis-btn-primary" disabled={disabled || busy}>{busy ? "Saving…" : action}</button>
      </div>
    </form>
  </ModalBackdrop>;
}

export function CreateProfile({ current, forCheck, names, close, create }: {
  current: ProfileDraft; forCheck?: boolean; names: string[]; close: () => void; create: (draft: ProfileDraft) => void;
}) {
  const [name, setName] = useState("");
  const [base, setBase] = useState(currentRelease.profile.version);
  const [seed, setSeed] = useState<"copy" | "empty" | "all" | "rules" | "combined">(forCheck ? "empty" : current.id ? "copy" : "all");
  const count = releases.find(r => r.profile.version === base)!.controls.length;
  const duplicate = names.some(n => n.toLowerCase() === name.trim().toLowerCase());
  return <Editor title="New assessment profile" action={forCheck ? "Continue to check" : "Create draft"} draft={[name, base, seed]} close={close}
    disabled={!name.trim() || duplicate} submit={() => create(newProfile(name.trim(), seed === "copy" ? current.release : base, seed === "copy" ? current : seed))}>
    <label className="profile-field">Profile name
      <input autoFocus className="axis-input" value={name} placeholder="Monthly security" maxLength={100} onChange={e => setName(e.target.value)} />
    </label>
    {duplicate && <p className="tenant-issue">Choose a unique name.</p>}
    <label className="profile-field">Start with
      <select className="axis-input" value={seed} onChange={e => setSeed(e.target.value as typeof seed)}>
        {current.id && <option value="copy">Copy {current.name}</option>}
        <option value="all">Axis Core security ({count})</option>
        <option value="rules">Axis rules · Cost, operations, audit and security ({tenantChecks.length})</option>
        <option value="combined">All checks ({count + tenantChecks.length})</option>
        <option value="empty">No checks selected</option>
      </select>
    </label>
    <p className="muted">{forCheck ? "This profile will hold your new custom check." :
      "You can mix Axis Core, Axis rules and custom checks in any profile."}</p>
    {seed === "copy" ? <p className="muted">Copies checks and settings from {profileSources(current)}. Exceptions stay with the original.</p> :
      <label className="profile-field">Axis Core release
        <select className="axis-input" value={base} onChange={e => setBase(e.target.value)}>
          {releases.map(r => <option key={r.profile.version} value={r.profile.version}>
            Axis Core {r.profile.version} · {r.controls.length} checks{r === currentRelease ? " · Latest" : ""}
          </option>)}
        </select>
      </label>}
  </Editor>;
}

export function SaveVersion({ draft, version, close, publish }: {
  draft: ProfileDraft; version: number; close: () => void; publish: (note: string) => Promise<void>;
}) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save() {
    setBusy(true);
    try { await publish(note); }
    catch (e) { setError(String(e)); setBusy(false); }
  }
  const selected = selectedProfile(draft);
  return <Editor title={"Save version " + version} action="Save version" draft={note}
    close={close} submit={() => void save()} disabled={!note.trim()} busy={busy}>
    <p><strong>{draft.name}</strong> · {profileSources(draft)}</p>
    <p>{draft.checks.length} {draft.checks.length === 1 ? "check" : "checks"} · {Object.keys(selected.overrides).length} customised · {selected.exceptions.length} exceptions</p>
    {!!draft.customChecks?.length && <p className="muted">{draft.customChecks.length} custom {draft.customChecks.length === 1 ? "definition" : "definitions"} saved with this version.
      Only included checks will run.</p>}
    {selected.exceptions.length < draft.exceptions.length || Object.keys(selected.overrides).length < Object.keys(draft.overrides).length
      ? <p className="tenant-issue">Settings and exceptions for excluded checks will be left out. Reinclude those checks to keep them.</p> : null}
    <label className="profile-field">Change summary
      <textarea className="axis-input" autoFocus rows={3} placeholder="What changed and why?" maxLength={1000}
        value={note} disabled={busy} onChange={e => setNote(e.target.value)} />
    </label>
    <p className="muted">Saved locally as a new version. Previous versions remain available.</p>
    {error && <p className="tenant-issue" role="alert">{error}</p>}
  </Editor>;
}

export function ExceptionEditor({ initial, entries, rules, tenants, close, save }: {
  initial: ProfileException; entries: ProfileException[]; rules: readonly ProfileCheck[]; tenants: Tenant[];
  close: () => void; save: (entry: ProfileException) => void;
}) {
  const [entry, setEntry] = useState(initial);
  const editing = entries.includes(initial);
  const duplicate = entries.some(e => e !== initial && e.controlId === entry.controlId && e.tenantId === entry.tenantId);
  return <Editor title={editing ? "Edit exception" : "Document exception"} action="Save to draft"
    close={close} draft={entry} disabled={!validException(entry) || entry.expires < today() || duplicate}
    submit={() => save({ ...entry, owner: entry.owner.trim(), reason: entry.reason.trim() })}>
    <label className="profile-field">Check
      <select className="axis-input" value={entry.controlId} disabled={editing}
        onChange={e => setEntry({ ...entry, controlId: e.target.value })}>
        {rules.map(r => <option key={r.id} value={r.id}>{r.title} · {r.id}</option>)}
      </select>
    </label>
    <label className="profile-field">Tenant
      <select className="axis-input" value={entry.tenantId} disabled={editing}
        onChange={e => setEntry({ ...entry, tenantId: e.target.value })}>
        <option value="">Choose a tenant</option>
        {editing && !tenants.some(t => t.id === entry.tenantId) && <option>{entry.tenantId}</option>}
        {tenants.map(t => <option key={t.id} value={t.id}>{t.name} · {t.id}</option>)}
      </select>
    </label>
    {duplicate && <p className="tenant-issue">Edit the existing exception for this tenant and check.</p>}
    <label className="profile-field">Reason and compensating controls
      <textarea className="axis-input" rows={3} maxLength={2000} placeholder="What risk is accepted and how is it managed?"
        value={entry.reason} onChange={e => setEntry({ ...entry, reason: e.target.value })} />
    </label>
    <label className="profile-field">Owner
      <input className="axis-input" value={entry.owner} maxLength={120} onChange={e => setEntry({ ...entry, owner: e.target.value })} />
    </label>
    <label className="profile-field">Valid through (UTC)
      <input type="date" className="axis-input" min={today()} value={entry.expires} onChange={e => setEntry({ ...entry, expires: e.target.value })} />
    </label>
    <p className="muted">The original result stays visible. The owner and reason appear in this tenant’s reports and exports. Leave out secrets.</p>
  </Editor>;
}
