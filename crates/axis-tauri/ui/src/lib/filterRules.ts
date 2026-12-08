/**
 * Assignment filter rule syntax: `(device.prop -op value) and (…)`.
 * Properties, operators and values from Learn "Filter device and app properties".
 */

const DA = "android";
const AE = "androidForWork";
const AOSP = "androidAOSP";
const IOS = "iOS";
const MAC = "macOS";
const WIN = "windows10AndLater";
const ALL_DEVICES = [DA, AE, AOSP, IOS, MAC, WIN];
const ALL_APPS = ["androidMobileApplicationManagement", "iOSMobileApplicationManagement", "windowsMobileApplicationManagement"];

/** Learn's operator names. */
export const FILTER_OPERATORS: Record<string, string> = {
  eq: "Equals",
  ne: "Not equals",
  startsWith: "Starts with",
  contains: "Contains",
  notContains: "Not contains",
  in: "In",
  notIn: "Not in",
  gt: "Greater than",
  ge: "Greater than or equals",
  lt: "Less than",
  le: "Less than or equals",
};

const STRING_OPS = ["eq", "ne", "in", "notIn", "startsWith", "contains", "notContains"];
const ENUM_OPS = ["eq", "ne", "in", "notIn"];
const VERSION_OPS = ["eq", "ne", "gt", "ge", "lt", "le"];
export const LIST_OPS = new Set(["in", "notIn"]);

export type FilterProperty = {
  entity: "device" | "app";
  key: string;
  label: string;
  operators: string[];
  /** Allowed values per Graph platform; `*` applies to all. */
  values?: Record<string, string[]>;
  version?: boolean;
  deprecated?: boolean;
  platforms: string[];
};

const ANDROID_DEVICE_TYPES = [
  "Corporate-owned dedicated devices with Entra ID Shared mode",
  "Corporate-owned dedicated devices without Entra ID Shared mode",
  "Corporate-owned with work profile",
  "Corporate-owned fully managed",
  "Personally-owned work profile",
  "AOSP user-associated devices",
  "AOSP userless devices",
];

const WINDOWS_SKUS = [
  "BusinessN", "CloudEdition", "CloudEditionN", "Core", "CoreCountrySpecific", "CoreN", "CoreSingleLanguage",
  "Education", "EducationN", "Enterprise", "EnterpriseEval", "EnterpriseG", "EnterpriseGN", "EnterpriseN",
  "EnterpriseNEval", "EnterpriseS", "EnterpriseSEval", "EnterpriseSN", "Holographic", "IoTUAP",
  "IoTUAPCommercial", "IoTEnterprise", "PPIPro", "Professional", "ProfessionalEducation", "ProfessionalEducationN",
  "ProfessionalWorkstation", "ProfessionalN", "ProfessionalSingleLanguage", "ServerDatacenter", "ServerDatacenterEval",
  "ServerRdsh", "ServerStandard", "ServerStandardEval", "ServerTurbine",
];

export const FILTER_PROPERTIES: FilterProperty[] = [
  { entity: "device", key: "deviceName", label: "Device Name", operators: STRING_OPS, platforms: ALL_DEVICES },
  { entity: "device", key: "manufacturer", label: "Manufacturer", operators: STRING_OPS, platforms: ALL_DEVICES },
  { entity: "device", key: "model", label: "Model", operators: STRING_OPS, platforms: ALL_DEVICES },
  { entity: "device", key: "deviceCategory", label: "Device Category", operators: STRING_OPS, platforms: ALL_DEVICES },
  { entity: "device", key: "operatingSystemVersion", label: "Operating System Version", operators: VERSION_OPS, version: true, platforms: ALL_DEVICES },
  { entity: "device", key: "osVersion", label: "OS Version", operators: STRING_OPS, deprecated: true, platforms: ALL_DEVICES },
  { entity: "device", key: "deviceOwnership", label: "Ownership", operators: ["eq", "ne"], values: { "*": ["Personal", "Corporate"] }, platforms: ALL_DEVICES },
  { entity: "device", key: "enrollmentProfileName", label: "Enrollment profile name", operators: STRING_OPS, platforms: [AE, AOSP, IOS, WIN] },
  { entity: "device", key: "isRooted", label: "Rooted or jailbroken", operators: ["eq", "ne"], values: { "*": ["True", "False"] }, platforms: [DA, AE, AOSP, IOS] },
  { entity: "device", key: "deviceManagementType", label: "Device Management Type", operators: ["eq", "ne"], values: { "*": ANDROID_DEVICE_TYPES }, platforms: [AE, AOSP] },
  {
    entity: "device",
    key: "cpuArchitecture",
    label: "CPU Architecture",
    operators: ENUM_OPS,
    values: { [WIN]: ["amd64", "x86", "arm64", "unknown"], [MAC]: ["x64", "arm64", "unknown"] },
    platforms: [MAC, WIN],
  },
  { entity: "device", key: "deviceTrustType", label: "Microsoft Entra join type", operators: ENUM_OPS, values: { "*": ["Azure AD joined", "Azure AD registered", "Hybrid Azure AD joined"] }, platforms: [WIN] },
  { entity: "device", key: "operatingSystemSKU", label: "Operating System SKU", operators: STRING_OPS, values: { "*": WINDOWS_SKUS }, platforms: [WIN] },
  { entity: "app", key: "appVersion", label: "App Version", operators: STRING_OPS, platforms: ALL_APPS },
  { entity: "app", key: "deviceManufacturer", label: "Manufacturer", operators: STRING_OPS, platforms: ALL_APPS },
  { entity: "app", key: "deviceModel", label: "Model", operators: STRING_OPS, platforms: ALL_APPS },
  { entity: "app", key: "operatingSystemVersion", label: "Operating System Version", operators: VERSION_OPS, version: true, platforms: ALL_APPS },
  { entity: "app", key: "osVersion", label: "OS Version", operators: STRING_OPS, deprecated: true, platforms: ALL_APPS },
  {
    entity: "app",
    key: "deviceManagementType",
    label: "Device Management Type",
    operators: ["eq", "ne"],
    values: {
      androidMobileApplicationManagement: [
        "Unmanaged",
        "Android device administrator",
        "AOSP userless devices",
        "AOSP user-associated devices",
        "Corporate-owned dedicated devices with Entra ID Shared mode",
        "Corporate-owned dedicated devices without Entra ID Shared mode",
        "Corporate-owned with work profile",
        "Corporate-owned fully managed",
        "Personally-owned work profile",
      ],
      iOSMobileApplicationManagement: [
        "Unmanaged",
        "Automated Device Enrollment user-associated devices",
        "Automated Device Enrollment userless devices",
        "Account Driven User Enrollment",
        "Device Enrollment with Company Portal and Web Enrollment",
      ],
    },
    platforms: ["androidMobileApplicationManagement", "iOSMobileApplicationManagement"],
  },
];

