import { condition, customId, type CustomCheck } from "../../lib/customChecks";
import { checkSources, type CustomSource, type RecordValues } from "../../lib/customCheckSources";

type Example = {
  label: string; note: string;
  rule: Omit<CustomCheck, "id" | "source" | "unit" | "allowance" | "schema">;
  records: RecordValues[];
};

// Fictional inputs stay in the editor. Running a check always requires a tenant read.
export const examples: Record<CustomSource, Example> = {
  registrations: {
    label: "Admin MFA capability", note: "Capability describes the registered methods permitted by policy. Review enforcement separately in Conditional Access.",
    rule: {
      title: "Administrators must be MFA capable", purpose: "Security", severity: "High",
      scope: [{ field: "admin", op: "eq", value: true }],
      mode: "all", conditions: [{ field: "capable", op: "eq", value: true }],
      impact: "An administrator may be unable to complete an MFA challenge with a permitted method.",
      remediation: "Check the affected administrator’s allowed methods. Arrange a supported registration and verify capability again.",
    },
    records: [
      { name: "Alex Morgan", values: { admin: true, capable: true, registered: true, passwordless: true, upn: "sample1@example.invalid" } },
      { name: "Casey Ward", values: { admin: true, capable: false, registered: true, passwordless: false, upn: "sample2@example.invalid" } },
      { name: "Riley Chen", values: { admin: true, registered: true, passwordless: false, upn: "sample3@example.invalid" } },
      { name: "Jordan Bell", values: { admin: true, capable: true, registered: true, passwordless: false, upn: "sample4@example.invalid" } },
      { name: "Taylor Baker", values: { admin: false, capable: false, registered: false, passwordless: false, upn: "sample5@example.invalid" } },
    ],
  },
  signIns: {
    label: "Inactive guests", note: "A missing successful sign-in stays unknown. The sample clock is fixed at collection time.",
    rule: {
      title: "Guest sign-in recency", purpose: "Audit", severity: "Medium",
      scope: [{ field: "type", op: "eq", value: "Guest" }, { field: "enabled", op: "eq", value: true }],
      mode: "all", conditions: [{ field: "lastSuccess", op: "max", value: 90 }],
      impact: "Long-unused guest accounts can retain access after an engagement ends.",
      remediation: "Ask the sponsor whether access is still required. Review group membership and agree any access removal with the resource owner.",
    },
    records: [
      { name: "Orchid Studio", values: { type: "Guest", enabled: true, lastSuccess: 113, age: 300, upn: "sample1@example.invalid", invitation: "Accepted" } },
      { name: "Fabrikam West", values: { type: "Guest", enabled: true, lastSuccess: 63, age: 540, upn: "sample2@example.invalid", invitation: "Accepted" } },
      { name: "Cedar Legal", values: { type: "Guest", enabled: true, age: 280, upn: "sample3@example.invalid", invitation: "PendingAcceptance" } },
      { name: "Spring Design", values: { type: "Guest", enabled: true, lastSuccess: 94, age: 211, upn: "sample4@example.invalid", invitation: "Accepted" } },
      { name: "Northwind", values: { type: "Guest", enabled: false, lastSuccess: 450, age: 731, upn: "sample5@example.invalid", invitation: "Accepted" } },
      { name: "Sales team", values: { type: "Member", enabled: true, lastSuccess: 5, age: 365, upn: "sample6@example.invalid", invitation: "Accepted" } },
    ],
  },
  accessPolicies: {
    label: "CA exclusions", note: "Counts reflect direct exclusions. They do not expand membership or establish that a bypass is exploitable.",
    rule: {
      title: "Limit direct Conditional Access exclusions", purpose: "Security", severity: "High",
      scope: [{ field: "state", op: "eq", value: "Enabled" }],
      mode: "all", conditions: [{ field: "users", op: "max", value: 2 }, { field: "roles", op: "eq", value: 0 }],
      impact: "Broad exclusions can leave accounts outside the intended policy.",
      remediation: "Check the excluded identities and alternative controls. Preserve tested emergency access and review the remaining exclusions with their owners.",
    },
    records: [
      { name: "Block legacy clients", values: { state: "Enabled", users: 2, groups: 0, roles: 0, name: "Block legacy clients", modified: 7 } },
      { name: "Require MFA", values: { state: "Enabled", users: 4, groups: 2, roles: 0, name: "Require MFA", modified: 18 } },
      { name: "Admin portals", values: { state: "Enabled", users: 1, groups: 0, roles: 1, name: "Admin portals", modified: 29 } },
      { name: "Risk response", values: { state: "Enabled", groups: 2, roles: 0, name: "Risk response", modified: 40 } },
      { name: "Pilot devices", values: { state: "Report only", users: 7, groups: 1, roles: 1, name: "Pilot devices", modified: 51 } },
    ],
  },
  credentials: {
    label: "App credentials", note: "The check uses expiry metadata. No credential material is collected.",
    rule: {
      title: "Application credential expiry window", purpose: "Operations", severity: "High",
      scope: [],
      mode: "all", conditions: [{ field: "expiry", op: "min", value: 30 }],
      impact: "An expired credential can interrupt an integration or scheduled job.",
      remediation: "Identify the application owner, arrange rotation before expiry and verify the replacement in the dependent service.",
    },
    records: [
      { name: "HR sync", values: { type: "Secret", expiry: 6, lifetime: 180, app: "HR sync", owner: "App registration" } },
      { name: "Payroll connector", values: { type: "Certificate", expiry: 245, lifetime: 365, app: "Payroll connector", owner: "Enterprise app (SAML)" } },
      { name: "Data export", values: { type: "Secret", expiry: -2, lifetime: 90, app: "Data export", owner: "App registration" } },
      { name: "Ops reporting", values: { type: "Secret", lifetime: 180, app: "Ops reporting", owner: "App registration" } },
    ],
  },
  products: {
    label: "Unused seats", note: "Seat utilisation is assigned seats divided by enabled seats. Check contract terms before estimating savings.",
    rule: {
      title: "Limit unused Microsoft 365 seats", purpose: "Cost", severity: "Medium",
      scope: [{ field: "seats", op: "gt", value: 0 }],
      mode: "any", conditions: [{ field: "utilisation", op: "min", value: 85 }, { field: "unused", op: "max", value: 5 }],
      impact: "Underused subscriptions may create avoidable renewal cost.",
      remediation: "Confirm free plans, commitments and upcoming hires. Right-size paid seats at the next eligible renewal.",
    },
    records: [
      { name: "Microsoft 365 E3", values: { seats: 200, assigned: 152, unused: 48, utilisation: 76, sku: "SPE_E3", status: "Enabled", applies: "User" } },
      { name: "Business Premium", values: { seats: 100, assigned: 94, unused: 6, utilisation: 94, sku: "SPB", status: "Enabled", applies: "User" } },
      { name: "Visio Plan 2", values: { seats: 8, assigned: 4, unused: 4, utilisation: 50, sku: "VISIOCLIENT", status: "Enabled", applies: "User" } },
      { name: "Power BI Pro", values: { seats: 50, assigned: 38, unused: 12, utilisation: 76, sku: "POWER_BI_PRO", status: "Enabled", applies: "User" } },
      { name: "Project Plan 3", values: { seats: 10, assigned: 9, unused: 1, utilisation: 90, sku: "PROJECTPROFESSIONAL", status: "Enabled", applies: "User" } },
    ],
  },
  users: {
    label: "Blocked users", note: "A licence assignment alone cannot establish a recoverable cost. Validate mailbox retention and other dependencies.",
    rule: {
      title: "Blocked accounts should hold no licences", purpose: "Cost", severity: "Medium",
      scope: [{ field: "enabled", op: "eq", value: false }],
      mode: "all", conditions: [{ field: "licences", op: "eq", value: 0 }],
      impact: "Disabled accounts can consume paid licences needed elsewhere.",
      remediation: "Check legal holds, retention and group-based licensing. Have the service owner confirm which licences can be released.",
    },
    records: [
      { name: "Former contractor", values: { enabled: false, licences: 2, department: "IT", upn: "sample1@example.invalid" } },
      { name: "Former employee", values: { enabled: false, licences: 0, department: "Sales", upn: "sample2@example.invalid" } },
      { name: "Shared archive", values: { enabled: false, licences: 1, department: "Legal", upn: "sample3@example.invalid" } },
      { name: "Hiring account", values: { enabled: false, department: "People", upn: "sample4@example.invalid" } },
      { name: "Service desk", values: { enabled: true, licences: 1, department: "IT", upn: "sample5@example.invalid" } },
    ],
  },
  shareSettings: {
    label: "SharePoint sharing", note: "One organisation-wide record. More restrictive site settings may apply. The check does not count active links.",
    rule: {
      title: "Restrict anonymous sharing and guest resharing", purpose: "Security", severity: "High",
      scope: [],
      mode: "all", conditions: [{ field: "sharing", op: "ne", value: "Anyone" }, { field: "reshare", op: "eq", value: false }],
      impact: "Anonymous links may be forwarded outside the intended audience.",
      remediation: "Identify external collaboration needs, review active links and confirm whether a stricter sharing limit is appropriate.",
    },
    records: [
      { name: "Example tenant", values: { sharing: "Anyone", reshare: true } },
    ],
  },
  forwarding: {
    label: "Mail forwarding", note: "This reads the configured mode. Review assignments and actual forwarding activity separately.",
    rule: {
      title: "Outbound spam policies must block automatic forwarding", purpose: "Security", severity: "High",
      scope: [],
      mode: "all", conditions: [{ field: "mode", op: "eq", value: "Off" }],
      impact: "Automatic forwarding can send sensitive messages outside the organisation.",
      remediation: "Confirm approved forwarding workflows and the effective policy for each group before tightening the setting.",
    },
    records: [
      { name: "Default", values: { mode: "Off", isDefault: true, name: "Default" } },
      { name: "Partner relay", values: { mode: "On", isDefault: false, name: "Partner relay" } },
      { name: "Pilot team", values: { mode: "Automatic", isDefault: false, name: "Pilot team" } },
    ],
  },
  incidents: {
    label: "Incident triage", note: "Elapsed time is based on the creation timestamp. This is a sample escalation policy.",
    rule: {
      title: "Age of unresolved high-severity incidents", purpose: "Operations", severity: "High",
      scope: [{ field: "severity", op: "eq", value: "High" }, { field: "status", op: "ne", value: "Resolved" }],
      mode: "all", conditions: [{ field: "age", op: "max", value: 2 }],
      impact: "Unresolved high severity incidents can increase response delays.",
      remediation: "Assign a responder, confirm the incident scope and escalate overdue investigations to the security lead.",
    },
    records: [
      { name: "Incident 201", values: { severity: "High", status: "Active", age: 3, updated: 1 } },
      { name: "Incident 200", values: { severity: "High", status: "In progress", age: 1, updated: 0 } },
      { name: "Incident 197", values: { severity: "High", status: "Resolved", age: 9, updated: 3 } },
      { name: "Incident 192", values: { severity: "Low", status: "Active", age: 12, updated: 4 } },
    ],
  },
  managedDevices: {
    label: "Device memory", note: "Zero or absent physical memory readings are treated as unknown.",
    rule: {
      title: "Windows memory requirement", purpose: "Operations", severity: "Medium",
      scope: [{ field: "os", op: "eq", value: "Windows" }],
      mode: "all", conditions: [{ field: "memory", op: "min", value: 16 }],
      impact: "Low memory can slow down business apps during multitasking.",
      remediation: "Confirm the hardware inventory, then upgrade memory or replace the device during the next refresh.",
    },
    records: [
      { name: "ACCT-04", values: { os: "Windows", memory: 8, free: 47, syncAge: 2, encrypted: true, name: "ACCT-04", version: "10.0.26100", storage: 256, ownership: "company", compliance: "compliant" } },
      { name: "OPS-12", values: { os: "Windows", memory: 12, free: 18, syncAge: 1, encrypted: true, name: "OPS-12", version: "10.0.26100", storage: 256, ownership: "company", compliance: "compliant" } },
      { name: "LAB-02", values: { os: "Windows", free: 26, syncAge: 10, encrypted: false, name: "LAB-02", version: "10.0.26100", storage: 256, ownership: "personal", compliance: "noncompliant" } },
      { name: "DESK-07", values: { os: "Windows", memory: 16, free: 96, syncAge: 3, encrypted: true, name: "DESK-07", version: "10.0.26100", storage: 256, ownership: "company", compliance: "compliant" } },
      { name: "ENG-09", values: { os: "Windows", memory: 32, free: 304, syncAge: 4, encrypted: true, name: "ENG-09", version: "10.0.26100", storage: 512, ownership: "company", compliance: "compliant" } },
      { name: "STUDIO-05", values: { os: "macOS", memory: 24, free: 55, syncAge: 2, encrypted: true, name: "STUDIO-05", version: "15.2", storage: 512, ownership: "company", compliance: "compliant" } },
    ],
  },
};

export function startCheck(source: CustomSource, useExample: boolean, id = customId()): CustomCheck {
  const empty: Example["rule"] = {
    title: "", purpose: "Security", severity: "Medium", mode: "all", scope: [],
    conditions: [condition(source, Object.keys(checkSources[source].fields)[0])],
    impact: "", remediation: "",
  };
  return { schema: 1, id, source, unit: "count", allowance: 0, ...(useExample ? examples[source].rule : empty) };
}
