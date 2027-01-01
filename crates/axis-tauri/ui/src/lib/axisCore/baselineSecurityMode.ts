import { microsoft, verdict } from "../axisCoreV1";
import { idcrlRetirement, sharePointIdcrl } from "./collaboration";
import { access, appRestrictions, consent } from "./identity";
import { control, flag, graph, manual, outside, read, unknown, type Read, type Rule, type Workload } from "./rules";

export const bsmIndex = "microsoft-365/baseline-security-mode/baseline-security-mode-settings?view=o365-worldwide";
const sections = { AUTH: "authentication", APPS: "applications", FILES: "files", ROOM: "room-devices" };
export function bsmReference(key: string) {
  const section = sections[key.split("-")[0] as keyof typeof sections];
  return microsoft("365 Baseline security mode · " + section.replace("-", " ") + " · " + key, bsmIndex + "#" + section + "-1", "2026-12-16");
}
function setting(key: string, workload: Workload, title: string, expected: string, remediation: string, reading: Read,
  severity: Rule["severity"] = "High") {
  return control(workload, title, expected, remediation, reading, bsmReference(key), "BSM-" + key, "1", severity,
    "Microsoft 365 Baseline security mode · " + workload + ". Check the effective setting for the indicated users and service.");
}

const approved = graph(["approvalPolicies"], "Intune operationApprovalPolicies · second-admin approval policies and approver groups", d => {
  const policies = d.approvalPolicies!;
  if (!policies.length) return verdict(false, "No multi-admin approval policy is configured.");
  const assigned = policies.filter(r => (r.approvers ?? 0) > 0);
  const kinds = new Set(assigned.map(r => r.kind));
  if (policies.some(r => !r.kind || r.approvers == null)) return unknown("Policy types or approver groups are missing.");
  const observed = assigned.length + " policies with approvers across " + kinds.size + " action types.";
  if (!assigned.length || !kinds.has("app") || !kinds.has("script")) return verdict(false, observed + " App or script approval missing.");
  return unknown(observed + " Verify device operations, RBAC, platform coverage and distinct approver membership.");
}, "DeviceManagementRBAC.Read.All");

const enrollment = (kind: "limit" | "notification") =>
  graph(["enrollmentPolicies"], "Intune enrollment configurations · assignments, limits and notification templates", d => {
    const policies = d.enrollmentPolicies!.filter(r => r.kind === kind);
    if (kind === "limit") {
      const limits = policies.map(p => p.limit).filter((v): v is number => typeof v === "number" && v > 0);
      if (!limits.length) return unknown("No usable enrollment limit was returned. Inspect the default restriction.");
      const cap = new Set(limits).size === 1 ? String(limits[0]) : Math.min(...limits) + "–" + Math.max(...limits);
      return unknown("Configured limit · " + cap +
        " devices per user. Compare assignment priority with the approved tenant cap. Microsoft specifies no universal numeric target.");
    }
    if (!policies.length) return verdict(false, "No enrollment notification policy returned.");
    const effective = policies.filter(p => p.all && (p.channels ?? 0) > 0);
    if (effective.length) return unknown(effective.length + " all-user notification policies. Verify platform coverage and notification delivery.");
    if (policies.every(p => p.targets === 0 || p.channels === 0)) return verdict(false, "No assigned policy with a notification channel.");
    return unknown(policies.length + " scoped notification policies. Verify platform, assignment and channel coverage.");
  }, "DeviceManagementServiceConfig.Read.All");

const idcrl = setting("AUTH-10", "SharePoint", "Disable IDCRL authentication", "Block legacy client connections to SharePoint and OneDrive.",
  "For historical evidence, check IDCRLSuccessSignIn in existing audit records. Microsoft retired IDCRL on 1 May 2026.",
  graph(["shareSettings"], "SharePoint · collection date and isLegacyAuthProtocolsEnabled", d =>
    sharePointIdcrl(d.at, d.shareSettings![0].isLegacyAuthProtocolsEnabled), "SharePointTenantSettings.Read.All"));
idcrl.references.push(idcrlRetirement);

