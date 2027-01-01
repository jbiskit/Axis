import type { ReportSource } from "./tenantReports";

export type ReportDefinition = {
  id: string;
  area: string;
  purpose: "Cost" | "Security" | "Operations" | "Audit";
  required: ReportSource[];
  optional?: ReportSource[];
  source: string;
  unit: string;
  expected: string;
  guidance: string;
  empty?: "clear" | "unknown" | "review";
  costField?: string;
};

const definitions = {
  "Blocked & licensed": {
    id: "AX-RPT-BLOCKED-LICENSED",
    area: "Microsoft 365", purpose: "Cost", required: ["users"], optional: ["products", "activity"], empty: "clear", costField: "Cost / mo",
    source: "Entra users and licence assignments", unit: "blocked accounts with licences",
    expected: "Blocked accounts have a documented reason to retain paid licences.",
    guidance: "Check retention, mailbox needs and group assignments before reclaiming seats. The monthly figure is the assigned cost.",
  },
  "Inactive licences": {
    id: "AX-RPT-INACTIVE-LICENCES",
    area: "Microsoft 365", purpose: "Cost", required: ["users", "activity"], optional: ["products", "apps", "signIns"], costField: "Cost / mo",
    source: "Microsoft 365 active users · 90 days · Entra sign-in context", unit: "accounts inactive for 90+ days",
    expected: "Enabled, licensed users show recent activity in reported services.",
    guidance: "Review dated inactivity with the owner. When usage is concealed or unmatched, the last successful Entra sign-in helps prioritise checks. Sign-ins alone cannot establish unused licences or savings.",
  },
  "Overlapping licences": {
    id: "AX-RPT-OVERLAPPING-LICENCES",
    area: "Microsoft 365", purpose: "Cost", required: ["users", "products"], costField: "Candidate / mo",
    source: "Entra products and service plans", unit: "accounts with overlapping products",
    expected: "Each product adds an enabled user service plan.",
    guidance: "Check the named product against the remaining plans, add-on prerequisites, quota and contract rights. One candidate per user is shown. Confirm the actual saving at renewal.",
  },
  "Licence optimisation": {
    id: "AX-RPT-LICENCE-OPTIMISATION",
    area: "Microsoft 365", purpose: "Cost", required: ["users", "products"], optional: ["activity", "apps", "subscriptions"], costField: "Saving / mo",
    source: "Enabled user plans and contracted prices", unit: "lower-cost options",
    expected: "Current subscriptions match the lowest modelled price for the selected features.",
    guidance: "Accounts with only free, developer or trial products stay in inventory unless you enter a seat price. Check required features before comparing products.",
  },
  "Subscription capacity": {
    id: "AX-RPT-SUBSCRIPTION-CAPACITY",
    area: "Microsoft 365", purpose: "Cost", required: ["products"], optional: ["subscriptions"], costField: "Idle cost / mo",
    source: "Entra subscribed SKUs and subscriptions", unit: "capacity or status exceptions",
    expected: "Subscriptions are enabled and within capacity. Review spare seats at renewal.",
    guidance: "Available units show inventory. Only reconciled, non-trial user subscriptions with positive seat prices contribute to estimated idle cost. Confirm billing and renewal commitments before counting any saving.",
  },
  "Subscription lifecycle": {
    id: "AX-RPT-SUBSCRIPTION-LIFECYCLE",
    area: "Microsoft 365", purpose: "Cost", required: ["subscriptions"], optional: ["products"],
    source: "Directory subscriptions", unit: "transitions or service warnings",
    expected: "Active subscriptions have no lifecycle transition due within 60 days.",
    guidance: "Check upcoming transitions, trials and suspended subscriptions with the billing owner. A lifecycle date may differ from the cancellation deadline.",
  },
  "Licence assignment errors": {
    id: "AX-RPT-LICENCE-ASSIGNMENT-ERRORS",
    area: "Microsoft 365", purpose: "Operations", required: ["users"], optional: ["products"],
    source: "Entra licence assignment states", unit: "assignment errors",
    expected: "Assigned licences are provisioned without errors.",
    guidance: "Review the service error and whether the licence comes from a group. Resolve dependencies and capacity before retrying.",
  },
  "Copilot adoption": {
    id: "AX-RPT-COPILOT-ADOPTION",
    area: "Copilot", purpose: "Cost", required: ["copilot"],
    source: "Microsoft 365 Copilot usage · 90 days", unit: "seats without observed use",
    expected: "Licensed users show recent Copilot activity.",
    guidance: "Check user readiness and assignment age before renewing. The report covers licensed Copilot users only. A missing date alone cannot establish inactivity.",
  },
  "Mailbox capacity": {
    id: "AX-RPT-MAILBOX-CAPACITY",
    area: "Exchange", purpose: "Operations", required: ["mailboxes"],
    source: "Microsoft 365 mailbox usage or Exchange", unit: "mailboxes near or over quota",
    expected: "Usage stays below warning quotas and 85% of the receive limit.",
    guidance: "Check the actual send and receive limits, retention and archiving. Open an enabled archive to read its separate usage outside Discovery.",
  },
  "External forwarding": {
    id: "AX-RPT-EXTERNAL-FORWARDING",
    area: "Exchange", purpose: "Security", required: ["forwarding"], empty: "unknown",
    source: "Exchange outbound spam policies", unit: "policies allowing forwarding",
    expected: "Outbound policies do not explicitly allow automatic external forwarding.",
    guidance: "Check rule state, priority, exceptions and mail flow rules. Automatic mode needs verification. A policy setting alone does not establish actual mail flow.",
  },
  "DKIM signing": {
    id: "AX-RPT-DKIM-SIGNING",
    area: "Exchange", purpose: "Security", required: ["dkim"], optional: ["domainAuthentication"], empty: "unknown",
    source: "Exchange signing configurations, accepted domains and selector DNS", unit: "domains with signing gaps",
    expected: "Each accepted domain has one enabled, valid signing configuration and a published DKIM key.",
    guidance: "Identify active senders. Check the signing configuration and both selectors for each domain. Confirm any non-sending domains separately. DNS timeouts and domains beyond the 50-domain lookup limit need verification.",
  },
  "SharePoint storage": {
    id: "AX-RPT-SHAREPOINT-STORAGE",
    area: "SharePoint", purpose: "Cost", required: ["sites"],
    source: "SharePoint site usage · 90 days", unit: "sites near quota or inactive with data",
    expected: "Sites are below 85% of their reported quota and have recent activity.",
    guidance: "Review high usage and inactive sites with the owner. Site quotas can be automatic. Verify version history, retention and holds before moving data.",
  },
  "OneDrive storage": {
    id: "AX-RPT-ONEDRIVE-STORAGE",
    area: "OneDrive", purpose: "Cost", required: ["drives"],
    source: "OneDrive account usage · 90 days", unit: "drives near quota or inactive with data",
    expected: "Drives are below 85% of their reported quota and have recent activity.",
    guidance: "Prioritise quota pressure and stale drives holding data. Verify ownership, offboarding and retention before archiving.",
  },
  "SharePoint external sharing": {
    id: "AX-RPT-SHAREPOINT-EXTERNAL-SHARING",
    area: "SharePoint", purpose: "Security", required: ["siteSharing"],
    source: "SharePoint user activity · 90 days", unit: "users sharing externally",
    expected: "External file sharing is reviewed by the data owner.",
    guidance: "Verify recipients, permissions and sensitivity labels in the service. Counts describe historical activity. Confirm current access separately.",
  },
  "OneDrive external sharing": {
    id: "AX-RPT-ONEDRIVE-EXTERNAL-SHARING",
    area: "OneDrive", purpose: "Security", required: ["driveSharing"],
    source: "OneDrive user activity · 90 days", unit: "users sharing externally",
    expected: "External file sharing is reviewed by the data owner.",
    guidance: "Review the shared files with the owner. Usage counts cannot identify current links, recipients or unauthorised disclosure.",
  },
  "Sharing defaults": {
    id: "AX-RPT-SHARING-DEFAULTS",
    area: "SharePoint", purpose: "Security", required: ["shareSettings"], empty: "unknown",
    source: "SharePoint tenant settings · SharePointTenantSettings.Read.All", unit: "sharing exceptions",
    expected: "Tenant defaults restrict anonymous sharing and guest resharing, and invitations require the intended account.",
    guidance: "Review tenant defaults against collaboration requirements, site overrides and the guest access policy.",
  },
  "Teams activity": {
    id: "AX-RPT-TEAMS-ACTIVITY",
    area: "Teams", purpose: "Operations", required: ["teams"],
    source: "Teams team activity · 90 days", unit: "dormant teams",
    expected: "Active teams have recent usage and reviewed guest participation.",
    guidance: "Confirm an owner and purpose for dormant teams and review guest activity. Check archive state and retention before cleanup.",
  },
  "Service health": {
    id: "AX-RPT-SERVICE-HEALTH",
    area: "Microsoft 365", purpose: "Operations", required: ["serviceIssues"], empty: "clear",
    source: "Service announcements · ServiceHealth.Read.All", unit: "unresolved issues",
    expected: "Microsoft reports no unresolved service issues.",
    guidance: "Check the incident timeline and affected services before starting local remediation.",
  },
  "MFA capability": {
    id: "AX-RPT-MFA-CAPABILITY",
    area: "Entra", purpose: "Security", required: ["registrations"], empty: "unknown",
    source: "Authentication registration · AuditLog.Read.All", unit: "users without MFA capability",
    expected: "Users in the registration report can perform MFA with an allowed method.",
    guidance: "Prioritise administrators. A registered method can be disallowed by policy. Confirm actual enforcement separately in Conditional Access.",
  },
  "Inactive accounts": {
    id: "AX-RPT-INACTIVE-ACCOUNTS",
    area: "Entra", purpose: "Security", required: ["signIns"],
    source: "Entra successful sign-ins · P1 or P2", unit: "inactive members",
    expected: "Enabled members have a successful sign-in within 90 days.",
    guidance: "Check account purpose, leave and non-interactive usage before disabling access. A missing successful sign-in is inconclusive.",
  },
  "Guest access": {
    id: "AX-RPT-GUEST-ACCESS",
    area: "Entra", purpose: "Security", required: ["signIns"],
    source: "Entra guest sign-ins · P1 or P2", unit: "inactive guests or old invitations",
    expected: "Enabled guests have recent successful access and no long-standing invitations.",
    guidance: "Ask sponsors to review guests inactive for 90 days or more and invitations still pending after 30 days.",
  },
  "Synced privileged users": {
    id: "AX-RPT-SYNCED-PRIVILEGED-USERS",
    area: "Entra", purpose: "Security", required: ["users", "instances", "roles"], empty: "clear",
    source: "Directory role assignments and users", unit: "standing assignments",
    expected: "No standing direct privileged assignments to synced users.",
    guidance: "Review the role, scope and expiry with the account owner. Group membership and PIM activations are outside this direct-assignment check.",
  },
  "Standing privileged roles": {
    id: "AX-RPT-STANDING-PRIVILEGED-ROLES",
    area: "Entra", purpose: "Security", required: ["instances", "roles"], optional: ["users"], empty: "clear",
    source: "Directory role assignment instances", unit: "standing assignments",
    expected: "Privileged access is time-bound or eligible where appropriate.",
    guidance: "Review permanent direct grants, scope and emergency access policy. Eligible roles and activations are excluded. Verify indirect assignments separately.",
  },
  "Credential expiry": {
    id: "AX-RPT-CREDENTIAL-EXPIRY",
    area: "Entra", purpose: "Security", required: ["credentials"],
    source: "App registrations and SAML enterprise apps", unit: "expired or expiring credentials",
    expected: "Application secrets and certificates have more than 30 days remaining.",
    guidance: "Confirm usage and rotate expiring credentials with the owner. Check dependencies before removing expired credentials.",
  },
  "Conditional Access posture": {
    id: "AX-RPT-CONDITIONAL-ACCESS-POSTURE",
    area: "Entra", purpose: "Security", required: ["accessPolicies"], empty: "review",
    source: "Conditional Access policies", unit: "policies with exclusions or inactive enforcement",
    expected: "Intended users and workloads are covered by active controls.",
    guidance: "Check which users or workloads fall outside each enabled policy and what protects them instead. Open a policy to inspect exclusions or record an optional local reason. Report-only policies simulate decisions.",
  },
  "Identity risk": {
    id: "AX-RPT-IDENTITY-RISK",
    area: "Entra", purpose: "Security", required: ["riskyUsers"], empty: "clear",
    source: "Identity Protection · IdentityRiskyUser.Read.All", unit: "users at risk",
    expected: "No unresolved user risk is reported.",
    guidance: "Review the risk, investigation history and remediation status in Entra. Requires applicable Identity Protection licensing.",
  },
  "Directory device activity": {
    id: "AX-RPT-DIRECTORY-DEVICE-ACTIVITY",
    area: "Entra", purpose: "Security", required: ["directoryDevices"],
    source: "Entra device registrations · approximate last sign-in", unit: "stale devices",
    expected: "Enabled device identities have signed in within 90 days.",
    guidance: "Cross-check the approximate activity date against Intune and the owner. Exclude offline, hybrid, Autopilot and recovery dependencies before retiring a device.",
  },
  "Sign-in events": {
    id: "AX-RPT-SIGN-IN-EVENTS",
    area: "Entra", purpose: "Audit", required: ["signInEvents"], empty: "unknown",
    source: "Entra sign-in log · 24 hours, up to 1,000 events · P1 or P2", unit: "sign-in exceptions",
    expected: "Review unsuccessful attempts, Conditional Access failures and legacy clients.",
    guidance: "Check error codes and correlation IDs in the Entra sign-in log. A challenge can interrupt a sign-in. A failed attempt alone does not establish compromise.",
  },
  "Directory changes": {
    id: "AX-RPT-DIRECTORY-CHANGES",
    area: "Entra", purpose: "Audit", required: ["directoryEvents"], empty: "clear",
    source: "Directory audit log · 7 days, up to 500 events", unit: "failed changes",
    expected: "Directory operations complete successfully.",
    guidance: "Review the actor, changed properties, affected objects and correlation ID. Open all records to review successful activity as well. Values are omitted to protect sensitive data.",
  },
  "Device posture": {
    id: "AX-RPT-DEVICE-POSTURE",
    area: "Intune", purpose: "Security", required: ["managedDevices"],
    source: "Managed device inventory", unit: "devices with posture issues",
    expected: "Devices are compliant, encrypted and checked in within seven days.",
    guidance: "Check each device’s risk indicators, assignment and check-in. A device appears once even if several indicators need attention.",
  },
  "Unassigned configuration": {
    id: "AX-RPT-UNASSIGNED-CONFIGURATION",
    area: "Intune", purpose: "Operations", required: ["configuration"],
    source: "Settings Catalog and endpoint security profiles", unit: "unassigned profiles",
    expected: "Configuration profiles intended for deployment are assigned.",
    guidance: "Check profile purpose and assignment targets. Keep staging profiles and deliberate exceptions separate from abandoned configuration.",
  },
  "Policy deployment": {
    id: "AX-RPT-POLICY-DEPLOYMENT",
    area: "Intune", purpose: "Operations", required: ["deployments"],
    source: "Configuration policy noncompliance summary", unit: "policies with issues",
    expected: "No errors, conflicts or noncompliance are reported for configuration policies.",
    guidance: "Inspect the policy’s device results and conflicting settings. Device counts may overlap across policies.",
  },
  "Compliance deployment": {
    id: "AX-RPT-COMPLIANCE-DEPLOYMENT",
    area: "Intune", purpose: "Security", required: ["complianceDeployments"],
    source: "Device compliance policy summary", unit: "policies with issues",
    expected: "Applicable devices report compliance without evaluation errors or conflicts.",
    guidance: "Open the compliance policy to investigate the affected settings. Count devices separately because one device can receive multiple policies.",
  },
  "App deployment": {
    id: "AX-RPT-APP-DEPLOYMENT",
    area: "Intune", purpose: "Operations", required: ["installations"], optional: ["appAssignments", "managedDevices", "directoryDevices"], empty: "unknown",
    source: "Intune installation counts, assignments and device coverage", unit: "apps with failures",
    expected: "Required apps have confirmed installations. No deployments report failures.",
    guidance: "Check version, detection and dependencies for failures. Confirm required targets, enrolled devices and check-ins. With zero device results, unassigned and available-only apps stay in inventory.",
  },
  "Windows updates": {
    id: "AX-RPT-WINDOWS-UPDATES",
    area: "Intune", purpose: "Security", required: ["updates"],
    source: "Feature, quality and driver alert summaries", unit: "profiles with update errors",
    expected: "Windows update profiles report no devices with errors.",
    guidance: "Review the affected profiles, device errors and deployment schedules. This report does not measure patch compliance.",
  },
  "Enrollment and connectors": {
    id: "AX-RPT-ENROLLMENT-AND-CONNECTORS",
    area: "Intune", purpose: "Operations", required: ["connectors"],
    source: "Enrollment certificates, tokens and connectors", unit: "connector issues",
    expected: "Configured connectors are healthy and certificates have more than 30 days remaining.",
    guidance: "Renew credentials and investigate stale syncs. Unreadable connectors require verification. Unconfigured services are listed separately.",
  },
  "Intune changes": {
    id: "AX-RPT-INTUNE-CHANGES",
    area: "Intune", purpose: "Audit", required: ["intuneEvents"], empty: "clear",
    source: "Intune audit log · 30 days, up to 250 events", unit: "failed actions",
    expected: "Intune operations complete successfully.",
    guidance: "Review actors, affected objects and modified fields. Open Write activity for recorded changes. The report omits property values.",
  },
  "Secure Score actions": {
    id: "AX-RPT-SECURE-SCORE-ACTIONS",
    area: "Defender", purpose: "Security", required: ["scoreControls"], empty: "unknown",
    source: "Latest Secure Score and matched control profiles", unit: "controls below maximum",
    expected: "Applicable scored controls have been reviewed for improvement.",
    guidance: "Prioritise outstanding points alongside cost, user impact and compensating controls. The matched control list does not recalculate the tenant score.",
  },
  "Endpoint health": {
    id: "AX-RPT-ENDPOINT-HEALTH",
    area: "Defender", purpose: "Security", required: ["endpoints"], empty: "unknown",
    source: "Defender DeviceInfo · last 30 days", unit: "endpoint health issues",
    expected: "Observed endpoints are onboarded with active sensors and no high exposure.",
    guidance: "Check sensor health, exposure and onboarding eligibility. Devices absent from the hunting window are outside this inventory.",
  },
  "Incident review": {
    id: "AX-RPT-INCIDENT-REVIEW",
    area: "Defender", purpose: "Security", required: ["incidents"], empty: "clear",
    source: "Defender XDR · SecurityIncident.Read.All", unit: "unresolved incidents",
    expected: "Open incidents have an owner and a response plan.",
    guidance: "Prioritise unresolved incidents by severity and verify ownership and next actions in Defender.",
  },
  "Anti-phishing": {
    id: "AX-RPT-ANTI-PHISHING",
    area: "Defender", purpose: "Security", required: ["antiPhish"], empty: "unknown",
    source: "Defender for Office 365 · anti-phishing policies and rules", unit: "policies with protection exceptions",
    expected: "Spoof intelligence and the sender’s DMARC policy are enabled.",
    guidance: "Review rules, exclusions and preset priority. Confirm which policy applies to each recipient before changing protection.",
  },
  "Safe Links": {
    id: "AX-RPT-SAFE-LINKS",
    area: "Defender", purpose: "Security", required: ["safeLinks"], empty: "unknown",
    source: "Defender for Office 365 · Safe Links policies and rules", unit: "policies with protection exceptions",
    expected: "Email, Teams and Office links are checked and warning bypass is disabled.",
    guidance: "Validate scanning, click-through exceptions, recipient rules and preset coverage. Built-in protection can apply even without a custom rule.",
  },
  "Safe Attachments": {
    id: "AX-RPT-SAFE-ATTACHMENTS",
    area: "Defender", purpose: "Security", required: ["safeAttachments"], empty: "unknown",
    source: "Defender for Office 365 · Safe Attachments policies and rules", unit: "policies with protection exceptions",
    expected: "Enabled policies block unsafe attachments or use Dynamic Delivery.",
    guidance: "Review allow actions, rule priority and coverage in built-in or preset policies. Confirm any intentional monitoring exceptions.",
  },
  "DLP enforcement": {
    id: "AX-RPT-DLP-ENFORCEMENT",
    area: "Purview", purpose: "Security", required: ["dlp"], optional: ["coreDlp"], empty: "review",
    source: "Purview DLP deployment and Axis Core rule coverage", unit: "deployment or coverage findings",
    expected: "DLP policies are enforced and distributed. Together their rules meet the Axis Core data type, location, blocking and notification requirements.",
    guidance: "Review policy mode and distribution. Check the tenant coverage record for gaps against Axis Core. Confirm which data types and locations apply, then validate rule changes in simulation.",
  },
  "Label publishing": {
    id: "AX-RPT-LABEL-PUBLISHING",
    area: "Purview", purpose: "Security", required: ["labelPolicies"], empty: "review",
    source: "Purview label publishing policies", unit: "publishing exceptions",
    expected: "Label publishing policies distribute labels without errors.",
    guidance: "Confirm published labels and intended users in Purview. A policy’s presence alone does not establish adoption or effective coverage.",
  },
  "Sensitivity label coverage": {
    id: "AX-RPT-SENSITIVITY-LABEL-COVERAGE",
    area: "Purview", purpose: "Security", required: ["labels", "labelPolicies"], empty: "review",
    source: "Purview sensitivity labels and publishing policies", unit: "labels without a policy match",
    expected: "Labels intended for use appear in a visible publishing policy.",
    guidance: "Review unmatched labels, sublabels, audience and distribution. A policy reference alone does not establish availability for every user.",
  },
  "Purview audit searches": {
    id: "AX-RPT-PURVIEW-AUDIT-SEARCHES",
    area: "Purview", purpose: "Audit", required: ["auditSearches"],
    source: "Microsoft 365 audit log · existing searches · AuditLogsQuery permissions",
    unit: "failed, cancelled or limited searches",
    expected: "Audit searches complete without errors or record limits.",
    guidance: "Select a completed search to read its events. Results cover that search’s filters and your audit role. Use a workload-specific AuditLogsQuery permission where possible.",
  },
  "Retention actions": {
    id: "AX-RPT-RETENTION-ACTIONS",
    area: "Purview", purpose: "Audit", required: ["retention"],
    source: "Microsoft Graph retention labels", unit: "labels with deletion actions",
    expected: "Deletion and disposition actions are reviewed against retention requirements.",
    guidance: "Verify duration, trigger, records requirements and legal holds with the data owner. Labels do not establish policy deployment.",
  },
  "Cloud PC lifecycle": {
    id: "AX-RPT-CLOUD-PC-LIFECYCLE",
    area: "Windows 365", purpose: "Cost", required: ["cloudPcs"],
    source: "Cloud PC inventory · Graph beta · CloudPC.Read.All", unit: "Cloud PCs with provisioning issues",
    expected: "Cloud PCs are provisioned without failures or impending grace-period expiry.",
    guidance: "Confirm the assigned user, provisioning state and grace period before changing capacity. Provisioning alone does not establish usage.",
  },
  "Cloud PC provisioning": {
    id: "AX-RPT-CLOUD-PC-PROVISIONING",
    area: "Windows 365", purpose: "Operations", required: ["cloudProvisioning"],
    source: "Cloud PC provisioning policies · CloudPC.Read.All", unit: "unassigned policies",
    expected: "Provisioning policies have intended assignments.",
    guidance: "Check policy assignments, image and provisioning type. Confirm staging and retirement plans with the service owner.",
  },
  "Cloud PC local admins": {
    id: "AX-RPT-CLOUD-PC-LOCAL-ADMINS",
    area: "Windows 365", purpose: "Security", required: ["cloudSettings"],
    source: "Cloud PC user settings · CloudPC.Read.All", unit: "settings granting local admin",
    expected: "Assigned settings grant local administrator rights only by exception.",
    guidance: "Check the assigned groups and documented exceptions. Policy assignments do not establish effective local membership.",
  },
} satisfies Record<string, ReportDefinition>;

export type ReportSubset = "All records" | "Findings" | "To verify";
export type Category = keyof typeof definitions;
export const categories = Object.keys(definitions) as Category[];
export const reportSources: Record<Category, ReportDefinition> = definitions;
export const usageSources: ReportSource[] = [
  "mailboxes", "activity", "apps", "sites", "drives", "siteSharing", "driveSharing", "teams", "copilot",
];
export const adminSources: ReportSource[] = ["forwarding", "dkim", "antiPhish", "safeLinks", "safeAttachments", "dlp", "labelPolicies", "labels",
  "orgSecurity", "transportSecurity", "remoteForwarding", "mailSharing", "externalSender", "mailWarnings", "auditIngestion",
  "connectionFiltering", "mailThreats", "teamsThreats", "inboundSpam", "malwareFiltering", "mailPresets", "coreDlp", "protectionAlerts", "domainAuthentication"];

export function sourcesFor(names: Category[]): ReportSource[] {
  return [...new Set(names.flatMap(name => {
    const { required, optional = [] } = reportSources[name];
    return [...required, ...optional];
  }))];
}
