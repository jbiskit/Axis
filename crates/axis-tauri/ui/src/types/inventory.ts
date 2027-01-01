export type InventoryList<T> = {
  roleCoverage?: { schedules: boolean; eligibility: boolean };
  items: T[];
  truncated: boolean;
  fetchedAt: string;
};

export type InventoryResponse<T> = {
  transient?: boolean;
  list: InventoryList<T>;
  error: string | null;
  mode: "live";
};

export type MobileAppSummary = {
  id: string;
  displayName: string;
  publisher?: string | null;
  displayVersion?: string | null;
  fileName?: string | null;
  publishingState?: string | null;
  isAssigned?: boolean | null;
  odataType?: string | null;
  packageIdentifier?: string | null;
  lastModifiedDateTime?: string | null;
  kind?: string | null;
  platform?: string | null;
  appKind?: string | null;
  appTypeLabel?: string | null;
};

export type ConfigurationPolicyTemplateSummary = {
  id: string;
  displayName: string;
  description?: string | null;
  platforms?: string | null;
  technologies?: string | null;
  templateFamily?: string | null;
  lifecycleState?: string | null;
  version?: number | null;
  baseId?: string | null;
};

export type CatalogPolicySummary = {
  id: string;
  name: string;
  description?: string | null;
  platforms?: string | null;
  technologies?: string | null;
  settingCount?: number | null;
  createdDateTime?: string | null;
  lastModifiedDateTime?: string | null;
  isAssigned?: boolean | null;
  templateFamily?: string | null;
  templateId?: string | null;
  templateDisplayName?: string | null;
  odataType?: string | null;
  /** Enrollment configs: Graph `priority` (lower applies first). */
  priority?: number | null;
};

export type TenantScriptSummary = {
  id: string;
  kind: string;
  displayName: string;
  description?: string | null;
  fileName?: string | null;
  runAsAccount?: string | null;
  publisher?: string | null;
  version?: string | null;
  isGlobalScript?: boolean | null;
  createdDateTime?: string | null;
  lastModifiedDateTime?: string | null;
  assignmentCount?: number | null;
};

export type RemediationRunManagedDevice = {
  id?: string | null;
  deviceName?: string | null;
  osVersion?: string | null;
  userId?: string | null;
  userPrincipalName?: string | null;
};

export type RemediationDeviceRunState = {
  id?: string | null;
  runState?: string | null;
  errorCode?: number | null;
  errorDescription?: string;
  resultMessage?: string;
  assignmentFilterIds?: string[];
  detectionState?: string | null;
  lastStateUpdateDateTime?: string | null;
  postRemediationDetectionScriptError?: string;
  postRemediationDetectionScriptOutput?: string;
  preRemediationDetectionScriptError?: string;
  preRemediationDetectionScriptOutput?: string;
  remediationScriptError?: string;
  remediationState?: string | null;
  managedDevice?: RemediationRunManagedDevice | null;
};

export type RemediationRunSummary = {
  noIssueDetectedDeviceCount?: number | null;
  issueDetectedDeviceCount?: number | null;
  detectionScriptErrorDeviceCount?: number | null;
  detectionScriptPendingDeviceCount?: number | null;
  issueRemediatedDeviceCount?: number | null;
  remediationScriptErrorDeviceCount?: number | null;
  unknownDeviceCount?: number | null;
  lastScriptRunDateTime?: string | null;
};

export type ScriptUserRunState = {
  id?: string | null;
  userPrincipalName?: string | null;
  successDeviceCount?: number | null;
  errorDeviceCount?: number | null;
  pendingDeviceCount?: number | null;
};

export type RemediationDeviceStatusReport = {
  scriptId: string;
  kind?: string;
  family?: string;
  states: RemediationDeviceRunState[];
  userStates?: ScriptUserRunState[];
  truncated: boolean;
  usersTruncated?: boolean;
  fetchedAt: string;
  summary?: RemediationRunSummary | null;
};

export type AutopilotDevice = {
  id: string;
  serialNumber?: string | null;
  groupTag?: string | null;
  manufacturer?: string | null;
  model?: string | null;
  enrollmentState?: string | null;
  lastContactedDateTime?: string | null;
  userPrincipalName?: string | null;
  displayName?: string | null;
  azureActiveDirectoryDeviceId?: string | null;
  managedDeviceId?: string | null;
  deploymentProfileAssignmentStatus?: string | null;
};