export const securityMode: Rule[] = [
  setting("AUTH-01", "Entra", "Protect admin portals with phishing-resistant MFA", "Require phishing-resistant authentication for administrative portal access.",
    "Check authentication strength and scope on the admin portal policies, including excluded roles.", access("phishing-resistant MFA", "portals")),
  setting("AUTH-03", "Applications", "Prevent new app secrets", "Prevent adding passwords to application registrations.",
    "Use managed identities, federation or certificates. Review per-application policy overrides.", appRestrictions("passwordAddition", undefined, true)),
  setting("AUTH-04", "Applications", "Limit low-risk self-consent", "Disable self-consent or restrict it to low-risk permissions for certified and single-tenant apps.",
    "Check publisher and permission classifications and route other requests to administrators.", consent(false)),
  setting("AUTH-05", "Applications", "Constrain new multi-tenant app audiences", "New multi-tenant applications declare a tenant allow list.",
    "Require declared tenants before onboarding multi-tenant applications and review existing audiences.",
    manual("Inspect the new-app tenant restriction in Baseline security mode → Authentication and its recent app creation report.")),
  setting("AUTH-09", "SharePoint", "Legacy RPS browser connections", "Block legacy browser authentication for SharePoint and OneDrive.",
    "Confirm retirement of legacy browser sign-in for any nonstandard environment.",
    read([], "Commercial Microsoft 365", "Microsoft retirement notice in Baseline security mode", () =>
      outside("Microsoft retired RPS browser authentication for enterprise tenants in October 2025."))),
  idcrl,
  setting("AUTH-11", "SharePoint", "Prevent new custom script", "Block new custom scripts in sites.",
    "Limit custom script and migrate approved extensions to the SharePoint Framework.",
    manual("Check the custom script setting in Baseline security mode and inspect site overrides using DenyAddAndCustomizePages.")),
  setting("AUTH-12", "SharePoint", "Restrict the SharePoint store", "Prevent users installing apps from the SharePoint store.",
    "Use approved applications in the organisation catalogue.",
    manual("Check SharePoint admin → More features → Apps → Configure Store Settings and the effective store access restriction."), "Medium"),
  setting("AUTH-13", "Exchange", "Disable organisation-wide EWS access", "Disable organisation-wide Exchange Web Services access.",
    "Identify remaining EWS clients and scoped exceptions before migrating them to Microsoft Graph.",
    read(["orgSecurity"], "Exchange Online · read configuration", "Get-OrganizationConfig · EwsEnabled", d =>
      flag(d.orgSecurity![0].ewsEnabled, false, "Organisation-wide EWS"))),
  setting("AUTH-14", "Intune", "Require MFA for Intune administration", "Intune administrator sign-ins require MFA.",
    "Check administrator coverage and require MFA for the Intune admin centre.", access("mfa", "intune")),
  setting("AUTH-15", "Intune", "Require a second administrator", "Sensitive Intune changes need a separate approver.",
    "Protect app, script, device and RBAC changes with approval policies and independent approver groups.", approved),
  setting("AUTH-16", "Intune", "Protect Intune portal access", "Administrators use compliant devices for Intune portal access.",
    "Check administrator assignment and require compliant devices for the Intune admin centre.", access("compliant device", "intune")),
  setting("AUTH-17", "Intune", "Require MFA during device enrollment", "Intune enrollment requires MFA for all targeted users.",
    "Require MFA for Intune Enrollment. Validate the enrollment flow for shared and room devices.", access("mfa", "enroll")),
  setting("AUTH-18", "Power Platform", "Protect Power Platform administration", "Require MFA on Power Platform and Dynamics administration.",
    "Include administrators and both portals in enforced MFA coverage.",
    manual("Verify admin sign-in protection in Baseline security mode → Authentication and effective Conditional Access for Power Platform and Dynamics.")),
  setting("AUTH-19", "OneDrive", "Restrict pre-authenticated file URLs", "Block client-facing TempAuth URLs for third-party applications.",
    "Move external file integrations to authenticated, scoped access.",
    manual("Check the third-party pre-authenticated URL restriction and its affected applications in Baseline security mode → Authentication.")),
  setting("AUTH-21", "Teams", "Block trial-tenant federation", "Reject federation from trial-only Microsoft 365 tenants.",
    "Block trial tenants and check external collaboration dependencies.",
    manual("Inspect Get-CsTenantFederationConfiguration for ExternalAccessWithTrialTenants = Blocked.")),
  setting("AUTH-22", "Teams", "Keep external attendees in the lobby", "Require external meeting participants to wait for admission.",
    "Restrict lobby bypass to internal participants and review overrides.",
    manual("Verify AutoAdmittedUsers excludes external participants in the effective Teams meeting policies. Check trusted and guest access.")),
  setting("APPS-01", "Power Platform", "Restrict cross-tenant connections", "Apps and flows cannot freely connect to external tenants.",
    "Use tenant isolation and limit exceptions to approved connection directions.",
    manual("Inspect the tenant isolation policy, inbound and outbound exceptions in Power Platform admin centre.")),
  setting("APPS-02", "Exchange", "Scope mailbox access with Exchange RBAC", "Applications require scoped Exchange RBAC permissions.",
    "Replace broad mailbox permissions with scoped application roles. Review any remaining Entra grants.",
    manual("Compare the Baseline security mode application report with Exchange application role assignments, scopes and residual Entra permissions.")),
  setting("APPS-09", "Teams", "Prevent display-name impersonation", "Meeting participants cannot rename themselves.",
    "Restrict name changes through effective Teams meeting policy.",
    manual("Inspect the meeting participant name-change setting in Teams admin → Meetings → Meeting policies, including custom assignments."), "Medium"),
  setting("APPS-10", "SharePoint", "Restrict classic page changes", "Block creating and editing classic SharePoint pages.",
    "Migrate dependencies to modern pages and restrict classic page authoring.",
    manual("Check classic page creation and editing in Baseline security mode → Applications and affected sites."), "Medium"),
  setting("APPS-11", "SharePoint", "Scope highly privileged file access", "Third-party high-privilege apps need explicitly scoped access to files and sites.",
    "Scope high-privilege access to approved SharePoint and OneDrive resources.",
    manual("Review the Baseline security mode report for HPA apps and confirm site-specific resource grants and restrictions.")),
  setting("APPS-12", "Purview", "Restrict guest eDiscovery roles", "Prevent newly assigning eDiscovery roles to guest accounts.",
    "Block new guest role assignments and separately review existing guest memberships.",
    manual("Check the new eDiscovery guest restriction in Baseline security mode → Applications. Verify current Purview eDiscovery role groups.")),
  setting("ROOM-01", "Teams Rooms", "Restrict room account file access", "Resource accounts for Teams Rooms cannot access Microsoft 365 files.",
    "Restrict resource account access in SharePoint and OneDrive after validating meeting workflows.",
    manual("Confirm Teams Rooms are used. Inspect Get-SPOTenant RestrictResourceAccountAccess and relevant resource account exceptions.")),
  setting("ROOM-02", "Teams Rooms", "Require managed compliant rooms", "Only compliant, managed Teams Rooms devices can sign in.",
    "Require compliance for room devices and check enrollment and assignment scope.",
    manual("Identify room resource accounts and check enforced Conditional Access and device compliance for their sign-ins.")),
  setting("ROOM-03", "Teams Rooms", "Limit resource accounts to room clients", "Block room account use on unmanaged devices and unrelated Microsoft 365 clients.",
    "Restrict resource account use to supported room sign-in flows.",
    manual("Verify Conditional Access targeting of resource accounts, client applications, device filters and exclusions.")),
  setting("ROOM-06", "Intune", "Cap devices per user", "Limit enrollment to the organisation’s approved number of devices per user.",
    "Review current demand and set the lowest operational limit. Check group overrides by priority.", enrollment("limit"), "Medium"),
  setting("ROOM-07", "Intune", "Notify users on new enrollment", "Users receive a notification for each device enrolled with their account.",
    "Configure enrollment notification channels and target all applicable platforms and users.", enrollment("notification"), "Medium"),
];

