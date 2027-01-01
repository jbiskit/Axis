import { Channel } from "@tauri-apps/api/core";
import { invokeWithTasks as invoke } from "./tasks";
import type { ReportSource } from "./tenantReports";
import { invalidateInventories } from "../hooks/useInventory";
import { currentSessionGeneration } from "../hooks/useSessionRequest";
import { clearInspectorCache } from "./inspectorCache";
import { chatFamily, chatModelKey, EFFORT_KEY, selectedChatSource, type ChatSource, type SavedConnection } from "./tenantChat";
import type {
  BrowserSignIn,
  StoredSignIn,
  StoredSignInOutcome,
  DevicesResponse,
  GlanceResponse,
  TenantGlance,
  IntuneAuditLogResponse,
  PollResult,
  SessionMode,
  SessionStatus,
  UndoOutcome,
  WriteLogResponse,
} from "../types/glance";
import type { UpdateCheck } from "../types/updater";
import type {
  AppProtectionPolicy,
  AutopilotDevice,
  AutopilotProfile,
  PolicySetSummary,
  CapabilityStatus,
  CatalogCategoriesResponse,
  CatalogIndexState,
  CatalogPolicySummary,
  ConfigurationPolicyTemplateSummary,
  CatalogSearchResponse,
  CategorySettingsResponse,
  CreateCatalogPolicyResponse,
  CreateCompliancePolicyInput,
  CreateCompliancePolicyResponse,
  CreateEnrollmentLimitInput,
  CreateEnrollmentLimitResponse,
  CreateEnrollmentPlatformRestrictionInput,
  CreateEnrollmentPlatformRestrictionResponse,
  CompliancePolicyStatusResponse,
  ComplianceSettingStatusSummary,
  ComplianceSettingsReportState,
  CompliancePropertyDocsResponse,
  CreateTenantScriptInput,
  CreateTenantScriptResponse,
  DuplicateGraphObjectResponse,
  UpdateObjectMetadataResponse,
  UpdateScriptContentInput,
  GraphObjectDetailResponse,
  BaselineExportResponse,
  BaselineReferenceSourceInput,
  BaselineReferenceSourcesResponse,
  EnvironmentReport,
  EnvironmentReportSelection,
  PackExportResult,
  SelectedExportResult,
  PickedJsonFile,
  PickedTextFile,
  AppliedPolicySettingsResponse,
  ActionResponse,
  AssignmentDraft,
  AssignmentWorkspaceResponse,
  CreateDirectoryGroupInput,
  CreateDirectoryGroupResponse,
  DirectoryGroupsResponse,
  BitLockerKeyResponse,
  BitLockerKeysResponse,
  DeviceDetailResponse,
  DirectoryGroup,
  DirectoryGroupMembership,
  InventoryResponse,
  LapsResponse,
  MobileAppSummary,
  PolicyIssuesResponse,
  RemediationDeviceStatusReport,
  SettingConflictDetailsResponse,
  ScriptLintResult,
  TenantScriptSummary,
  WindowsUpdatePolicy,
} from "../types/inventory";

export async function browserLoginStart(
  mode: SessionMode = "read",
  extraScopes?: string,
  clientId?: string | null,
): Promise<BrowserSignIn> {
  return invoke<BrowserSignIn>("browser_login_start", {
    mode,
    extraScopes: extraScopes?.trim() ? extraScopes : null,
    clientId: clientId?.trim() ? clientId.trim() : null,
  });
}

export async function browserLoginWait(flowId: string): Promise<PollResult> {
  return invoke<PollResult>("browser_login_wait", { flowId });
}

export async function browserLoginCancel(flowId: string): Promise<void> {
  return invoke("browser_login_cancel", { flowId });
}

export type TenantConnectionPreview = StoredSignIn & { grantedScopes: string[] | null };

export function previewTenantConnection(flowId: string, tenantId: string | null, editClientId: string | null): Promise<TenantConnectionPreview> {
  return invoke("preview_tenant_connection", { flowId, tenantId, editClientId });
}

export function saveTenantConnection(flowId: string, replace: boolean): Promise<StoredSignIn> {
  return invoke("save_tenant_connection", { flowId, replace });
}

export async function rememberTenantName(
  tenantId: string,
  tenantName: string,
): Promise<void> {
  return invoke("remember_tenant_name", { tenantId, tenantName });
}

export type TenantInventory = { at: string; devices: number; noncompliant: number; rate: number | null };

export type TenantOverviewData = Pick<TenantGlance, "devices" | "inventory" | "conflicts" | "failures" | "compliance" | "warnings" | "secureScore" | "secureScoreWarning"> & {
  at: string;
  health?: TenantHealth & { error?: string };
};
export type TenantSettingsData = {
  index: SettingUsageIndex;
  labels: Record<string, { title: string; choices: Record<string, string> }>;
};
type TenantSections = { overview: TenantOverviewData; health: TenantHealth; settings: TenantSettingsData; report: EnvironmentReport; insights: import("./tenantReports").ReportData };

export function auditSearchRecords(tenantId: string, clientId: string | null, auditQueryId: string) {
  return invoke<{ at: string; limited: boolean; records: {
    id: string; createdDateTime: string; operation: string; service: string; userPrincipalName?: string;
    userType?: string; objectId?: string; auditLogRecordType?: string;
  }[] }>("tenant_insights_cmd", { tenantId, clientId, auditQueryId, section: "auditRecords" });
}

export function archiveUsage(tenantId: string, clientId: string | null, upn: string): Promise<Record<string, unknown>> {
  return invoke("archive_usage_cmd", { tenantId, clientId, upn });
}

export function tenantInsights<K extends keyof TenantSections>(tenantId: string, clientId: string | null, section: K,
  sources?: ReportSource[], onSource?: (source: ReportSource) => void): Promise<TenantSections[K]> {
  return invoke("tenant_insights_cmd", { tenantId, clientId, section, sources, onProgress: onSource && new Channel(onSource) });
}

export function assessInventory(tenantId: string, clientId: string | null, checks: import("./assessment").InventoryCheck[],
  onCount?: (done: number) => void) {
  return invoke<import("./assessment").CheckInventory>("tenant_insights_cmd",
    { tenantId, clientId, section: "checks", checks, onProgress: onCount && new Channel(onCount) });
}

async function packDependencies() {
  const { fieldsForComplianceObject } = await import("./complianceSettings");
  return Object.fromEntries(["windows", "macos", "android", "aosp", "ios"].map(platform =>
    [platform, Object.fromEntries(fieldsForComplianceObject(platform).filter(f => f.dependsOn?.length).map(f => [f.key, f.dependsOn]))]));
}

export type PackSettingLabel = { title: string; choices: Record<string, string>; description?: string | null };

export async function previewPackPolicy(packRoot: string, key: string) {
  return invoke<{ kind: string; odataType?: string; definitions?: Record<string, PackSettingLabel>; rows: Array<{
    condition: string; expected: unknown; operator: string; label?: PackSettingLabel;
  }> }>("preview_pack_policy_cmd", { packRoot, key, dependencies: await packDependencies() });
}

export async function listStoredSignIns(): Promise<StoredSignIn[]> {
  return invoke<StoredSignIn[]>("list_stored_sign_ins");
}

export async function useStoredSignIn(clientId: string, tenantId?: string | null): Promise<StoredSignInOutcome> {
  return invoke<StoredSignInOutcome>("use_stored_sign_in", { clientId, tenantId: tenantId ?? null });
}

export async function forgetStoredSignIn(clientId: string): Promise<void> {
  return invoke("forget_stored_sign_in", { clientId });
}

export async function deviceSessionStatus(): Promise<SessionStatus> {
  return invoke<SessionStatus>("device_session_status");
}

export async function fetchGlance(): Promise<GlanceResponse> {
  return invoke<GlanceResponse>("fetch_glance");
}

export async function listIntuneAuditEvents(): Promise<IntuneAuditLogResponse> {
  return invoke<IntuneAuditLogResponse>("list_intune_audit_events_cmd");
}

export async function listWriteLog(limit?: number): Promise<WriteLogResponse> {
  return invoke<WriteLogResponse>("list_write_log_cmd", { limit });
}

export async function undoWrite(entryId: string, force = false): Promise<UndoOutcome> {
  return invoke<UndoOutcome>("undo_write_cmd", { entryId, force });
}

/** App preferences the Rust side acts on, kept in preferences.json. */
export type Preferences = {
  /** Read objects before and after each write so it can be undone. */
  undoStateTracking: boolean;
};

export async function getPreferences(): Promise<Preferences> {
  return invoke<Preferences>("get_preferences_cmd");
}

export async function setPreferences(preferences: Preferences): Promise<Preferences> {
  return invoke<Preferences>("set_preferences_cmd", { preferences });
}

export type HealthStatus = "ok" | "warning" | "error" | "notConfigured" | "unknown";

/** One certificate, token, or connector Intune depends on. */
export type HealthItem = {
  key: string;
  area: string;
  name: string | null;
  status: HealthStatus;
  detail: string;
  expires: string | null;
  lastSync: string | null;
};

export type TenantHealth = { items: HealthItem[]; fetchedAt: string };

export async function fetchTenantHealth(): Promise<TenantHealth> {
  return invoke<TenantHealth>("fetch_tenant_health_cmd");
}

export type RingChannel = "quality" | "feature";
export type RingAction = "pause" | "resume" | "extend" | "uninstall";

export type RingActionResult = {
  id: string;
  ok: boolean;
  /** Why the ring was left alone, when the action would have done nothing. */
  skipped: string | null;
  error: string | null;
};

