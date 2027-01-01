import type { Product } from "./tenantReports";
import type { AccessPolicy, CoreEvidence, ProtectedPolicy } from "./axisCore/evidence";
import type { AppInstallHealth, HealthItem, PolicyHealth } from "./tauri";

export type UsageRow = Record<string, string>;
type ChangeEvent = {
  id: string; at: string; actor?: string; category?: string; activity: string; result?: string;
  targets?: string[]; properties?: string[]; correlationId?: string;
};
type RuleEntries = Record<"users" | "groups" | "domains", number | null>;
type Policy = ProtectedPolicy & {
  ruleScope?: { included: RuleEntries; excluded: RuleEntries };
  id: string; Name?: string; DisplayName?: string; Mode?: string; Enabled?: boolean;
  evidenceSource?: string; evidenceIssue?: string; listDistribution?: string; IsBuiltInProtection?: boolean;
  DistributionStatus?: string; WhenChangedUTC?: string; Labels?: string[] | string; ruleCount?: number;
  EnableSpoofIntelligence?: boolean; HonorDmarcPolicy?: boolean; EnableSafeLinksForEmail?: boolean;
  EnableSafeLinksForTeams?: boolean; EnableSafeLinksForOffice?: boolean; AllowClickThrough?: boolean; ScanUrls?: boolean;
  Enable?: boolean; Action?: string; IsLabelGroup?: boolean; ImmutableId?: string; Guid?: string;
  ParentName?: string; ContentType?: string | string[];
  IsDefault?: boolean; AutoForwardingMode?: string; Domain?: string; Status?: string; ruleState?: string; priority?: number;
};

type Deployment = PolicyHealth & { policyName: string; platform?: string };
type CloudPolicy = { id: string; displayName: string; assignments?: number;
  localAdminEnabled?: boolean; resetEnabled?: boolean; image?: string; type?: string; sso?: boolean };

// Each optional array is an independently requested source. Missing and empty carry different meanings.
export type ExclusionTarget = { kind: string; id: string; label?: string };
export type PolicyExclusions = { id: string; revision: string; targets: ExclusionTarget[] };

export type WorkloadEvidence = CoreEvidence & {
  authorizationPolicy?: { allowedToCreateApps?: boolean; allowInvitesFrom?: string; guestUserRoleId?: string; grantPolicies?: string[] }[];
  consentRequests?: { isEnabled?: boolean; reviewers?: number }[];
  securityDefaults?: { isEnabled?: boolean }[];
  accessBlocks?: AccessPolicy[];
  complianceSettings?: { secureByDefault?: boolean }[];
  subscriptions?: { id: string; skuId: string; skuPartNumber: string; status: string; isTrial: boolean;
    totalLicenses: number; nextLifecycleDateTime?: string }[];
  sites?: UsageRow[];
  drives?: UsageRow[];
  siteSharing?: UsageRow[];
  driveSharing?: UsageRow[];
  teams?: UsageRow[];
  copilot?: UsageRow[];
  shareSettings?: { sharingCapability?: string; isLegacyAuthProtocolsEnabled?: boolean; isResharingByExternalUsersEnabled?: boolean;
    isRequireAcceptingUserToMatchInvitedUserEnabled?: boolean; sharingDomainRestrictionMode?: string }[];
  signIns?: { id: string; displayName: string; userPrincipalName: string; userType?: string; accountEnabled?: boolean;
    createdDateTime?: string; externalUserState?: string; signInActivity?: { lastSuccessfulSignInDateTime?: string;
      lastSignInDateTime?: string; lastNonInteractiveSignInDateTime?: string } }[];
  registrations?: { id: string; userPrincipalName: string; userDisplayName: string; isAdmin?: boolean;
    isMfaCapable?: boolean; isMfaRegistered?: boolean; isPasswordlessCapable?: boolean; lastUpdatedDateTime?: string }[];
  credentials?: { id: string; objectId: string; appId: string; appName: string; credentialType: string;
    source: string; displayName?: string; startDateTime?: string; endDateTime?: string }[];
  accessPolicies?: { id: string; name: string; state: string; modified?: string; revision?: string; targets?: ExclusionTarget[];
    excludedUsers?: number; excludedGroups?: number; excludedRoles?: number; grants?: string[] }[];
  riskyUsers?: { id: string; userDisplayName: string; userPrincipalName: string; isDeleted?: boolean;
    riskLevel: string; riskState: string; riskLastUpdatedDateTime?: string }[];
  signInEvents?: { id: string; time: string; user?: string; app?: string; resource?: string; client?: string;
    interactive?: boolean; conditionalAccess?: string; errorCode?: number; reason?: string; correlationId?: string }[];
  directoryDevices?: { id: string; deviceId?: string; displayName: string; accountEnabled?: boolean; operatingSystem?: string;
    approximateLastSignInDateTime?: string; registrationDateTime?: string; trustType?: string; isManaged?: boolean; isCompliant?: boolean }[];
  auditSearches?: { id: string; displayName: string; status: string; filterStartDateTime?: string; filterEndDateTime?: string;
    approximateReturnedRecordCount?: number; isRecordCountLimitExceeded?: boolean; serviceFilters?: string[]; operationFilters?: string[] }[];
  directoryEvents?: ChangeEvent[];
  intuneEvents?: ChangeEvent[];
  managedDevices?: { id: string; deviceName: string; operatingSystem: string; osVersion: string; userPrincipalName: string;
    complianceState?: string; isEncrypted?: boolean; lastSyncDateTime?: string; managedDeviceOwnerType?: string }[];
  deviceHardware?: (Omit<NonNullable<WorkloadEvidence["managedDevices"]>[number], "userPrincipalName"> & {
    physicalMemoryInBytes?: number; freeStorageSpaceInBytes?: number; totalStorageSpaceInBytes?: number;
  })[];
  configuration?: { id: string; name: string; isAssigned?: boolean; platforms?: string; technologies?: string;
    lastModifiedDateTime?: string; templateReference?: { templateFamily?: string } }[];
  deployments?: Deployment[];
  complianceDeployments?: Deployment[];
  updates?: { id: string; PolicyId: string; PolicyName: string; UpdateType: string; NumberOfDevicesWithErrors: number;
    FeatureUpdateVersion?: string; ExpediteQUReleaseDate?: string }[];
  appAssignments?: { id: string; isAssigned?: boolean; truncated?: boolean;
    assignments?: { intent?: string; target?: string }[] }[];
  installations?: (AppInstallHealth & { appName: string })[];
  connectors?: HealthItem[];
  scoreControls?: { id: string; title: string; category: string; service?: string; score?: number; maximum?: number;
    at?: string; deprecated?: boolean; cost?: string; impact?: string }[];
  endpoints?: { id: string; DeviceName: string; OSPlatform?: string; SensorHealthState?: string; ExposureLevel?: string;
    OnboardingStatus?: string; LastSeen?: string }[];
  incidents?: { id: string; displayName: string; severity: string; status: string; assignedTo?: string;
    classification?: string; createdDateTime?: string; lastUpdateDateTime?: string }[];
  forwarding?: Policy[];
  dkim?: Policy[];
  antiPhish?: Policy[];
  safeLinks?: Policy[];
  safeAttachments?: Policy[];
  labels?: Policy[];
  cloudSettings?: CloudPolicy[];
  cloudProvisioning?: CloudPolicy[];
  dlp?: Policy[];
  labelPolicies?: Policy[];
  retention?: { id: string; displayName: string; actionAfterRetentionPeriod?: string; behaviorDuringRetentionPeriod?: string;
    retentionTrigger?: string; retentionDuration?: { days?: number; "@odata.type"?: string }; lastModifiedDateTime?: string }[];
  cloudPcs?: { id: string; displayName: string; managedDeviceName?: string; userPrincipalName: string; status?: string;
    servicePlanName?: string; lastLoginResult?: { time?: string }; gracePeriodEndDateTime?: string; lastModifiedDateTime?: string }[];
  serviceIssues?: { id: string; title: string; service: string; classification: string; status: string;
    isResolved?: boolean; startDateTime?: string; lastModifiedDateTime?: string }[];
};

