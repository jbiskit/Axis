import { type Control, type Observation, type Reference, scuba, verdict } from "../axisCoreV1";
import { type ScubaKey, scubaPolicies } from "./scuba";
import type { ReportData, ReportSource } from "../tenantReports";

const impact = {
  "Microsoft 365": "Unused subscriptions and unneeded assignments can increase operating costs.",
  Entra: "Weak sign-in controls can give a compromised identity access to tenant resources.",
  Applications: "Broad application permissions and reusable credentials can expose data beyond the intended application.",
  Privilege: "Excessive or unmonitored administrative access can turn a single account compromise into tenant-wide control.",
  Exchange: "Mail can be impersonated, exposed or forwarded without the intended protection.",
  Defender: "Malicious messages, files or links may reach users or evade investigation.",
  Purview: "Sensitive information may leave the organisation or security events may lack an audit trail.",
  SharePoint: "Files and sites may be available to unintended external recipients.",
  OneDrive: "Personal work files may remain accessible to unintended recipients.",
  Teams: "Meeting content, collaboration or applications may be exposed to untrusted participants.",
  "Teams Rooms": "A shared room account or an unmanaged endpoint could expose meeting content and files.",
  Intune: "Unmanaged devices or unauthorised changes can weaken endpoint protection.",
  "Microsoft 365 Apps": "Untrusted content and legacy integrations can expose users and business files.",
  "Windows 365": "Cloud PC settings may allow unwanted access to enterprise workloads.",
  Edge: "Less restrictive browser settings may expose devices to untrusted content.",
  Windows: "Devices may lack safeguards against data exposure or unauthorised access.",
  "Power Platform": "Unapproved connections may move data across tenant boundaries.",
};
export type Workload = keyof typeof impact;
export type Rule = Control & { workload: Workload; mappings: string[]; customCheck?: import("../customChecks").CustomCheck };
export type Read = Pick<Control, "sources" | "access" | "evidence" | "evaluate">;

export function read(sources: ReportSource[], access: string, evidence: string, evaluate: Control["evaluate"]): Read {
  return { sources, access, evidence, evaluate };
}

export const unknown = (observed: string) => verdict(undefined, observed);
export const outside = (observed: string): Observation => ({ outcome: "Not applicable", observed });
export function flag(value: unknown, expected: boolean, name: string) {
  return typeof value === "boolean" ? verdict(value === expected, name + (value ? " enabled." : " disabled.")) :
    unknown(name + " was not returned as a definite on/off value.");
}

export function population<T>(rows: T[] | undefined, assess: (r: T) => boolean | undefined, unit: string): Observation {
  if (!rows?.length) return unknown("No " + unit + " visible. Confirm service use and collection scope.");
  const values = rows.map(assess);
  const failed = values.filter(v => v === false).length;
  const matched = values.filter(v => v === true).length;
  const incomplete = values.length - failed - matched;
  return verdict(failed ? false : incomplete ? undefined : true,
    matched + "/" + values.length + " " + unit + " meet the requirement · " + failed + " different · " + incomplete + " unresolved.",
    { checked: values.length, matched, failed, incomplete });
}

export function manual(instructions: string): Read {
  return { sources: [], access: "Operator evidence", evidence: instructions,
    evaluate: () => ({ outcome: "Manual evidence", observed: instructions }) };
}

export function cisa(key: ScubaKey) {
  const [id, level, date] = scubaPolicies[key];
  const ref = scuba(id);
  ref.url = ref.url.replace("/aad.md#", "/" + key.split(".")[0].toLowerCase() + ".md#");
  return { ...ref, revision: ref.revision + " · " + level + " · " + date };
}

export function control(workload: Workload, title: string, expected: string, remediation: string,
  reading: Read, reference: Reference, id: string, revision: string, severity: Rule["severity"], scope: string): Rule {
  return { id, revision, title, expected, remediation, ...reading, workload, scope, references: [reference],
    impact: impact[workload], severity, mappings: [id] };
}

export function sc(key: ScubaKey, workload: Workload, title: string, expected: string,
  remediation: string, reading: Read, scope = "Tenant configuration visible to the selected connection.",
  severity: Rule["severity"] = scubaPolicies[key][1] === "SHALL" ? "High" : "Medium"): Rule {
  const [id] = scubaPolicies[key];
  const rule = control(workload, title, expected, remediation, reading, cisa(key), "MS." + key, id.split("v")[1], severity, scope);
  return { ...rule, mappings: [id] };
}

export function graph(sources: ReportSource[], evidence: string, evaluate: (data: ReportData) => Observation,
  access = "Policy.Read.All") {
  return read(sources, access, "Graph · " + evidence, evaluate);
}