/** Pause, resume, extend, or uninstall quality or feature updates on rings. */
export async function applyWindowsUpdateRingAction(
  ids: string[],
  channel: RingChannel,
  action: RingAction,
): Promise<RingActionResult[]> {
  return invoke<RingActionResult[]>("apply_windows_update_ring_action_cmd", { ids, channel, action });
}

export async function refreshGlance(): Promise<GlanceResponse> {
  return invoke<GlanceResponse>("refresh_glance");
}

export async function fetchManagedDevices(): Promise<DevicesResponse> {
  return invoke<DevicesResponse>("fetch_managed_devices");
}

export async function fetchManagedDeviceDetail(deviceId: string): Promise<DeviceDetailResponse> {
  return invoke<DeviceDetailResponse>("fetch_managed_device_detail_cmd", { deviceId });
}

export type MdmUserScope = {
  /** `all`, `some`, or `none`. */
  appliesTo: string;
  groups: { id: string; displayName: string }[];
  policyId: string;
  termsOfUseUrl?: string | null;
  discoveryUrl?: string | null;
  complianceUrl?: string | null;
  enrollmentDuringRegistrationDisabled: boolean;
};

export type MdmUserScopePatch = {
  appliesTo?: string;
  groupIds?: string[];
  termsOfUseUrl?: string;
  discoveryUrl?: string;
  complianceUrl?: string;
  enrollmentDuringRegistrationDisabled?: boolean;
};

export async function fetchMdmUserScope(): Promise<{
  scope: MdmUserScope | null;
  error: string | null;
}> {
  return invoke("fetch_mdm_user_scope_cmd");
}

export async function updateMdmUserScope(patch: MdmUserScopePatch): Promise<ActionResponse> {
  return invoke("update_mdm_user_scope_cmd", { patch });
}

export type WindowsUpdateRing = {
  id: string;
  displayName: string;
  description?: string | null;
  createdDateTime?: string | null;
  lastModifiedDateTime?: string | null;
  isAssigned: boolean;
  microsoftUpdateServiceAllowed?: boolean | null;
  driversExcluded?: boolean | null;
  allowWindows11Upgrade?: boolean | null;
  deliveryOptimizationMode?: string | null;
  automaticUpdateMode?: string | null;
  businessReadyUpdatesOnly?: string | null;
  scheduledInstallDay?: string | null;
  scheduledInstallTime?: string | null;
  updateWeeks?: string | null;
  activeHoursStart?: string | null;
  activeHoursEnd?: string | null;
  qualityUpdatesDeferralPeriodInDays?: number | null;
  featureUpdatesDeferralPeriodInDays?: number | null;
  featureUpdatesRollbackWindowInDays?: number | null;
  qualityUpdatesPaused?: boolean | null;
  qualityUpdatesPauseExpiryDateTime?: string | null;
  featureUpdatesPaused?: boolean | null;
  featureUpdatesPauseExpiryDateTime?: string | null;
  qualityUpdatesWillBeRolledBack?: boolean | null;
  featureUpdatesWillBeRolledBack?: boolean | null;
  deadlineForQualityUpdatesInDays?: number | null;
  deadlineForFeatureUpdatesInDays?: number | null;
  deadlineGracePeriodInDays?: number | null;
  postponeRebootUntilAfterDeadline?: boolean | null;
  skipChecksBeforeRestart?: boolean | null;
  autoRestartNotificationDismissal?: string | null;
  userPauseAccess?: string | null;
  userWindowsUpdateScanAccess?: string | null;
  updateNotificationLevel?: string | null;
};

export async function fetchWindowsUpdateRing(
  id: string,
): Promise<{ ring: WindowsUpdateRing | null; error: string | null }> {
  return invoke("fetch_windows_update_ring_cmd", { id });
}

export async function updateWindowsUpdateRing(ring: WindowsUpdateRing): Promise<ActionResponse> {
  return invoke("update_windows_update_ring_cmd", { ring });
}

export async function createWindowsUpdateRing(
  ring: WindowsUpdateRing,
): Promise<{ ring: WindowsUpdateRing | null; error: string | null }> {
  return invoke("create_windows_update_ring_cmd", { ring });
}

export type FeatureUpdateProfile = {
  id: string;
  displayName: string;
  description?: string | null;
  featureUpdateVersion?: string | null;
  createdDateTime?: string | null;
  lastModifiedDateTime?: string | null;
  endOfSupportDate?: string | null;
  isAssigned: boolean;
  installFeatureUpdatesOptional?: boolean | null;
  installLatestWindows10OnWindows11IneligibleDevice?: boolean | null;
  offerStartDateTimeInUtc?: string | null;
  offerEndDateTimeInUtc?: string | null;
  offerIntervalInDays?: number | null;
  /** Kept from the loaded deployment and sent back on save; the update service rejects a PATCH without them. */
  roleScopeTagIds?: string[];
};

/** Licensed for gradual rollout and optional updates: an active subscription carries the WUfB deployment service plan. */
export type FeatureUpdateEligibility = {
  eligible: boolean;
  /** skuPartNumber of each subscription that includes it. */
  skus: string[];
};

export async function fetchFeatureUpdateEligibility(): Promise<{
  eligibility: FeatureUpdateEligibility | null;
  error: string | null;
}> {
  return invoke("fetch_feature_update_eligibility_cmd");
}

/** A Windows version from the Intune update catalog. `version` is what a deployment sends. */
export type FeatureUpdateCatalogItem = {
  id: string;
  displayName: string;
  version: string;
  releaseDateTime?: string | null;
  endOfSupportDate?: string | null;
};

export async function fetchFeatureUpdateCatalog(): Promise<{
  items: FeatureUpdateCatalogItem[];
  error: string | null;
}> {
  return invoke("fetch_feature_update_catalog_cmd");
}

export async function fetchFeatureUpdateProfile(
  id: string,
): Promise<{ profile: FeatureUpdateProfile | null; error: string | null }> {
  return invoke("fetch_feature_update_profile_cmd", { id });
}

export async function updateFeatureUpdateProfile(
  profile: FeatureUpdateProfile,
): Promise<ActionResponse> {
  return invoke("update_feature_update_profile_cmd", { profile });
}

export async function createFeatureUpdateProfile(
  profile: FeatureUpdateProfile,
): Promise<{ profile: FeatureUpdateProfile | null; error: string | null }> {
  return invoke("create_feature_update_profile_cmd", { profile });
}

export async function fetchUserGroupMemberships(userId: string): Promise<{
  groups: DirectoryGroupMembership[];
  error: string | null;
}> {
  return invoke("fetch_user_group_memberships_cmd", { userId });
}

export type AssignmentSnapshot = {
  objects: { id: string; kind: string; drafts: AssignmentDraft[] }[];
  warnings: string[];
};

export async function fetchAssignmentSnapshot(): Promise<{
  snapshot: AssignmentSnapshot | null;
  error: string | null;
}> {
  return invoke("fetch_assignment_snapshot_cmd");
}

export type SettingUsagePolicy = {
  id: string;
  name: string;
  platforms?: string;
  templateFamily?: string;
  assignments: AssignmentDraft[];
  /** `false` when assignments could not be read; do not show "unassigned". */
  assignmentsLoaded: boolean;
};

export type SettingUsage = {
  definitionId: string;
  /** Raw values per policy: choice option ids or simple values, sorted. */
  usages: { policyId: string; values: string[] }[];
  conflict: boolean;
};

export type SettingUsageIndex = {
  policies: SettingUsagePolicy[];
  settings: SettingUsage[];
  warnings: string[];
  truncated: boolean;
};

export async function fetchSettingUsageIndex(): Promise<{
  index: SettingUsageIndex | null;
  error: string | null;
}> {
  return invoke("fetch_setting_usage_index_cmd");
}

export type DirectoryGroupMember = {
  id: string;
  displayName: string;
  kind: string;
  userPrincipalName?: string | null;
  accountEnabled?: boolean | null;
  operatingSystem?: string | null;
  deviceId?: string | null;
};

export async function searchDirectoryDevices(query: string): Promise<DirectoryGroupMember[]> {
  return invoke("search_directory_devices_cmd", { query });
}

export async function listDirectoryGroupMembers(groupId: string): Promise<{
  members: DirectoryGroupMember[];
  error: string | null;
}> {
  return invoke("list_directory_group_members_cmd", { groupId });
}

export async function listDirectoryGroups(): Promise<{
  groups: DirectoryGroup[];
  error: string | null;
}> {
  return invoke("list_directory_groups_cmd");
}

export async function updateDirectoryGroup(input: {
  id: string;
  displayName?: string | null;
  description?: string | null;
  membershipRule?: string | null;
}): Promise<ActionResponse> {
  return invoke("update_directory_group_cmd", { input });
}

export async function addDirectoryGroupMember(
  groupId: string,
  memberId: string,
): Promise<ActionResponse> {
  return invoke("add_directory_group_member_cmd", { groupId, memberId });
}

export async function removeDirectoryGroupMember(
  groupId: string,
  memberId: string,
): Promise<ActionResponse> {
  return invoke("remove_directory_group_member_cmd", { groupId, memberId });
}

export async function fetchPolicySettingIssues(input: {
  deviceId: string;
  policyId: string;
  reportUserId?: string | null;
  deviceUserId?: string | null;
}): Promise<PolicyIssuesResponse> {
  return invoke("fetch_policy_setting_issues_cmd", input);
}

export async function fetchSettingConflictDetails(input: {
  deviceId: string;
  settingId: string;
  settingInstanceId: string;
  userId?: string | null;
  deviceUserId?: string | null;
}): Promise<SettingConflictDetailsResponse> {
  return invoke("fetch_setting_conflict_details_cmd", input);
}

export async function fetchRemediationScripts(): Promise<InventoryResponse<TenantScriptSummary>> {
  return invoke("fetch_remediation_scripts_cmd");
}