// The subscription trial flag alone misses developer and self-service allocations.
export function capacityBasis(p: Product, subscriptions: WorkloadEvidence["subscriptions"]) {
  if (p.appliesTo === "Company") return "Company";
  if (p.appliesTo !== "User" || p.capabilityStatus !== "Enabled") return "Unavailable";
  // Microsoft product identifiers at https://learn.microsoft.com/entra/identity/users/licensing-service-plan-reference
  switch (p.skuPartNumber?.toUpperCase()) {
    case "FLOW_FREE": return "Free";
    case "POWERAPPS_DEV":
    case "DEVELOPERPACK_E5": return "Developer";
    case "CCIBOTS_PRIVPREV_VIRAL": return "Viral trial";
  }
  if (!p.skuId) return "Unverified";
  const sku = p.skuId.toLowerCase();
  const live = subscriptions?.filter(s => s.skuId?.toLowerCase() === sku && s.status === "Enabled");
  if (!live?.length) return "Unverified";
  if (live.some(s => s.isTrial)) return live.every(s => s.isTrial) ? "Trial" : "Mixed trial";
  if (live.some(s => s.isTrial !== false || !Number.isSafeInteger(s.totalLicenses) || s.totalLicenses < 0) ||
      live.reduce((sum, s) => sum + s.totalLicenses, 0) !== p.prepaidUnits?.enabled) return "Unverified";
  return "Standard";
}

// IDs can be hidden, repeated across credential types or shared by a connector family.
// Capture the source position before sorting. A new collection invalidates old selections.
export function reportRowKey(tenantId: string, report: string, at: string, id: string | undefined, position: number) {
  return JSON.stringify([tenantId, report, at, id, position]);
}

export const DAY = 86_400_000;
export function elapsedDays(at: string, date?: string | null) {
  const delta = Date.parse(at) - Date.parse(date ?? "");
  return Number.isFinite(delta) && delta >= 0 ? Math.floor(delta / DAY) : null;
}

export function recentUsage(row: UsageRow | undefined, at: string) {
  const age = elapsedDays(at, row?.["Report Refresh Date"]);
  return age !== null && age < 14 && /^(D?90)$/i.test(row?.["Report Period"]?.trim() ?? "");
}

export function count(value: string | number | null | undefined) {
  if (value == null || typeof value === "string" && !/^\d+$/.test(value.trim())) return null;
  const n = Number(value);
  return Number.isSafeInteger(n) && n >= 0 ? n : null;
}

export const size = (n: number | null) => n === null ? "Unknown" : (n / 2 ** 30).toFixed(2) + " GiB";
