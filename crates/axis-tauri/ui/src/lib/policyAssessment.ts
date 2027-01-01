import type { GraphObjectDetail } from "../types/inventory";
import { formatAdmxDefinitionValues, formatCatalogSettingRows, looksLikeAdmxDefinitionValues, looksLikeSettingsCatalogRows } from "./catalogSettingDisplay";
import { asRecord } from "./baselines/settingLeaves";

const policies = new Set([
  "configurationPolicy", "compliancePolicy", "groupPolicyConfiguration", "deviceConfiguration",
  "endpointSecurityPolicy", "enrollmentConfiguration", "autopilotProfile", "appProtection", "appConfig", "policySet",
  "conditionalAccessPolicy", "authMethodConfig", "authStrength", "pimRoleSetting",
  "purview:dlp", "purview:labelPolicy", "purview:insiderRisk", "retentionLabel",
  "mdo:antiPhish", "mdo:antiSpam", "mdo:outboundSpam", "mdo:antiMalware", "mdo:safeLinks",
  "mdo:safeAttachments", "mdo:presetPolicies", "mdo:quarantine",
]);

export function canAssessPolicy(kind: string) {
  return policies.has(kind) || kind.startsWith("windowsUpdate:");
}

// Pass names from Graph definitions and typed choices to the same formatter as the inspector.
// Strip arbitrary configured text before formatting, including strings on nested settings.
function catalogEvidence(value: unknown, choice = false): unknown {
  if (Array.isArray(value)) return value.map(item => catalogEvidence(item, choice));
  const record = asRecord(value);
  if (!record) {
    if (typeof value === "number" || typeof value === "boolean") return value;
    return choice && typeof value === "string" && /^[a-z0-9_.-]{1,300}$/i.test(value) ? value : "[value omitted]";
  }
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(record)) {
    if (key === "@odata.type" || key === "settingDefinitionId") {
      out[key] = item;
    } else if (key === "children" || /Setting(Collection)?Value$/.test(key) || key === "value") {
      out[key] = catalogEvidence(item, key.startsWith("choice") || (key === "value" && choice));
    }
  }
  return out;
}

const privateField = /secret|credential|privatekey|token|script|content|certificate|thumbprint|url|address|domain|displayname|description|createdby|modifiedby|^(id|name|password|pin|key|value|identity|userPrincipalName)$|ids?$/i;
const enumField = /^(platforms?|technologies|state|mode|operator|builtInControls|clientAppTypes|signInRiskLevels|userRiskLevels|servicePrincipalRiskLevels|includePlatforms|excludePlatforms|deviceTypes|authenticationFlows|targetType|deliveryOptimizationMode|qualityUpdatesDeferralPeriodInDays|featureUpdateVersion|.*(Action|Behavior|Mode|RequiredType|Enforcement|Sensitivity|ProtectionLevel))$/i;
const countField = /^(include|exclude)(users|groups|roles|applications|locations|serviceprincipals)$/i;

// Only project structured flags, limits, selected enums and anonymous targeting counts.
// Never include the raw object, custom descriptions, warning text, IDs or assignment names.
export function policyAssessment(detail: GraphObjectDetail): string {
  const facts: string[] = [];
  let chars = 0;
  let truncated = false;
  const add = (name: string, value: unknown) => {
    const fact = name + " = " + String(value);
    // Custom definitions and option labels can themselves contain tenant identifiers.
    if (/[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}|\S+@\S+|\bsk-[\w-]{12,}/i.test(fact)) return;
    if (fact.length > 600 || chars + fact.length > 12000 || facts.length >= 120) { truncated = true; return; }
    facts.push(fact);
    chars += fact.length;
  };
  function fields(object: Record<string, unknown>, prefix = "", depth = 0) {
    if (depth > 5) { truncated = true; return; }
    for (const [key, value] of Object.entries(object)) {
      const path = prefix + key;
      if (key === "@odata.type" && typeof value === "string" && /^#microsoft\.graph\.[\w.]+$/i.test(value)) {
        add(path, value);
        continue;
      }
      if (value == null || !/^[a-z][a-z0-9_]{0,90}$/i.test(key) || privateField.test(key)) continue;
      if (typeof value === "boolean" || typeof value === "number") add(path, value);
      else if (Array.isArray(value) && countField.test(key)) {
        const broad = value.filter(item => ["All", "None", "GuestsOrExternalUsers", "Office365", "AllTrusted"].includes(item));
        add(path, [broad.join(", "), value.length > broad.length ? (value.length - broad.length) + " specific targets" : ""].filter(Boolean).join(" · ") || "empty");
      } else if (enumField.test(key) && (typeof value === "string" || Array.isArray(value))) {
        const values = Array.isArray(value) ? value : [value];
        if (values.length && values.every(v => typeof v === "string" && /^[\w, -]{1,70}$/.test(v))) add(path, values.join(", "));
      } else if (/^(conditions|users|applications|locations|platforms|devices|grantControls|sessionControls|signInFrequency|persistentBrowser|cloudAppSecurity|authenticationStrength|deviceFilter|scheduledActionsForRule|scheduledActionConfigurations|rules|settings|configuration)$/i.test(key)) {
        for (const child of Array.isArray(value) ? value : [value]) {
          const record = asRecord(child);
          if (record) fields(record, path + ".", depth + 1);
        }
      }
    }
  }
  const targets = new Map<string, number>();
  for (const row of detail.assignments) {
    const target = asRecord(row.target);
    const type = String(target?.["@odata.type"] ?? "").split(".").pop() ?? "";
    const group = ["allDevicesAssignmentTarget", "allLicensedUsersAssignmentTarget", "groupAssignmentTarget", "exclusionGroupAssignmentTarget"].includes(type) ? type : "other target";
    const filter = target?.deviceAndAppManagementAssignmentFilterType;
    const label = group + (filter === "include" || filter === "exclude" ? " · " + filter + " filter" : "");
    targets.set(label, (targets.get(label) ?? 0) + 1);
  }
  fields(detail.object);
  const settings = detail.settings ?? [];
  if (looksLikeSettingsCatalogRows(settings)) {
    const rows = settings.map(row => ({
      settingDefinitions: row.settingDefinitions,
      settingInstance: catalogEvidence(row.settingInstance ?? row),
    }));
    for (const item of formatCatalogSettingRows(rows)) add(item.displayName, item.valueSummary);
  } else if (looksLikeAdmxDefinitionValues(settings)) {
    for (const item of formatAdmxDefinitionValues(settings.map(row => ({ definition: row.definition, enabled: row.enabled })))) {
      add(item.displayName, item.valueSummary);
    }
  } else {
    for (const row of settings) fields(row, "setting.");
  }
  if (detail.kind === "policySet" && Array.isArray(detail.extras?.items)) add("Members", detail.extras.items.length);
  return JSON.stringify({
    policyKind: detail.kind,
    assignmentTargets: Object.fromEntries(targets),
    assignmentRowsLoaded: detail.assignments.length,
    settingsRowsLoaded: settings.length,
    readWarnings: detail.warnings.length,
    truncated,
    facts,
  });
}
