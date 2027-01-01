import { checkSources, findSuggestion, type CustomSource, type Field, type RecordValues, type Value } from "./customCheckSources";
import { severities } from "./reportActions";
import type { ReportSource } from "./tenantReports";
import type { Purpose } from "./tenantChecks";
import type { Rule } from "./axisCore/rules";
import type { Observation } from "./axisCoreV1";

export const customEvaluator = "1.0.0";
export const purposes: Purpose[] = ["Security", "Operations", "Cost", "Audit"];
const operators = {
  eq: "Is", ne: "Is not", min: "At least", max: "At most", gt: "Greater than", lt: "Less than",
  contains: "Contains", starts: "Starts with", ends: "Ends with",
};
export type Condition = { field: string; op: keyof typeof operators; value: Value };
export type CustomCheck = {
  schema: 1; id: string; title: string; purpose: Purpose; source: CustomSource;
  scope: Condition[]; mode: "all" | "any"; conditions: Condition[];
  allowance: number; unit: "count" | "percent";
  severity: Rule["severity"]; impact: string; remediation: string;
};

export function comparisons(field: Field): Condition["op"][] {
  if (field.type === "number") return ["min", "max", "eq", "ne", "gt", "lt"];
  return field.type === "string" && !field.options ? ["eq", "ne", "contains", "starts", "ends"] : ["eq", "ne"];
}
export const operatorTitle = (op: Condition["op"]) => operators[op];
export const fieldTitle = (f: Field) => f.label + (f.unit && !f.label.toLowerCase().includes(f.unit) ? " (" + f.unit + ")" : "");

export function condition(source: CustomSource, key: string): Condition {
  const f = checkSources[source].fields[key];
  return { field: key, op: comparisons(f)[0], value: f.type === "boolean" ? true : f.type === "number" ? 1 : f.options?.[0] ?? "" };
}
export const customId = () => "CUSTOM-" + crypto.randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase();

function filled(value: unknown, limit: number) {
  return typeof value === "string" && !!value.trim() && value.length <= limit;
}

// The same constraints apply while editing, publishing and loading an existing profile.
export function checkError(c: CustomCheck): string {
  if (!c || c.schema !== 1 || typeof c.id !== "string" || !/^CUSTOM-[0-9A-F]{12}$/.test(c.id) ||
      typeof c.source !== "string" || !Object.prototype.hasOwnProperty.call(checkSources, c.source)) return "Choose a supported evidence source.";
  if (!filled(c.title, 100)) return "Enter a check name.";
  if (!purposes.includes(c.purpose) || !severities.slice(0, 4).includes(c.severity)) return "Choose a purpose and severity.";
  if (!Array.isArray(c.scope) || !Array.isArray(c.conditions) || !c.conditions.length ||
      c.conditions.length > 10 || c.scope.length > 10 || !["all", "any"].includes(c.mode))
    return "Use 1–10 requirements and up to 10 scope filters.";
  const fields = checkSources[c.source].fields;
  for (const row of [...c.scope, ...c.conditions]) {
    if (!row || typeof row.field !== "string" || !Object.prototype.hasOwnProperty.call(fields, row.field)) return "Choose a field from this source.";
    const f = fields[row.field];
    if (!comparisons(f).includes(row.op)) return "Choose a valid comparison for " + f.label + ".";
    const v = row.value;
    if (typeof v !== f.type || typeof v === "number" && (!Number.isFinite(v) || Math.abs(v) > Number.MAX_SAFE_INTEGER) ||
        typeof v === "string" && (!filled(v, 200) || f.options && !f.options.includes(v))) return "Set a valid value for " + f.label + ".";
  }
  if (!["count", "percent"].includes(c.unit) || !Number.isSafeInteger(c.allowance) || c.allowance < 0 ||
      c.unit === "percent" && c.allowance > 100) return "Use a non-negative whole number for allowed failures, up to 100 for percentages.";
  if (!filled(c.impact, 500)) return "Describe the business impact.";
  if (!filled(c.remediation, 1500)) return "Enter the recommended remediation.";
  return "";
}

function format(value: Value | undefined, f: Field, exact = false) {
  if (value === undefined) return f.suggestions ? "Not reported" : "Unknown";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "string") return f.showCodes ? value : findSuggestion(f, value)?.label ?? value;
  const display = exact ? value : Number(value.toFixed(3));
  return (display !== value ? "≈" : "") + display + (f.unit === "%" ? "%" : f.unit ? " " + f.unit : "");
}

function read(row: RecordValues, field: Field, key: string) {
  const v = row.values[key];
  if (v == null || typeof v !== field.type || typeof v === "number" && !Number.isFinite(v)) return;
  if (typeof v !== "string") return v;
  if (!v.trim()) return;
  return field.options ? field.options.find(option => option.toLowerCase() === v.trim().toLowerCase()) : v.trim();
}