export type AutopilotProfile = {
  id: string;
  displayName: string;
  description?: string | null;
  createdDateTime?: string | null;
  lastModifiedDateTime?: string | null;
  deviceJoinType?: string | null;
  odataType?: string | null;
  deviceNameTemplate?: string | null;
};

export type AppProtectionPolicy = {
  id: string;
  displayName: string;
  description?: string | null;
  odataType?: string | null;
  lastModifiedDateTime?: string | null;
};

export type PolicySetSummary = {
  id: string;
  displayName: string;
  description?: string | null;
  status?: string | null;
  errorCode?: string | null;
  createdDateTime?: string | null;
  lastModifiedDateTime?: string | null;
};

export type WindowsUpdatePolicy = {
  id: string;
  family: string;
  name: string;
  description?: string | null;
  createdDateTime?: string | null;
  lastModifiedDateTime?: string | null;
  odataType?: string | null;
  /** Pause and uninstall state; rings only. */
  ringState?: RingUpdateState;
};

export type RingChannelState = {
  paused: boolean;
  pauseExpiry?: string | null;
  rollingBack: boolean;
};

export type RingUpdateState = { quality: RingChannelState; feature: RingChannelState };

export type ManagedDeviceHardwareDetails = {
  managedDeviceName?: string | null;
  azureAdRegistered?: boolean | null;
  serialNumber?: string | null;
  enrollmentProfileName?: string | null;
  userDisplayName?: string | null;
  operatingSystemLanguage?: string | null;
  operatingSystemEdition?: string | null;
  skuFamily?: string | null;
  skuNumber?: number | null;
  subscriberCarrier?: string | null;
  cellularTechnology?: string | null;
  wifiMacAddress?: string | null;
  ethernetMacAddress?: string | null;
  iccid?: string | null;
  ipAddressV4?: string | null;
  subnetAddress?: string | null;
  wiredIpv4Addresses?: string[];
  totalStorageSpaceInBytes?: number | null;
  freeStorageSpaceInBytes?: number | null;
  physicalMemoryInBytes?: number | null;
  imei?: string | null;
  meid?: string | null;
  processorArchitecture?: string | null;
  tpmSpecificationVersion?: string | null;
  tpmManufacturer?: string | null;
  tpmVersion?: string | null;
  systemManagementBiosVersion?: string | null;
  activationLockBypassCode?: string | null;
  easActivated?: boolean | null;
  easDeviceId?: string | null;
  easActivationDateTime?: string | null;
  isSupervised?: boolean | null;
  managedDeviceOwnerType?: string | null;
  subscriptionState?: string | null;
};

export type PolicySettingSource = {
  id: string;
  displayName: string;
  sourceType?: string | null;
  state?: string | null;
  configuredValue?: string | null;
  rawConfiguredValue?: string | null;
};

export type PolicySettingIssue = {
  settingName: string;
  itemId?: string | null;
  setting?: string | null;
  settingInstanceId?: string | null;
  state: string;
  currentValue?: string | null;
  errorDescription?: string | null;
  sources: PolicySettingSource[];
  policyDisplayName: string;
  policyId: string;
};

export type DevicePolicyState = {
  id: string;
  displayName: string;
  state: string;
  source: string;
  platformType?: string | null;
  assigned?: boolean;
  issues?: PolicySettingIssue[];
  reportUserId?: string | null;
};

export type PolicyConflictSummary = {
  id: string;
  contributingSettings: string[];
  conflictingPolicies: Array<{
    id: string;
    displayName: string;
    sourceType?: string | null;
  }>;
  deviceCheckinsImpacted?: number | null;
  relevantToDevice: boolean;
};

export type PolicyDiagnostics = {
  rawConfigurationStateCount: number;
  rawConfigurationPolicyStateCount: number;
  rawComplianceStateCount: number;
  rawStates: Array<{
    displayName: string;
    state: string;
    source: string;
    settingIssueCount: number;
  }>;
  conflictSummaryCount: number;
  notes: string[];
};

