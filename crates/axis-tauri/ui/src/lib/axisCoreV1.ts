import type { ReportData, ReportSource } from "./tenantReports";
import type { Severity } from "./reportActions";

// A released profile pins both its decisions and its references. Scans never fetch guidance.
export const profile = {
  id: "axis-core", name: "Axis Core security", version: "1.0.0", evaluatorVersion: "1.0.0", reviewed: "2026-12-29",
} as const;

export type Reference = { title: string; revision: string; url: string };
export type Observation = {
  outcome: "Passed" | "Failed" | "Verify evidence" | "Manual evidence" | "Not applicable";
  confidence?: "High" | "Medium";
  observed: string;
  comparisons?: import("./axisCore/evidence").SettingComparison[];
  facts?: Record<string, unknown>;
  affected?: { name: string; status: string }[];
};
export type Control = {
  id: string; revision: string; title: string; scope: string; expected: string;
  sources: ReportSource[]; evidence: string; access: string; references: Reference[];
  severity: Exclude<Severity, "Unrated">; impact: string; remediation: string;
  evaluate: (data: ReportData) => Observation;
  threshold?: {
    label: string; unit: "days" | "users"; value: number; min: number; max: number;
    configure: (value: number) => Control;
  };
};

// The same factory builds the published criterion and any profile-specific evaluation.
export function adjustable<T extends Control>(label: string, value: number, configure: (limit: number) => T,
  unit: "days" | "users" = "days"): T {
  return { ...configure(value), threshold: { label, unit, value, min: unit === "users" ? 2 : 1,
    max: unit === "users" ? 1000 : 3650, configure } };
}

export function scuba(id: string): Reference {
  return { title: "CISA SCuBA · " + id, revision: "ScubaGear v2.0.0",
    url: "https://github.com/cisagov/ScubaGear/blob/v2.0.0/PowerShell/ScubaGear/baselines/aad.md#" + id.replaceAll(".", "").toLowerCase() };
}

export function microsoft(title: string, path: string, revision: string): Reference {
  return { title: "Microsoft · " + title, revision,
    url: "https://learn.microsoft.com/en-us/" + path };
}

const authorization = microsoft("Entra authorization policy", "graph/api/resources/authorizationpolicy?view=graph-rest-1.0", "2024-05-24");
const compliance = microsoft("Intune compliance policy settings", "intune/device-security/compliance/overview", "2026-12-16");
const device = microsoft("Managed device properties", "graph/api/resources/intune-devices-manageddevice?view=graph-rest-1.0", "2025-04-16");
const policyAccess = "Policy.Read.All";
const deviceAccess = "DeviceManagementManagedDevices.Read.All · Intune";

export function verdict(ok: boolean | undefined, observed: string, facts?: Observation["facts"]): Observation {
  return { outcome: ok === undefined ? "Verify evidence" : ok ? "Passed" : "Failed", observed, facts };
}
const unknown = (message: string) => verdict(undefined, message);

function legacy(data: ReportData): Observation {
  const defaults = data.securityDefaults?.[0].isEnabled;
  if (defaults === true) return verdict(true, "Security defaults are enabled and block legacy authentication.", { securityDefaults: true });
  const clients = new Set<string>();
  let partial = 0, reportOnly = 0;
  for (const policy of data.accessBlocks ?? []) {
    if (policy.state === "disabled") continue;
    if (!Array.isArray(policy.grants)) { partial++; continue; }
    if (!policy.grants.includes("block")) continue;
    if (Array.isArray(policy.clients) && policy.clients.length && policy.clients.every(c => c === "browser" || c === "mobileAppsAndDesktopClients")) continue;
    if (policy.state === "enabledForReportingButNotEnforced") { reportOnly++; continue; }
    if (policy.state !== "enabled" || policy.grants.length !== 1 || policy.universal !== true || !Array.isArray(policy.clients) || !policy.clients.length) {
      partial++;
      continue;
    }
    for (const client of policy.clients) clients.add(client);
  }
  const covered = ["exchangeActiveSync", "other"].filter(c => clients.has("all") || clients.has(c)).length;
  const observed = covered + "/2 legacy client types blocked for all users and apps. Report-only blocks · " +
    reportOnly + ". Scoped or unresolved policies · " + partial + ".";
  const facts = { securityDefaults: defaults, policies: data.accessBlocks?.length, blockedClients: [...clients], partial, reportOnly };
  if (covered === 2) return verdict(true, observed, facts);
  if (partial || defaults !== false) return verdict(undefined, observed + " Confirm overlapping scopes and security defaults.", facts);
  return verdict(false, observed + " Security defaults are off.", facts);
}

