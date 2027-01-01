import type { Workload } from "./axisCore/rules";
import type { ReportData, ReportSource } from "./tenantReports";

export type Value = string | number | boolean;
export type RecordValues = { name: string; values: Record<string, Value | null | undefined> };
export type CheckSuggestion = { value: string; label: string };
export type Field = {
  label: string; type: "number" | "string" | "boolean"; unit?: string; options?: readonly string[]; hardware?: boolean;
  // Unlike fixed options, suggestions never restrict stored comparisons or returned evidence.
  suggestions?: CheckSuggestion[];
  showCodes?: boolean;
};
export function findSuggestion(field: Field, value: string) {
  const token = value.trim().toLowerCase();
  return field.suggestions?.find(item => item.value.toLowerCase() === token);
}
type Fields = Record<string, Field>;
const text = (label: string, ...options: string[]): Field => ({ label, type: "string", options: options.length ? options : undefined });
const suggested = (label: string, ...items: (string | [string, string])[]): Field => ({
  label, type: "string",
  suggestions: items.map(item => typeof item === "string" ? { value: item, label: item } : { value: item[0], label: item[1] }),
});
const flag = (label: string): Field => ({ label, type: "boolean" });
const number = (label: string, unit?: string, hardware?: boolean): Field => ({ label, type: "number", unit, hardware });

const day = 86_400_000;
function days(end?: string, start?: string, signed = false) {
  if (!end || !start) return;
  const duration = Date.parse(end) - Date.parse(start);
  if (Number.isFinite(duration) && (signed || duration >= 0)) return duration / day;
}

function source<K extends ReportSource, F extends Fields>(
  key: K, title: string, workload: Workload, access: string, fields: F,
  project: (row: NonNullable<ReportData[K]>[number], at: string) => {
    name?: string; values: { [P in keyof F]: Value | undefined };
  },
) {
  return { key, title, workload, access, fields: fields as Fields, records(data: ReportData): RecordValues[] {
    const rows = data[key] as NonNullable<ReportData[K]>[number][] | undefined;
    return (rows ?? []).map((row, i) => {
      const result = project(row, data.at);
      return { name: typeof result.name === "string" && result.name || "Record " + (i + 1), values: result.values };
    });
  } };
}

function bytes(value?: number) {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value / 2 ** 30 : undefined;
}

const devices = source("deviceHardware", "Managed devices", "Intune", "DeviceManagementManagedDevices.Read.All · Intune", {
  os: suggested("Operating system", "Windows", "macOS", "iOS", "iPadOS", "Android", "Linux"),
  memory: number("Memory", "GiB", true), free: number("Free space", "GiB", true),
  syncAge: number("Days since sync", "days"), encrypted: flag("Encrypted"), storage: number("Storage", "GiB", true),
  compliance: suggested("Compliance state", "Compliant", "Noncompliant", "Conflict", "Error",
    ["inGracePeriod", "In grace period"], ["configManager", "Configuration Manager"], "Unknown"),
  ownership: suggested("Ownership", "Company", "Personal", "Unknown"),
  version: text("OS version"), name: text("Device name"),
}, (r, at) => ({
  name: r.deviceName || r.id, values: {
    os: r.operatingSystem, memory: bytes(r.physicalMemoryInBytes), storage: bytes(r.totalStorageSpaceInBytes),
    free: r.freeStorageSpaceInBytes === 0 && bytes(r.totalStorageSpaceInBytes) ? 0 : bytes(r.freeStorageSpaceInBytes),
    syncAge: days(at, r.lastSyncDateTime), encrypted: r.isEncrypted,
    compliance: r.complianceState, ownership: r.managedDeviceOwnerType, version: r.osVersion, name: r.deviceName,
  },
}));

