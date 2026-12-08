import { useEffect, useState, type ReactNode } from "react";
import { useInventory } from "../../hooks/useInventory";
import { createNamedLocation, fetchSignedInUser, searchDirectoryGroups } from "../../lib/tauri";
import { MultiPicker } from "../ui/MultiPicker";
import { BooleanToggle } from "../workbench/BooleanToggle";
import { gateLabels, KNOWN_APPS, plainSummary, searchApps, searchUsers, useAppOptions, type PickOption } from "./CaViewer";
import { resolvePolicyNames } from "./EntraWorkspace";
import { asRecord, loaderFor, rowTitle, type ReviewNames, type ReviewRow } from "./ReviewWorkbench";

type Policy = Record<string, unknown>;
type Options = Array<[string, string]>;

/** Built-in role template ids (the same in every tenant), from Microsoft's "admins" templates. */
const ROLES: PickOption[] = [
  ["62e90394-69f5-4237-9190-012177145e10", "Global Administrator"],
  ["e8611ab8-c189-46e8-94e1-60213ab1f814", "Privileged Role Administrator"],
  ["7be44c8a-adaf-4e2a-84d6-ab2649e08a13", "Privileged Authentication Administrator"],
  ["194ae4cb-b126-40b2-bd5b-6091b380977d", "Security Administrator"],
  ["b1be1c3e-b65d-4f19-8427-f6fa0d97feb9", "Conditional Access Administrator"],
  ["29232cdf-9323-42fd-ade2-1d097af3e4de", "Exchange Administrator"],
  ["f28a1f50-f6e7-4571-818b-6a12f2af6b6c", "SharePoint Administrator"],
  ["fe930be7-5e62-47db-91af-98c3a49a38b1", "User Administrator"],
  ["729827e3-9c14-49f7-bb1b-9608f156bbb8", "Helpdesk Administrator"],
  ["c4e39bd9-1100-46d3-8c65-fb160da0071f", "Authentication Administrator"],
  ["9b895d92-2cd3-44c7-9d02-a6ac2d5ea5c3", "Application Administrator"],
  ["158c047a-c907-4556-b7ef-446551a6b5f7", "Cloud Application Administrator"],
  ["b0f54661-2d74-4c50-afa3-1ec803f12efe", "Billing Administrator"],
  ["3a2c62db-5318-420d-8d74-23affee5d9d5", "Intune Administrator"],
  ["f2ef992c-3afb-46b9-b7cf-a126ee74c451", "Global Reader"],
].map(([id, label]) => ({ id, label }));
const APPS: PickOption[] = KNOWN_APPS.map(([id, label]) => ({ id, label }));
// Labels below are the Entra portal's wording for each Graph enum value.
const USER_ACTIONS: Options = [
  ["urn:user:registersecurityinfo", "Register security information"],
  ["urn:user:registerdevice", "Register or join devices"],
];
const GUEST_TYPES: Options = [
  ["internalGuest", "Local guest users"],
  ["b2bCollaborationGuest", "B2B collaboration guest users"],
  ["b2bCollaborationMember", "B2B collaboration member users"],
  ["b2bDirectConnectUser", "B2B direct connect users"],
  ["otherExternalUser", "Other external users"],
  ["serviceProvider", "Service provider users"],
];
const PLATFORMS: Options = [
  ["android", "Android"],
  ["iOS", "iOS"],
  ["windowsPhone", "Windows Phone"],
  ["windows", "Windows"],
  ["macOS", "macOS"],
  ["linux", "Linux"],
];
const CLIENT_TYPES: Options = [
  ["browser", "Browser"],
  ["mobileAppsAndDesktopClients", "Mobile apps and desktop clients"],
  ["exchangeActiveSync", "Exchange ActiveSync clients"],
  ["other", "Other clients"],
];
const RISK: Options = [
  ["high", "High"],
  ["medium", "Medium"],
  ["low", "Low"],
];
const SIGN_IN_RISK: Options = [...RISK, ["none", "No risk"]];
const INSIDER_RISK: Options = [
  ["elevated", "Elevated"],
  ["moderate", "Moderate"],
  ["minor", "Minor"],
];
const AUTH_FLOWS: Options = [
  ["deviceCodeFlow", "Device code flow"],
  ["authenticationTransfer", "Authentication transfer"],
];
const GRANTS: Options = [
  ["mfa", "Require multifactor authentication"],
  ["compliantDevice", "Require device to be marked as compliant"],
  ["domainJoinedDevice", "Require Microsoft Entra hybrid joined device"],
  ["approvedApplication", "Require approved client app"],
  ["compliantApplication", "Require app protection policy"],
  ["passwordChange", "Require password change"],
];
const APP_CONTROL: Options = [
  ["mcasConfigured", "Use custom policy"],
  ["monitorOnly", "Monitor only"],
  ["blockDownloads", "Block downloads"],
];
const CAE: Options = [
  ["disabled", "Disable"],
  ["strictLocation", "Strictly enforce location policies"],
  ["strictEnforcement", "Strict enforcement"],
];
const STATES: Array<[string, string, string]> = [
  ["enabledForReportingButNotEnforced", "Report-only", "Evaluates and logs the result without enforcing it."],
  ["enabled", "On", "Enforced at the next sign-in."],
  ["disabled", "Off", "Not evaluated."],
];

export const CA_STEPS = [
  { id: "basics", label: "Basics" },
  { id: "users", label: "Users" },
  { id: "resources", label: "Target resources" },
  { id: "network", label: "Network" },
  { id: "conditions", label: "Conditions" },
  { id: "grant", label: "Grant" },
  { id: "session", label: "Session" },
  { id: "review", label: "Review" },
] as const;
type StepId = (typeof CA_STEPS)[number]["id"];

/** Templates put "Current administrator will be excluded" in excludeUsers; Graph only takes ids there. */
export const TEMPLATE_ME = "Current administrator will be excluded";

