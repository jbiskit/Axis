import { useCallback, useEffect, useState } from "react";
import { READ_ONLY_WRITE_HINT, useReadOnly } from "../lib/readOnly";
import { navigate } from "../lib/route";
import {
  assignObjectAssignments,
  assignRemoteHelpRole,
  createRemoteHelpApp,
  createRemoteHelpRole,
  fetchRemoteHelpStatus,
  remoteHelpAppBody,
  searchDirectoryGroups,
  updateRemoteHelpSettings,
  type RemoteHelpSettings,
  type RemoteHelpStatus,
} from "../lib/tauri";
import type { DirectoryGroup } from "../types/inventory";
import { PageHeader } from "./ui/PageChrome";
import { BooleanToggle } from "./workbench/BooleanToggle";

type StepId = "settings" | "app" | "helpers" | "review";
const STEPS: { id: StepId; label: string }[] = [
  { id: "settings", label: "Settings" },
  { id: "app", label: "Windows app" },
  { id: "helpers", label: "Helpers" },
  { id: "review", label: "Review" },
];

// Remote Help helper permissions from Learn (Remote Help > Plan); mirrors HELPER_ACTIONS in axis-sdk.
const HELPER_ACTIONS = [
  "Microsoft.Intune_RemoteTasks_RequestRemoteAssistance",
  "Microsoft.Intune_RemoteAssistance_Read",
  "Microsoft.Intune_RemoteAssistanceApp_ViewScreen",
  "Microsoft.Intune_RemoteAssistanceApp_TakeFullControl",
  "Microsoft.Intune_RemoteAssistanceApp_Elevation",
];

type GraphCall = { key: string; method: string; path: string; body: unknown };