// Only these projections are available to the editor. A profile never supplies a request, URL or property path.
export const checkSources = {
  registrations: source("registrations", "Authentication registration", "Entra", "AuditLog.Read.All · Entra ID P1 or P2", {
    admin: flag("Administrator"), capable: flag("MFA capable"), registered: flag("MFA registered"),
    passwordless: flag("Passwordless capable"), upn: text("User principal name"),
  }, r => ({ name: r.userPrincipalName || r.userDisplayName, values: {
    admin: r.isAdmin, capable: r.isMfaCapable, registered: r.isMfaRegistered,
    passwordless: r.isPasswordlessCapable, upn: r.userPrincipalName,
  } })),
  signIns: source("signIns", "User sign-in activity", "Entra", "User.Read.All · AuditLog.Read.All · Entra ID P1 or P2", {
    type: text("Account type", "Guest", "Member"), enabled: flag("Enabled"), lastSuccess: number("Days since successful sign-in", "days"),
    age: number("Account age", "days"), upn: text("User principal name"),
    invitation: suggested("Invitation state", "Accepted", ["PendingAcceptance", "Pending acceptance"]),
  }, (r, at) => ({ name: r.userPrincipalName || r.displayName, values: {
    type: r.userType, enabled: r.accountEnabled, lastSuccess: days(at, r.signInActivity?.lastSuccessfulSignInDateTime),
    age: days(at, r.createdDateTime), upn: r.userPrincipalName, invitation: r.externalUserState,
  } })),
  accessPolicies: source("accessPolicies", "Conditional Access policies", "Entra", "Policy.Read.All", {
    state: text("Policy state", "Enabled", "Report only", "Disabled"), users: number("Excluded users"),
    groups: number("Excluded groups"), roles: number("Excluded roles"), name: text("Policy name"),
    modified: number("Days since edit", "days"),
  }, (r, at) => ({ name: r.name, values: {
    state: r.state === "enabledForReportingButNotEnforced" ? "Report only" : r.state,
    users: r.excludedUsers, groups: r.excludedGroups, roles: r.excludedRoles, name: r.name, modified: days(at, r.modified),
  } })),
  credentials: source("credentials", "App credentials", "Applications", "Application.Read.All", {
    type: text("Credential type", "Secret", "Certificate"), expiry: number("Days to expiry", "days"),
    lifetime: number("Lifetime", "days"), app: text("Application name"), owner: text("Source", "App registration", "Enterprise app (SAML)"),
  }, (r, at) => ({ name: [r.appName, r.displayName || r.credentialType].filter(Boolean).join(" · "), values: {
    type: r.credentialType, expiry: days(r.endDateTime, at, true), lifetime: days(r.endDateTime, r.startDateTime), app: r.appName, owner: r.source,
  } })),
  products: source("products", "Subscribed products", "Microsoft 365", "LicenseAssignment.Read.All", {
    seats: number("Enabled seats"), assigned: number("Assigned seats"), unused: number("Unused seats"),
    utilisation: number("Seat utilisation", "%"),
    sku: {
      showCodes: true,
      ...suggested("Product code", ["SPB", "Microsoft 365 Business Premium"], ["SPE_E3", "Microsoft 365 E3"],
        ["SPE_E5", "Microsoft 365 E5"], ["ENTERPRISEPACK", "Office 365 E3"], ["ENTERPRISEPREMIUM", "Office 365 E5"],
        ["VISIOCLIENT", "Visio Plan 2"], ["POWER_BI_PRO", "Power BI Pro"], ["PROJECTPROFESSIONAL", "Planner and Project Plan 3"]),
    },
    status: suggested("Product status", "Enabled", "Warning", "Suspended", "Deleted", ["LockedOut", "Locked out"]),
    applies: text("Applies to", "User", "Company"),
  }, r => {
    const seats = r.prepaidUnits?.enabled, assigned = r.consumedUnits;
    const known = typeof seats === "number" && seats >= 0 && typeof assigned === "number" && assigned >= 0;
    return { name: r.name || r.skuPartNumber || r.skuId, values: {
      seats, assigned, unused: known ? Math.max(0, seats - assigned) : undefined,
      utilisation: known && seats ? assigned * 100 / seats : undefined, sku: r.skuPartNumber, status: r.capabilityStatus, applies: r.appliesTo,
    } };
  }),
  users: source("users", "Users and assigned licences", "Microsoft 365", "User.Read.All", {
    enabled: flag("Account enabled"), licences: number("Assigned licences"), department: text("Department"),
    upn: text("User principal name"),
  }, r => ({ name: r.userPrincipalName || r.displayName, values: {
    enabled: r.accountEnabled, licences: Array.isArray(r.assignedLicenses) ? r.assignedLicenses.length : undefined,
    department: r.department, upn: r.userPrincipalName,
  } })),
  shareSettings: source("shareSettings", "SharePoint tenant settings", "SharePoint", "SharePointTenantSettings.Read.All", {
    sharing: text("Sharing level", "Anyone", "New and existing guests", "Existing guests", "Internal only"),
    reshare: flag("Guest resharing"), matching: flag("Invitation must match"),
  }, r => ({ name: "Tenant default", values: {
    sharing: new Map([["externalUserAndGuestSharing", "Anyone"], ["externalUserSharingOnly", "New and existing guests"],
      ["existingExternalUserSharingOnly", "Existing guests"], ["disabled", "Internal only"]]).get(r.sharingCapability ?? ""),
    reshare: r.isResharingByExternalUsersEnabled, matching: r.isRequireAcceptingUserToMatchInvitedUserEnabled,
  } })),
  forwarding: source("forwarding", "Outbound spam policies", "Exchange", "Exchange Online · Read outbound spam policies", {
    mode: text("Forwarding mode", "Off", "On", "Automatic"), isDefault: flag("Default policy"), name: text("Policy name"),
  }, r => ({ name: r.Name || r.id, values: { mode: r.AutoForwardingMode, isDefault: r.IsDefault, name: r.Name } })),
  incidents: source("incidents", "Defender incidents", "Defender", "SecurityIncident.Read.All", {
    severity: text("Severity", "High", "Medium", "Low", "Informational"), status: text("Status", "Active", "In progress", "Resolved", "Redirected"),
    age: number("Time since creation", "days"), updated: number("Days since update", "days"),
  }, (r, at) => ({ name: r.displayName || r.id, values: {
    severity: r.severity, status: r.status === "inProgress" ? "In progress" : r.status,
    age: days(at, r.createdDateTime), updated: days(at, r.lastUpdateDateTime),
  } })),
  managedDevices: { ...devices, key: "managedDevices" as const,
    records: (data: ReportData, hardware: boolean) => devices.records(hardware ? data : { ...data, deviceHardware: data.managedDevices }) },
};
export type CustomSource = keyof typeof checkSources;