export function filterProperty(entity: string, key: string): FilterProperty | undefined {
  return FILTER_PROPERTIES.find((p) => p.entity === entity && p.key.toLowerCase() === key.toLowerCase());
}

export function propertyValues(property: FilterProperty | undefined, platform: string): string[] | undefined {
  return property?.values?.[platform] ?? property?.values?.["*"];
}

export type FilterRuleRow = {
  /** How this row joins the one before it; ignored on the first row. */
  join: "and" | "or";
  entity: string;
  property: string;
  operator: string;
  /** Scalar value, or the items of an In / Not in list. */
  values: string[];
};

/** Parses a flat chain of `(entity.prop -op value)` joined by and/or. Returns null for anything else (nested groups). */
export function parseFilterRule(rule: string): FilterRuleRow[] | null {
  const rows: FilterRuleRow[] = [];
  let i = 0;
  const ws = () => {
    while (i < rule.length && /\s/.test(rule[i])) i++;
  };
  const word = () => {
    const match = /^-?[A-Za-z_$][\w.$]*/.exec(rule.slice(i));
    if (!match) return null;
    i += match[0].length;
    return match[0];
  };
  const quoted = (): string | null => {
    if (rule[i] !== '"') return null;
    const end = rule.indexOf('"', i + 1);
    if (end < 0) return null;
    const value = rule.slice(i + 1, end);
    i = end + 1;
    return value;
  };
  let join: "and" | "or" = "and";
  ws();
  if (i >= rule.length) return [];
  while (true) {
    if (rule[i] !== "(") return null;
    i++;
    ws();
    const path = word();
    const dot = path?.indexOf(".") ?? -1;
    if (!path || dot < 1) return null;
    ws();
    const op = word();
    if (!op) return null;
    ws();
    let values: string[];
    if (rule[i] === "[") {
      i++;
      values = [];
      ws();
      while (rule[i] !== "]") {
        const item = quoted();
        if (item === null) return null;
        values.push(item);
        ws();
        if (rule[i] === ",") i++;
        ws();
        if (i >= rule.length) return null;
      }
      i++;
    } else if (rule[i] === '"') {
      const item = quoted();
      if (item === null) return null;
      values = [item];
    } else {
      const end = rule.indexOf(")", i);
      if (end < 0) return null;
      values = [rule.slice(i, end).trim()];
      i = end;
    }
    ws();
    if (rule[i] !== ")") return null;
    i++;
    const opKey = op.replace(/^-/, "");
    const canonical = Object.keys(FILTER_OPERATORS).find((k) => k.toLowerCase() === opKey.toLowerCase());
    if (!canonical) return null;
    const entity = path.slice(0, dot).toLowerCase();
    const key = path.slice(dot + 1);
    rows.push({ join, entity, property: filterProperty(entity, key)?.key ?? key, operator: canonical, values });
    ws();
    if (i >= rule.length) return rows;
    const next = word()?.replace(/^-/, "").toLowerCase();
    if (next !== "and" && next !== "or") return null;
    join = next;
    ws();
  }
}

function literal(row: FilterRuleRow, value: string): string {
  // Versions and $null are written bare, as in Learn's examples.
  if (filterProperty(row.entity, row.property)?.version || value.toLowerCase() === "$null") return value;
  return `"${value}"`;
}

export function serializeFilterRule(rows: FilterRuleRow[]): string {
  return rows
    .map((row, index) => {
      const value = LIST_OPS.has(row.operator)
        ? `[${row.values.map((v) => `"${v}"`).join(", ")}]`
        : literal(row, row.values[0] ?? "");
      const clause = `(${row.entity}.${row.property} -${row.operator} ${value})`;
      return index === 0 ? clause : `${row.join} ${clause}`;
    })
    .join(" ");
}