function GroupSearch({
  label,
  value,
  onPick,
}: {
  label: string;
  value: DirectoryGroup | null;
  onPick: (group: DirectoryGroup | null) => void;
}) {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<DirectoryGroup[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const text = query.trim();
    if (text.length < 2) {
      setHits([]);
      setError(null);
      return;
    }
    let cancel = false;
    const timer = window.setTimeout(() => {
      void searchDirectoryGroups(text)
        .then((response) => {
          if (cancel) return;
          setHits(response.groups);
          setError(response.error);
        })
        .catch((err: unknown) => !cancel && setError(err instanceof Error ? err.message : String(err)));
    }, 300);
    return () => {
      cancel = true;
      window.clearTimeout(timer);
    };
  }, [query]);

  if (value) {
    return (
      <div className="device-field">
        {label}
        <div style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
          <strong>{value.displayName}</strong>
          <button type="button" className="axis-btn axis-btn-ghost" onClick={() => onPick(null)}>
            Change
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="stack" style={{ gap: "0.35rem" }}>
      <label className="device-field">
        {label}
        <input
          className="axis-input"
          value={query}
          placeholder="Type at least 2 characters…"
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>
      {error ? <p className="muted" style={{ color: "var(--axis-danger)" }}>{error}</p> : null}
      {hits.length > 0 ? (
        <ul className="assignment-hits">
          {hits.map((group) => (
            <li key={group.id} className="assignment-hit">
              <button type="button" className="assignment-hit-name assignment-hit-pick" onClick={() => onPick(group)}>
                <span>{group.displayName}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function SettingRow({
  label,
  help,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  help: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div style={{ display: "flex", gap: "0.75rem", alignItems: "flex-start", justifyContent: "space-between" }}>
      <div>
        <strong>{label}</strong>
        <p className="muted" style={{ margin: "0.15rem 0 0", fontSize: "0.8rem" }}>
          {help}
        </p>
      </div>
      <BooleanToggle checked={checked} disabled={disabled} ariaLabel={label} onChange={onChange} />
    </div>
  );
}

export function GetStartedRemoteHelpView() {
  const readOnly = useReadOnly();
  const [status, setStatus] = useState<RemoteHelpStatus | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [step, setStep] = useState<StepId>("settings");

  const [settings, setSettings] = useState<RemoteHelpSettings>({
    remoteAssistanceState: "enabled",
    allowSessionsToUnenrolledDevices: false,
    blockChat: false,
  });
  const [createApp, setCreateApp] = useState(true);
  const [packageId, setPackageId] = useState("");
  const [appGroup, setAppGroup] = useState<DirectoryGroup | null>(null);
  const [roleMode, setRoleMode] = useState<"none" | "existing" | "custom">("none");
  const [existingRoleId, setExistingRoleId] = useState("");
  const [roleName, setRoleName] = useState("Remote Help helper");
  const [helperGroup, setHelperGroup] = useState<DirectoryGroup | null>(null);

  const [appBody, setAppBody] = useState<Record<string, unknown> | null>(null);
  const [appBodyError, setAppBodyError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Writes that already succeeded, so a retry after a failure skips them.
  const [done, setDone] = useState<Record<string, string>>({});
  const [finished, setFinished] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    setLoadError(null);
    void fetchRemoteHelpStatus()
      .then((response) => {
        setStatus(response.value);
        setLoadError(response.error);
        const value = response.value;
        if (!value) return;
        if (value.settings) setSettings(value.settings);
        setCreateApp(value.apps.length === 0);
        setPackageId((current) => current || value.packages.find((pkg) => /x64/i.test(pkg.branchDisplayName))?.id || value.packages[0]?.id || "");
        setExistingRoleId((current) => current || value.roles[0]?.id || "");
      })
      .catch((err: unknown) => setLoadError(err instanceof Error ? err.message : String(err)))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const appExists = (status?.apps.length ?? 0) > 0;
  const willCreateApp = createApp && !appExists && Boolean(packageId);
  const unlicensed = status?.licensed === false;

  useEffect(() => {
    if (step !== "review" || !willCreateApp || done.app) return;
    setAppBody(null);
    setAppBodyError(null);
    void remoteHelpAppBody(packageId)
      .then((response) => {
        setAppBody(response.value);
        setAppBodyError(response.error);
      })
      .catch((err: unknown) => setAppBodyError(err instanceof Error ? err.message : String(err)));
  }, [step, willCreateApp, packageId, done.app]);

  const roleId = roleMode === "existing" ? existingRoleId : done.role ?? "{new role id}";
  const calls: GraphCall[] = [
    {
      key: "settings",
      method: "PATCH",
      path: "/beta/deviceManagement/remoteAssistanceSettings",
      body: { "@odata.type": "#microsoft.graph.remoteAssistanceSettings", ...settings },
    },
  ];
  if (willCreateApp) {
    calls.push({
      key: "app",
      method: "POST",
      path: "/beta/deviceAppManagement/mobileApps",
      body: appBody ?? (appBodyError ? `Could not build the app body: ${appBodyError}` : "Loading the catalog app details…"),
    });
  }
  // Only a new app is assigned: /assign replaces every assignment an existing app has.
  const assignAppTo = willCreateApp ? appGroup : null;
  if (assignAppTo) {
    calls.push({
      key: "appAssign",
      method: "POST",
      path: `/beta/deviceAppManagement/mobileApps/${done.app ?? "{new app id}"}/assign`,
      body: {
        mobileAppAssignments: [
          {
            "@odata.type": "#microsoft.graph.mobileAppAssignment",
            intent: "required",
            target: { "@odata.type": "#microsoft.graph.groupAssignmentTarget", groupId: assignAppTo.id },
          },
        ],
      },
    });
  }
  if (roleMode === "custom") {
    calls.push({
      key: "role",
      method: "POST",
      path: "/beta/deviceManagement/roleDefinitions",
      body: {
        "@odata.type": "#microsoft.graph.deviceAndAppManagementRoleDefinition",
        displayName: roleName.trim(),
        rolePermissions: [{ resourceActions: [{ allowedResourceActions: HELPER_ACTIONS, notAllowedResourceActions: [] }] }],
        isBuiltIn: false,
      },
    });
  }
  if (roleMode !== "none" && helperGroup) {
    calls.push({
      key: "roleAssign",
      method: "POST",
      path: "/beta/deviceManagement/roleAssignments",
      body: {
        "@odata.type": "#microsoft.graph.deviceAndAppManagementRoleAssignment",
        displayName: `Remote Help helpers - ${helperGroup.displayName}`,
        members: [helperGroup.id],
        scopeType: "allDevicesAndLicensedUsers",
        "roleDefinition@odata.bind": `https://graph.microsoft.com/beta/deviceManagement/roleDefinitions('${roleId}')`,
      },
    });
  }

  const stepProblem =
    step === "app"
      ? createApp && !appExists && !packageId
        ? "Remote Help was not found in the Enterprise App Catalog."
        : null
      : step === "helpers"
        ? roleMode === "none"
          ? null
          : roleMode === "existing" && !existingRoleId
            ? "Pick a role."
            : roleMode === "custom" && !roleName.trim()
              ? "Role name is required."
              : !helperGroup
                ? "Pick the helper group."
                : null
        : step === "review"
          ? unlicensed && settings.remoteAssistanceState === "enabled"
            ? "This tenant has no Remote Help licence (REMOTE_HELP service plan)."
            : willCreateApp && !appBody
              ? appBodyError ?? "Loading the catalog app details…"
              : null
          : null;

  const index = STEPS.findIndex((item) => item.id === step);
  function go(delta: number) {
    const target = STEPS[index + delta];
    if (!target || (delta > 0 && stepProblem)) return;
    setStep(target.id);
  }

  async function run() {
    if (readOnly || busy || stepProblem) return;
    setBusy(true);
    setError(null);
    const next = { ...done };
    try {
      if (!next.settings) {
        setProgress("Saving Remote Help settings…");
        const response = await updateRemoteHelpSettings(settings);
        if (!response.value) throw new Error(`PATCH /deviceManagement/remoteAssistanceSettings\n${response.error ?? "Failed."}`);
        next.settings = "saved";
        setDone({ ...next });
      }
      if (willCreateApp && !next.app) {
        setProgress("Creating the Remote Help app…");
        const response = await createRemoteHelpApp(packageId);
        if (!response.value) throw new Error(`POST /deviceAppManagement/mobileApps\n${response.error ?? "Failed."}`);
        next.app = response.value.id;
        setDone({ ...next });
      }
      const appId = next.app;
      if (assignAppTo && appId && !next.appAssign) {
        setProgress("Assigning the Remote Help app…");
        const result = await assignObjectAssignments({
          kind: "mobileApp",
          id: appId,
          objectOdataType: "#microsoft.graph.win32CatalogApp",
          drafts: [
            {
              targetKind: "group",
              groupId: assignAppTo.id,
              groupName: assignAppTo.displayName,
              groupMembership: assignAppTo.membership,
              intent: "required",
            },
          ],
        });
        if (!result.ok) throw new Error(`POST /deviceAppManagement/mobileApps/${appId}/assign\n${result.error ?? "Failed."}`);
        next.appAssign = "assigned";
        setDone({ ...next });
      }
      if (roleMode === "custom" && !next.role) {
        setProgress("Creating the Remote Help role…");
        const response = await createRemoteHelpRole(roleName);
        if (!response.value) throw new Error(`POST /deviceManagement/roleDefinitions\n${response.error ?? "Failed."}`);
        next.role = response.value.id;
        setDone({ ...next });
      }
      if (roleMode !== "none" && helperGroup && !next.roleAssign) {
        setProgress("Assigning the role to helpers…");
        const response = await assignRemoteHelpRole({
          roleId: roleMode === "existing" ? existingRoleId : next.role ?? "",
          assignmentName: `Remote Help helpers - ${helperGroup.displayName}`.slice(0, 128),
          groupId: helperGroup.id,
        });
        if (!response.value) throw new Error(`POST /deviceManagement/roleAssignments\n${response.error ?? "Failed."}`);
        next.roleAssign = response.value;
        setDone({ ...next });
      }
      setFinished(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setProgress(null);
      setBusy(false);
    }
  }

  const unenrolledHelp =
    "Indicates if sessions to unenrolled devices are allowed for the account. Default value is false.";

  return (
    <div className="stack">
      <PageHeader
        eyebrow="Get Started"
        title="Remote Help"
        description="Turn on Remote Help for the tenant, add the Remote Help app for Windows from the Enterprise App Catalog, and give helpers a role that can start sessions."
      />
      {loading ? <p className="muted">Reading Remote Help settings, licences, apps and roles…</p> : null}
      {loadError ? (
        <div className="axis-alert axis-alert-danger">
          <p style={{ margin: "0 0 0.5rem" }}>{loadError}</p>
          <button type="button" className="axis-btn" onClick={load}>
            Retry
          </button>
        </div>
      ) : null}
      {status?.licenseError ? (
        <div className="axis-alert axis-alert-danger">Could not read licences: {status.licenseError}</div>
      ) : unlicensed ? (
        <div className="axis-alert axis-alert-danger">
          No subscription in this tenant has the Remote Help service plan (REMOTE_HELP). Remote Help needs the
          Remote Help add-on or the Intune Suite for helpers and sharers.
        </div>
      ) : status && status.userPlanStatus !== "Success" ? (
        <div className="axis-alert axis-alert-danger">
          {status.userPlanStatus
            ? `Your account's Remote Help plan (REMOTE_HELP) is ${status.userPlanStatus}, not active yet.`
            : "Your account has no Remote Help licence (REMOTE_HELP)."}{" "}
          Intune's Remote Help service can refuse reads and changes until it is. PendingInput usually means the
          account has no usage location.
        </div>
      ) : null}
      {status ? (
        <div className="axis-panel axis-panel-padded get-started">
          <ol className="get-started-steps">
            {STEPS.map((item, itemIndex) => (
              <li key={item.id}>
                <button
                  type="button"
                  className="axis-btn get-started-step"
                  aria-current={item.id === step ? "step" : undefined}
                  disabled={itemIndex > index || busy}
                  onClick={() => setStep(item.id)}
                >
                  {item.label}
                </button>
              </li>
            ))}
          </ol>

          {finished ? (
            <div className="stack" style={{ gap: "0.85rem" }}>
              <h2 style={{ margin: 0, fontSize: "1.05rem" }}>Remote Help is set up</h2>
              <ul className="catalog-delete-list">
                <li>Remote Help settings saved</li>
                {done.app ? <li>Remote Help app created<span className="muted"> · {done.app}</span></li> : null}
                {done.appAssign ? <li>App assigned as required to {assignAppTo?.displayName}</li> : null}
                {done.role ? <li>Role “{roleName.trim()}” created<span className="muted"> · {done.role}</span></li> : null}
                {done.roleAssign ? <li>Role assigned to {helperGroup?.displayName}</li> : null}
              </ul>
              <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                <button type="button" className="axis-btn" onClick={() => navigate("/intune/apps")}>
                  Open apps
                </button>
              </div>
            </div>
          ) : (
            <>
              {step === "settings" ? (
                <section className="stack" style={{ gap: "0.85rem" }}>
                  <h2 style={{ margin: 0, fontSize: "1.05rem" }}>Tenant settings</h2>
                  {status.settingsError ? (
                    <p className="axis-alert axis-alert-danger" style={{ whiteSpace: "pre-wrap" }}>
                      Could not read the current settings, so the values below are defaults.{"\n"}
                      {status.settingsError}
                    </p>
                  ) : null}
                  <SettingRow
                    label="Enable Remote Help"
                    help="The current state of remote assistance for the account. Remote assistance settings that have not yet been configured by the admin have a disabled state."
                    checked={settings.remoteAssistanceState === "enabled"}
                    onChange={(on) => setSettings((current) => ({ ...current, remoteAssistanceState: on ? "enabled" : "disabled" }))}
                  />
                  <SettingRow
                    label="Allow Remote Help to unenrolled devices"
                    help={unenrolledHelp}
                    checked={settings.allowSessionsToUnenrolledDevices}
                    onChange={(on) => setSettings((current) => ({ ...current, allowSessionsToUnenrolledDevices: on }))}
                  />
                  <SettingRow
                    label="Disable chat"
                    help="Indicates if sessions to block chat function. Default value is false."
                    checked={settings.blockChat}
                    onChange={(on) => setSettings((current) => ({ ...current, blockChat: on }))}
                  />
                </section>
              ) : null}

              {step === "app" ? (
                <section className="stack" style={{ gap: "0.85rem" }}>
                  <h2 style={{ margin: 0, fontSize: "1.05rem" }}>Remote Help app for Windows</h2>
                  {status.appsError ? <p className="axis-alert axis-alert-danger">{status.appsError}</p> : null}
                  {appExists ? (
                    <div className="axis-alert axis-alert-info">
                      Already in the tenant: {status.apps.map((app) => app.displayName).join(", ")}. Axis won't create
                      another.
                    </div>
                  ) : (
                    <>
                      <SettingRow
                        label="Add Remote Help from the Enterprise App Catalog"
                        help="Creates a Win32 catalog app with the catalog's own install commands, return codes and detection rule."
                        checked={createApp}
                        onChange={setCreateApp}
                      />
                      {status.packagesError ? <p className="axis-alert axis-alert-danger">{status.packagesError}</p> : null}
                      {createApp && status.packages.length > 1 ? (
                        <label className="device-field">
                          Package
                          <select className="axis-input" value={packageId} onChange={(event) => setPackageId(event.target.value)}>
                            {status.packages.map((pkg) => (
                              <option key={pkg.id} value={pkg.id}>
                                {pkg.branchDisplayName} · {pkg.versionDisplayName}
                              </option>
                            ))}
                          </select>
                        </label>
                      ) : createApp && status.packages[0] ? (
                        <p className="muted" style={{ margin: 0 }}>
                          {status.packages[0].branchDisplayName} · {status.packages[0].versionDisplayName}
                        </p>
                      ) : null}
                    </>
                  )}
                  {appExists ? (
                    <p className="muted" style={{ margin: 0 }}>
                      Assign the existing app from Apps; Axis only assigns an app it creates here.
                    </p>
                  ) : createApp ? (
                    <>
                      <p className="muted" style={{ margin: 0 }}>
                        Optional: assign the app as required to a group.
                      </p>
                      <GroupSearch label="Required for group" value={appGroup} onPick={setAppGroup} />
                    </>
                  ) : null}
                </section>
              ) : null}

              {step === "helpers" ? (
                <section className="stack" style={{ gap: "0.85rem" }}>
                  <h2 style={{ margin: 0, fontSize: "1.05rem" }}>Helper role</h2>
                  <p className="muted" style={{ margin: 0 }}>
                    Helpers need Remote tasks - Offer remote assistance, Remote Assistance Connector - Read, and at least
                    one Remote Help app permission. The role is scoped to all devices and licensed users.
                  </p>
                  {status.rolesError ? <p className="axis-alert axis-alert-danger">{status.rolesError}</p> : null}
                  <div className="get-started-choices">
                    {(
                      [
                        ["none", "Skip", "Set up roles later."],
                        ["existing", "Assign an existing role", "A built-in or custom role that already grants Remote Help."],
                        ["custom", "Create a custom role", "View screen, Take full control and Elevation."],
                      ] as const
                    ).map(([value, label, hint]) => (
                      <button
                        key={value}
                        type="button"
                        className="axis-btn get-started-choice"
                        aria-pressed={roleMode === value}
                        disabled={value === "existing" && status.roles.length === 0}
                        onClick={() => setRoleMode(value)}
                      >
                        <strong>{label}</strong>
                        <span>{hint}</span>
                      </button>
                    ))}
                  </div>
                  {roleMode === "existing" ? (
                    <label className="device-field">
                      Role
                      <select className="axis-input" value={existingRoleId} onChange={(event) => setExistingRoleId(event.target.value)}>
                        {status.roles.map((role) => (
                          <option key={role.id} value={role.id}>
                            {role.displayName}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : null}
                  {roleMode === "custom" ? (
                    <label className="device-field">
                      Role name
                      <input className="axis-input" value={roleName} onChange={(event) => setRoleName(event.target.value)} />
                    </label>
                  ) : null}
                  {roleMode !== "none" ? (
                    <GroupSearch label="Helper group (role members)" value={helperGroup} onPick={setHelperGroup} />
                  ) : null}
                </section>
              ) : null}

              {step === "review" ? (
                <section className="stack" style={{ gap: "0.75rem" }}>
                  <h2 style={{ margin: 0, fontSize: "1.05rem" }}>Graph calls</h2>
                  <p className="muted" style={{ margin: 0 }}>
                    Axis sends these in order and records each one in Write activity.
                  </p>
                  {calls.map((call) => (
                    <details key={call.key} open={call.key !== "app"}>
                      <summary>
                        <code>
                          {call.method} {call.path}
                        </code>
                        {done[call.key] ? <span className="axis-pill axis-pill-success"> Done</span> : null}
                      </summary>
                      <pre style={{ whiteSpace: "pre-wrap", fontSize: "0.75rem", margin: "0.35rem 0 0" }}>
                        {typeof call.body === "string" ? call.body : JSON.stringify(call.body, null, 2)}
                      </pre>
                    </details>
                  ))}
                </section>
              ) : null}

              {stepProblem ? <p className="muted">{stepProblem}</p> : null}
              {readOnly ? <p className="muted">{READ_ONLY_WRITE_HINT}</p> : null}
              {error ? (
                <pre className="axis-alert axis-alert-danger" style={{ whiteSpace: "pre-wrap" }}>
                  {error}
                </pre>
              ) : null}
              {progress ? <p className="muted">{progress}</p> : null}

              <div className="page-header-actions">
                <button type="button" className="axis-btn" disabled={index <= 0 || busy} onClick={() => go(-1)}>
                  Back
                </button>
                {step === "review" ? (
                  <button
                    type="button"
                    className="axis-btn axis-btn-primary"
                    disabled={Boolean(stepProblem) || busy || readOnly}
                    onClick={() => void run()}
                  >
                    {busy ? "Applying…" : error ? "Retry" : "Apply"}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="axis-btn axis-btn-primary"
                    disabled={Boolean(stepProblem) || busy}
                    onClick={() => go(1)}
                  >
                    Next
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}
