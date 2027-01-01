import { useState } from "react";
import type { Tenant } from "../hooks/useTenantRegistry";
import {
  editVersion, latestVersions, profileChecks, profileSources, releaseFor, today, type ProfileDraft, type ProfileException,
  type ProfileVersion, type useAssessmentProfiles,
} from "../lib/assessmentProfiles";
import { currentRelease } from "../lib/axisCore/release";
import { rulesVersion, tenantChecks } from "../lib/tenantChecks";
import type { CustomCheck } from "../lib/customChecks";
import { CustomCheckBuilder } from "./assessment/CustomCheckBuilder";
import { startCheck } from "./assessment/customExamples";
import { requestLeave, useInspectorDirty } from "../lib/inspectorDrafts";
import { BaselineUpdates } from "./assessment/BaselineUpdates";
import { ProfileChecks } from "./assessment/ProfileChecks";
import { CreateProfile, ExceptionEditor, SaveVersion } from "./assessment/ProfileDialogs";
import { ConfirmActionDialog } from "./devices/ConfirmActionDialog";
import { PageHeader } from "./ui/PageChrome";
import "../styles/assessmentLibrary.css";

type Props = {
  library: ReturnType<typeof useAssessmentProfiles>;
  tenants: Tenant[];
  initialId?: string;
  busy: boolean;
  open: (version: ProfileVersion) => void;
};
type Page = "Checks" | "Custom checks" | "Exceptions" | "Versions" | "Updates";
const icons: Record<Page | "Profile", string> = {
  Profile: "M5 3H15L19 7V21H5Z M14 3V8H19 M9 12H15 M9 16H15",
  Checks: "M5 4H19V22H5Z M9 2H15V6H9Z M8 14L11 17L16 11",
  "Custom checks": "M14 5L19 10 M4 15L16 3Q17 2 18 3L21 6Q22 7 21 8L9 20L3 21Z",
  Exceptions: "M12 3L21 6V11Q21 17 12 22Q3 17 3 11V6Z M12 8V13 M12 16V16.1",
  Versions: "M3 12A9 9 0 1 0 6 5L3 8 M3 3V8H8 M12 7V12L16 14",
  Updates: "M5 6A9 9 0 0 1 21 12 M5 2V7H10 M19 18A9 9 0 0 1 3 12 M19 22V17H14",
};
function Icon({ name }: { name: keyof typeof icons }) {
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.7" aria-hidden="true"><path d={icons[name]} /></svg>;
}

const template: ProfileDraft = {
  id: "", name: "All checks", release: currentRelease.profile.version,
  checks: profileChecks(currentRelease.profile.version).map(c => c.id), exceptions: [], overrides: {},
};