export async function fetchRemediationDeviceStatus(
  scriptId: string,
  kind = "script:remediation",
): Promise<{ report: RemediationDeviceStatusReport | null; error: string | null }> {
  return invoke("fetch_remediation_device_status_cmd", { scriptId, kind });
}

export async function syncManagedDevice(deviceId: string): Promise<ActionResponse> {
  return invoke("sync_managed_device_cmd", { deviceId });
}

export async function rebootManagedDevice(deviceId: string): Promise<ActionResponse> {
  return invoke("reboot_managed_device_cmd", { deviceId });
}

export async function remoteLockManagedDevice(deviceId: string): Promise<ActionResponse> {
  return invoke("remote_lock_managed_device_cmd", { deviceId });
}

export async function collectDeviceDiagnostics(deviceId: string): Promise<ActionResponse> {
  return invoke("collect_device_diagnostics_cmd", { deviceId });
}

export async function initiateOnDemandRemediation(
  deviceId: string,
  scriptPolicyId: string,
): Promise<ActionResponse> {
  return invoke("initiate_on_demand_remediation_cmd", { deviceId, scriptPolicyId });
}

export async function retireManagedDevice(deviceId: string): Promise<ActionResponse> {
  return invoke("retire_managed_device_cmd", { deviceId });
}

export async function wipeManagedDevice(deviceId: string): Promise<ActionResponse> {
  return invoke("wipe_managed_device_cmd", { deviceId });
}

export async function deleteManagedDevice(deviceId: string): Promise<ActionResponse> {
  return invoke("delete_managed_device_cmd", { deviceId });
}

export async function getLapsInfo(entraDeviceId: string): Promise<LapsResponse> {
  return invoke("get_laps_info_cmd", { entraDeviceId });
}

export async function revealLaps(entraDeviceId: string): Promise<LapsResponse> {
  return invoke("reveal_laps_cmd", { entraDeviceId });
}

export async function listBitlockerKeys(entraDeviceId: string): Promise<BitLockerKeysResponse> {
  return invoke("list_bitlocker_keys_cmd", { entraDeviceId });
}

export async function revealBitlockerKey(recoveryKeyId: string): Promise<BitLockerKeyResponse> {
  return invoke("reveal_bitlocker_key_cmd", { recoveryKeyId });
}

export async function rotateLapsPassword(managedDeviceId: string): Promise<ActionResponse> {
  return invoke("rotate_laps_password_cmd", { managedDeviceId });
}

export async function fetchWin32Apps(): Promise<InventoryResponse<MobileAppSummary>> {
  return invoke("fetch_win32_apps_cmd");
}

export async function fetchMobileApps(opts?: {
  platform?: string;
  appKind?: string;
}): Promise<InventoryResponse<MobileAppSummary>> {
  return invoke("fetch_mobile_apps_cmd", {
    platform: opts?.platform ?? null,
    appKind: opts?.appKind ?? null,
  });
}

export async function fetchStoreApps(): Promise<InventoryResponse<MobileAppSummary>> {
  return invoke("fetch_store_apps_cmd");
}

export async function fetchConfigurationPolicies(): Promise<InventoryResponse<CatalogPolicySummary>> {
  return invoke("fetch_configuration_policies_cmd");
}

export async function fetchCompliancePolicies(): Promise<InventoryResponse<CatalogPolicySummary>> {
  return invoke("fetch_compliance_policies_cmd");
}

export async function fetchGroupPolicyConfigurations(): Promise<InventoryResponse<CatalogPolicySummary>> {
  return invoke("fetch_group_policy_configurations_cmd");
}

export function deviceConfigurationSchema(): Promise<string> {
  return invoke("device_configuration_schema_cmd");
}

export function saveDeviceConfiguration(body: Record<string, unknown>, id?: string, lastModified?: string): Promise<string> {
  return invoke("save_device_configuration_cmd", { body, id, lastModified });
}

export async function fetchDeviceConfigurations(): Promise<InventoryResponse<CatalogPolicySummary>> {
  return invoke("fetch_device_configurations_cmd");
}

export async function fetchEndpointSecurityIntents(): Promise<InventoryResponse<CatalogPolicySummary>> {
  return invoke("fetch_endpoint_security_intents_cmd");
}

export async function fetchAppProtectionPolicies(): Promise<InventoryResponse<AppProtectionPolicy>> {
  return invoke("fetch_app_protection_policies_cmd");
}

/** Read-only review kinds. Entra / Purview mirror `review::collection_path`; `mdo:` kinds come from Exchange `Get-` cmdlets (`exchange_admin.rs`). */
export const REVIEW_KINDS = [
  "conditionalAccessPolicy",
  "namedLocation",
  "sensitivityLabel",
  "retentionLabel",
  "mdo:antiPhish",
  "mdo:antiSpam",
  "mdo:outboundSpam",
  "mdo:antiMalware",
  "mdo:safeLinks",
  "mdo:safeAttachments",
  "mdo:presetPolicies",
  "mdo:atpGlobal",
  "mdo:quarantine",
  "mdo:allowBlock",
  "mdo:dkim",
  "purview:label",
  "purview:dlp",
  "purview:labelPolicy",
  "purview:adaptiveScope",
  "purview:insiderRisk",
  "purview:collection",
  "secureScoreControl",
  "authRegistration",
  "authMethodConfig",
  "endpointSecurityPolicy",
  "defenderDevice",
  "assignmentFailure",
  "updateAlert",
  "appCredential",
  "roleAssignment",
  "user",
  "entraDevice",
  "servicePlan",
  "customRole",
  "pimRoleSetting",
  "tenantSetting",
  "authStrength",
  "caTemplate",
  "caAuthContext",
  "termsOfUse",
  "intuneRole",
  "intuneConnector",
  "appConfig",
  "assignmentFilter",
  "policySet",
  "notificationTemplate",
  "brandingProfile",
  "deviceCategory",
  "termsAndConditions",
  "androidEnrollmentProfile",
  "appleEnrollmentProfile",
] as const;
export type ReviewKind = (typeof REVIEW_KINDS)[number];

export async function fetchReviewObjects(kind: ReviewKind): Promise<InventoryResponse<Record<string, unknown>>> {
  return invoke("fetch_review_objects_cmd", { kind });
}

export function configurationPolicyImpact(): Promise<Record<string, number>> {
  return invoke("configuration_policy_impact_cmd");
}

export type AppInstallHealth = {
  appId: string; installed: number; failed: number; pending: number; notInstalled: number; notApplicable: number;
};
export type PolicyHealth = {
  policyId: string; compliant: number; noncompliant: number; error: number; conflict: number; notApplicable: number;
};

export function fetchAppInstallHealth(): Promise<InventoryResponse<AppInstallHealth>> {
  return invoke("fetch_app_install_health_cmd");
}

export function fetchPolicyHealth(compliance: boolean): Promise<InventoryResponse<PolicyHealth>> {
  return invoke("fetch_policy_health_cmd", { compliance });
}

export function fetchDeploymentStatus(kind: string, id: string): Promise<InventoryResponse<Record<string, unknown>>> {
  return invoke("fetch_deployment_status_cmd", { kind, id });
}

export type ReviewReferences =Partial<Record<"users" | "groups" | "roles" | "apps" | "locations", string[]>>;

/** id → display name; ids Graph can't read are missing from the map. */
export async function resolveReviewNames(refs: ReviewReferences): Promise<Record<string, string>> {
  return invoke("resolve_review_names_cmd", { refs });
}

export type CoverageGap = { count: number; sample: string[] };
/** Effective users per Conditional Access policy (enabled accounts, after exclusions). */
export type ConditionalAccessCoverage = {
  userCount: number;
  guestCount: number;
  policies: Array<{ id: string; covered: number; excluded: number }>;
  uncovered: CoverageGap;
  withoutMfa: CoverageGap;
  truncated: boolean;
  warnings: string[];
  fetchedAt: string;
};

export async function fetchConditionalAccessCoverage(): Promise<ConditionalAccessCoverage> {
  return invoke("fetch_conditional_access_coverage_cmd");
}

/** Recent sign-ins (raw Graph rows) with `appliedConditionalAccessPolicies`. */
export async function fetchConditionalAccessSignIns(search: string): Promise<Array<Record<string, unknown>>> {
  return invoke("fetch_conditional_access_sign_ins_cmd", { search });
}

/** POST /beta/identity/conditionalAccess/evaluate; returns whatIfAnalysisResult rows. */
export async function evaluateConditionalAccess(request: Record<string, unknown>): Promise<Array<Record<string, unknown>>> {
  return invoke("evaluate_conditional_access_cmd", { request });
}

export async function searchConditionalAccessApps(query: string): Promise<Array<{ appId: string; displayName: string }>> {
  return invoke("search_conditional_access_apps_cmd", { query });
}

/** GET /beta/me (id, displayName, userPrincipalName). */
export async function fetchSignedInUser(): Promise<{ id: string; displayName: string; userPrincipalName: string }> {
  return invoke("fetch_signed_in_user_cmd");
}

/** PATCH /beta/identity/conditionalAccess/policies/{id} with a full policy body. */
export async function updateConditionalAccessPolicy(id: string, policy: Record<string, unknown>): Promise<void> {
  return invoke("update_conditional_access_policy_cmd", { id, policy });
}

/** POST /beta/identity/conditionalAccess/policies; returns the created policy. */
export async function createConditionalAccessPolicy(policy: Record<string, unknown>): Promise<Record<string, unknown>> {
  return invoke("create_conditional_access_policy_cmd", { policy });
}

/** POST /beta/identity/conditionalAccess/namedLocations (ipNamedLocation or countryNamedLocation); returns the created location. */
export async function createNamedLocation(location: Record<string, unknown>): Promise<Record<string, unknown>> {
  return invoke("create_named_location_cmd", { location });
}