/** A conditionalAccessTemplate row as a policy body; the template's "exclude current administrator" becomes `meId`, like the portal. */
export function templatePolicy(row: ReviewRow, meId: string): Policy {
  const details = asRecord(row.details);
  const conditions = asRecord(structuredClone(details.conditions ?? {}));
  const users = asRecord(conditions.users);
  if (Array.isArray(users.excludeUsers) && users.excludeUsers.includes(TEMPLATE_ME)) {
    users.excludeUsers = [...new Set(users.excludeUsers.map((id) => (id === TEMPLATE_ME ? meId : id)).filter(Boolean))];
  }
  return {
    displayName: row.name,
    state: "enabledForReportingButNotEnforced",
    conditions,
    grantControls: details.grantControls ?? null,
    sessionControls: details.sessionControls ?? null,
  };
}

/** One policy, an array of policies, or a Graph list response (`{ value: [...] }`). */
export function parsePolicies(text: string): Policy[] {
  const parsed: unknown = JSON.parse(text);
  const list = Array.isArray(parsed) ? parsed : Array.isArray(asRecord(parsed).value) ? (asRecord(parsed).value as unknown[]) : [parsed];
  return list.map(asRecord).filter((policy) => policy.conditions || policy.displayName);
}

const searchGroups = (query: string) =>
  searchDirectoryGroups(query).then(({ groups }) => groups.map((group) => ({ id: group.id, label: group.displayName })));

const ids = (value: unknown) => (Array.isArray(value) ? value.map(String) : []);
/** Graph flag enums arrive as "a,b"; `none` / `unknownFutureValue` aren't choices. */
const flagList = (value: unknown) =>
  String(value ?? "")
    .split(",")
    .map((flag) => flag.trim())
    .filter((flag) => flag && flag !== "none" && flag !== "unknownFutureValue");
const at = (policy: Policy, ...path: string[]) => path.reduce<unknown>((value, key) => asRecord(value)[key], policy);
function setIn(value: Policy, [head, ...rest]: string[], next: unknown): Policy {
  return { ...value, [head]: rest.length ? setIn(asRecord(value[head]), rest, next) : next };
}
const orNull = (record: Record<string, unknown>) => (Object.values(record).some((value) => value !== null && value !== undefined) ? record : null);

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <fieldset className="ca-builder-section">
      <legend>{title}</legend>
      {hint ? <p className="muted ca-hint">{hint}</p> : null}
      {children}
    </fieldset>
  );
}

function Choices({ value, options, onChange }: { value: string; options: Array<[string, string, string?]>; onChange: (next: string) => void }) {
  return (
    <div className="get-started-choices">
      {options.map(([key, label, hint]) => (
        <button key={key} type="button" className="axis-btn get-started-choice" aria-pressed={value === key} onClick={() => onChange(key)}>
          <strong>{label}</strong>
          {hint ? <span>{hint}</span> : null}
        </button>
      ))}
    </div>
  );
}

function Chips({ options, selected, onChange }: { options: Options; selected: string[]; onChange: (next: string[]) => void }) {
  return (
    <div className="ca-chips">
      {options.map(([value, label]) => (
        <label key={value} className="ca-chip">
          <input
            type="checkbox"
            checked={selected.includes(value)}
            onChange={(event) => onChange(event.target.checked ? [...selected, value] : selected.filter((item) => item !== value))}
          />
          {label}
        </label>
      ))}
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="ca-builder-field">
      <span>{label}</span>
      {children}
    </div>
  );
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (next: boolean) => void }) {
  return (
    <label className="ca-toggle">
      <BooleanToggle checked={checked} onChange={onChange} ariaLabel={label} />
      {label}
    </label>
  );
}

/** Free-text id list, committed on blur so typing a separator doesn't get eaten. */
function IdList({ label, value, placeholder, onChange }: { label: string; value: string[]; placeholder?: string; onChange: (next: string[]) => void }) {
  const [text, setText] = useState(value.join(", "));
  return (
    <label>
      {label}
      <input
        className="axis-input"
        value={text}
        placeholder={placeholder}
        onChange={(event) => setText(event.target.value)}
        onBlur={() => onChange(text.split(/[\s,;]+/).filter(Boolean))}
      />
    </label>
  );
}

const CIDR = /^[0-9a-f:.]+\/\d{1,3}$/i;