export type DetectedApp = {
  id: string;
  displayName: string;
  version?: string | null;
  publisher?: string | null;
};

export type ManagedApp = {
  applicationId: string;
  displayName: string;
  displayVersion?: string | null;
  installState?: string | null;
  mobileAppIntent?: string | null;
};

export type DirectoryGroupMembership = {
  id: string;
  displayName: string;
  groupTypes: string[];
  securityEnabled?: boolean | null;
  mailEnabled?: boolean | null;
  membershipKind: "device" | "user" | string;
};

export type ManagedDeviceDetail = {
  id: string;
  deviceName: string;
  userPrincipalName?: string | null;
  operatingSystem?: string | null;
  osVersion?: string | null;
  complianceState?: string | null;
  lastSyncDateTime?: string | null;
  managementAgent?: string | null;
  model?: string | null;
  manufacturer?: string | null;
  isEncrypted?: boolean | null;
  azureADDeviceId?: string | null;
  managedDeviceOwnerType?: string | null;
  enrolledDateTime?: string | null;
  emailAddress?: string | null;
  jailBroken?: string | null;
  userId?: string | null;
  hardware: ManagedDeviceHardwareDetails;
  configurationStates: DevicePolicyState[];
  compliancePolicyStates: DevicePolicyState[];
  policyConflicts: PolicyConflictSummary[];
  policyDiagnostics: PolicyDiagnostics;
  detectedApps: DetectedApp[];
  managedApps: ManagedApp[];
  deviceGroups: DirectoryGroupMembership[];
  userGroups: DirectoryGroupMembership[];
  enrichmentWarnings: string[];
};

export type DeviceDetailResponse = {
  device: ManagedDeviceDetail | null;
  error: string | null;
  mode: "live";
};

export type ActionResponse = {
  ok: boolean;
  error: string | null;
};

export type AssignmentTargetKind = "allUsers" | "allDevices" | "group" | "exclusionGroup";
export type AssignmentFilterMode = "include" | "exclude";
export type AssignmentIntent = "available" | "required" | "uninstall";
export type GroupMembershipKind = "assigned" | "dynamicUser" | "dynamicDevice" | "dynamic";
export type CreateGroupMembership = "assigned" | "dynamicUser" | "dynamicDevice";

export type DirectoryGroup = {
  id: string;
  canAddDevices?: boolean;
  displayName: string;
  membership: GroupMembershipKind;
  membershipRule?: string | null;
  mail?: string | null;
};

export type AssignmentFilter = {
  id: string;
  displayName: string;
  platform?: string | null;
  assignmentFilterManagementType?: string | null;
  rule?: string | null;
};

export type RemediationScheduleKind = "hourly" | "daily" | "runOnce";

export type RemediationScheduleDraft = {
  kind: RemediationScheduleKind;
  interval: number;
  time?: string | null;
  useUtc?: boolean | null;
  date?: string | null;
};

export type AppAssignmentSettings = {
  "@odata.type"?: string;
  notifications?: string;
  notificationType?: string;
  installTimeSettings?: {
    useLocalTime?: boolean;
    startDateTime?: string | null;
    deadlineDateTime?: string | null;
  } | null;
  restartSettings?: {
    gracePeriodInMinutes: number;
    countdownDisplayBeforeRestartInMinutes: number;
    restartNotificationSnoozeDurationInMinutes?: number | null;
  } | null;
};

export type AssignmentDraft = {
  targetKind: AssignmentTargetKind;
  groupId?: string | null;
  groupName?: string | null;
  groupMembership?: GroupMembershipKind | null;
  filterId?: string | null;
  filterName?: string | null;
  filterMode?: AssignmentFilterMode | null;
  intent?: AssignmentIntent | null;
  appSettings?: AppAssignmentSettings;
  runRemediationScript?: boolean | null;
  runSchedule?: RemediationScheduleDraft | null;
};

export type AssignmentCapabilities = {
  writable: boolean;
  supportsIntent: boolean;
  supportsFilters: boolean;
  supportsSchedule: boolean;
  /** When false, All devices is not offered (enrollment restrictions are user-scoped). */
  supportsAllDevices?: boolean;
  /** When false, All users is not offered (device limit restrictions are group-only). */
  supportsAllUsers?: boolean;
};