export async function fetchPolicySets(): Promise<InventoryResponse<PolicySetSummary>> {
  return invoke("fetch_policy_sets_cmd");
}

export async function fetchTenantScripts(): Promise<InventoryResponse<TenantScriptSummary>> {
  return invoke("fetch_tenant_scripts_cmd");
}

export async function fetchAutopilotDevices(): Promise<InventoryResponse<AutopilotDevice>> {
  return invoke("fetch_autopilot_devices_cmd");
}

export async function fetchAutopilotProfileAssignedDevices(
  profileId: string,
): Promise<InventoryResponse<AutopilotDevice>> {
  return invoke("fetch_autopilot_profile_assigned_devices_cmd", { profileId });
}

export async function fetchAutopilotProfiles(): Promise<InventoryResponse<AutopilotProfile>> {
  return invoke("fetch_autopilot_profiles_cmd");
}

export async function fetchWindowsUpdatePolicies(): Promise<InventoryResponse<WindowsUpdatePolicy>> {
  return invoke("fetch_windows_update_policies_cmd");
}

export async function fetchEnrollmentConfigurations(
  kind?: string | null,
): Promise<InventoryResponse<CatalogPolicySummary>> {
  return invoke("fetch_enrollment_configurations_cmd", {
    kind: kind?.trim() ? kind : null,
  });
}

export async function desktopCapability(name: string): Promise<CapabilityStatus> {
  return invoke("desktop_capability", { name });
}

export async function fetchBaselineReferenceSources(
  sources: BaselineReferenceSourceInput[],
): Promise<BaselineReferenceSourcesResponse> {
  return invoke("fetch_baseline_reference_sources_cmd", { sources });
}

export async function pickLocalPackFolder(title?: string): Promise<string | null> {
  return invoke<string | null>("pick_local_pack_folder_cmd", {
    title: title?.trim() ? title : null,
  });
}

export async function openPackWorkspace(packRoot: string): Promise<
  import("../types/packs").PackWorkspace
> {
  return invoke("open_pack_workspace_cmd", { packRoot });
}

export async function openPackWorkspaceFromSource(
  source: import("../types/inventory").BaselineReferenceSourceInput,
): Promise<import("../types/packs").PackWorkspace> {
  return invoke("open_pack_workspace_from_source_cmd", { source });
}

export async function writePackKit(
  input: import("../types/packs").PackKitWriteInput,
): Promise<import("../types/packs").PackKitSummary> {
  return invoke("write_pack_kit_cmd", { input });
}

export async function createPackKit(
  packRoot: string,
  name?: string,
): Promise<import("../types/packs").PackKitSummary> {
  return invoke("create_pack_kit_cmd", {
    packRoot,
    name: name?.trim() ? name : null,
  });
}

export async function createLocalPack(
  input: import("../types/packs").CreateLocalPackInput,
): Promise<import("../types/packs").PackWorkspace> {
  return invoke("create_local_pack_cmd", { input });
}

export type CatalogAppSummary = {
  id: string;
  vendor: string;
  name: string;
  version: string;
  localPath: string;
  relativePath: string;
  hasConfig: boolean;
  hasIntuneWin: boolean;
  missingRequired?: string[];
  description?: string;
};

export type CatalogDependencyNode = {
  vendor: string;
  name: string;
  version: string;
  relativePath: string;
  localPath: string;
  requiredBy: string;
  requiredByPath: string;
  depth: number;
  hasIntuneWin: boolean;
  intuneWinFile?: string | null;
  intuneWinSelection?: string | null;
  intuneWinIssue?: string | null;
  inIntune: boolean;
  missing: boolean;
  intuneAppId?: string | null;
};

export async function linkCatalogDependency(input: {
  parentAppId: string;
  targetAppId: string;
  autoInstall: boolean;
}): Promise<void> {
  return invoke("link_catalog_dependency_cmd", {
    parentAppId: input.parentAppId,
    targetAppId: input.targetAppId,
    autoInstall: input.autoInstall,
  });
}

export async function unlinkMobileAppDependency(input: {
  parentAppId: string;
  targetAppId: string;
}): Promise<void> {
  return invoke("unlink_mobile_app_dependency_cmd", {
    parentAppId: input.parentAppId,
    targetAppId: input.targetAppId,
  });
}

export async function linkMobileAppSupersedence(input: {
  newerAppId: string;
  olderAppId: string;
  replace: boolean;
}): Promise<void> {
  return invoke("link_mobile_app_supersedence_cmd", {
    newerAppId: input.newerAppId,
    olderAppId: input.olderAppId,
    replace: input.replace,
  });
}

export async function unlinkMobileAppSupersedence(input: {
  newerAppId: string;
  olderAppId: string;
}): Promise<void> {
  return invoke("unlink_mobile_app_supersedence_cmd", {
    newerAppId: input.newerAppId,
    olderAppId: input.olderAppId,
  });
}

export type CatalogDependencyChain = {
  nodes: CatalogDependencyNode[];
  cycle?: string | null;
};

export async function catalogDependencyChain(input: {
  appPath: string;
  sourceRoot?: string | null;
}): Promise<CatalogDependencyChain> {
  return invoke("catalog_dependency_chain_cmd", {
    appPath: input.appPath,
    sourceRoot: input.sourceRoot?.trim() || null,
  });
}

export async function listCatalogApps(sourceRoot?: string | null): Promise<CatalogAppSummary[]> {
  return invoke("list_catalog_apps_cmd", { sourceRoot: sourceRoot?.trim() || null });
}

export async function createCatalogApp(input: {
  sourceRoot: string;
  vendor: string;
  name: string;
  version: string;
  description?: string;
  publisher?: string;
}): Promise<CatalogAppSummary> {
  return invoke("create_catalog_app_cmd", { input });
}

export type CatalogAppDocument = {
  appPath: string;
  configPath: string;
  config: Record<string, unknown>;
  intuneWinFile?: string;
  intuneWinSelection?: string | null;
  intuneWinIssue?: string | null;
  iconPreview?: { type: string; value: string };
};

export type CatalogAppIcon = {
  file: string;
  type: string;
  value: string;
  url?: string;
};

export type CatalogIntuneWinFile = {
  fileName: string;
  path: string;
  selectionId: string;
};

export type Win32UploadProgress = {
  stage: string;
  message: string;
  percent: number;
};

export type Win32UploadResult = {
  appId: string;
  displayName: string;
  contentVersionId: string;
  replaced: boolean;
  warning?: string;
};

export async function pickIntuneWinFile(): Promise<string | null> {
  return invoke("pick_intunewin_file_cmd");
}

export async function attachCatalogIntuneWin(input: {
  appPath: string;
  sourceRoot?: string | null;
  filePath: string;
}): Promise<CatalogIntuneWinFile> {
  return invoke("attach_catalog_intunewin_cmd", {
    appPath: input.appPath,
    sourceRoot: input.sourceRoot?.trim() || null,
    filePath: input.filePath,
  });
}

export async function pickAppIcon(): Promise<string | null> {
  return invoke("pick_app_icon_cmd");
}

export async function readLocalAppIcon(filePath: string): Promise<CatalogAppIcon> {
  return invoke("read_local_app_icon_cmd", { filePath });
}

export async function fetchPublicAppIcon(url: string): Promise<CatalogAppIcon> {
  return invoke("fetch_public_app_icon_cmd", { url });
}

export async function attachCatalogIcon(input: {
  appPath: string;
  sourceRoot?: string | null;
  filePath: string;
}): Promise<CatalogAppIcon> {
  return invoke("attach_catalog_icon_cmd", {
    appPath: input.appPath,
    sourceRoot: input.sourceRoot?.trim() || null,
    filePath: input.filePath,
  });
}

export async function fetchCatalogIcon(input: {
  appPath: string;
  sourceRoot?: string | null;
  url: string;
}): Promise<CatalogAppIcon> {
  return invoke("fetch_catalog_icon_cmd", {
    appPath: input.appPath,
    sourceRoot: input.sourceRoot?.trim() || null,
    url: input.url,
  });
}

export type Win32AppMatch = {
  id: string;
  displayName: string;
  displayVersion: string;
  publisher: string;
  linked: boolean;
};

export async function findCatalogUploadMatches(input: {
  appPath: string;
  sourceRoot?: string | null;
}): Promise<Win32AppMatch[]> {
  return invoke("find_catalog_upload_matches_cmd", {
    appPath: input.appPath,
    sourceRoot: input.sourceRoot?.trim() || null,
  });
}

export async function uploadCatalogIntuneWin(input: {
  appPath: string;
  expectedSelection: string;
  sourceRoot?: string | null;
  existingAppId?: string | null;
  contentOnly?: boolean;
}): Promise<Win32UploadResult> {
  return invoke("upload_catalog_intunewin_cmd", {
    appPath: input.appPath,
    expectedSelection: input.expectedSelection,
    sourceRoot: input.sourceRoot?.trim() || null,
    existingAppId: input.existingAppId?.trim() || null,
    contentOnly: input.contentOnly === true,
  });
}

export async function readCatalogAppConfig(
  appPath: string,
  sourceRoot?: string | null,
): Promise<CatalogAppDocument> {
  return invoke("read_catalog_app_config_cmd", {
    appPath,
    sourceRoot: sourceRoot?.trim() || null,
  });
}

export async function saveCatalogAppConfig(input: {
  appPath: string;
  sourceRoot?: string | null;
  config: Record<string, unknown>;
}): Promise<CatalogAppDocument> {
  return invoke("save_catalog_app_config_cmd", {
    sourceRoot: input.sourceRoot?.trim() || null,
    input: { appPath: input.appPath, config: input.config },
  });
}