function matches(actual: Value | undefined, { op, value }: Condition) {
  if (actual === undefined) return;
  const a = typeof actual === "string" ? actual.toLowerCase() : actual;
  const b = typeof value === "string" ? value.trim().toLowerCase() : value;
  switch (op) {
    case "eq": return a === b;
    case "ne": return a !== b;
    case "min": return a >= b;
    case "max": return a <= b;
    case "gt": return a > b;
    case "lt": return a < b;
    case "contains": return String(a).includes(String(b));
    case "starts": return String(a).startsWith(String(b));
    case "ends": return String(a).endsWith(String(b));
  }
}

export function describeCustom(c: CustomCheck) {
  const source = checkSources[c.source];
  const describe = (r: Condition) => {
    const f = source.fields[r.field];
    return f.label + " " + operatorTitle(r.op).toLowerCase() + " " + format(r.value, f, true);
  };
  const limit = c.allowance + (c.unit === "percent" ? "%" : "");
  return {
    scope: source.title + " · " + (c.scope.length ? c.scope.map(describe).join(" and ") : "All records"),
    expected: c.conditions.map(describe).join(c.mode === "all" ? " and " : " or ") +
      ". Allowed failures · " + limit + ".",
    limit,
  };
}

type Verdict = "Passed" | "Failed" | "Unknown" | "Outside scope";
export type PreviewRow = { name: string; state: Verdict; observed: string };
export function evaluateCustom(c: CustomCheck, records: RecordValues[], preview?: PreviewRow[]): Observation {
  const fields = checkSources[c.source].fields;
  const affected: NonNullable<Observation["affected"]> = [];
  let passed = 0, failed = 0, unknown = 0, outside = 0;
  for (const row of records) {
    // A decisive false in AND or true in OR settles the result even with another missing field.
    const evaluate = (rules: Condition[], all: boolean) => {
      let incomplete = false;
      for (const rule of rules) {
        const ok = matches(read(row, fields[rule.field], rule.field), rule);
        if (ok === !all) return !all;
        if (ok === undefined) incomplete = true;
      }
      return incomplete ? undefined : all;
    };
    const applies = evaluate(c.scope, true);
    const ok = applies ? evaluate(c.conditions, c.mode === "all") : undefined;
    let state: Verdict;
    if (applies === false) { state = "Outside scope"; outside++; }
    else if (ok === undefined) { state = "Unknown"; unknown++; }
    else if (ok) { state = "Passed"; passed++; }
    else { state = "Failed"; failed++; }
    if (preview || state === "Failed" || state === "Unknown") {
      const observed = (applies === undefined ? "Scope unknown · " : "") + (applies ? c.conditions : c.scope)
        .map(({ field }) => fields[field].label + " · " + format(read(row, fields[field], field), fields[field])).join(" / ");
      preview?.push({ name: row.name, state, observed });
      if (state === "Failed" || state === "Unknown") affected.push({ name: row.name, status: state + " · " + observed });
    }
  }
  const total = failed + passed + unknown;
  // Unknown scope is included in the largest possible denominator. It can never create a pass.
  const exceeded = c.unit === "count" ? failed > c.allowance : failed * 100 > total * c.allowance;
  const outcome = !records.length ? "Verify evidence" : !total ? "Not applicable" :
    exceeded ? "Failed" : unknown ? "Verify evidence" : "Passed";
  const limit = describeCustom(c).limit;
  const rate = total ? failed * 100 / total : 0;
  const rounded = Number(rate.toFixed(2));
  const percent = rounded === rate ? rounded : rounded === c.allowance ? (exceeded ? ">" : "<") + rounded : "≈" + rounded;
  const failures = c.unit === "count" ? failed + (failed === 1 ? " record" : " records") :
    (unknown ? "At least " : "") + percent + "% (" + failed + " of " + total + ")";
  const decision = exceeded ? "Above the limit of " + limit : unknown ? "Cannot confirm the limit of " + limit :
    "Within the limit of " + limit;
  const observed = !records.length ? "No records returned. Verify source coverage." :
    !total ? "No records matched the scope." : failures + " failed. " + decision + ". " +
      passed + " passed · " + unknown + " unknown · " + outside + " outside scope";
  return { outcome, observed, affected, confidence: unknown ? "Medium" : "High",
    facts: { total: records.length, failed, passed, outside, unknown, allowance: c.allowance, unit: c.unit } };
}

export function customRule(check: CustomCheck): Rule {
  const source = checkSources[check.source];
  const hardware = check.source === "managedDevices" &&
    [...check.scope, ...check.conditions].some(row => source.fields[row.field].hardware);
  const key: ReportSource = hardware ? "deviceHardware" : source.key;
  const { expected, scope } = describeCustom(check);
  return {
    id: check.id, title: check.title, revision: "1", customCheck: check,
    workload: source.workload, expected, scope, sources: [key], access: source.access,
    evidence: source.title + (hardware ? " · Individual device hardware reads" : ""),
    severity: check.severity, remediation: check.remediation, impact: check.impact,
    mappings: [check.id], references: [],
    evaluate: data => evaluateCustom(check, source.records(data, hardware)),
  };
}