export function AssessmentLibrary({ library, initialId, tenants, busy, open }: Props) {
  const heads = latestVersions(library.versions);
  const [base, setBase] = useState<ProfileVersion | undefined>(() => heads.find(v => v.id === initialId) ?? heads[0]);
  const [draft, change] = useState<ProfileDraft>(() => editVersion(base ?? template));
  const [page, setPage] = useState<Page>("Checks");
  const [dialog, setDialog] = useState<"new" | "new-check" | "save" | ProfileException | null>(null);
  const [builder, setBuilder] = useState<CustomCheck>();
  const [removeCheck, setRemoveCheck] = useState<CustomCheck>();
  const [remove, setRemove] = useState<ProfileException>();
  const dirty = !!draft.id && (!base || JSON.stringify(editVersion(base)) !== JSON.stringify(draft));
  useInspectorDirty("assessment-library/" + draft.id, dirty);
  const history = library.versions.filter(v => v.id === draft.id).reverse();
  const authored = draft.customChecks ?? [];
  const rules = profileChecks(draft.release, authored);
  const included = rules.filter(r => draft.checks.includes(r.id));
  const invalid = included.find(r => {
    const value = draft.overrides[r.id]?.threshold;
    return value !== undefined && (!r.threshold || !Number.isInteger(value) || value < r.threshold.min || value > r.threshold.max);
  });
  const updated = draft.release !== currentRelease.profile.version;
  const counts = { Checks: draft.checks.length, "Custom checks": authored.length,
    Exceptions: draft.exceptions.length, Versions: history.length, Updates: Number(updated) };
  const stale = history[0]?.version !== base?.version;

  function select(version?: ProfileVersion) {
    setBase(version);
    change(editVersion(version ?? template));
    setPage("Checks");
    setBuilder(undefined);
    setDialog(null);
  }
  function editCheck(check = startCheck("registrations", true)) {
    if (!draft.id) return setDialog("new-check");
    setPage("Custom checks");
    setBuilder(check);
  }
  function saveCheck(check: CustomCheck) {
    const existing = authored.some(c => c.id === check.id);
    const customChecks = [check, ...authored.filter(c => c.id !== check.id)];
    change({ ...draft, customChecks, checks: existing ? draft.checks : [check.id, ...draft.checks] });
    setBuilder(undefined);
  }
  function exception(controlId: string, entry?: ProfileException) {
    setDialog(entry ?? { controlId, tenantId: "", reason: "", owner: "", expires: "" });
  }
  function profileButton(p: ProfileDraft, saved?: ProfileVersion) {
    const active = draft.id === p.id;
    const current = active ? draft : p;
    return <button type="button" key={p.id} disabled={!!builder} aria-current={active ? "page" : undefined} title={current.name}
      onClick={() => { if (!active) requestLeave(() => select(saved)); }}>
      <Icon name="Profile" />
      <span>{current.name}<small>{!current.id ? "Built in" : active && dirty ? "Draft" : "v" + saved?.version} · {current.checks.length} {current.checks.length === 1 ? "check" : "checks"}
        {current.release !== currentRelease.profile.version && <b className="profile-flag"> · Update</b>}</small></span>
    </button>;
  }

  return <section className="profile-library" aria-label="Assessment library">
    <PageHeader title="Assessment library" platformChips={false} actions={builder ?
      <span className="custom-profile" title={draft.name}>Profile · {draft.name || "Untitled"}</span> : <>
      <button className="axis-btn" disabled={!!library.error || stale} onClick={() => editCheck()}>+ New custom check</button>
      <button className={"axis-btn" + (!draft.id ? " axis-btn-primary" : "")} disabled={dirty || !!library.error}
        title={dirty ? "Save or discard this draft first" : undefined} onClick={() => setDialog("new")}>+ New profile</button>
      {!!draft.id && <button className="axis-btn axis-btn-primary" disabled={!dirty || !!invalid || !draft.checks.length ||
        !draft.name.trim() || !!library.error || stale} onClick={() => setDialog("save")}>Save version</button>}
    </>} />
    {library.error && <p className="tenant-issue" role="alert">{library.error}</p>}
    {stale && <p className="tenant-issue" role="alert">Another window changed this profile. Reopen the latest version before saving.
      {" "}<button className="axis-link" onClick={() => requestLeave(() => select(history[0]))}>Reload profile</button></p>}
    <div className="profile-layout">
      <aside className="profile-rail" aria-label="Profiles">
        <div className="axis-kicker">Profiles</div>
        {!!draft.id && !base && profileButton(draft)}
        {heads.map(v => profileButton(v, v))}
        {profileButton(template)}
        <div className="axis-kicker">Manage profile</div>
        {(Object.keys(counts) as Page[]).map(name => <button key={name} aria-pressed={page === name}
          disabled={!!builder || !draft.id && (name === "Versions" || name === "Exceptions")} onClick={() => setPage(name)}>
          <Icon name={name} />{name}<small className={name === "Updates" && updated ? "profile-flag" : ""}>{counts[name]}</small>
        </button>)}
        <div className="axis-kicker">Baseline</div>
        <p>Axis Core security<br /><span className="muted">v{draft.release} · {releaseFor(draft.release).controls.length} checks</span></p>
        <p>Axis rules<br /><span className="muted">v{rulesVersion} · {tenantChecks.length} checks</span></p>
        {updated && <button className="axis-link" disabled={!!builder} onClick={() => setPage("Updates")}>Review update →</button>}
      </aside>
      <div className="profile-main">
        {!builder && <div className="profile-line profile-heading">
          <div>
            {draft.id ? <input className="axis-input" maxLength={100} aria-label="Profile name" value={draft.name}
              onChange={e => change({ ...draft, name: e.target.value })} /> : <h2>{draft.name}</h2>}
            <div className="muted">{base && "Version " + base.version + " · "}{profileSources(draft)} · {" "}
              {dirty ? <span className="profile-flag">Unsaved draft</span> : draft.id ? "Saved locally" : "Create a profile to customise these checks"}
            </div>
          </div>
          {dirty && <button className="axis-link" onClick={() => requestLeave(() => select(base ?? heads[0]))}>Discard draft</button>}
          {base && !dirty && <button className="axis-btn" disabled={busy} onClick={() => open(base)}>Open in Assessment →</button>}
        </div>}
        {invalid && <div className="tenant-issue" role="alert">Set a valid threshold for {invalid.title} before saving.</div>}
        {!builder && dirty && !draft.checks.length && <p className="muted">Include at least one check to save a version.</p>}
        {builder ? <CustomCheckBuilder initial={builder} editing={authored.some(c => c.id === builder.id)}
          duplicate={name => rules.some(r => r.id !== builder.id && r.title.toLowerCase() === name.trim().toLowerCase())}
          save={saveCheck} close={() => setBuilder(undefined)} />
        : page === "Custom checks" && !authored.length ? <section className="profile-page">
          <h2>Custom checks</h2>
          <p>Create your own requirements with a read-only evidence source, conditions, severity and remediation.</p>
          <p className="muted">{draft.id ? "Start blank or adapt an example. Preview results with fictional records." :
            "Create a profile to store your checks. The built-in catalogue stays unchanged."}</p>
          <button className="axis-btn" disabled={!!library.error || stale} onClick={() => editCheck()}>
            {draft.id ? "+ New custom check" : "Create profile and check"}</button>
        </section>
        : (page === "Checks" || page === "Custom checks") && <ProfileChecks key={draft.id + draft.release + page}
          draft={draft} change={change} rules={rules} tenants={tenants} exception={exception}
          customOnly={page === "Custom checks"} editCheck={editCheck} removeCheck={setRemoveCheck} />}
        {page === "Updates" && <BaselineUpdates draft={draft} back={() => setPage("Checks")}
          adopt={next => { change(next); setPage("Checks"); }} />}
        {page === "Exceptions" && <section className="profile-page">
          <div className="profile-line"><h2>Documented exceptions</h2>
            <button className="axis-btn" disabled={!included.length || !tenants.length} onClick={() => exception(included[0].id)}>+ Add exception</button>
          </div>
          <p className="muted">An exception documents accepted risk for one tenant. Checks still run and the original findings remain visible.</p>
          {!tenants.length && <p>Register a tenant to add exceptions.</p>}
          {draft.exceptions.length ? <table className="axis-table">
            <thead><tr><th>Check</th><th>Tenant</th><th>Reason</th><th>Owner</th><th>Through UTC</th><th>Actions</th></tr></thead>
            <tbody>{draft.exceptions.map(e => <tr key={e.controlId + e.tenantId}>
              <td>{rules.find(r => r.id === e.controlId)?.title ?? e.controlId}
                {!draft.checks.includes(e.controlId) && <div className="profile-flag">Excluded from draft</div>}</td>
              <td title={e.tenantId}>{tenants.find(t => t.id === e.tenantId)?.name ?? e.tenantId}</td>
              <td>{e.reason}</td><td>{e.owner}</td><td>{e.expires}{e.expires < today() && <div className="profile-flag">Expired</div>}</td>
              <td><button className="axis-link" disabled={!draft.checks.includes(e.controlId)} onClick={() => exception(e.controlId, e)}>Edit</button>
                <button className="axis-link" onClick={() => setRemove(e)}>Remove</button></td>
            </tr>)}</tbody>
          </table> : <p>No exceptions recorded.</p>}
        </section>}
        {page === "Versions" && <section className="profile-page">
          <h2>Version history</h2>
          <p className="muted">Run the original checks and baseline for any version. Restoring makes a draft and keeps the saved history.</p>
          {history.length ? <table className="axis-table">
            <thead><tr><th>Version</th><th>Saved</th><th>Criteria</th><th>Selection</th><th>Changes</th><th>Actions</th></tr></thead>
            <tbody>{history.map(v => <tr key={v.version}>
              <td>v{v.version}{v.version === base?.version && " · Current"}<div className="muted">{v.name}</div></td>
              <td>{new Date(v.savedAt).toLocaleString()}</td><td>{profileSources(v)}</td>
              <td>{v.checks.length} {v.checks.length === 1 ? "check" : "checks"} · {Object.keys(v.overrides).length} customised · {v.exceptions.length} exceptions</td>
              <td>{v.note}</td>
              <td><button className="axis-link" disabled={dirty || busy} onClick={() => open(v)}>Open in Assessment</button>
                {v.version !== base?.version && <button className="axis-link" disabled={dirty}
                  onClick={() => { change(editVersion(v)); setPage("Checks"); }}>Restore as draft</button>}</td>
            </tr>)}</tbody>
          </table> : <p>Save a version to start this profile’s history.</p>}
        </section>}
      </div>
    </div>
    {(dialog === "new" || dialog === "new-check") && <CreateProfile current={draft} forCheck={dialog === "new-check"}
      names={heads.map(p => p.name)} close={() => setDialog(null)} create={p => {
        setBase(undefined);
        change(p);
        setPage(dialog === "new-check" ? "Custom checks" : "Checks");
        if (dialog === "new-check") setBuilder(startCheck("registrations", true));
        setDialog(null);
      }} />}
    {dialog === "save" && <SaveVersion draft={draft} version={(base?.version ?? 0) + 1} close={() => setDialog(null)}
      publish={async note => select(await library.publish(draft, base?.version ?? 0, note))} />}
    {dialog && typeof dialog === "object" && <ExceptionEditor initial={dialog} entries={draft.exceptions} rules={included}
      tenants={tenants} close={() => setDialog(null)} save={entry => {
        const exceptions = draft.exceptions.includes(dialog) ? draft.exceptions.map(e => e === dialog ? entry : e) : [...draft.exceptions, entry];
        change({ ...draft, exceptions });
        setDialog(null);
      }} />}
    {removeCheck && <ConfirmActionDialog open danger title="Remove custom check from draft?"
      message={"This removes “" + removeCheck.title + "” and its exceptions. Earlier saved versions stay unchanged."}
      confirmLabel="Remove check" onCancel={() => setRemoveCheck(undefined)} onConfirm={() => {
        change({ ...draft, customChecks: authored.filter(c => c.id !== removeCheck.id),
          checks: draft.checks.filter(id => id !== removeCheck.id),
          exceptions: draft.exceptions.filter(e => e.controlId !== removeCheck.id) });
        setRemoveCheck(undefined);
      }} />}
    {remove && <ConfirmActionDialog open danger title="Remove exception from draft?"
      message="The exception will remain in earlier saved versions." confirmLabel="Remove exception"
      onCancel={() => setRemove(undefined)} onConfirm={() => {
        change({ ...draft, exceptions: draft.exceptions.filter(e => e !== remove) });
        setRemove(undefined);
      }} />}
  </section>;
}