export async function deleteCatalogApps(input: {
  sourceRoot: string;
  appPaths: string[];
}): Promise<string[]> {
  return invoke("delete_catalog_apps_cmd", {
    sourceRoot: input.sourceRoot,
    appPaths: input.appPaths,
  });
}

export async function copyCatalogAppVersion(input: {
  sourceAppPath: string;
  newVersion: string;
  sourceRoot?: string | null;
}): Promise<CatalogAppSummary> {
  return invoke("copy_catalog_app_version_cmd", { input });
}

export async function planPackKitApply(input: {
  packRoot: string;
  kitRelPath: string;
  mode: import("../types/packs").KitApplyMode;
}): Promise<import("../types/packs").KitApplyPlan> {
  return invoke("plan_pack_kit_apply_cmd", {
    packRoot: input.packRoot,
    kitRelPath: input.kitRelPath,
    mode: input.mode,
  });
}

export type PackTarget = { tenantId: string; clientId: string; revision?: string };

export type PackComparePlan = {
  revision?: string | null;
  items: import("../types/clientContainer").RestorePlanItem[];
  warnings: string[];
};

/** Items in a local pack (kit or flat), without comparing against the tenant. */
export async function listPackItems(packRoot: string): Promise<import("../types/clientContainer").RestoreCandidate[]> {
  return invoke("list_pack_items_cmd", { packRoot });
}

/** Compare a local pack, a kit or an explicit set of policies against the current or a saved tenant. */
export async function planPackCompare(input: {
  target?: PackTarget;
  selectedKeys?: string[];
  packRoot: string;
  kitRelPath?: string | null;
}): Promise<PackComparePlan> {
  return invoke("plan_pack_compare_cmd", {
    target: input.target ?? null,
    selectedKeys: input.selectedKeys ?? null,
    packRoot: input.packRoot,
    kitRelPath: input.kitRelPath ?? null,
  });
}

export type PackApplyChangesResult = {
  items: import("../types/clientContainer").RestorePlanItem[];
  added: number;
  updated: number;
  skipped: number;
  failed: number;
  warnings: string[];
};

// A single restore can write across several inventories, including on partial failure.
async function invokePackWrite<T extends PackApplyChangesResult>(command: string, args: Record<string, unknown>): Promise<T> {
  const session = currentSessionGeneration();
  let result: T | undefined;
  try {
    result = await invoke<T>(command, args);
    return result;
  } finally {
    if (session === currentSessionGeneration() && (!result || result.added || result.updated || result.failed)) {
      invalidateInventories();
      clearInspectorCache();
    }
  }
}

/** Create missing items (`addKeys`) and update differing ones in place (`updateKeys`). */
export async function applyPackChanges(input: {
  target?: PackTarget;
  packRoot: string;
  kitRelPath?: string | null;
  addKeys: string[];
  updateKeys: string[];
  expectedLiveIds?: Record<string, string>;
  retryStep?: import("../types/clientContainer").RestorePlanItem["retryStep"];
}): Promise<PackApplyChangesResult> {
  return invokePackWrite("apply_pack_changes_cmd", {
    target: input.target ?? null,
    packRoot: input.packRoot,
    kitRelPath: input.kitRelPath ?? null,
    addKeys: input.addKeys,
    updateKeys: input.updateKeys,
    expectedLiveIds: input.expectedLiveIds ?? {},
    retryStep: input.retryStep ?? null,
  });
}

export async function applyPackKit(input: {
  packRoot: string;
  kitRelPath: string;
  mode: import("../types/packs").KitApplyMode;
  keys: string[];
  expectedLiveIds?: Record<string, string>;
  retryStep?: import("../types/clientContainer").RestorePlanItem["retryStep"];
}): Promise<import("../types/packs").KitApplyResult> {
  return invokePackWrite("apply_pack_kit_cmd", {
    packRoot: input.packRoot,
    kitRelPath: input.kitRelPath,
    mode: input.mode,
    keys: input.keys,
    expectedLiveIds: input.expectedLiveIds ?? {},
    retryStep: input.retryStep ?? null,
  });
}

export async function clientContainerStatus(): Promise<
  import("../types/clientContainer").ClientContainerStatus
> {
  return invoke("client_container_status_cmd");
}

export async function clientContainerPickOpen(): Promise<
  import("../types/clientContainer").ClientContainerStatus | null
> {
  return invoke("client_container_pick_open_cmd");
}

export async function clientContainerPickCreate(): Promise<string | null> {
  return invoke("client_container_pick_create_cmd");
}

export async function clientContainerCreate(input: {
  path: string;
  name: string;
  primaryDomain?: string;
}): Promise<import("../types/clientContainer").ClientContainerStatus> {
  return invoke("client_container_create_cmd", {
    path: input.path,
    name: input.name,
    primaryDomain: input.primaryDomain?.trim() ? input.primaryDomain.trim() : null,
  });
}

export async function clientContainerClear(): Promise<
  import("../types/clientContainer").ClientContainerStatus
> {
  return invoke("client_container_clear_cmd");
}

export async function clientContainerSnoozeStale(
  days: number,
): Promise<import("../types/clientContainer").ClientContainerStatus> {
  return invoke("client_container_snooze_stale_cmd", { days });
}

export async function clientContainerListSnapshots(): Promise<
  import("../types/clientContainer").ClientSnapshotSummary[]
> {
  return invoke("client_container_list_snapshots_cmd");
}

export async function clientContainerExportSnapshot(packName?: string): Promise<
  import("../types/clientContainer").ClientSnapshotExportResult
> {
  return invoke("client_container_export_snapshot_cmd", {
    packName: packName?.trim() ? packName.trim() : null,
  });
}

export async function clientContainerDiff(
  left: string,
  right: string,
): Promise<import("../types/clientContainer").PackDiffReport> {
  return invoke("client_container_diff_cmd", { left, right });
}

export async function clientContainerRestoreCandidates(
  snapshotId: string,
): Promise<import("../types/clientContainer").RestoreCandidate[]> {
  return invoke("client_container_restore_candidates_cmd", { snapshotId });
}

export async function clientContainerRestorePlan(input: {
  snapshotId: string;
  mode: import("../types/clientContainer").RestoreMode;
  keys: string[];
}): Promise<import("../types/clientContainer").RestorePlan> {
  return invoke("client_container_restore_plan_cmd", {
    snapshotId: input.snapshotId,
    mode: input.mode,
    keys: input.keys,
  });
}

export async function clientContainerRestoreApply(input: {
  snapshotId: string;
  mode: import("../types/clientContainer").RestoreMode;
  keys: string[];
  restoreAssignments?: boolean;
  expectedLiveIds?: Record<string, string>;
  retryStep?: import("../types/clientContainer").RestorePlanItem["retryStep"];
}): Promise<import("../types/clientContainer").RestoreApplyResult> {
  return invokePackWrite("client_container_restore_apply_cmd", {
    snapshotId: input.snapshotId,
    mode: input.mode,
    keys: input.keys,
    restoreAssignments: input.restoreAssignments === true,
    expectedLiveIds: input.expectedLiveIds ?? {},
    retryStep: input.retryStep ?? null,
  });
}

export async function pickJsonFiles(title?: string): Promise<PickedJsonFile[] | null> {
  return invoke<PickedJsonFile[] | null>("pick_json_files_cmd", {
    title: title?.trim() ? title : null,
  });
}

export async function pickScriptFiles(title?: string): Promise<PickedTextFile[] | null> {
  return invoke<PickedTextFile[] | null>("pick_script_files_cmd", {
    title: title?.trim() ? title : null,
  });
}

export async function saveTextFile(input: {
  contents: string;
  suggestedName?: string;
  title?: string;
}): Promise<string | null> {
  return invoke<string | null>("save_text_file_cmd", {
    contents: input.contents,
    suggestedName: input.suggestedName ?? null,
    title: input.title ?? null,
  });
}

export async function generateEnvironmentReport(input?: {
  preparedFor?: string | null;
  preparedBy?: string | null;
  selection?: EnvironmentReportSelection | null;
}): Promise<EnvironmentReport> {
  return invoke<EnvironmentReport>("generate_environment_report_cmd", {
    preparedFor: input?.preparedFor?.trim() || null,
    preparedBy: input?.preparedBy?.trim() || null,
    selection: input?.selection ?? null,
  });
}

export async function exportTenantPack(input: {
  dest?: string;
  packName?: string;
  packId?: string;
}): Promise<PackExportResult | null> {
  return invoke("export_tenant_pack_cmd", {
    dest: input.dest ?? null,
    packName: input.packName ?? null,
    packId: input.packId ?? null,
  });
}

export async function exportSelectedObjects(
  objects: Array<{ kind: string; id: string; title?: string }>,
): Promise<SelectedExportResult | null> {
  return invoke("export_selected_objects_cmd", { objects });
}

export async function fetchBaselineExport(
  downloadUrl: string,
  token?: string,
): Promise<BaselineExportResponse> {
  return invoke("fetch_baseline_export_cmd", { downloadUrl, token: token || null });
}

export async function fetchPackArtifactText(
  downloadUrl: string,
  token?: string,
): Promise<import("../types/inventory").PackArtifactTextResponse> {
  return invoke("fetch_pack_artifact_text_cmd", { downloadUrl, token: token || null });
}

export async function importPackJsonDocument(input: {
  document: unknown;
  displayName?: string | null;
  description?: string | null;
}): Promise<import("../types/inventory").PackImportResponse> {
  return invoke("import_pack_json_document_cmd", {
    document: input.document,
    displayName: input.displayName?.trim() ? input.displayName : null,
    description: input.description ?? null,
  });
}