export type DirectoryGroupsResponse = {
  groups: DirectoryGroup[];
  error: string | null;
};

export type CreateDirectoryGroupInput = {
  displayName: string;
  description?: string | null;
  membership: CreateGroupMembership;
  membershipRule?: string | null;
  /** "On" (default) or "Paused"; dynamic groups only. */
  membershipRuleProcessingState?: "On" | "Paused" | null;
};

export type CreateDirectoryGroupResponse = {
  group: DirectoryGroup | null;
  error: string | null;
};

export type AssignmentFiltersResponse = {
  filters: AssignmentFilter[];
  error: string | null;
};

export type AssignmentWorkspaceResponse = {
  drafts: AssignmentDraft[];
  filters: AssignmentFilter[];
  capabilities: AssignmentCapabilities;
  filtersError: string | null;
  error: string | null;
};

export type PolicyIssuesResponse = {
  issues: PolicySettingIssue[];
  error: string | null;
};

export type SettingConflictDetail = {
  id: string;
  displayName: string;
  sourceType?: string | null;
  state: string;
  errorCode?: number | null;
  configuredValue?: string | null;
  rawConfiguredValue?: string | null;
};

export type SettingConflictDetailsResponse = {
  details: SettingConflictDetail[];
  error: string | null;
};

export type LapsCredential = {
  accountName: string;
  accountSid?: string | null;
  backupDateTime?: string | null;
  password?: string | null;
};

export type LapsCredentialInfo = {
  id: string;
  deviceName?: string | null;
  lastBackupDateTime?: string | null;
  refreshDateTime?: string | null;
  credentials: LapsCredential[];
};

export type BitLockerRecoveryKeySummary = {
  id: string;
  createdDateTime?: string | null;
  deviceId?: string | null;
  volumeType?: string | null;
  key?: string | null;
};

export type LapsResponse = {
  laps: LapsCredentialInfo | null;
  error: string | null;
};

export type BitLockerKeysResponse = {
  keys: BitLockerRecoveryKeySummary[];
  error: string | null;
};

export type BitLockerKeyResponse = {
  key: BitLockerRecoveryKeySummary | null;
  error: string | null;
};

export type CapabilityStatus = {
  available: boolean;
  reason: string;
};

export type E8BaselineSource = {
  id: string;
  name: string;
  kind?: "github" | "local" | string;
  owner: string;
  repo: string;
  gitRef: string;
  path: string;
  localPath?: string;
  repositoryUrl: string;
  directoryUrl: string;
  apiUrl: string;
  hasToken?: boolean;
};

export type E8BaselineReference = {
  id: string;
  name: string;
  version: string | null;
  lastModifiedDateTime: string | null;
  repositoryLastModifiedDateTime: string | null;
  policyExportedDateTime: string | null;
  source: string;
  sourceUrl: string;
  downloadUrl: string;
  /** Catalog policies vs other pack objects. */
  artifactKind?: string;
};

/** Kit pack root (`axis-pack.json`) or a flat pack folder of policy exports. */
export type TemplateStoreKind = "axisTemplated" | "flatJson";

export type BaselineReferenceSourceInput = {
  id?: string;
  name?: string;
  /** `github` (default) or `local`. Transport, not a baseline type. */
  kind?: "github" | "local";
  /** Absolute folder on this machine when `kind` is `local`. */
  localPath?: string;
  /** GitHub repo URL, `owner/repo`, or a `/tree/ref/path` link. */
  url?: string;
  owner: string;
  repo: string;
  gitRef: string;
  path: string;
  /**
   * How to read a policy pack.
   * `axisTemplated` uses an empty path and `axis-pack.json`. `flatJson` scans `path` (or the local folder).
   */
  storeKind?: TemplateStoreKind;
  /** When true, Axis sends the stored PAT with GitHub requests. */
  private?: boolean;
  /** GitHub PAT for this private repo. Stored locally on this machine only. Prefer a fine-grained token limited to the repository. */
  token?: string;
};

export type BaselineReferenceSourceLoad = {
  source: E8BaselineSource;
  references: E8BaselineReference[];
  warnings: string[];
  error: string | null;
};