function admins(data: ReportData): Observation {
  const rows = data.registrations ?? [];
  const admins = rows.filter(r => r.isAdmin === true);
  const gaps = admins.filter(r => r.isMfaCapable === false);
  const incomplete = rows.filter(r => typeof r.isAdmin !== "boolean" || r.isAdmin && typeof r.isMfaCapable !== "boolean").length;
  if (!admins.length) return unknown("No administrator registrations visible. Verify directory coverage.");
  const status = gaps.length ? false : incomplete ? undefined : true;
  return { ...verdict(status, (status === true ? "All " + admins.length + " reported administrators have an allowed MFA method." :
    gaps.length + " of " + admins.length + " reported administrators lack an allowed MFA method. Incomplete records · " + incomplete + ".")),
    facts: { registrations: rows.length, admins: admins.length, notCapable: gaps.length, incomplete },
    affected: gaps.map(r => ({ name: r.userPrincipalName || r.userDisplayName || r.id, status: "No allowed MFA method" })) };
}

function windows(data: ReportData, encryption: boolean, checkInDays: number): Observation {
  const devices = data.managedDevices ?? [];
  if (!devices.length) return unknown("Intune returned no managed devices. Confirm enrolment and inventory visibility.");
  const rows = devices.filter(d => typeof d.operatingSystem === "string" && d.operatingSystem.trim().toLowerCase() === "windows");
  if (!rows.length) return unknown("No Windows devices visible among " + devices.length + " Intune devices. Confirm enrolment and visibility.");
  const at = Date.parse(data.at);
  const affected: NonNullable<Observation["affected"]> = [];
  let failed = 0;
  for (const d of rows) {
    const age = at - Date.parse(d.lastSyncDateTime ?? "");
    const ok = encryption ? d.isEncrypted : d.complianceState === "compliant" ? true : d.complianceState === "noncompliant" ? false : undefined;
    let status: string;
    if (!(age >= 0 && age <= checkInDays * 86400000)) status = "Missing or stale check-in";
    else if (ok === true) continue;
    else if (ok === false) { failed++; status = encryption ? "Unencrypted" : "Noncompliant"; }
    else status = encryption ? "Encryption unknown" : d.complianceState || "Compliance unknown";
    affected.push({ name: d.deviceName || d.id, status });
  }
  const incomplete = affected.length - failed + devices.filter(d => typeof d.operatingSystem !== "string" || !d.operatingSystem.trim()).length;
  return { ...verdict(failed ? false : incomplete ? undefined : true,
    failed + " of " + rows.length + " Windows devices " + (encryption ? "unencrypted" : "noncompliant") +
    " · " + incomplete + " records with uncertain status or platform."),
    facts: { managed: devices.length, windows: rows.length, failed, incomplete, checkInDays }, affected };
}

function forwarding(data: ReportData): Observation {
  const rows = data.forwarding ?? [];
  const on = rows.filter(r => r.AutoForwardingMode === "On");
  const unclear = rows.filter(r => !["On", "Off"].includes(r.AutoForwardingMode ?? ""));
  const automatic = unclear.filter(r => r.AutoForwardingMode === "Automatic").length;
  const defaults = rows.filter(r => r.IsDefault === true).length;
  return { ...verdict(on.length ? false : unclear.length || defaults !== 1 ? undefined : true,
    [on.length + " on", (rows.length - on.length - unclear.length) + " off", automatic + " automatic",
      (unclear.length - automatic) + " unknown"].join(" · ") + (defaults === 1 ? "." : ". Cannot identify a unique default policy.")),
    facts: { policies: rows.length, defaults, enabled: on.length, automatic, unknown: unclear.length - automatic },
    affected: [...on, ...unclear].map(r => ({ name: r.Name || r.id, status: r.AutoForwardingMode || "Unknown" })) };
}