export async function importPackScriptText(input: {
  text: string;
  displayName?: string | null;
  description?: string | null;
}): Promise<import("../types/inventory").PackImportResponse> {
  return invoke("import_pack_script_text_cmd", {
    text: input.text,
    displayName: input.displayName?.trim() ? input.displayName : null,
    description: input.description ?? null,
  });
}

export async function fetchAppliedPolicySettings(
  policyIds: string[],
): Promise<AppliedPolicySettingsResponse> {
  return invoke("fetch_applied_policy_settings_cmd", { policyIds });
}

export async function listCatalogCategories(platform: string): Promise<CatalogCategoriesResponse> {
  return invoke("list_catalog_categories_cmd", { platform });
}

export async function loadCategorySettings(
  categoryId: string,
  platform: string,
): Promise<CategorySettingsResponse> {
  return invoke("load_category_settings_cmd", { categoryId, platform });
}

export async function searchCatalogSettings(
  query: string,
  platform: string,
  limit?: number,
): Promise<CatalogSearchResponse> {
  return invoke("search_catalog_settings_cmd", { query, platform, limit });
}

export async function ensureCatalogIndex(
  platform: string,
  force = false,
): Promise<CatalogIndexState> {
  return invoke("ensure_catalog_index_cmd", { platform, force });
}

export async function catalogIndexStatus(platform: string): Promise<CatalogIndexState> {
  return invoke("catalog_index_status_cmd", { platform });
}

export async function pauseCatalogIndex(): Promise<void> {
  return invoke("pause_catalog_index_cmd");
}

export async function createSettingsCatalogPolicy(input: {
  name: string;
  description?: string;
  platform: string;
  settings: Record<string, unknown>[];
}): Promise<CreateCatalogPolicyResponse> {
  return invoke("create_settings_catalog_policy_cmd", input);
}

export type CreateLapsPolicyInput = {
  displayName: string;
  description?: string | null;
  backupDirectory: number;
  passwordAgeDays: number;
  passwordComplexity: number;
  passwordLength: number;
  passphraseLength: number;
  managedAccountName?: string | null;
  postAuthenticationActions: number;
  postAuthenticationResetDelay: number;
};

export async function createLapsPolicy(
  input: CreateLapsPolicyInput,
): Promise<{ policy: { id: string; name: string } | null; error: string | null }> {
  return invoke("create_laps_policy_cmd", { input });
}

export type LapsTenantStatus = {
  enabled: boolean;
};

export async function fetchLapsTenantStatus(): Promise<{
  status: LapsTenantStatus | null;
  error: string | null;
}> {
  return invoke("fetch_laps_tenant_status_cmd");
}

export async function enableLapsForTenant(): Promise<ActionResponse> {
  return invoke("enable_laps_for_tenant_cmd");
}

export type RemoteHelpResponse<T> = { value: T | null; error: string | null };
export type RemoteHelpSettings = {
  remoteAssistanceState: "enabled" | "disabled";
  allowSessionsToUnenrolledDevices: boolean;
  blockChat: boolean;
};
export type RemoteHelpObject = { id: string; displayName: string };
export type RemoteHelpPackage = { id: string; branchDisplayName: string; versionDisplayName: string };
export type RemoteHelpStatus = {
  settings: RemoteHelpSettings | null;
  settingsError: string | null;
  licensed: boolean | null;
  licenseError: string | null;
  userPlanStatus: string | null;
  apps: RemoteHelpObject[];
  appsError: string | null;
  packages: RemoteHelpPackage[];
  packagesError: string | null;
  roles: RemoteHelpObject[];
  rolesError: string | null;
};

export async function fetchRemoteHelpStatus(): Promise<RemoteHelpResponse<RemoteHelpStatus>> {
  return invoke("fetch_remote_help_status_cmd");
}

export async function remoteHelpAppBody(packageId: string): Promise<RemoteHelpResponse<Record<string, unknown>>> {
  return invoke("remote_help_app_body_cmd", { packageId });
}

export async function updateRemoteHelpSettings(settings: RemoteHelpSettings): Promise<RemoteHelpResponse<boolean>> {
  return invoke("update_remote_help_settings_cmd", { settings });
}

export async function createRemoteHelpApp(packageId: string): Promise<RemoteHelpResponse<RemoteHelpObject>> {
  return invoke("create_remote_help_app_cmd", { packageId });
}

export async function createRemoteHelpRole(displayName: string): Promise<RemoteHelpResponse<RemoteHelpObject>> {
  return invoke("create_remote_help_role_cmd", { displayName });
}

export async function assignRemoteHelpRole(input: {
  roleId: string;
  assignmentName: string;
  groupId: string;
}): Promise<RemoteHelpResponse<string>> {
  return invoke("assign_remote_help_role_cmd", input);
}

export async function createEndpointSecurityPolicy(input: {
  name: string;
  description?: string;
  platform: string;
  templateId: string;
  templateFamily: string;
  settings: Record<string, unknown>[];
  platforms?: string;
  technologies?: string;
}): Promise<CreateCatalogPolicyResponse> {
  return invoke("create_endpoint_security_policy_cmd", input);
}

export async function fetchGraphObjectDetail(
  kind: string,
  id: string,
): Promise<GraphObjectDetailResponse> {
  return invoke("fetch_graph_object_detail_cmd", { kind, id });
}

export async function readAssignmentsForEdit(kind: string, id: string) {
  const { detail, error } = await fetchGraphObjectDetail(kind, id);
  const problem = error || detail?.warnings.find((warning) => warning.startsWith("Assignments:"));
  if (problem || !detail || !Array.isArray(detail.assignments)) {
    throw new Error(problem || "Could not read the full assignment list.");
  }
  const type = detail.object["@odata.type"];
  return {
    assignments: detail.assignments,
    appType: kind === "mobileApp" && typeof type === "string" && type.trim() ? type.trim() : undefined,
  };
}

export async function fetchConfigurationPolicyTemplate(
  templateId: string,
): Promise<{ templates: Record<string, unknown>[]; error: string | null }> {
  return invoke("fetch_configuration_policy_template_cmd", { templateId });
}

export async function listConfigurationPolicyTemplates(
  templateFamily: string,
): Promise<{ templates: ConfigurationPolicyTemplateSummary[]; error: string | null }> {
  return invoke("list_configuration_policy_templates_cmd", { templateFamily });
}

export async function updateScriptContent(input: UpdateScriptContentInput): Promise<ActionResponse> {
  const session = currentSessionGeneration();
  const result = await invoke<ActionResponse>("update_script_content_cmd", { input });
  if (result.ok && session === currentSessionGeneration()) invalidateInventories(key => key === fetchTenantScripts);
  return result;
}

export async function createCompliancePolicy(
  input: CreateCompliancePolicyInput,
): Promise<CreateCompliancePolicyResponse> {
  return invoke<CreateCompliancePolicyResponse>("create_compliance_policy_cmd", { input });
}

export async function createEnrollmentPlatformRestriction(
  input: CreateEnrollmentPlatformRestrictionInput,
): Promise<CreateEnrollmentPlatformRestrictionResponse> {
  return invoke<CreateEnrollmentPlatformRestrictionResponse>(
    "create_enrollment_platform_restriction_cmd",
    { input },
  );
}

export async function createEnrollmentLimit(
  input: CreateEnrollmentLimitInput,
): Promise<CreateEnrollmentLimitResponse> {
  return invoke<CreateEnrollmentLimitResponse>("create_enrollment_limit_cmd", { input });
}

export type AutopilotJoinKind = "entra" | "hybrid";

export type AutopilotOobeDraft = {
  userType: string;
  deviceUsageType: string;
  privacySettingsHidden: boolean;
  eulaHidden: boolean;
  keyboardSelectionPageSkipped: boolean;
  escapeLinkHidden: boolean;
};

export type AutopilotEspDraft = {
  showInstallationProgress: boolean;
  blockDeviceUseUntilRequiredAppsInstall: boolean;
  allowDeviceUseOnInstallFailure: boolean;
  blockDeviceSetupRetryByUser: boolean;
  allowLogCollectionOnInstallFailure: boolean;
  installProgressTimeoutInMinutes: number;
  customErrorMessage?: string | null;
};

export type CreateAutopilotProfileInput = {
  displayName: string;
  description?: string | null;
  joinKind: AutopilotJoinKind;
  deviceType?: string | null;
  deviceNameTemplate?: string | null;
  locale?: string | null;
  oobe: AutopilotOobeDraft;
  preprovisioningAllowed?: boolean;
  hardwareHashExtractionEnabled?: boolean;
  hybridAzureAdJoinSkipConnectivityCheck?: boolean;
  esp?: AutopilotEspDraft | null;
};

export type UpdateAutopilotProfileInput = {
  id: string;
  odataType: string;
  displayName?: string | null;
  description?: string | null;
  deviceType?: string | null;
  deviceNameTemplate?: string | null;
  locale?: string | null;
  oobe: AutopilotOobeDraft;
  preprovisioningAllowed?: boolean;
  hardwareHashExtractionEnabled?: boolean;
  hybridAzureAdJoinSkipConnectivityCheck?: boolean | null;
  esp?: AutopilotEspDraft | null;
};

export async function createAutopilotProfile(
  input: CreateAutopilotProfileInput,
): Promise<{ profile: AutopilotProfile | null; error: string | null }> {
  return invoke("create_autopilot_profile_cmd", { input });
}