export type BaselineReferenceSourcesResponse = {
  sources: BaselineReferenceSourceLoad[];
};

export type BaselineExportResponse = {
  document: Record<string, unknown> | unknown[] | null;
  error: string | null;
};

export type PackArtifactTextResponse = {
  text: string | null;
  error: string | null;
};

export type PackImportResult = {
  id: string;
  kind: string;
  displayName: string;
};

export type PackImportResponse = {
  result: PackImportResult | null;
  error: string | null;
  mode: string;
};

export type PackExportProgress = {
  phase: string;
  current: number;
  total: number;
  message: string;
};

export type EnvironmentReportSelection = {
  summary: boolean;
  devices: boolean;
  groups: boolean;
  policies: boolean;
  updates: boolean;
  apps: boolean;
  enrollment: boolean;
  scripts: boolean;
  crossPlatform: boolean;
  windows: boolean;
  macos: boolean;
  ios: boolean;
  android: boolean;
  /** Entra chapter: Conditional Access policies and named locations. */
  entra: boolean;
  /** Purview chapter: sensitivity and retention labels. */
  purview: boolean;
  /** Entra user coverage per policy and tenant-wide gaps. Expands every referenced group and role, so it is slow in large tenants. */
  entraCoverage: boolean;
  /** `null`/`undefined` = all policies; array = only those IDs (empty = none). */
  policyIds?: string[] | null;
  /** `null`/`undefined` = all apps; array = only those IDs (empty = none). */
  appIds?: string[] | null;
  /** `null`/`undefined` = all scripts; array = only those IDs (empty = none). */
  scriptIds?: string[] | null;
  /** `null`/`undefined` = all enrollment objects; array = only those IDs (empty = none). */
  enrollmentIds?: string[] | null;
};

export type EnvironmentReport = {
  html: string;
  markdown: string;
  organizationName?: string | null;
  suggestedName: string;
  suggestedMarkdownName: string;
  objectCount: number;
  generatedAt: string;
  warnings: string[];
};

export type PackExportResult = {
  root: string;
  filesWritten: number;
  includeCount: number;
  catalogCount: number;
  skipped: string[];
  warnings: string[];
  baselinePath: string;
  catalogBaselinePath: string;
  platforms: string[];
};

export type PackExportObject = {
  kind: string;
  id: string;
  title?: string | null;
};

export type SelectedExportResult = {
  path: string;
  filesWritten: number;
  warnings: string[];
};

export type AppliedPolicySettings = {
  policyId: string;
  name?: string | null;
  settings: Record<string, unknown>[];
  error?: string | null;
  skipped: boolean;
};

export type AppliedPolicySettingsLoad = {
  policies: AppliedPolicySettings[];
  loaded: number;
  skipped: number;
  failed: number;
};

export type AppliedPolicySettingsResponse = {
  load: AppliedPolicySettingsLoad | null;
  error: string | null;
  mode: "live";
};

export type SettingsCatalogPlatform = "windows" | "macos";

export type CatalogDependentRef = {
  settingDefinitionId: string;
  required: boolean;
};

export type CatalogSettingOption = {
  itemId: string;
  displayName: string;
  description?: string | null;
  isDefault?: boolean | null;
  /** Short Graph type of this option's `optionValue` (e.g. `IntegerSettingValue`). */
  valueType?: string | null;
  dependedOnBy: CatalogDependentRef[];
};

export type CatalogSettingSummary = {
  id: string;
  displayName: string;
  description?: string | null;
  helpText?: string | null;
  categoryId?: string | null;
  keywords: string[];
  platform?: string | null;
  technologies?: string | null;
  kind: string;
  visibility?: string | null;
  rootDefinitionId?: string | null;
  isRoot: boolean;
};

export type CatalogSettingDetail = CatalogSettingSummary & {
  options: CatalogSettingOption[];
  defaultOptionId?: string | null;
  valueType?: string | null;
  /** Graph `valueDefinition.format` (xml, json, url, …). */
  stringFormat?: string | null;
  defaultString?: string | null;
  minValue?: number | null;
  maxValue?: number | null;
  maximumLength?: number | null;
  minimumLength?: number | null;
  minimumCount?: number | null;
  maximumCount?: number | null;
  "@odata.type"?: string;
  raw: Record<string, unknown>;
};