const office = [
  ["AUTH-06", "Block Office basic authentication", "Block basic authentication prompts in Microsoft 365 Apps.", "Migrate servers to modern authentication and block basic prompts."],
  ["AUTH-07", "Secure file-open protocols", "Block insecure transport protocols when Office opens files.", "Move linked content to secure endpoints and block insecure opens."],
  ["AUTH-08", "Disable FPRPC file access", "Prevent Office using FrontPage Remote Procedure Call for file opens.", "Migrate legacy document endpoints and disable FPRPC."],
  ["APPS-03", "Allow only approved COM add-ins", "Block unmanaged COM add-ins outside the administrative allow list.", "Inventory required COM add-ins and permit approved identifiers only."],
  ["APPS-04", "Harden VBA macro handling", "Require macro scanning, stronger signing and trusted publishers.", "Review macro runtime scanning, signature requirements and trusted publishers across Office apps."],
  ["APPS-05", "Secure Excel web functions", "Prevent worksheet functions from contacting insecure web endpoints.", "Replace insecure workbook data sources and enforce secure transport."],
  ["APPS-06", "Disable Excel DDE lookup", "Prevent Dynamic Data Exchange server lookup in Excel.", "Disable server lookup and migrate dependent workbooks."],
  ["APPS-07", "Disable Excel 4.0 macros", "Excel cannot run legacy XLM macros.", "Migrate XLM workflows and disable the legacy macro engine."],
  ["APPS-08", "Block untrusted query files", "Restrict connections from untrusted Microsoft Query files.", "Require trusted query sources and block untrusted connections."],
  ["FILES-01", "Isolate ancient Office formats", "Open the oldest document formats in Protected View without editing.", "Review file block policies and prevent editing the oldest formats."],
  ["FILES-02", "Isolate older Office formats", "Older file types use Protected View before editing.", "Apply the recommended file block policy for older formats and check any stricter restrictions."],
  ["FILES-03", "Disable ActiveX", "Block ActiveX controls in Office documents.", "Migrate ActiveX dependencies and disable controls."],
  ["FILES-04", "Block legacy embedded objects", "Prevent embedded OLE Graph and OrgChart objects.", "Replace embedded legacy objects and block both object types."],
  ["FILES-05", "Disable Excel DDE launch", "Block launching Dynamic Data Exchange servers from Excel.", "Disable server launch and replace affected automation."],
  ["FILES-06", "Restrict Publisher", "Block Microsoft Publisher in the affected Office deployment.", "Migrate dependent publications and verify app restrictions."],
];
for (const [key, title, expected, action] of office) {
  const area = key.startsWith("AUTH") ? "Authentication" : key.startsWith("APPS") ? "Applications" : "Files";
  securityMode.push(setting(key, "Microsoft 365 Apps", title, expected, action,
    manual("Inspect Baseline security mode → " + area + " and the effective Office Cloud Policy or device policy. " + expected)));
}