/** Creates an IP named location (POST namedLocations) and hands it back so the policy can include or exclude it. */
function NewLocation({ defaultTarget, onCreated }: { defaultTarget: "include" | "exclude"; onCreated: (location: PickOption, target: "include" | "exclude") => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [ranges, setRanges] = useState("");
  const [trusted, setTrusted] = useState(true);
  const [target, setTarget] = useState(defaultTarget);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const cidrs = ranges.split(/[\s,;]+/).filter(Boolean);
  const bad = cidrs.filter((cidr) => !CIDR.test(cidr));
  if (!open) {
    return (
      <div className="ca-form-actions">
        <button type="button" className="axis-btn" onClick={() => setOpen(true)}>
          New trusted location…
        </button>
      </div>
    );
  }
  const create = async () => {
    setBusy(true);
    setError("");
    try {
      const created = await createNamedLocation({
        "@odata.type": "#microsoft.graph.ipNamedLocation",
        displayName: name.trim(),
        isTrusted: trusted,
        ipRanges: cidrs.map((cidrAddress) => ({
          "@odata.type": cidrAddress.includes(":") ? "#microsoft.graph.iPv6CidrRange" : "#microsoft.graph.iPv4CidrRange",
          cidrAddress,
        })),
      });
      onCreated({ id: String(created.id), label: name.trim() }, target);
      setOpen(false);
      setName("");
      setRanges("");
    } catch (reason) {
      setError(String(reason));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="ca-new-location">
      <strong>New IP ranges location</strong>
      <label>
        Name
        <input className="axis-input" value={name} onChange={(event) => setName(event.target.value)} />
      </label>
      <label>
        IP ranges (CIDR, one per line or comma separated)
        <textarea className="axis-input" rows={3} value={ranges} placeholder={"203.0.113.0/24\n2001:db8::/48"} onChange={(event) => setRanges(event.target.value)} />
      </label>
      {bad.length ? <span className="ca-error">Not CIDR: {bad.join(", ")}</span> : null}
      <Toggle label="Mark as trusted location" checked={trusted} onChange={setTrusted} />
      <label>
        Then
        <select className="axis-input" value={target} onChange={(event) => setTarget(event.target.value as "include" | "exclude")}>
          <option value="include">Include it in this policy</option>
          <option value="exclude">Exclude it from this policy</option>
        </select>
      </label>
      {error ? <pre className="axis-alert axis-alert-danger ca-error">{error}</pre> : null}
      <div className="ca-form-actions">
        <button type="button" className="axis-btn" disabled={busy} onClick={() => setOpen(false)}>
          Cancel
        </button>
        <button type="button" className="axis-btn axis-btn-primary" disabled={busy || !name.trim() || !cidrs.length || bad.length > 0} onClick={() => void create()}>
          {busy ? "Creating…" : "Create location"}
        </button>
      </div>
    </div>
  );
}

/** conditionalAccessGuestsOrExternalUsers: user types plus all or listed external tenants. */
function Guests({ label, value, onChange }: { label: string; value: unknown; onChange: (next: Policy | null) => void }) {
  const guests = asRecord(value);
  const types = flagList(guests.guestOrExternalUserTypes);
  const tenants = asRecord(guests.externalTenants);
  const listed = tenants.membershipKind === "enumerated";
  const write = (nextTypes: string[], members: string[] | null) =>
    onChange({
      guestOrExternalUserTypes: nextTypes.join(","),
      externalTenants: members
        ? { "@odata.type": "#microsoft.graph.conditionalAccessEnumeratedExternalTenants", membershipKind: "enumerated", members }
        : { "@odata.type": "#microsoft.graph.conditionalAccessAllExternalTenants", membershipKind: "all" },
    });
  return (
    <div className="ca-builder-field">
      <Toggle label={label} checked={Boolean(value)} onChange={(next) => (next ? write(["b2bCollaborationGuest"], null) : onChange(null))} />
      {value ? (
        <div className="ca-nested">
          <Chips options={GUEST_TYPES} selected={types} onChange={(next) => next.length && write(next, listed ? ids(tenants.members) : null)} />
          <label>
            External Microsoft Entra organizations
            <select className="axis-input" value={listed ? "enumerated" : "all"} onChange={(event) => write(types, event.target.value === "enumerated" ? ids(tenants.members) : null)}>
              <option value="all">All</option>
              <option value="enumerated">Select</option>
            </select>
          </label>
          {listed ? <IdList label="Tenant IDs or domains" value={ids(tenants.members)} placeholder="contoso.com, 00000000-…" onChange={(next) => write(types, next)} /> : null}
        </div>
      ) : null}
    </div>
  );
}

/** Problems Graph would reject or that make the policy pointless or dangerous. */
function policyIssues(policy: Policy, meId: string | undefined): string[] {
  const users = asRecord(at(policy, "conditions", "users"));
  const apps = asRecord(at(policy, "conditions", "applications"));
  const workload = Boolean(at(policy, "conditions", "clientApplications"));
  const includeUsers = ids(users.includeUsers);
  const picked = includeUsers.some((id) => id !== "None" && id !== "All") || ids(users.includeGroups).length || ids(users.includeRoles).length || users.includeGuestsOrExternalUsers;
  const includeApps = ids(apps.includeApplications);
  const contexts = ids(apps.includeAuthenticationContextClassReferences);
  const block = ids(asRecord(policy.grantControls).builtInControls).includes("block");
  return [
    !String(policy.displayName ?? "").trim() ? "Give the policy a name." : "",
    !workload && !includeUsers.includes("All") && !picked ? "Users: include at least one user, group, role or guest type." : "",
    workload && !ids(asRecord(at(policy, "conditions", "clientApplications")).includeServicePrincipals).length ? "Users: include at least one workload identity." : "",
    !ids(apps.includeUserActions).length && !contexts.length && (!includeApps.length || includeApps.includes("None")) ? "Target resources: include at least one resource." : "",
    !policy.grantControls && !orNull(asRecord(policy.sessionControls)) ? "Grant / Session: pick at least one control." : "",
    at(policy, "conditions", "devices", "deviceFilter") && !String(at(policy, "conditions", "devices", "deviceFilter", "rule") ?? "").trim() ? "Conditions: the device filter needs a rule, or turn it off." : "",
    at(policy, "conditions", "platforms") && !ids(at(policy, "conditions", "platforms", "includePlatforms")).length ? "Conditions: tick at least one device platform, or set it to Not configured." : "",
    at(policy, "conditions", "applications", "applicationFilter") && !String(at(policy, "conditions", "applications", "applicationFilter", "rule") ?? "").trim() ? "Target resources: the resource filter needs a rule, or turn it off." : "",
    meId && !workload && !ids(users.excludeUsers).includes(meId) ? "You aren't excluded. Exclude yourself so a mistake can't lock you out." : "",
    block && orNull(asRecord(policy.sessionControls)) ? "Session: session controls can't be used with Block access. Turn them off on the Session step." : "",
    asRecord(asRecord(policy.sessionControls).persistentBrowser).isEnabled && (!includeApps.includes("All") || ids(apps.excludeApplications).length)
      ? "Session: persistent browser session needs Target resources set to All resources, with none excluded."
      : "",
    asRecord(asRecord(policy.sessionControls).secureSignInSession).isEnabled &&
    (JSON.stringify(ids(at(policy, "conditions", "clientAppTypes"))) !== '["mobileAppsAndDesktopClients"]' ||
      !ids(at(policy, "conditions", "platforms", "includePlatforms")).length ||
      ids(at(policy, "conditions", "platforms", "includePlatforms")).some((platform) => !["windows", "macOS", "iOS"].includes(platform)))
      ? "Session: token protection needs Client apps set to only Mobile apps and desktop clients, and device platforms limited to Windows, macOS or iOS."
      : "",
    includeUsers.includes("All") && block ? "Blocks all users. Exclude an emergency access account before turning it On." : "",
  ].filter(Boolean);
}
/** Issues that stop the save; the rest are warnings. */
const BLOCKING = /^(Give|Users:|Target resources:|Grant \/ Session:|Conditions:|Session:)/;

/**
 * Step-through editor for one conditionalAccessPolicy body, in the portal's order.
 * `review` is shown on the last step (diff, Graph body); `finish(blocked)` renders the save buttons.
 */
export function CaPolicyWizard({
  policy,
  onChange,
  editing,
  review,
  finish,
}: {
  policy: Policy;
  onChange: (policy: Policy) => void;
  editing: boolean;
  review?: ReactNode;
  finish: (blocked: boolean) => ReactNode;
}) {
  const [step, setStep] = useState<StepId>("basics");
  const locations = useInventory(loaderFor("namedLocation"), true, true);
  const strengths = useInventory(loaderFor("authStrength"), true, true);
  const contexts = useInventory(loaderFor("caAuthContext"), true, true);
  const terms = useInventory(loaderFor("termsOfUse"), true, true);
  const templates = useInventory(loaderFor("caTemplate"), !editing, !editing);
  const appList = useAppOptions(APPS);
  const [me, setMe] = useState<{ id: string; displayName: string; userPrincipalName: string } | null>(null);
  useEffect(() => {
    fetchSignedInUser()
      .then(setMe)
      .catch(() => undefined);
  }, []);
  const [names, setNames] = useState<ReviewNames>(() => Object.fromEntries([...ROLES, ...APPS].map((option) => [option.id, option.label])));
  const remember = (option: PickOption) => setNames((current) => ({ ...current, [option.id]: option.detail ? `${option.label} (${option.detail})` : option.label }));
  useEffect(() => {
    let cancelled = false;
    resolvePolicyNames([policy])
      .then((resolved) => !cancelled && setNames((current) => ({ ...resolved, ...current })))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [String(policy.id ?? policy.displayName)]); // eslint-disable-line react-hooks/exhaustive-deps
  const [paste, setPaste] = useState("");
  const [pasteError, setPasteError] = useState("");

  const set = (path: string[], next: unknown) => onChange(setIn(policy, path, next));
  const conditions = asRecord(policy.conditions);
  const users = asRecord(conditions.users);
  const apps = asRecord(conditions.applications);
  const workloads = asRecord(conditions.clientApplications);
  const grant = asRecord(policy.grantControls);
  const session = asRecord(policy.sessionControls);
  const locationOptions: Options = locations.items.map((row) => [String(row.id), rowTitle(row)]);
  useEffect(() => {
    if (locationOptions.length) setNames((current) => ({ ...Object.fromEntries(locationOptions), ...current }));
  }, [locations.items]); // eslint-disable-line react-hooks/exhaustive-deps

  const workload = Boolean(conditions.clientApplications);
  const includeUsers = ids(users.includeUsers);
  const pickedUsers = includeUsers.some((id) => id !== "None" && id !== "All") || ids(users.includeGroups).length > 0 || ids(users.includeRoles).length > 0 || Boolean(users.includeGuestsOrExternalUsers);
  const userMode = includeUsers.includes("All") ? "All" : includeUsers.includes("None") && !pickedUsers ? "None" : "Select";
  const includeApps = ids(apps.includeApplications);
  const actions = ids(apps.includeUserActions);
  const contextIds = ids(apps.includeAuthenticationContextClassReferences);
  const resourceKind = actions.length ? "actions" : contextIds.length || (Array.isArray(apps.includeAuthenticationContextClassReferences) && !includeApps.length) ? "context" : "apps";
  const appMode = includeApps.includes("All") ? "All" : includeApps.includes("Office365") ? "Office365" : includeApps.includes("None") ? "None" : "Select";
  const appFilter = asRecord(apps.applicationFilter);
  const platforms = asRecord(conditions.platforms);
  const includePlatforms = ids(platforms.includePlatforms);
  const platformMode = !conditions.platforms ? "off" : includePlatforms.includes("all") ? "all" : "select";
  const loc = asRecord(conditions.locations);
  const includeLocations = ids(loc.includeLocations);
  const locationMode = !conditions.locations ? "any" : includeLocations.includes("All") ? "All" : includeLocations.includes("AllTrusted") ? "AllTrusted" : "Select";
  const clientTypes = ids(conditions.clientAppTypes).filter((value) => value !== "all");
  const deviceFilter = asRecord(asRecord(conditions.devices).deviceFilter);
  const block = ids(grant.builtInControls).includes("block");
  const controls = ids(grant.builtInControls).filter((value) => value !== "block");
  const strengthId = String(asRecord(grant.authenticationStrength).id ?? "");
  const termIds = ids(grant.termsOfUse);
  const frequency = asRecord(session.signInFrequency);
  const persistent = asRecord(session.persistentBrowser);
  const appControl = asRecord(session.cloudAppSecurity);
  const cae = asRecord(session.continuousAccessEvaluation);

  const setUsers = (key: string, next: unknown) => set(["conditions", "users", key], next);
  const setApps = (next: Policy) => set(["conditions", "applications"], next);
  const setGrant = (next: { block?: boolean; controls?: string[]; strength?: string; terms?: string[]; operator?: string }) => {
    const isBlock = next.block ?? block;
    const strength = next.strength ?? strengthId;
    const termsOfUse = next.terms ?? termIds;
    // Graph rejects MFA together with an authentication strength; the strength replaces it.
    const list = (next.controls ?? controls).filter((value) => !(strength && value === "mfa"));
    // Graph refuses session controls on a block policy; the portal greys Session out too.
    if (isBlock) return onChange({ ...policy, grantControls: { operator: "OR", builtInControls: ["block"] }, sessionControls: null });
    if (!list.length && !strength && !termsOfUse.length) return set(["grantControls"], null);
    set(["grantControls"], {
      operator: next.operator ?? (grant.operator === "AND" ? "AND" : "OR"),
      builtInControls: list,
      ...(termsOfUse.length ? { termsOfUse } : {}),
      ...(strength ? { authenticationStrength: { id: strength } } : {}),
    });
  };
  const setSession = (key: string, value: unknown) => set(["sessionControls"], orNull({ ...session, [key]: value }));

  const issues = policyIssues(policy, me?.id);
  const blocked = issues.some((issue) => BLOCKING.test(issue));
  const index = CA_STEPS.findIndex((item) => item.id === step);
  const summary = plainSummary(policy, names, gateLabels(policy, names));

  const userTargets = (mode: "include" | "exclude") => {
    const key = (name: string) => `${mode}${name}`;
    return (
      <div className="ca-target-grid">
        <MultiPicker
          label="Users"
          value={ids(users[key("Users")]).filter((id) => id !== "None" && id !== "All")}
          names={names}
          search={searchUsers}
          onName={remember}
          onChange={(next) => setUsers(key("Users"), next)}
        />
        <MultiPicker label="Groups" value={ids(users[key("Groups")])} names={names} search={searchGroups} onName={remember} onChange={(next) => setUsers(key("Groups"), next)} />
        <MultiPicker label="Directory roles" value={ids(users[key("Roles")])} names={names} local={ROLES} search={async () => []} onName={remember} onChange={(next) => setUsers(key("Roles"), next)} />
      </div>
    );
  };

  return (
    <div className="get-started ca-wizard">
      <ol className="get-started-steps">
        {CA_STEPS.map((item) => (
          <li key={item.id}>
            <button type="button" className="axis-btn get-started-step" aria-current={item.id === step ? "step" : undefined} onClick={() => setStep(item.id)}>
              {item.label}
            </button>
          </li>
        ))}
      </ol>

      <div className="ca-builder-summary">
        <strong>{String(policy.displayName ?? "") || "Untitled policy"}</strong>
        <span>{summary}</span>
      </div>

      <div className="ca-builder">
        {step === "basics" ? (
          <Section title="Basics">
            <label className="ca-builder-name">
              Name
              <input className="axis-input" value={String(policy.displayName ?? "")} onChange={(event) => set(["displayName"], event.target.value)} />
            </label>
            {!editing ? (
              <>
                <label>
                  Start from a Microsoft template
                  <select
                    className="axis-input"
                    value=""
                    onChange={(event) => {
                      const row = templates.items.find((item) => String(item.id) === event.target.value);
                      if (row) onChange(templatePolicy(row, me?.id ?? ""));
                    }}
                  >
                    <option value="">{templates.loading ? "Loading templates…" : "Pick a template…"}</option>
                    {[...templates.items]
                      .filter((row) => typeof row.id === "string")
                      .sort((a, b) => String(a.name).localeCompare(String(b.name)))
                      .map((row) => (
                        <option key={String(row.id)} value={String(row.id)}>
                          {String(row.name ?? row.id)}
                        </option>
                      ))}
                  </select>
                </label>
                <Field label="Or paste a policy's JSON (Axis export, portal download or Graph GET)">
                  <textarea className="axis-input ca-json" rows={4} value={paste} onChange={(event) => setPaste(event.target.value)} />
                  <div className="ca-form-actions">
                    <button
                      type="button"
                      className="axis-btn"
                      disabled={!paste.trim()}
                      onClick={() => {
                        try {
                          const [first] = parsePolicies(paste);
                          if (!first) throw new Error("No Conditional Access policy found in the JSON.");
                          onChange({ ...first, state: first.state ?? "enabledForReportingButNotEnforced" });
                          setPaste("");
                          setPasteError("");
                        } catch (reason) {
                          setPasteError(reason instanceof Error ? reason.message : String(reason));
                        }
                      }}
                    >
                      Load JSON
                    </button>
                    {pasteError ? <span className="ca-error">{pasteError}</span> : null}
                  </div>
                </Field>
              </>
            ) : null}
          </Section>
        ) : null}

        {step === "users" ? (
          <Section title="Users" hint="Who the policy applies to. Exclusions win over inclusions.">
            <Choices
              value={workload ? "workload" : "users"}
              options={[
                ["users", "Users and groups", "People signing in: users, groups, directory roles, guests."],
                ["workload", "Workload identities", "Service principals owned by this tenant."],
              ]}
              onChange={(next) =>
                onChange(
                  setIn(
                    setIn(policy, ["conditions", "clientApplications"], next === "workload" ? { includeServicePrincipals: ["ServicePrincipalsInMyTenant"], excludeServicePrincipals: [] } : null),
                    ["conditions", "users"],
                    { includeUsers: ["None"] },
                  ),
                )
              }
            />
            {workload ? (
              <>
                <Field label="Include">
                  <Choices
                    value={ids(workloads.includeServicePrincipals).includes("ServicePrincipalsInMyTenant") ? "all" : "select"}
                    options={[
                      ["all", "All owned service principals"],
                      ["select", "Select service principals"],
                    ]}
                    onChange={(next) => set(["conditions", "clientApplications", "includeServicePrincipals"], next === "all" ? ["ServicePrincipalsInMyTenant"] : [])}
                  />
                </Field>
                {!ids(workloads.includeServicePrincipals).includes("ServicePrincipalsInMyTenant") ? (
                  <IdList
                    label="Service principal object IDs"
                    value={ids(workloads.includeServicePrincipals)}
                    onChange={(next) => set(["conditions", "clientApplications", "includeServicePrincipals"], next)}
                  />
                ) : null}
                <IdList
                  label="Exclude service principal object IDs"
                  value={ids(workloads.excludeServicePrincipals)}
                  onChange={(next) => set(["conditions", "clientApplications", "excludeServicePrincipals"], next)}
                />
              </>
            ) : (
              <>
                <Field label="Include">
                  <Choices
                    value={userMode}
                    options={[
                      ["None", "None"],
                      ["All", "All users"],
                      ["Select", "Select users and groups"],
                    ]}
                    onChange={(next) =>
                      set(["conditions", "users"], {
                        ...users,
                        includeUsers: next === "Select" ? [] : [next],
                        includeGroups: [],
                        includeRoles: [],
                        includeGuestsOrExternalUsers: null,
                      })
                    }
                  />
                </Field>
                {userMode === "Select" ? (
                  <div className="ca-nested">
                    <Guests label="Guest or external users" value={users.includeGuestsOrExternalUsers} onChange={(next) => setUsers("includeGuestsOrExternalUsers", next)} />
                    {userTargets("include")}
                  </div>
                ) : null}
                <Field label="Exclude">
                  <div className="ca-nested">
                    {me ? (
                      <div className="ca-form-actions">
                        <button
                          type="button"
                          className="axis-btn"
                          disabled={ids(users.excludeUsers).includes(me.id)}
                          onClick={() => {
                            remember({ id: me.id, label: me.displayName, detail: me.userPrincipalName });
                            setUsers("excludeUsers", [...ids(users.excludeUsers), me.id]);
                          }}
                        >
                          {ids(users.excludeUsers).includes(me.id) ? "You're excluded" : `Exclude me (${me.userPrincipalName})`}
                        </button>
                      </div>
                    ) : null}
                    <Guests label="Guest or external users" value={users.excludeGuestsOrExternalUsers} onChange={(next) => setUsers("excludeGuestsOrExternalUsers", next)} />
                    {userTargets("exclude")}
                  </div>
                </Field>
              </>
            )}
          </Section>
        ) : null}

        {step === "resources" ? (
          <Section title="Target resources" hint="What the sign-in is for: cloud apps and resources, a user action, or an authentication context.">
            <Choices
              value={resourceKind}
              options={[
                ["apps", "Resources", "Cloud apps, Office 365, or every resource."],
                ["actions", "User actions", "Registering security info or devices."],
                ["context", "Authentication context", "Sensitive actions apps request step-up for."],
              ]}
              onChange={(next) =>
                setApps({
                  includeApplications: next === "apps" ? ["None"] : [],
                  excludeApplications: [],
                  includeUserActions: next === "actions" ? [USER_ACTIONS[0][0]] : [],
                  // Graph returns [] here on every policy; an empty include list with no apps marks the context mode.
                  ...(next === "context" ? { includeApplications: [], includeAuthenticationContextClassReferences: [] } : {}),
                })
              }
            />
            {resourceKind === "apps" ? (
              <>
                <Field label="Include">
                  <Choices
                    value={appMode}
                    options={[
                      ["None", "None"],
                      ["All", "All resources"],
                      ["Office365", "Office 365"],
                      ["Select", "Select resources"],
                    ]}
                    onChange={(next) => setApps({ ...apps, includeApplications: next === "Select" ? [] : [next], includeAuthenticationContextClassReferences: undefined })}
                  />
                </Field>
                {appMode === "Select" ? (
                  <MultiPicker label="Resources" value={includeApps} names={names} local={appList} search={searchApps} onName={remember} onChange={(next) => set(["conditions", "applications", "includeApplications"], next)} />
                ) : null}
                {appMode !== "None" ? (
                  <MultiPicker
                    label="Exclude resources"
                    value={ids(apps.excludeApplications)}
                    names={names}
                    local={appList}
                    search={searchApps}
                    onName={remember}
                    onChange={(next) => set(["conditions", "applications", "excludeApplications"], next)}
                  />
                ) : null}
                <Toggle
                  label="Filter resources by custom security attributes"
                  checked={Boolean(apps.applicationFilter)}
                  onChange={(next) => set(["conditions", "applications", "applicationFilter"], next ? { mode: "include", rule: "" } : null)}
                />
                {apps.applicationFilter ? (
                  <div className="ca-form">
                    <label>
                      Mode
                      <select className="axis-input" value={String(appFilter.mode ?? "include")} onChange={(event) => set(["conditions", "applications", "applicationFilter", "mode"], event.target.value)}>
                        <option value="include">Include filtered resources</option>
                        <option value="exclude">Exclude filtered resources</option>
                      </select>
                    </label>
                    <label className="ca-wide">
                      Rule
                      <input
                        className="axis-input"
                        value={String(appFilter.rule ?? "")}
                        placeholder='CustomSecurityAttribute.Set_Attribute -eq "Value"'
                        onChange={(event) => set(["conditions", "applications", "applicationFilter", "rule"], event.target.value)}
                      />
                    </label>
                  </div>
                ) : null}
              </>
            ) : null}
            {resourceKind === "actions" ? (
              <Chips options={USER_ACTIONS} selected={actions} onChange={(next) => next.length && set(["conditions", "applications", "includeUserActions"], next)} />
            ) : null}
            {resourceKind === "context" ? (
              contexts.items.length ? (
                <Chips
                  options={contexts.items.map((row): [string, string] => [String(row.id), `${rowTitle(row)} (${row.id})`])}
                  selected={contextIds}
                  onChange={(next) => set(["conditions", "applications", "includeAuthenticationContextClassReferences"], next)}
                />
              ) : (
                <p className="muted">{contexts.loading ? "Loading authentication contexts…" : contexts.error || "No authentication contexts in this tenant."}</p>
              )
            ) : null}
          </Section>
        ) : null}

        {step === "network" ? (
          <Section title="Network" hint="Named locations and IP ranges the sign-in comes from.">
            <Field label="Include">
              <Choices
                value={locationMode}
                options={[
                  ["any", "Not configured"],
                  ["All", "Any network or location"],
                  ["AllTrusted", "All trusted networks and locations"],
                  ["Select", "Selected networks and locations"],
                ]}
                onChange={(next) => set(["conditions", "locations"], next === "any" ? null : { includeLocations: next === "Select" ? [] : [next], excludeLocations: ids(loc.excludeLocations) })}
              />
            </Field>
            {locationMode === "Select" ? (
              <Chips options={locationOptions} selected={includeLocations} onChange={(next) => set(["conditions", "locations", "includeLocations"], next)} />
            ) : null}
            {locationMode !== "any" ? (
              <Field label="Exclude">
                <Chips
                  options={[["AllTrusted", "All trusted networks and locations"], ...locationOptions]}
                  selected={ids(loc.excludeLocations)}
                  onChange={(next) => set(["conditions", "locations", "excludeLocations"], next)}
                />
              </Field>
            ) : null}
            <NewLocation
              defaultTarget={locationMode === "All" || locationMode === "AllTrusted" ? "exclude" : "include"}
              onCreated={(location, target) => {
                remember(location);
                void locations.reload();
                const include = ids(loc.includeLocations);
                const exclude = ids(loc.excludeLocations);
                set(
                  ["conditions", "locations"],
                  target === "include"
                    ? { includeLocations: [...include.filter((id) => id !== "All" && id !== "AllTrusted"), location.id], excludeLocations: exclude }
                    : { includeLocations: include.length ? include : ["All"], excludeLocations: [...exclude, location.id] },
                );
              }}
            />
            {locations.error ? <p className="ca-error">{locations.error}</p> : null}
          </Section>
        ) : null}

        {step === "conditions" ? (
          <Section title="Conditions" hint="Nothing ticked means the condition isn't checked.">
            {workload ? (
              <Field label="Service principal risk">
                <Chips options={RISK} selected={ids(conditions.servicePrincipalRiskLevels)} onChange={(next) => set(["conditions", "servicePrincipalRiskLevels"], next)} />
              </Field>
            ) : (
              <>
                <Field label="User risk">
                  <Chips options={RISK} selected={ids(conditions.userRiskLevels)} onChange={(next) => set(["conditions", "userRiskLevels"], next)} />
                </Field>
                <Field label="Sign-in risk">
                  <Chips options={SIGN_IN_RISK} selected={ids(conditions.signInRiskLevels)} onChange={(next) => set(["conditions", "signInRiskLevels"], next)} />
                </Field>
                <Field label="Insider risk">
                  <Chips options={INSIDER_RISK} selected={flagList(conditions.insiderRiskLevels)} onChange={(next) => set(["conditions", "insiderRiskLevels"], next.length ? next.join(",") : null)} />
                </Field>
              </>
            )}
            <Field label="Device platforms">
              <Choices
                value={platformMode}
                options={[
                  ["off", "Not configured"],
                  ["all", "Any device"],
                  ["select", "Select device platforms"],
                ]}
                onChange={(next) =>
                  set(["conditions", "platforms"], next === "off" ? null : { includePlatforms: next === "all" ? ["all"] : [], excludePlatforms: ids(platforms.excludePlatforms) })
                }
              />
              {platformMode === "select" ? (
                <Chips options={PLATFORMS} selected={includePlatforms} onChange={(next) => set(["conditions", "platforms", "includePlatforms"], next)} />
              ) : null}
              {platformMode !== "off" ? (
                <>
                  <span>Exclude</span>
                  <Chips options={PLATFORMS} selected={ids(platforms.excludePlatforms)} onChange={(next) => set(["conditions", "platforms", "excludePlatforms"], next)} />
                </>
              ) : null}
            </Field>
            {!workload ? (
              <Field label="Client apps">
                <Chips options={CLIENT_TYPES} selected={clientTypes} onChange={(next) => set(["conditions", "clientAppTypes"], next.length ? next : ["all"])} />
              </Field>
            ) : null}
            <Field label="Filter for devices">
              <Toggle
                label="Configure"
                checked={Boolean(deviceFilter.rule !== undefined)}
                onChange={(next) => set(["conditions", "devices"], next ? { deviceFilter: { mode: "exclude", rule: "" } } : null)}
              />
              {deviceFilter.rule !== undefined ? (
                <div className="ca-form">
                  <label>
                    Mode
                    <select className="axis-input" value={String(deviceFilter.mode ?? "exclude")} onChange={(event) => set(["conditions", "devices", "deviceFilter", "mode"], event.target.value)}>
                      <option value="include">Include filtered devices in policy</option>
                      <option value="exclude">Exclude filtered devices from policy</option>
                    </select>
                  </label>
                  <label className="ca-wide">
                    Rule
                    <input
                      className="axis-input"
                      value={String(deviceFilter.rule ?? "")}
                      placeholder='device.trustType -eq "ServerAD"'
                      onChange={(event) => set(["conditions", "devices", "deviceFilter", "rule"], event.target.value)}
                    />
                  </label>
                </div>
              ) : null}
            </Field>
            {!workload ? (
              <Field label="Authentication flows">
                <Chips
                  options={AUTH_FLOWS}
                  selected={flagList(asRecord(conditions.authenticationFlows).transferMethods)}
                  onChange={(next) => set(["conditions", "authenticationFlows"], next.length ? { transferMethods: next.join(",") } : null)}
                />
              </Field>
            ) : null}
          </Section>
        ) : null}

        {step === "grant" ? (
          <Section title="Grant" hint="Block the sign-in, or allow it once the selected controls are met.">
            <Choices
              value={block ? "block" : "grant"}
              options={[
                ["block", "Block access"],
                ["grant", "Grant access"],
              ]}
              onChange={(next) => setGrant({ block: next === "block" })}
            />
            {!block ? (
              <>
                <Chips options={GRANTS.filter(([value]) => !(strengthId && value === "mfa"))} selected={controls} onChange={(next) => setGrant({ controls: next })} />
                <div className="ca-form">
                  <label>
                    Require authentication strength
                    <select className="axis-input" value={strengthId} onChange={(event) => setGrant({ strength: event.target.value })}>
                      <option value="">None</option>
                      {strengths.items.map((row) => (
                        <option key={String(row.id)} value={String(row.id)}>
                          {rowTitle(row)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    For multiple controls
                    <select className="axis-input" value={grant.operator === "AND" ? "AND" : "OR"} onChange={(event) => setGrant({ operator: event.target.value })}>
                      <option value="AND">Require all the selected controls</option>
                      <option value="OR">Require one of the selected controls</option>
                    </select>
                  </label>
                </div>
                {terms.items.length || termIds.length ? (
                  <Field label="Terms of use">
                    <Chips
                      options={[...terms.items.map((row): [string, string] => [String(row.id), rowTitle(row)]), ...termIds.filter((id) => !terms.items.some((row) => row.id === id)).map((id): [string, string] => [id, id])]}
                      selected={termIds}
                      onChange={(next) => setGrant({ terms: next })}
                    />
                  </Field>
                ) : null}
              </>
            ) : null}
          </Section>
        ) : null}

        {step === "session" && block ? (
          <Section title="Session">
            <p className="muted ca-hint">Session controls aren't available when Grant is set to Block access.</p>
          </Section>
        ) : null}
        {step === "session" && !block ? (
          <Section title="Session" hint="Limits on the signed-in session.">
            <Toggle
              label="Use app enforced restrictions"
              checked={asRecord(session.applicationEnforcedRestrictions).isEnabled === true}
              onChange={(next) => setSession("applicationEnforcedRestrictions", next ? { isEnabled: true } : null)}
            />
            <Toggle
              label="Use Conditional Access App Control"
              checked={appControl.isEnabled === true}
              onChange={(next) => setSession("cloudAppSecurity", next ? { isEnabled: true, cloudAppSecurityType: "monitorOnly" } : null)}
            />
            {appControl.isEnabled === true ? (
              <div className="ca-nested">
                <select className="axis-input" value={String(appControl.cloudAppSecurityType ?? "monitorOnly")} onChange={(event) => setSession("cloudAppSecurity", { isEnabled: true, cloudAppSecurityType: event.target.value })}>
                  {APP_CONTROL.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}
            <Toggle
              label="Sign-in frequency"
              checked={frequency.isEnabled === true}
              onChange={(next) =>
                setSession(
                  "signInFrequency",
                  next ? { isEnabled: true, type: "hours", value: 12, frequencyInterval: "timeBased", authenticationType: "primaryAndSecondaryAuthentication" } : null,
                )
              }
            />
            {frequency.isEnabled === true ? (
              <div className="ca-form ca-nested">
                <label>
                  Every
                  <select
                    className="axis-input"
                    value={frequency.frequencyInterval === "everyTime" ? "everyTime" : String(frequency.type ?? "hours")}
                    onChange={(event) =>
                      setSession(
                        "signInFrequency",
                        event.target.value === "everyTime"
                          ? { ...frequency, isEnabled: true, type: null, value: null, frequencyInterval: "everyTime" }
                          : { ...frequency, type: event.target.value, value: Number(frequency.value) || 1, frequencyInterval: "timeBased" },
                      )
                    }
                  >
                    <option value="hours">Hours</option>
                    <option value="days">Days</option>
                    <option value="everyTime">Every time</option>
                  </select>
                </label>
                {frequency.frequencyInterval !== "everyTime" ? (
                  <label>
                    Value
                    <input
                      className="axis-input"
                      type="number"
                      min={1}
                      max={frequency.type === "days" ? 365 : 23}
                      value={Number(frequency.value) || 1}
                      onChange={(event) => setSession("signInFrequency", { ...frequency, value: Math.max(1, Number(event.target.value) || 1) })}
                    />
                  </label>
                ) : null}
                <label>
                  Applies to
                  <select
                    className="axis-input"
                    value={String(frequency.authenticationType ?? "primaryAndSecondaryAuthentication")}
                    onChange={(event) => setSession("signInFrequency", { ...frequency, authenticationType: event.target.value })}
                  >
                    <option value="primaryAndSecondaryAuthentication">Primary and secondary authentication</option>
                    <option value="secondaryAuthentication">Secondary authentication</option>
                  </select>
                </label>
              </div>
            ) : null}
            <label>
              Persistent browser session
              <select
                className="axis-input"
                value={persistent.isEnabled ? String(persistent.mode) : ""}
                onChange={(event) => setSession("persistentBrowser", event.target.value ? { isEnabled: true, mode: event.target.value } : null)}
              >
                <option value="">Not configured</option>
                <option value="always">Always persistent</option>
                <option value="never">Never persistent</option>
              </select>
            </label>
            <label>
              Customize continuous access evaluation
              <select className="axis-input" value={String(cae.mode ?? "")} onChange={(event) => setSession("continuousAccessEvaluation", event.target.value ? { mode: event.target.value } : null)}>
                <option value="">Not configured</option>
                {CAE.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <Toggle label="Disable resilience defaults" checked={session.disableResilienceDefaults === true} onChange={(next) => setSession("disableResilienceDefaults", next ? true : null)} />
            <Toggle
              label="Require token protection for sign-in sessions"
              checked={asRecord(session.secureSignInSession).isEnabled === true}
              onChange={(next) => setSession("secureSignInSession", next ? { isEnabled: true } : null)}
            />
          </Section>
        ) : null}

        {step === "review" ? (
          <Section title="Review">
            <Field label="Enable policy">
              <Choices value={String(policy.state ?? "")} options={STATES} onChange={(next) => set(["state"], next)} />
            </Field>
            {issues.length ? (
              <div className="ca-builder-field">
                {issues.map((issue) => (
                  <span key={issue} className={BLOCKING.test(issue) ? "ca-error" : "ca-warn"}>
                    {issue}
                  </span>
                ))}
              </div>
            ) : null}
            {review}
          </Section>
        ) : null}
      </div>

      <div className="page-header-actions">
        <button type="button" className="axis-btn" disabled={index <= 0} onClick={() => setStep(CA_STEPS[index - 1].id)}>
          Back
        </button>
        {step === "review" ? (
          finish(blocked)
        ) : (
          <button type="button" className="axis-btn axis-btn-primary" onClick={() => setStep(CA_STEPS[index + 1].id)}>
            Next
          </button>
        )}
      </div>
    </div>
  );
}