export type CatalogCategory = {
  id: string;
  displayName: string;
  description?: string | null;
  childCategoryIds: string[];
  parentCategoryId?: string | null;
  rootCategoryId?: string | null;
  platforms?: string | null;
  technologies?: string | null;
  settingUsage?: string | null;
};

export type CategorySettingsLoad = {
  categoryId: string;
  roots: CatalogSettingDetail[];
  byId: Record<string, CatalogSettingDetail>;
  settingCount: number;
};

export type CatalogSearchResult = {
  settings: CatalogSettingSummary[];
  mode: string;
};

export type PickedJsonFile = {
  path: string;
  fileName: string;
  document: Record<string, unknown> | unknown[] | null;
  error: string | null;
};

export type PickedTextFile = {
  path: string;
  fileName: string;
  text: string | null;
  error: string | null;
};

export type CreatedCatalogPolicy = {
  id: string;
  name: string;
};

export type CreateCatalogPolicyResponse = {
  policy: CreatedCatalogPolicy | null;
  error: string | null;
  mode: "live";
};

export type CatalogCategoriesResponse = {
  categories: CatalogCategory[];
  error: string | null;
  mode: string;
};

export type CategorySettingsResponse = {
  load: CategorySettingsLoad | null;
  error: string | null;
  mode: string;
};

export type CatalogSearchResponse = {
  result: CatalogSearchResult;
  error: string | null;
  mode: string;
};

export type CatalogIndexStatus = "idle" | "loading" | "ready" | "error";

export type CatalogIndexState = {
  status: CatalogIndexStatus;
  platform: string;
  loaded: number;
  scanned: number;
  pages: number;
  complete: boolean;
  fromCache: boolean;
  cachedAt: number | null;
  expiresAt: number | null;
  error: string | null;
  startedAt: number | null;
  finishedAt: number | null;
  areaCount: number;
  cachePath: string | null;
};

export type CreateCompliancePolicyInput = {
  platform: string;
  displayName: string;
  description?: string | null;
  gracePeriodHours?: number | null;
  settings?: Record<string, boolean>;
};

export type CreateCompliancePolicyResponse = {
  policy: CatalogPolicySummary | null;
  error: string | null;
};

export type CreateEnrollmentPlatformRestrictionInput = {
  displayName: string;
  description?: string | null;
  platformType: string;
  priority?: number | null;
  roleScopeTagIds?: string[] | null;
  platformRestriction: {
    platformBlocked?: boolean | null;
    personalDeviceEnrollmentBlocked?: boolean | null;
    osMinimumVersion?: string | null;
    osMaximumVersion?: string | null;
    blockedManufacturers?: string[] | null;
    blockedSkus?: string[] | null;
  };
};

export type CreateEnrollmentPlatformRestrictionResponse = {
  policy: CatalogPolicySummary | null;
  error: string | null;
};

export type CreateEnrollmentLimitInput = {
  displayName: string;
  description?: string | null;
  limit: number;
  priority?: number | null;
  roleScopeTagIds?: string[] | null;
};

export type CreateEnrollmentLimitResponse = {
  policy: CatalogPolicySummary | null;
  error: string | null;
};

export type CompliancePropertyDoc = {
  name: string;
  label?: string | null;
  typeName: string;
  description: string;
  options?: Array<{ value: string; label: string }>;
};

export type CompliancePropertyDocsResponse = {
  properties: CompliancePropertyDoc[];
  error: string | null;
};

export type ComplianceDeviceStatusOverview = {
  pendingCount?: number | null;
  notApplicableCount?: number | null;
  successCount?: number | null;
  errorCount?: number | null;
  failedCount?: number | null;
  conflictCount?: number | null;
  inGracePeriodCount?: number | null;
  unknownDeviceCount?: number | null;
  lastUpdateDateTime?: string | null;
};

export type ComplianceDeviceStatus = {
  id?: string | null;
  deviceId?: string | null;
  deviceDisplayName?: string | null;
  deviceModel?: string | null;
  userName?: string | null;
  userPrincipalName?: string | null;
  status?: string | null;
  lastReportedDateTime?: string | null;
  complianceGracePeriodExpirationDateTime?: string | null;
};