export const controls: readonly Control[] = [
  {
    id: "AX-ENT-01", revision: "1.0.0", title: "Block legacy authentication", severity: "High",
    scope: "Entra sign-ins across all users and resources. Scoped policies need separate coverage evidence.",
    expected: "Security defaults enabled or enabled Conditional Access blocks cover Exchange ActiveSync and other legacy clients.",
    sources: ["securityDefaults", "accessBlocks"], evidence: "Graph · Security defaults and Conditional Access policy conditions and grants", access: policyAccess,
    references: [scuba("MS.AAD.1.1v1"), microsoft("Baseline security mode · legacy authentication", "microsoft-365/baseline-security-mode/baseline-security-mode-settings?view=o365-worldwide", "2026-12-16"),
      microsoft("Security defaults", "entra/fundamentals/security-defaults#block-legacy-authentication-protocols", "2026-10-16")],
    impact: "Legacy clients can expose accounts to password attacks without MFA.",
    remediation: "Identify remaining legacy sign-ins. Check exclusions and emergency access, pilot blocking both client types and verify enforced coverage.",
    evaluate: legacy,
  },
  {
    id: "AX-ENT-02", revision: "1.0.0", title: "Administrator MFA capability", severity: "Critical",
    scope: "Administrators visible in the registration report. Capability alone cannot prove enforcement or phishing resistance.",
    expected: "Every reported administrator has an MFA method allowed by policy.",
    sources: ["registrations"], evidence: "Graph · Authentication method registration · isAdmin and isMfaCapable", access: "AuditLog.Read.All · Entra ID P1 or P2",
    references: [microsoft("MFA registration for administrators", "entra/fundamentals/security-defaults", "2026-10-16"),
      microsoft("Authentication registration details", "graph/api/resources/userregistrationdetails?view=graph-rest-1.0", "2024-07-22")],
    impact: "An administrator without an allowed second factor may be unable to meet secure sign-in requirements.",
    remediation: "Verify each account, register a phishing-resistant method, then separately confirm MFA enforcement and emergency access.",
    evaluate: admins,
  },
  {
    id: "AX-ENT-03", revision: "1.0.0", title: "Restrict application registration", severity: "High",
    scope: "Default Entra user role. Explicit application developer and administrator roles are outside this check.",
    expected: "The default user role cannot register applications.",
    sources: ["authorizationPolicy"], evidence: "Graph · Authorization policy · allowedToCreateApps", access: policyAccess,
    references: [scuba("MS.AAD.5.1v1"), microsoft("Default user permissions", "graph/api/resources/defaultuserrolepermissions?view=graph-rest-1.0", "2024-07-22")],
    impact: "Unrestricted registrations make unmanaged applications and credentials harder to govern.",
    remediation: "Inventory registration dependencies, restrict default registration and delegate approved creation to designated owners.",
    evaluate: data => {
      const value = data.authorizationPolicy?.[0].allowedToCreateApps;
      return typeof value === "boolean" ? verdict(!value, value ? "Default users can register applications." :
        "Application registration is restricted for default users.", { allowedToCreateApps: value }) : unknown("Registration setting unavailable.");
    },
  },
  {
    id: "AX-ENT-04", revision: "1.0.0", title: "Route application consent requests", severity: "Medium",
    scope: "Tenant consent request workflow. Reviewer availability and prior grants require separate checks.",
    expected: "The admin consent workflow is enabled with at least one reviewer scope.",
    sources: ["consentRequests"], evidence: "Graph · Admin consent request policy · isEnabled and reviewers", access: policyAccess,
    references: [scuba("MS.AAD.5.3v1"), microsoft("Admin consent request policy", "graph/api/resources/adminconsentrequestpolicy?view=graph-rest-1.0", "2024-07-22")],
    impact: "Requests for application data access may bypass a consistent review process.",
    remediation: "Establish an approval process, assign accountable reviewers and validate the request path with a low-risk application.",
    evaluate: data => {
      const policy = data.consentRequests?.[0];
      if (policy?.isEnabled === false) return verdict(false, "The admin consent workflow is disabled.", { isEnabled: false });
      if (policy?.isEnabled !== true || typeof policy.reviewers !== "number" || !Number.isInteger(policy.reviewers)) return unknown("Workflow or reviewer details unavailable.");
      return verdict(policy.reviewers > 0, "Workflow enabled · " + policy.reviewers + (policy.reviewers === 1 ? " reviewer scope." : " reviewer scopes."),
        { isEnabled: true, reviewerScopes: policy.reviewers });
    },
  },
  {
    id: "AX-ENT-05", revision: "1.0.0", title: "Limit guest directory visibility", severity: "Medium",
    scope: "Default directory access for guests, excluding other assigned roles.",
    expected: "Guests receive the Guest User or Restricted Guest User role.",
    sources: ["authorizationPolicy"], evidence: "Graph · Authorization policy · guestUserRoleId", access: policyAccess,
    references: [scuba("MS.AAD.8.1v1"), authorization],
    impact: "Member-level visibility can disclose internal directory information to external collaborators.",
    remediation: "Verify collaboration requirements, then limit the default guest role and review exceptional role assignments.",
    evaluate: data => {
      switch (String(data.authorizationPolicy?.[0].guestUserRoleId).toLowerCase()) {
        case "10dae51f-b6af-4016-8d66-8c2a99b929b3": return verdict(true, "Guest User role.");
        case "2af84b1e-32c8-42b7-82bc-daa82404023b": return verdict(true, "Restricted Guest User role.");
        case "a0b1b346-4d3e-4e8b-98f8-753987be4970": return verdict(false, "Guests receive the full User role.");
        default: return unknown("Guest role is absent or unrecognised.");
      }
    },
  },
  {
    id: "AX-ENT-06", revision: "1.0.0", title: "Restrict guest invitations", severity: "Medium",
    scope: "Tenant invitation policy. Axis accepts the combined administrator and Guest Inviter option.",
    expected: "Invitations are disabled or limited to administrators and Guest Inviters.",
    sources: ["authorizationPolicy"], evidence: "Graph · Authorization policy · allowInvitesFrom", access: policyAccess,
    references: [scuba("MS.AAD.8.2v1"), authorization],
    impact: "Broad invitation rights can bring external identities into the tenant without a designated sponsor.",
    remediation: "Identify legitimate sponsors and restrict invitations to designated roles. Review existing guests separately.",
    evaluate: data => {
      switch (data.authorizationPolicy?.[0].allowInvitesFrom) {
        case "none": return verdict(true, "Guest invitations disabled.");
        case "adminsAndGuestInviters": return verdict(true, "Administrators and Guest Inviters only.");
        case "adminsGuestInvitersAndAllMembers": return verdict(false, "All members can invite guests.");
        case "everyone": return verdict(false, "Everyone, including guests, can invite guests.");
        default: return unknown("Invitation setting is absent or unrecognised.");
      }
    },
  },
  {
    id: "AX-INT-01", revision: "1.0.0", title: "Unassigned devices default to noncompliant", severity: "High",
    scope: "Intune tenant compliance default, independent of individual device status.",
    expected: "Devices without a targeted compliance policy are marked noncompliant.",
    sources: ["complianceSettings"], evidence: "Graph · Device management settings · secureByDefault", access: "DeviceManagementConfiguration.Read.All · Intune",
    references: [compliance, microsoft("Device management settings", "graph/api/resources/intune-deviceconfig-devicemanagementsettings?view=graph-rest-1.0", "2025-10-11")],
    impact: "Devices missing a policy may satisfy a compliant-device access requirement without being checked.",
    remediation: "Find assignment gaps before changing the default. Pilot policy coverage and check for potential Conditional Access lockouts.",
    evaluate: data => {
      const value = data.complianceSettings?.[0].secureByDefault;
      return typeof value === "boolean" ? verdict(value, "Unassigned devices default to " + (value ? "noncompliant." : "compliant."), { secureByDefault: value }) :
        unknown("Intune did not return the compliance default.");
    },
  },
  adjustable<Control>("Maximum check-in age", 30, days => ({
    id: "AX-INT-02", revision: "1.0.0", title: "Windows device encryption", severity: "High",
    scope: "Visible Intune Windows devices. Axis requires a check-in within " + days + " days. Recovery key escrow and encryption method are separate.",
    expected: "Every in-scope Windows device reports encryption enabled.",
    sources: ["managedDevices"], evidence: "Graph · Managed devices · isEncrypted and lastSyncDateTime", access: deviceAccess,
    references: [microsoft("Windows compliance · storage encryption", "intune/device-security/compliance/ref-windows-settings", "2026-09-17"), device],
    impact: "Files on a lost or stolen device may be readable without signing in.",
    remediation: "Verify inventory visibility and device sync. Check recovery key escrow and resolve encryption blockers before verifying the next report.",
    evaluate: data => windows(data, true, days),
  })),
  adjustable<Control>("Maximum check-in age", 30, days => ({
    id: "AX-INT-03", revision: "1.0.0", title: "Windows device compliance", severity: "High",
    scope: "Visible Intune Windows devices. Axis requires a check-in within " + days + " days. Reported state alone cannot establish policy coverage.",
    expected: "Every in-scope Windows device reports compliant.",
    sources: ["managedDevices"], evidence: "Graph · Managed devices · complianceState and lastSyncDateTime", access: deviceAccess,
    references: [compliance, device],
    impact: "Devices with unmet security requirements may expose data or lose access to services.",
    remediation: "Confirm enrolment, visibility and policy assignments. Inspect failing settings and verify the next device evaluation.",
    evaluate: data => windows(data, false, days),
  })),
  {
    id: "AX-EXO-01", revision: "1.0.0", title: "Block automatic external forwarding", severity: "High",
    scope: "All Exchange outbound spam policy configurations, including the default. Actual rule targeting and mail flow are separate.",
    expected: "No policy explicitly allows forwarding. A pass requires Off everywhere because Automatic can vary by tenant.",
    sources: ["forwarding"], evidence: "Exchange Online · Get-HostedOutboundSpamFilterPolicy · AutoForwardingMode", access: "Exchange Online · read outbound spam policies",
    references: [microsoft("Outbound automatic forwarding", "defender-office-365/outbound-spam-policies-external-email-forwarding", "2026-08-18")],
    impact: "Permissive forwarding policies can allow business mail to leave the organisation without oversight.",
    remediation: "Check rule scope and dependencies, confirm effective forwarding behaviour and explicitly disable unapproved external forwarding.",
    evaluate: forwarding,
  },
  {
    id: "AX-SPO-01", revision: "1.0.0", title: "Require authenticated SharePoint sharing", severity: "High",
    scope: "Tenant sharing ceiling. Individual site settings and existing links require separate evidence.",
    expected: "The SharePoint tenant disallows anonymous Anyone links.",
    sources: ["shareSettings"], evidence: "Graph · SharePoint tenant settings · sharingCapability", access: "SharePointTenantSettings.Read.All",
    references: [microsoft("SharePoint external sharing", "sharepoint/turn-external-sharing-on-or-off", "2026-06-30"),
      microsoft("SharePoint settings", "graph/api/resources/sharepointsettings?view=graph-rest-1.0", "2024-07-22")],
    impact: "Anonymous links can be forwarded outside the intended audience.",
    remediation: "Identify sites using anonymous links, plan authenticated alternatives and restrict the sharing ceiling to the approved level.",
    evaluate: data => {
      switch (data.shareSettings?.[0].sharingCapability) {
        case "disabled": return verdict(true, "External sharing disabled.");
        case "existingExternalUserSharingOnly": return verdict(true, "Existing guests only.");
        case "externalUserSharingOnly": return verdict(true, "New and existing guests only.");
        case "externalUserAndGuestSharing": return verdict(false, "Anyone links permitted by the tenant.");
        default: return unknown("Sharing capability is absent or unrecognised.");
      }
    },
  },
];