export async function createEnrollmentStatusPage(input: {
  displayName: string;
  description?: string | null;
  showInstallationProgress: boolean;
  blockDeviceUseUntilAllAppsInstalled: boolean;
  allowDeviceResetOnInstallFailure: boolean;
  allowDeviceUseOnInstallFailure: boolean;
  blockDeviceSetupRetryByUser: boolean;
  allowLogCollectionOnInstallFailure: boolean;
  onlyShowDuringOobe: boolean;
  installQualityUpdates: boolean;
  installProgressTimeoutInMinutes: number;
  customErrorMessage?: string | null;
  selectedMobileAppIds?: string[];
}): Promise<{ page: { id: string; displayName: string } | null; error: string | null }> {
  return invoke("create_enrollment_status_page_cmd", { input });
}

export type EspBlockingApp = {
  id: string;
  displayName: string;
  publisher?: string | null;
  displayVersion?: string | null;
  odataType?: string | null;
};

export async function fetchEspBlockingApps(): Promise<{
  apps: EspBlockingApp[];
  error: string | null;
}> {
  return invoke("fetch_esp_blocking_apps_cmd");
}

export type ReadinessStatus = "pass" | "warn" | "fail" | "info";

export type ReadinessRow = {
  label: string;
  value: string;
  status: ReadinessStatus;
  kind?: string;
  detail?: string | null;
};

export type ReadinessSection = {
  status: "pass" | "warn" | "fail";
  title: string;
  summary: string;
  rows: ReadinessRow[];
};

export type ReadinessReport = {
  automaticEnrollment: ReadinessSection;
  cname: ReadinessSection;
  platformRestrictions: ReadinessSection;
};

export type ReadinessUserHit = {
  id: string;
  displayName: string;
  userPrincipalName: string;
  mail?: string | null;
};

export type UserReadinessReport = {
  id: string;
  displayName: string;
  userPrincipalName: string;
  result: ReadinessSection;
  automaticEnrollment: ReadinessSection;
  deviceLimit: ReadinessSection;
  platformRestrictions: ReadinessSection;
  licenses: ReadinessSection;
};

export async function fetchIntuneReadiness(): Promise<{
  report: ReadinessReport | null;
  error: string | null;
}> {
  return invoke("fetch_intune_readiness_cmd");
}

export async function searchReadinessUsers(query: string): Promise<{
  users: ReadinessUserHit[];
  error: string | null;
}> {
  return invoke("search_readiness_users_cmd", { query });
}

export async function fetchUserReadiness(userId: string): Promise<{
  report: UserReadinessReport | null;
  error: string | null;
}> {
  return invoke("fetch_user_readiness_cmd", { userId });
}

export async function createDomainJoinProfile(input: {
  displayName: string;
  description?: string | null;
  domainName: string;
  organizationalUnit?: string | null;
  computerNamePrefix: string;
}): Promise<{ profile: { id: string; displayName: string } | null; error: string | null }> {
  return invoke("create_domain_join_profile_cmd", { input });
}

export async function updateAutopilotProfile(
  input: UpdateAutopilotProfileInput,
): Promise<ActionResponse> {
  return invoke<ActionResponse>("update_autopilot_profile_cmd", { input });
}

export type StoreCatalogHit = {
  packageIdentifier: string;
  packageName: string;
  publisher: string;
};

export type StoreCatalogManifest = {
  win32Installer: boolean;
  fixedInstallScope: boolean;
  packageIdentifier: string;
  packageName: string;
  publisher: string;
  description?: string | null;
  informationUrl?: string | null;
  privacyInformationUrl?: string | null;
  runAsAccount: string;
};

export async function searchStoreCatalog(
  query: string,
): Promise<{ hits: StoreCatalogHit[]; error: string | null }> {
  return invoke("search_store_catalog_cmd", { query });
}

export async function fetchStoreCatalogManifest(
  packageIdentifier: string,
): Promise<{ manifest: StoreCatalogManifest | null; error: string | null }> {
  return invoke("fetch_store_catalog_manifest_cmd", { packageIdentifier });
}

export async function createWinGetApp(input: {
  displayName: string;
  packageIdentifier: string;
  description?: string | null;
  publisher?: string | null;
  informationUrl?: string | null;
  privacyInformationUrl?: string | null;
  developer?: string | null;
  owner?: string | null;
  notes?: string | null;
  runAsAccount?: string | null;
}): Promise<{ app: MobileAppSummary | null; error: string | null }> {
  return invoke("create_winget_app_cmd", { input });
}

export async function updateWinGetApp(input: {
  id: string;
  displayName: string;
  description: string;
  publisher: string;
  developer: string;
  owner: string;
  notes: string;
  informationUrl: string;
  privacyInformationUrl: string;
  packageIdentifier: string;
}): Promise<ActionResponse> {
  return invoke<ActionResponse>("update_winget_app_cmd", { input });
}

export async function updateWin32App(input: {
  id: string;
  displayName: string;
  description: string;
  publisher: string;
  displayVersion: string;
  notes: string;
  owner: string;
  installCommandLine: string;
  uninstallCommandLine: string;
  allowedArchitectures: string;
  minimumSupportedWindowsRelease: string;
  allowAvailableUninstall: boolean;
  runAsAccount: string;
  deviceRestartBehavior: string;
  maxRunTimeInMinutes: number;
  minimumFreeDiskSpaceInMB: number | null;
  minimumMemoryInMB: number | null;
  minimumNumberOfProcessors: number | null;
  minimumCpuSpeedInMHz: number | null;
  detectionRules: unknown[];
}): Promise<ActionResponse> {
  return invoke<ActionResponse>("update_win32_app_cmd", { input });
}

export async function updateCompliancePolicy(input: {
  id: string;
  odataType: string;
  settings: Record<string, unknown>;
}): Promise<ActionResponse> {
  return invoke<ActionResponse>("update_compliance_policy_cmd", { input });
}

export async function updateEnrollmentPlatformRestrictions(input: {
  id: string;
  odataType: string;
  displayName?: string | null;
  description?: string | null;
  restrictions?: Record<string, unknown> | null;
  platformRestriction?: Record<string, unknown> | null;
  platformType?: string | null;
}): Promise<ActionResponse> {
  return invoke<ActionResponse>("update_enrollment_platform_restrictions_cmd", { input });
}

export type AssignmentFilterInput = {
  /** Omit to create. */
  id?: string;
  displayName: string;
  description: string;
  platform: string;
  managementType: string;
  rule: string;
};

/** Creates a filter or saves an existing one's name, description and rule; resolves to its id. */
export async function saveAssignmentFilter(input: AssignmentFilterInput): Promise<string> {
  return invoke<string>("save_assignment_filter_cmd", { input });
}

export type PolicySetItemInput = {
  /** `@odata.type` without `#microsoft.graph.`, e.g. `mobileAppPolicySetItem`. */
  itemType: string;
  payloadId: string;
  /** Apps only: Graph `installIntent`. */
  intent?: string;
};

export type PolicySetInput = {
  expectedLastModifiedDateTime?: string;
  /** Omit to create. */
  id?: string;
  displayName: string;
  description: string;
  /** Create only. */
  roleScopeTags: string[];
  /** Every item the set should hold; the rest are removed. */
  items: PolicySetItemInput[];
};

export type PolicySetCandidates = {
  /** What a set can hold, in Learn's order. */
  sections: Array<{ name: string; itemType: string }>;
  items: Array<{ section: string; itemType: string; id: string; name: string }>;
  warnings: string[];
};

/** Creates a policy set or saves an existing one's name, description and items; resolves to its id. */
export async function savePolicySet(input: PolicySetInput): Promise<string> {
  return invoke<string>("save_policy_set_cmd", { input });
}

/** Apps, policies and profiles in this tenant a policy set can hold. */
export function removePolicySetMember(input: {
  setId: string;
  payloadId: string;
  itemId: string;
  lastModified: string;
  targets: unknown[];
}): Promise<void> {
  return invoke("remove_policy_set_member_cmd", input);
}

export function previewPolicySetImport(document: Record<string, unknown>): Promise<number> {
  return invoke("preview_policy_set_import_cmd", { document });
}

export async function fetchPolicySetCandidates(): Promise<PolicySetCandidates> {
  return invoke<PolicySetCandidates>("policy_set_candidates_cmd");
}

export async function updateEnrollmentLimit(input: {
  id: string;
  odataType: string;
  displayName?: string | null;
  description?: string | null;
  limit: number;
}): Promise<ActionResponse> {
  return invoke<ActionResponse>("update_enrollment_limit_cmd", { input });
}

export async function fetchCompliancePropertyDocs(
  odataType: string,
): Promise<CompliancePropertyDocsResponse> {
  return invoke<CompliancePropertyDocsResponse>("fetch_compliance_property_docs_cmd", {
    odataType,
  });
}

export async function fetchCompliancePolicyStatus(
  policyId: string,
  generateSettings = false,
): Promise<CompliancePolicyStatusResponse> {
  return invoke<CompliancePolicyStatusResponse>("fetch_compliance_policy_status_cmd", {
    policyId,
    generateSettings,
  });
}

export function fetchCompliancePolicySettings(policyId: string, generate: boolean) {
  return invoke<[ComplianceSettingStatusSummary[], ComplianceSettingsReportState]>(
    "fetch_compliance_policy_settings_cmd", { policyId, generate },
  );
}

export async function createTenantScript(
  input: CreateTenantScriptInput,
): Promise<CreateTenantScriptResponse> {
  return invoke<CreateTenantScriptResponse>("create_tenant_script_cmd", { input });
}

export async function duplicateGraphObject(
  kind: string,
  id: string,
  options?: {
    displayName?: string;
    description?: string;
    copyAssignments?: boolean;
    resumeId?: string;
  },
): Promise<DuplicateGraphObjectResponse> {
  return invoke<DuplicateGraphObjectResponse>("duplicate_graph_object_cmd", {
    kind,
    id,
    displayName: options?.displayName ?? null,
    description: options?.description ?? null,
    copyAssignments: options?.copyAssignments ?? false,
    resumeId: options?.resumeId ?? null,
  });
}