export type ComplianceUserStatus = {
  id?: string | null;
  userDisplayName?: string | null;
  userPrincipalName?: string | null;
  devicesCount?: number | null;
  status?: string | null;
  lastReportedDateTime?: string | null;
};

export type ComplianceSettingStatusSummary = {
  settingName?: string | null;
  settingId?: string | null;
  platformType?: string | null;
  numberOfCompliantDevices?: number | null;
  numberOfNonCompliantDevices?: number | null;
  numberOfUnknownDevices?: number | null;
  numberOfNotApplicableDevices?: number | null;
  numberOfErrorDevices?: number | null;
  numberOfConflictDevices?: number | null;
  numberOfOtherDevices?: number | null;
};

export type ComplianceSettingsReportState = {
  status: string;
  lastRefreshDateTime?: string | null;
  expirationDateTime?: string | null;
};

export type CompliancePolicyStatusReport = {
  policyId: string;
  devices: ComplianceDeviceStatus[];
  deviceError?: string;
  users?: ComplianceUserStatus[];
  userError?: string;
  settings?: ComplianceSettingStatusSummary[];
  settingsError?: string;
  fetchedAt: string;
  overview?: ComplianceDeviceStatusOverview | null;
  settingsReport?: ComplianceSettingsReportState | null;
};

export type CompliancePolicyStatusResponse = {
  report: CompliancePolicyStatusReport | null;
  error: string | null;
};

export type CreateTenantScriptInput = {
  kind: string;
  displayName: string;
  description?: string | null;
  publisher?: string | null;
  runAsAccount?: string | null;
  fileName?: string | null;
  scriptText?: string | null;
  detectionScriptText?: string | null;
  remediationScriptText?: string | null;
  runAs32Bit?: boolean | null;
  enforceSignatureCheck?: boolean | null;
};

export type UpdateScriptContentInput = {
  kind: string;
  id: string;
  displayName?: string | null;
  description?: string | null;
  publisher?: string | null;
  runAsAccount?: string | null;
  runAs32Bit?: boolean | null;
  enforceSignatureCheck?: boolean | null;
  scriptText?: string | null;
  detectionScriptText?: string | null;
  remediationScriptText?: string | null;
};

export type ScriptDiagnostic = {
  message: string;
  startLine: number;
  startColumn: number;
  endLine: number;
  endColumn: number;
  severity: string;
};

export type ScriptLintResult = {
  diagnostics: ScriptDiagnostic[];
  engine: string;
  engineError?: string | null;
};

export type CreateTenantScriptResponse = {
  script: TenantScriptSummary | null;
  error: string | null;
};

export type DuplicateGraphObjectResponse = {
  object: DuplicatedObject | null;
  error: string | null;
};

export type DuplicatedObject = {
  id: string;
  kind: string;
  title: string;
};

export type UpdatedObjectMetadata = {
  id: string;
  kind: string;
  title: string;
  description?: string | null;
};

export type UpdateObjectMetadataResponse = {
  object: UpdatedObjectMetadata | null;
  error: string | null;
};

export type GraphObjectDetail = {
  id: string;
  kind: string;
  title: string;
  object: Record<string, unknown>;
  assignments: Record<string, unknown>[];
  settings?: Record<string, unknown>[] | null;
  scriptText?: string | null;
  detectionScriptText?: string | null;
  remediationScriptText?: string | null;
  extras?: Record<string, unknown> | null;
  warnings: string[];
};

export type GraphObjectDetailResponse = {
  detail: GraphObjectDetail | null;
  error: string | null;
  mode: "live";
};

export type NavIconId =
  | "overview"
  | "devices"
  | "enrollment"
  | "settings"
  | "baselines"
  | "templates"
  | "apps"
  | "apps-setup"
  | "policies"
  | "settings-catalog"
  | "endpoint-security"
  | "windows-update"
  | "reports";

export type NavItem = {
  href: string;
  label: string;
  icon?: NavIconId;
  children?: NavItem[];
  status?: "ready" | "planned";
  section?: string;
  /** Platform this entry only exists on (e.g. "Windows"); shown as a tag beside the label. */
  tag?: string;
};
