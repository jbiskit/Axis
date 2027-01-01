import { useEffect, useRef, useState } from "react";
import { useNativeDialogDismiss } from "./ui/useDialogDismiss";
import type { useSession } from "../hooks/useSession";
import type { SessionMode, StoredSignIn } from "../types/glance";
import { isAppRegistrationClientId, type SignInApp } from "../lib/loginPrefs";
import { BooleanToggle } from "./workbench/BooleanToggle";
import { SignInLink, sendSignInLink, type SignInAction, type SignInLinkProps } from "./SignInLink";
import { assessmentManifestPermissions, matchesScope, reportPermissions } from "../lib/reportPermissions";
import { permissionChanges, registrationScript, requiredResourceAccessJson } from "../lib/appRegistrationManifest";
import {
  browserLoginCancel, browserLoginStart, forgetStoredSignIn,
  previewTenantConnection, saveTenantConnection,
} from "../lib/tauri";

type Directory = { id: string; name: string };
export type ConnectionRequest = { tenant?: Directory; add?: boolean; edit?: boolean; renew?: StoredSignIn; openClientId?: string; mode?: SessionMode };
type Step = "saved" | "access" | "setup" | "review" | "registered" | "retry";
type CopyKind = "script" | "manifest" | "selected";
const steps = ["access", "setup", "review"];
const access = [
  { mode: "discovery", name: "Discovery", hint: "Audit and report across tenants. Includes mailbox and usage reports. Excludes recovery keys, local passwords and custom scopes." },
  { mode: "read", name: "Read-only", hint: "Inspect settings and devices, including recovery information where permitted. Usage reports are optional." },
  { mode: "admin", name: "Read & Write", hint: "Manage policies, deploy changes and perform device actions. Usage reports are optional." },
] as const;

export function storedSignInLabel(client: StoredSignIn) {
  return access.find(option => option.mode === client.mode)!.name;
}