export async function updateObjectMetadata(input: {
  kind: string;
  id: string;
  name: string;
  description?: string | null;
}): Promise<UpdateObjectMetadataResponse> {
  return invoke<UpdateObjectMetadataResponse>("update_object_metadata_cmd", { input });
}

export type RoleScopeTag = {
  id: string;
  displayName: string;
  description?: string | null;
  isBuiltIn: boolean;
};

export async function listRoleScopeTags(): Promise<RoleScopeTag[]> {
  return invoke<RoleScopeTag[]>("list_role_scope_tags_cmd");
}

export async function fetchObjectScopeTags(kind: string, id: string): Promise<string[]> {
  return invoke<string[]>("fetch_object_scope_tags_cmd", { kind, id });
}

/** Returns the tag ids now on the object. */
export async function updateObjectScopeTags(input: {
  kind: string;
  id: string;
  add: string[];
  remove: string[];
}): Promise<string[]> {
  return invoke<string[]>("update_object_scope_tags_cmd", { input });
}

export async function deleteGraphObject(kind: string, id: string): Promise<ActionResponse> {
  return invoke<ActionResponse>("delete_graph_object_cmd", { kind, id });
}

/** One Exchange Online PowerShell call Axis plans for a Defender for Office write. */
export type ExchangeCall = { cmdlet: string; parameters: Record<string, unknown> };
export type ExchangeWriteResult = {
  id?: string;
  /** Every planned call. A dry run stops here. */
  calls: ExchangeCall[];
  done: number;
  warnings: string[];
  error: string | null;
  object: Record<string, unknown> | null;
};

export async function fetchMdoCatalog(): Promise<import("./defender/mdoCatalog").MdoCatalog> {
  // JSON text, so settings keep the catalog's (the portal's) order.
  return JSON.parse(await invoke<string>("mdo_catalog_cmd"));
}

/** Purview kinds in the same shape, read from Microsoft Learn (`purview_catalog.json`). */
export async function fetchPurviewCatalog(): Promise<import("./defender/mdoCatalog").MdoCatalog> {
  return JSON.parse(await invoke<string>("purview_catalog_cmd"));
}

export type SensitiveType = { Name: string; Id: string; Description?: string; Type?: string; RecommendedConfidenceLevel?: string; Publisher?: string };

let sensitiveTypes: Promise<SensitiveType[]> | null = null;
/** Sensitive information types for DLP conditions, read once per session. */
export function fetchSensitiveTypes(): Promise<SensitiveType[]> {
  sensitiveTypes ??= invoke<SensitiveType[]>("purview_sensitive_types_cmd").catch((err) => {
    sensitiveTypes = null;
    throw err;
  });
  return sensitiveTypes;
}

/** Creates (no `id`) or updates a Defender for Office object from a row; a dry run only plans. */
export async function saveExchangeObject(input: {
  kind: string;
  id?: string | null;
  object: Record<string, unknown>;
  dryRun: boolean;
}): Promise<ExchangeWriteResult> {
  return invoke("exchange_save_cmd", { kind: input.kind, id: input.id ?? null, object: input.object, dryRun: input.dryRun });
}

export async function setExchangeEnabled(kind: string, ids: string[], enabled: boolean): Promise<ExchangeWriteResult[]> {
  return invoke("exchange_set_enabled_cmd", { kind, ids, enabled });
}

export async function rotateDkim(id: string): Promise<ExchangeWriteResult> {
  return invoke("exchange_rotate_dkim_cmd", { id });
}

export type MobileAppDeleteLink = {
  sourceId: string;
  sourceName: string;
  targetId: string;
  targetName: string;
  relationship: string;
  relationshipType: string;
};

export async function previewMobileAppDelete(ids: string[]): Promise<MobileAppDeleteLink[]> {
  return invoke<MobileAppDeleteLink[]>("preview_mobile_app_delete_cmd", { ids });
}

export async function listMobileAppRelationships(ids: string[]): Promise<MobileAppDeleteLink[]> {
  return invoke<MobileAppDeleteLink[]>("list_mobile_app_relationships_cmd", { ids });
}

export async function updateAutopilotDeviceGroupTag(
  id: string,
  groupTag: string,
): Promise<ActionResponse> {
  return invoke<ActionResponse>("update_autopilot_device_group_tag_cmd", { id, groupTag });
}

export type WindowsAutopilotSettings = {
  id?: string | null;
  lastSyncDateTime?: string | null;
  lastManualSyncTriggerDateTime?: string | null;
  syncStatus?: string | null;
};

export async function fetchWindowsAutopilotSettings(): Promise<{
  settings: WindowsAutopilotSettings | null;
  error: string | null;
}> {
  return invoke("fetch_windows_autopilot_settings_cmd");
}

export async function syncWindowsAutopilotDevices(): Promise<{
  ok: boolean;
  error: string | null;
  status: number | null;
  settings: WindowsAutopilotSettings | null;
}> {
  return invoke("sync_windows_autopilot_devices_cmd");
}

export async function lintScript(
  language: "powershell" | "bash" | "shell",
  source: string,
): Promise<ScriptLintResult> {
  return invoke<ScriptLintResult>("lint_script_cmd", { language, source });
}

/** The tenant's verified domain names, sorted. */
export async function fetchVerifiedDomains(): Promise<InventoryResponse<string>> {
  return invoke("fetch_verified_domains_cmd");
}

/** `mailEnabledOnly`: mail-enabled groups with assigned membership, each with its `mail`. */
export async function searchDirectoryGroups(query: string, mailEnabledOnly = false): Promise<DirectoryGroupsResponse> {
  return invoke("search_directory_groups_cmd", { query, mailEnabledOnly });
}

/** Every group as raw Graph JSON (dynamic rules and processing state included). */
export async function exportDirectoryGroups(): Promise<Array<Record<string, unknown>>> {
  return invoke("export_directory_groups_cmd");
}

export async function createDirectoryGroup(
  input: CreateDirectoryGroupInput,
): Promise<CreateDirectoryGroupResponse> {
  return invoke("create_directory_group_cmd", { input });
}

export async function loadAssignmentWorkspace(
  kind: string,
  assignments: Record<string, unknown>[],
  objectOdataType?: string | null,
  forReplacement = false,
): Promise<AssignmentWorkspaceResponse> {
  return invoke("load_assignment_workspace_cmd", {
    kind,
    assignments,
    forReplacement,
    objectOdataType: objectOdataType ?? null,
  });
}

export async function assignObjectAssignments(input: {
  kind: string;
  id: string;
  drafts: AssignmentDraft[];
  objectOdataType?: string | null;
}): Promise<ActionResponse> {
  return invoke("assign_object_assignments_cmd", input);
}

export async function openPopoutWindow(kind: string, id: string, title?: string): Promise<void> {
  return invoke("open_popout_window", { kind, id, title: title ?? null });
}

export async function addSettingsToPolicy(
  policyId: string,
  settings: Record<string, unknown>[],
  removeDefinitionIds: string[] = [],
  groupRows: Array<{ definitionId: string; originalCount: number; sources: (number | null)[] }> = [],
): Promise<CreateCatalogPolicyResponse> {
  return invoke("add_settings_to_policy_cmd", { policyId, settings, removeDefinitionIds, groupRows });
}

export async function removeSettingsFromPolicy(
  policyId: string,
  definitionIds: string[],
): Promise<CreateCatalogPolicyResponse> {
  return invoke("remove_settings_from_policy_cmd", { policyId, definitionIds });
}

export async function signOut(): Promise<void> {
  return invoke("sign_out");
}

export async function openExternalUrl(url: string): Promise<void> {
  return invoke("open_external_url", { url });
}

export async function checkForUpdate(): Promise<UpdateCheck> {
  return invoke<UpdateCheck>("check_for_update");
}

export async function downloadUpdate(): Promise<UpdateCheck> {
  return invoke<UpdateCheck>("download_update");
}

export async function applyUpdateAndRelaunch(): Promise<void> {
  return invoke("apply_update_and_relaunch");
}

export function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

// Tenant chat (Claude via Anthropic or Amazon Bedrock, read-only tools). Keys stay in the OS keychain and never come back.
export type ChatMessage = { role: "user" | "assistant"; content: string | Array<Record<string, unknown>> };

export async function chatKeyStatus(source = selectedChatSource()): Promise<{ source: ChatSource | null; problem: string | null }> {
  return invoke("chat_key_status_cmd", { source });
}

/** "aws" takes a CLI profile name. "openai" applies only to policy explanations. */
export async function chatKeySet(key: string, source: SavedConnection, region?: string): Promise<void> {
  return invoke("chat_key_set_cmd", { key, provider: source === "key" ? "anthropic" : source, region: region ?? null });
}

export async function chatKeyClear(source: SavedConnection): Promise<void> {
  return invoke("chat_key_clear_cmd", { source });
}

export async function savedAiConnections(): Promise<SavedConnection[]> {
  return invoke("saved_ai_connections_cmd");
}

export type PolicyExplanation = { provider: string; text: string };

export async function explainPolicy(evidence: string): Promise<PolicyExplanation> {
  return invoke("explain_policy_cmd", {
    evidence,
    source: selectedChatSource(),
    anthropicModel: localStorage.getItem(chatModelKey("anthropic")),
    bedrockModel: localStorage.getItem(chatModelKey("bedrock")),
  });
}

export async function chatSend(messages: ChatMessage[], source: ChatSource, requestId: string): Promise<ChatMessage[]> {
  return invoke("chat_send_cmd", {
    messages, source, requestId,
    model: localStorage.getItem(chatModelKey(chatFamily(source))),
    effort: localStorage.getItem(EFFORT_KEY) || null,
  });
}