function message(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function GrantedAccess({ client, granted }: { client: StoredSignIn; granted: string[] | null }) {
  if (!granted) return <p className="tenant-issue">Microsoft did not return a list of granted permissions.</p>;
  const requested = permissionChanges(undefined, client.mode, client.extraScopes).requested.map(s => s.name);
  const difference = (left: string[], right: string[]) =>
    left.filter(name => !right.some(other => name.toLowerCase() === other.toLowerCase()));
  const missing = difference(requested, granted);
  const additional = difference(granted, requested);
  return <section className="connection-diff">
    <strong>Microsoft sign-in permissions</strong>
    {!!missing.length && <div className="tenant-issue">
      <span>Missing ({missing.length})</span><p>{missing.join(", ")}</p>
      <p>Check consent in Entra. Some Axis features may be unavailable.</p>
    </div>}
    {!!additional.length && <div className="tenant-issue">
      <span>Granted beyond this request ({additional.length})</span><p>{additional.join(", ")}</p>
    </div>}
    <details><summary>Granted for this sign-in ({granted.length})</summary><p>{granted.join(", ")}</p></details>
  </section>;
}

function accountDomain(accountName: string | null | undefined): string | null {
  const domain = accountName?.split("@").pop()?.trim();
  if (!accountName?.includes("@") || !domain) return null;
  return domain;
}

function tenantPresentation(clients: StoredSignIn[]): { title: string; detail: string | null } {
  const name = clients.map((client) => client.tenantName?.trim()).find((value) => value);
  const domain =
    clients.map((client) => client.tenantDomain?.trim()).find((value) => value) ||
    clients.map((client) => accountDomain(client.accountName)).find((value) => value);
  if (name && domain && name.localeCompare(domain, undefined, { sensitivity: "accent" }) !== 0) {
    return { title: name, detail: domain };
  }
  if (name) return { title: name, detail: null };
  if (domain) return { title: domain, detail: null };
  return { title: "Saved tenant", detail: null };
}

function groupStoredSignIns(clients: StoredSignIn[]): Array<{
  key: string;
  title: string;
  detail: string | null;
  clients: StoredSignIn[];
}> {
  const groups = new Map<string, StoredSignIn[]>();
  for (const client of clients) {
    const key = client.tenantId?.trim().toLowerCase() || client.tenantDomain?.trim() || client.clientId;
    const group = groups.get(key) ?? [];
    group.push(client);
    groups.set(key, group);
  }
  return [...groups.entries()]
    .map(([key, grouped]) => {
      const presentation = tenantPresentation(grouped);
      return {
        key,
        title: presentation.title,
        detail: presentation.detail,
        clients: [...grouped].sort((left, right) => {
          const mode = Number(left.mode === "admin") - Number(right.mode === "admin");
          if (mode !== 0) return mode;
          return Number(left.graphCommandLine) - Number(right.graphCommandLine);
        }),
      };
    })
    .sort((left, right) => left.title.localeCompare(right.title));
}

export function TenantConnections({ request, accounts, tenants, currentClientId, onOpen, onSaved, onActiveChanged, onRemoved, onClose }: {
  request: ConnectionRequest;
  accounts: StoredSignIn[];
  tenants: Directory[];
  currentClientId: string | null;
  onOpen: ReturnType<typeof useSession>["useStored"];
  onSaved: (client: StoredSignIn) => boolean;
  onActiveChanged: (client: StoredSignIn) => Promise<void>;
  onRemoved: (client: StoredSignIn) => void;
  onClose: () => void;
}) {
  const { tenant } = request;
  const available = tenant ? accounts.filter(a => a.tenantId?.trim().toLowerCase() === tenant.id) : accounts;
  const initial = request.edit && available.length === 1 ? available[0] : null;
  const [step, setStep] = useState<Step>(initial || request.add || !available.length ? "access" : "saved");
  const [mode, setMode] = useState<SessionMode>(initial?.mode ?? request.mode ?? "discovery");
  const [signInApp, setSignInApp] = useState<SignInApp>(initial?.graphCommandLine ? "graph" : "registration");
  const [clientId, setClientId] = useState(initial?.clientId ?? "");
  const [extraScopes, setExtraScopes] = useState(initial?.extraScopes.join(" ") ?? "");
  const [copied, setCopied] = useState<CopyKind | null>(null);
  const [manualCopy, setManualCopy] = useState("");
  const [busy, setBusy] = useState<"opening" | "browser" | "saving" | "removing" | null>(null);
  const [error, setError] = useState("");
  const [removing, setRemoving] = useState<string | null>(null);
  const [preview, setPreview] = useState<StoredSignIn | null>(null);
  const [granted, setGranted] = useState<string[] | null>(null);
  const [renewing, setRenewing] = useState<StoredSignIn | null>(null);
  const [editing, setEditing] = useState<StoredSignIn | null>(initial);
  const [link, setLink] = useState<SignInLinkProps | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const attempt = useRef(0);
  const flow = useRef<string | null>(null);
  const active = (client: StoredSignIn) => client.clientId.toLowerCase() === currentClientId?.toLowerCase();
  const existing = accounts.find(a => signInApp === "graph" ? a.graphCommandLine : a.clientId.toLowerCase() === clientId.trim().toLowerCase());
  const conflict = !editing && existing && (active(existing) || (tenant && existing.tenantId && existing.tenantId.toLowerCase() !== tenant.id));
  const previous = accounts.find(a => a.clientId.toLowerCase() === preview?.clientId.toLowerCase());
  const registered = tenants.find(t => t.id === preview?.tenantId?.toLowerCase());
  const extras = extraScopes.split(/[,\s]+/).filter(Boolean);
  const requested = (name: string) => extras.some(scope => matchesScope(scope, name));
  const usageReports = requested("Reports.Read.All");
  function setAccess(name: string, enabled: boolean) {
    resetCopy();
    setExtraScopes((enabled ? [...extras, name] : extras.filter(scope => !matchesScope(scope, name))).join(" "));
  }
  const changes = permissionChanges(editing ?? undefined, mode, extras);
  const manualScopes = changes.requested.filter(scope => !scope.id).map(scope => scope.name);
  const selectedCount = changes.requested.length - manualScopes.length;
  const manifestOnly = mode === "read" && signInApp === "registration"
    ? assessmentManifestPermissions.filter(p => !requested(p.name)) : [];
  const editingActive = !!editing && active(editing);

  function discard() {
    attempt.current++;
    if (flow.current) void browserLoginCancel(flow.current).catch(() => undefined);
    flow.current = null;
  }

  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    const renew = request.renew;
    const account = available.find(c => c.clientId === request.openClientId);
    const timer = window.setTimeout(() => {
      if (renew) void authorize(renew);
      else if (account) void open(account);
    }, 0);
    return () => { window.clearTimeout(timer); discard(); el.close(); };
  }, []);
  useEffect(() => {
    if (body.current) body.current.scrollTop = 0;
    dialog.current?.querySelector("h2")?.focus();
  }, [step, busy]);

  function resetCopy() {
    setError("");
    setCopied(null);
    setManualCopy("");
  }

  function go(next: Step) {
    setStep(next);
    setRemoving(null);
    resetCopy();
  }

  function startSetup(client?: StoredSignIn) {
    setEditing(client ?? null);
    setRenewing(null);
    setPreview(null);
    setMode(client?.mode ?? request.mode ?? "discovery");
    setSignInApp(client?.graphCommandLine ? "graph" : "registration");
    setClientId(client?.clientId ?? "");
    setExtraScopes(client?.extraScopes.join(" ") ?? "");
    go("access");
  }

  async function authorize(saved?: StoredSignIn, action?: SignInAction) {
    const id = saved?.clientId ?? editing?.clientId ?? (signInApp === "registration" ? clientId.trim() : null);
    if (id !== null && !isAppRegistrationClientId(id)) {
      setError("Enter the Application (client) ID from the Entra app registration.");
      return;
    }
    const generation = ++attempt.current;
    const accessMode = saved?.mode ?? mode;
    const scopes = saved?.extraScopes.join(" ") ?? extraScopes;
    setError("");
    setRenewing(saved ?? null);
    setCopied(null);
    setManualCopy("");
    setLink(null);
    setBusy("browser");
    try {
      const start = await browserLoginStart(accessMode, accessMode === "discovery" ? "" : scopes, id);
      if (attempt.current !== generation) {
        await browserLoginCancel(start.flowId);
        return;
      }
      flow.current = start.flowId;
      const initial = action ? await sendSignInLink(start.authorizeUrl, action) : "ready";
      if (attempt.current !== generation) return;
      setLink({ url: start.authorizeUrl, initial });
      const connection = await previewTenantConnection(
        start.flowId, tenant?.id ?? saved?.tenantId ?? editing?.tenantId ?? null, saved ? null : editing?.clientId ?? null,
      );
      if (attempt.current !== generation) return;
      setLink(null);
      setPreview(connection);
      setGranted(connection.grantedScopes);
      go("review");
      setBusy(null);
    } catch (error) {
      if (attempt.current !== generation) return;
      discard();
      setLink(null);
      setBusy(null);
      setError(message(error));
    }
  }

  async function open(client: StoredSignIn) {
    const generation = attempt.current;
    setBusy("opening");
    setError("");
    try {
      const renewal = await onOpen(client);
      if (attempt.current !== generation) return;
      if (renewal) {
        setEditing(null);
        go("saved");
        await authorize({ ...client, ...renewal });
      } else {
        setBusy(null);
      }
    } catch (error) {
      setBusy(null);
      setError(message(error));
    }
  }

  async function forget(client: StoredSignIn) {
    setBusy("removing");
    setError("");
    try {
      await forgetStoredSignIn(client.clientId);
      onRemoved(client);
      setRemoving(null);
    } catch (error) {
      setError(message(error));
    } finally {
      setBusy(null);
    }
  }

  async function save() {
    if (!preview) return;
    setBusy("saving");
    try {
      const saved = step === "retry" ? preview : await saveTenantConnection(flow.current!, !!previous);
      flow.current = null;
      setPreview(saved);
      const synced = onSaved(saved);
      if (editingActive) {
        await onActiveChanged(saved);
      } else {
        go(synced ? "registered" : "retry");
      }
    } catch (error) {
      discard();
      go(renewing ? "saved" : "setup");
      setError(message(error));
    } finally {
      setBusy(null);
    }
  }

  async function copyRegistration(kind: CopyKind) {
    setError("");
    setCopied(null);
    setManualCopy("");
    let contents = "";
    try {
      contents = kind === "script" ? registrationScript(mode, extras, tenant?.id, editing ?? undefined)
        : requiredResourceAccessJson(mode, usageReports, extras, kind === "manifest" && manifestOnly.length > 0);
      await navigator.clipboard.writeText(contents);
      setCopied(kind);
    } catch (error) {
      if (contents) setManualCopy(contents);
      else setError(message(error));
    }
  }

  const canCancel = busy === "browser" || !busy;
  const dirty = step === "review" || ((step === "access" || step === "setup") && (
    mode !== (editing?.mode ?? request.mode ?? "discovery") ||
    signInApp !== (editing?.graphCommandLine ? "graph" : "registration") ||
    clientId !== (editing?.clientId ?? "") || extraScopes !== (editing?.extraScopes.join(" ") ?? "")
  ));
  const { requestDismiss, confirmation, dialogProps } = useNativeDialogDismiss(dialog, onClose, dirty, !canCancel);
  const manifestButton = <>
    <button className="axis-btn" onClick={() => void copyRegistration("manifest")}>
      Copy manifest ({selectedCount + manifestOnly.length})
    </button>
    {!!manifestOnly.length && <button className="axis-btn" onClick={() => void copyRegistration("selected")}>
      Copy selected only ({selectedCount})
    </button>}
    {copied === "manifest" && <span role="status">Manifest copied</span>}
    {copied === "selected" && <span role="status">Selected permissions copied</span>}
  </>;
  const manifestNote = <>
    {!!manifestOnly.length && <div className="login-preset-hint">
      <strong>Copy manifest</strong> also includes {manifestOnly.map(p => p.label).join(", ")}.
      {" "}The sign-in and script use only selected permissions.{" "}
      <button className="axis-btn" onClick={() => {
        resetCopy();
        setExtraScopes([...extras, ...manifestOnly.map(p => p.name)].join(" "));
      }}>Add to sign-in ({manifestOnly.length})</button>
    </div>}
    {!!manualScopes.length && <p className="tenant-issue">
      The manifest omits scopes with unknown IDs. Add these in Entra or use the script to resolve them.
      {" "}{manualScopes.join(", ")}
    </p>}
  </>;
  const title = step === "saved" ? tenant?.name ?? "Saved sign-ins"
    : step === "registered" ? "Connection saved" : step === "retry" ? "Finish adding this tenant"
    : renewing && step === "review" ? "Review renewed sign-in"
    : editing ? "Edit permissions"
    : tenant ? "Add connection" : "Add tenant";
  return (
    <dialog className="axis-modal tenant-connections" ref={dialog} aria-labelledby="connection-heading"
      {...dialogProps}>
      {confirmation}
      <header>
        <p className="axis-kicker">Portfolio / Tenants</p>
        <h2 id="connection-heading" tabIndex={-1}>{title}</h2>
        {editing ? <p className="muted">{editing.tenantName || editing.tenantDomain || editing.tenantId}
          {editing.accountName && " · " + editing.accountName} · {storedSignInLabel(editing)}</p>
          : tenant && <p className="muted">{step === "saved" ? "" : tenant.name + " · "}{tenant.id}</p>}
        {steps.includes(step) && !renewing && <ol className="connection-steps" aria-label={editing ? "Edit permissions progress" : "Add tenant progress"}>
          {["Choose access", "Connect", "Review"].map((label, i) =>
            <li key={label} aria-current={steps[i] === step ? "step" : undefined}>
              <span>{i + 1}</span>{editing && i === 1 ? "Update access" : label}
            </li>)}
        </ol>}
      </header>
      <div className="connection-body" ref={body}>
        {busy && <div className="connection-progress">
          <strong role="status">{busy === "opening" ? "Opening tenant…" : busy === "removing" ? "Removing sign-in…"
            : busy === "saving" ? "Saving connection…" : link ? "Finish signing in with Microsoft" : "Preparing sign-in…"}</strong>
          {busy === "browser" && renewing && <p>Renewing {storedSignInLabel(renewing)} access
            {" · "}{renewing.tenantName || renewing.tenantDomain || renewing.tenantId || renewing.clientId}
            {renewing.accountName && " · " + renewing.accountName}</p>}
          {busy === "browser" && link && <SignInLink {...link} />}
        </div>}
        {!busy && step === "saved" && <>
          <p className="muted">{request.edit ? "Choose the connection whose permissions you want to edit." : available.length
            ? "Choose a saved sign-in to open its workspace." + (currentClientId ? " This will switch your active session." : "")
            : "Sign-in removed. You can add a new connection at any time."}</p>
          {groupStoredSignIns(available).map(group => (
            <article className="login-saved-tenant" key={group.key}>
              {!tenant && <header>
                <h3 className="login-saved-tenant-name">{group.title}</h3>
                <p className="login-saved-tenant-domain">{[group.detail, group.clients[0].tenantId].filter(Boolean).join(" · ")}</p>
              </header>}
              <ul className="login-saved-list">
                {group.clients.map(client => (
                  <li key={client.clientId}>
                    <div className="login-saved-copy">
                      <strong className="login-saved-name">{storedSignInLabel(client)}</strong>
                      <p className="login-saved-meta">{client.graphCommandLine ? "Microsoft Graph" : "App registration"}
                        {client.accountName && " · " + client.accountName}</p>
                      <p className="login-saved-id mono-code">{client.clientId}</p>
                    </div>
                    {removing === client.clientId ? <div className="connection-forget">
                        <p>Remove this sign-in from Credential Manager? The tenant stays in Portfolio.</p>
                        <button className="axis-btn" onClick={() => setRemoving(null)}>Keep</button>{" "}
                        <button className="axis-btn axis-btn-danger" onClick={() => void forget(client)}>Remove sign-in</button>
                      </div> : <div className="login-saved-actions">
                        {active(client) ? <strong className="tenant-current">Current</strong>
                          : !request.edit && <button className="axis-btn axis-btn-primary" onClick={() => void open(client)}>Open overview</button>}
                        {client.tenantId && <button className="axis-btn" onClick={() => startSetup(client)}>Edit permissions</button>}
                        {!active(client) && !request.edit && <>
                          <button className="axis-btn" onClick={() => void authorize(client)}>Renew</button>
                          <button className="axis-btn" onClick={() => setRemoving(client.clientId)}>Remove</button>
                        </>}
                      </div>}
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </>}
        {!busy && step === "access" && <>
          <p>{editing ? "Choose the access and reporting permissions to request for this connection."
            : (tenant ? "Choose access for this tenant." : "Choose what Axis can do in the new tenant.") +
              " You can save a separate app registration for each access level."}</p>
          <fieldset className="connection-access">
            <legend>Access level</legend>
            {access.map(option => <label key={option.mode}>
              <input type="radio" name="connection-mode" checked={mode === option.mode}
                onChange={() => { resetCopy(); setMode(option.mode); }} />
              <span><strong>{option.name}</strong><span className="muted">{option.hint}</span></span>
            </label>)}
          </fieldset>
          {mode !== "discovery" && <>
            <div className="tenant-tools">
              <BooleanToggle ariaLabel="Mailbox and usage reports" checked={usageReports}
                onChange={enabled => setAccess("Reports.Read.All", enabled)} />
              Mailbox and usage reports <span className="muted">Reports.Read.All</span>
            </div>
            <details className="login-extras-details">
              <summary>Additional report permissions ({reportPermissions.filter(p => requested(p.name)).length})</summary>
              <p className="login-preset-hint">Choose only the reports this connection needs. Administrator consent, a service role or a licence may also be required.</p>
              {reportPermissions.map(({ name, label }) => <div className="tenant-tools" key={name}>
                <BooleanToggle ariaLabel={label} checked={requested(name)} onChange={enabled => setAccess(name, enabled)} />
                {label} <span className="muted">{name}</span>
              </div>)}
            </details>
            <details className="login-extras-details" open={editing && manualScopes.length ? true : undefined}>
              <summary>Optional extra Graph scopes</summary>
              <label className="login-extras">Extra scopes
                <textarea className="axis-input login-extras-input" rows={3} spellCheck={false}
                  placeholder="Separate scopes with commas, spaces or new lines"
                  value={extraScopes} onChange={event => { resetCopy(); setExtraScopes(event.target.value); }} />
              </label>
              <p className="login-preset-hint">The registration script includes custom Graph scopes. For manual setup, add them separately in Entra.</p>
            </details>
          </>}
          {editing && <div className="connection-guide">
            <div className="tenant-tools">{manifestButton}</div>
            <p className="login-preset-hint">Merge the copied <code>requiredResourceAccess</code> block into your app registration. Keep unrelated API permissions.</p>
            {manifestNote}
          </div>}
        </>}
        {!busy && step === "setup" && editing && <>
          <dl className="connection-review">
            <dt>Directory ID</dt><dd className="mono-code">{editing.tenantId}</dd>
            <dt>Client ID</dt><dd className="mono-code">{editing.clientId}</dd>
            <dt>Axis access</dt><dd>{storedSignInLabel(editing)} → {access.find(a => a.mode === mode)!.name}</dd>
          </dl>
          <section className="connection-diff">
            <strong>Changes to the saved request</strong>
            {!changes.added.length && !changes.removed.length && <p>No changes to requested Graph permissions.</p>}
            {!!changes.added.length && <div><span>Add ({changes.added.length})</span>
              <p>{changes.added.map(s => s.name).join(", ")}</p></div>}
            {!!changes.removed.length && <div><span>Remove ({changes.removed.length})</span>
              <p>{changes.removed.map(s => s.name).join(", ")}</p></div>}
            <details><summary>All requested Graph permissions ({changes.requested.length})</summary>
              <p>{changes.requested.map(s => s.name).join(", ")}</p>
            </details>
          </section>
          <div className="connection-guide">
            <strong>{editing.graphCommandLine ? "Microsoft Graph" : "Update the existing registration"}</strong>
            <div className="tenant-tools">
              {manifestButton}
              {!editing.graphCommandLine && <button className="axis-btn" onClick={() => void copyRegistration("script")}>Copy update script</button>}
              {copied === "script" && <span role="status">Script copied</span>}
            </div>
            {editing.graphCommandLine
              ? <p className="login-preset-hint">Sign in again to change the scopes requested from the shared app.
                Use the manifest for a separate app registration.</p>
              : <p className="login-preset-hint">Copy the <code>requiredResourceAccess</code> block to merge into the Entra manifest.
                Keep unrelated permissions and API entries. Or run the update script in Azure Cloud Shell (PowerShell) to review and apply changes.
                Review admin consent in Entra, then sign in below.</p>}
            {manifestNote}
          </div>
          <p className="axis-alert axis-alert-warning">Removing a requested permission does not revoke consent.
            Review existing grants in Entra. Cancelling in Axis leaves any changes you made in Entra in place.</p>
        </>}
        {!busy && step === "setup" && !editing && <>
          <p>Connect with <strong>{access.find(a => a.mode === mode)!.name}</strong> access.
            {" "}Use a separate app registration for each tenant to keep their sign-ins available.</p>
          <fieldset className="login-preset">
            <legend>Application</legend>
            {(["registration", "graph"] as const).map(app =>
              <label key={app} className={signInApp === app ? "is-active" : ""}>
                <input type="radio" name="connection-app" checked={signInApp === app}
                  onChange={() => { setSignInApp(app); resetCopy(); }} />
                {app === "registration" ? "App registration" : "Microsoft Graph"}
              </label>)}
          </fieldset>
          {signInApp === "registration" ? <>
            <div className="connection-guide">
              <div className="tenant-tools">
                <strong>New app registration</strong>
                <button className="axis-btn" onClick={() => void copyRegistration("script")}>Copy registration script</button>
                {copied === "script" && <span role="status">Script copied</span>}
              </div>
              <p className="login-preset-hint">Paste into Azure Cloud Shell (PowerShell) in the tenant’s browser window.
                Check the directory, confirm creation, then grant admin consent in Entra and paste the client ID below.</p>
            </div>
            <details className="connection-guide">
              <summary>Set up manually in Entra</summary>
              <ol className="login-steps">
                <li>
                  In the{" "}
                  <a
                    href="https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade"
                    className="axis-link"
                  >
                    Entra admin center
                  </a>
                  , open App registrations and choose New registration.
                </li>
                <li>
                  Name it Axis. Choose “Accounts in this organizational directory only”, then
                  Register.
                </li>
                <li>
                  Open Authentication, add a platform, and choose Mobile and desktop applications.
                  Add the redirect URI <code className="mono-code">http://localhost</code>. Set
                  Allow public client flows to Yes, and save. Do not add a client secret.
                </li>
                <li>
                  Open Manifest, replace the{" "}
                  <code className="mono-code">requiredResourceAccess</code> block with the copied
                  JSON, and save.
                </li>
                <li>On API permissions, grant admin consent.</li>
                <li>On Overview, copy the Application (client) ID into the field below.</li>
              </ol>
              <div className="tenant-tools">{manifestButton}</div>
              {manifestNote}
            </details>
            <label className="login-field">
              Application (client) ID
              <input className="axis-input" spellCheck={false} autoComplete="off"
                placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" value={clientId}
                onChange={event => { setClientId(event.target.value); resetCopy(); }} />
            </label>
          </> : <p className="muted">Microsoft Graph Command Line Tools uses a shared application ID.
            Axis can keep one saved sign-in for this app. Discovery requires a token limited to its read permissions.</p>}
          {existing && <p className="axis-alert axis-alert-warning">
            This app is saved for {existing.tenantName || existing.tenantDomain || existing.tenantId || existing.accountName || "another connection"} ({storedSignInLabel(existing)}).
            {active(existing) ? " Use Edit permissions on the current connection or choose another registration."
              : conflict ? " Use another app registration for this tenant." : " Only this tenant can renew the saved connection."}
          </p>}
          <p className="muted">Copy the sign-in URL to use a specific browser profile, or sign in with your default browser.
            You’ll review the Microsoft account and directory before saving.</p>
        </>}
        {manualCopy && <label className="login-field">
          Clipboard unavailable. Select the text below and copy it manually.
          <textarea className="axis-input mono-code" readOnly rows={5} value={manualCopy}
            onFocus={event => event.currentTarget.select()} onClick={event => event.currentTarget.select()} />
        </label>}
        {!busy && preview && (step === "review" || step === "registered" || step === "retry") && <>
          {step === "review" && <p>{editing ? "Confirm the account and new access for this connection." : registered
            ? "This tenant is already in Portfolio. Its tags and inventory will be kept."
            : "Check the directory and account before adding this tenant to Portfolio."}</p>}
          {step === "registered" && <p role="status">The tenant is available in Portfolio. Open its workspace now or stay in Tenants.</p>}
          {step === "retry" && <p className="axis-alert axis-alert-warning" role="alert">
            The sign-in was saved in Credential Manager, but the local registry could not be updated.
            Check desktop storage and retry, or import the saved tenant later.
          </p>}
          <dl className="connection-review">
            <dt>Tenant</dt><dd>{preview.tenantName || registered?.name || preview.tenantDomain || "Name unavailable"}</dd>
            {preview.tenantDomain && <><dt>Domain</dt><dd>{preview.tenantDomain}</dd></>}
            <dt>Directory ID</dt><dd className="mono-code">{preview.tenantId}</dd>
            <dt>Account</dt><dd>{preview.accountName || "Not provided by Microsoft"}</dd>
            <dt>Application</dt><dd>{preview.graphCommandLine ? "Microsoft Graph" : "App registration"}
              <div className="mono-code muted">{preview.clientId}</div></dd>
            <dt>Axis access</dt><dd>{storedSignInLabel(preview)}</dd>
            {!!preview.extraScopes.length && <><dt>Extra scopes</dt><dd>{preview.extraScopes.join(", ")}</dd></>}
          </dl>
          {step === "review" && <GrantedAccess client={preview} granted={granted} />}
          {step === "review" && previous && !editing && <p className="axis-alert axis-alert-warning">
            Updating this app replaces its saved {storedSignInLabel(previous)} sign-in
            {previous.accountName && " for " + previous.accountName}. Use a different app registration to keep both.
          </p>}
          {step === "review" && <p className="muted">Axis will save this sign-in in Windows Credential Manager.
            {editingActive ? " Axis will reload the current session with the new access."
              : currentClientId && " Your current workspace stays open."}</p>}
        </>}
      </div>
      {error && <p className="axis-alert axis-alert-warning" role="alert">{error}</p>}
      <footer>
        {busy === "browser" && <button className="axis-btn" onClick={() => { discard(); setLink(null); setBusy(null); }}>Stop waiting</button>}
        {!busy && (step === "setup" || step === "review" || (step === "access" && !request.add && !initial && !!available.length)) &&
          <button className="axis-btn" onClick={() => {
            discard();
            setPreview(null);
            go(step === "setup" ? "access" : step === "review" && !renewing ? "setup" : "saved");
            if (step === "access" || renewing) setEditing(null);
            setRenewing(null);
          }}>Back</button>}
        <span />
        {canCancel && <button className="axis-btn" onClick={requestDismiss}>
          {step === "registered" ? "Stay in Tenants" : step === "saved" || step === "retry" ? "Close" : "Cancel"}
        </button>}
        {!busy && step === "saved" && !request.edit && <button className="axis-btn" onClick={() => startSetup()}>
          {tenant ? "+ Add connection" : "+ Add tenant"}
        </button>}
        {!busy && step === "access" && <button className="axis-btn axis-btn-primary" onClick={() => go("setup")}>Continue</button>}
        {!busy && step === "setup" && <>
          <button className="axis-btn" disabled={!!conflict} onClick={() => void authorize(undefined, "open")}>
            Sign in with Microsoft
          </button>
          <button className="axis-btn axis-btn-primary" disabled={!!conflict} onClick={() => void authorize(undefined, "copy")}>
            Copy sign-in URL
          </button>
        </>}
        {!busy && (step === "review" || step === "retry") && <button className="axis-btn axis-btn-primary" onClick={() => void save()}>
          {step === "retry" ? "Retry registration" : editingActive ? "Save and reload session" : editing ? "Save changes"
            : previous ? "Update saved sign-in" : registered ? "Save connection" : "Add tenant"}
        </button>}
        {!busy && step === "registered" && preview && <button className="axis-btn axis-btn-primary"
          onClick={() => void open(preview)}>Open tenant</button>}
      </footer>
    </dialog>
  );
}
