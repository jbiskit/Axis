import type { Assessment } from "./assessment";
import type { Customer, ReportData } from "./tenantReports";
import { evidenceGap } from "./reportActions";
import { currentRelease, profile, type Release } from "./axisCore/release";
import type { Rule } from "./axisCore/rules";
import type { Purpose } from "./tenantChecks";
import { customEvaluator, customRule } from "./customChecks";
import { configuredRule, profileKey, releaseFor, today, type ProfileException, type ProfileVersion } from "./assessmentProfiles";
export { framework } from "./axisCore/release";

export const coreKey = profile.id + "@" + profile.version;
export const coreTitle = profile.name + " · v" + profile.version;
export type Baseline = Release["profile"] & Pick<Rule, "scope" | "sources" | "access" | "references" | "mappings"> & {
  controlId: string; revision: string; workload: string; purpose: Purpose;
  custom?: Pick<ProfileVersion, "id" | "name" | "version" | "savedAt"> & {
    severity?: Rule["severity"]; defaultSeverity?: Rule["severity"];
    threshold?: { label: string; unit: string; value: number; standard: number };
    exception?: ProfileException;
  };
};

export function criteriaTitle(b?: Baseline) {
  if (!b) return coreTitle;
  if (b.id === "axis-custom" && b.custom) return b.custom.name + " · v" + b.custom.version + " · Custom check";
  const title = b.name + " · v" + b.version;
  return b.custom ? b.custom.name + " · v" + b.custom.version + " · " + title : title;
}

export function exceptionState(row: Assessment) {
  const exception = row.baseline?.custom?.exception;
  if (!exception) return "";
  const date = row.at ? new Date(row.at).toISOString().slice(0, 10) : today();
  return date <= exception.expires ? "Active" : "Expired";
}

export function profileDetails(row: Assessment) {
  const custom = row.baseline?.custom;
  if (!custom) return [];
  const { severity, defaultSeverity, threshold, exception } = custom;
  const lines = ["Finding severity · " + (severity ?? "Per finding") +
    (severity !== defaultSeverity ? " (default " + (defaultSeverity ?? "per finding") + ")" : "")];
  if (threshold) lines.push(threshold.label + " · " + threshold.value + " " + threshold.unit +
    (threshold.value !== threshold.standard ? " (default " + threshold.standard + ")" : ""));
  if (exception) lines.push(exceptionState(row) + " exception" + (row.at ? " at assessment" : "") + " · " +
    exception.owner + " · Through " + exception.expires + " UTC · " + exception.reason);
  return lines;
}
export type CoreResults = Record<string, Assessment>;
export const localEvidence = (): ReportData => ({ client: null, at: new Date().toISOString(), errors: {} });

export function recordCore(previous: CoreResults, rows: Assessment[]) {
  return { ...previous, ...Object.fromEntries(rows.map(r => [r.key, r])) };
}

export function isControlTarget(target: Assessment["target"]) {
  return target === "Axis Core" || target === "Custom check";
}

export function coreRequests(rows: Assessment[]) {
  return rows.flatMap(row => isControlTarget(row.target) && row.baseline ? [{ name: row.title, needs: row.baseline.sources, row }] : []);
}

function rulesFor(release: Release, version?: ProfileVersion) {
  return version?.customChecks?.length ? [...release.controls, ...version.customChecks.map(customRule)] : release.controls;
}

export function coreRows(tenants: Customer[], results: CoreResults, version?: ProfileVersion): Assessment[] {
  const release = version ? releaseFor(version.release) : currentRelease;
  const selected = version && new Set(version.checks);
  const rules = selected ? rulesFor(release, version).filter(c => selected.has(c.id)) : release.controls;
  const keyPart = version ? profileKey(version) : coreKey;
  return tenants.flatMap(tenant => rules.map((rule): Assessment => {
    const key = [tenant.id, keyPart, rule.id].join("/");
    if (results[key]) return { ...results[key], tenant };
    const override = version?.overrides[rule.id];
    const control = configuredRule(rule, override);
    const { id, revision, scope, sources, access, references, title, expected, evidence, remediation, workload, mappings } = control;
    const limit = rule.threshold;
    const authored = control.customCheck;
    const origin = authored && version ? {
      id: "axis-custom", name: "Custom checks", version: String(version.version), evaluatorVersion: customEvaluator, reviewed: "",
    } : release.profile;
    const custom = version && {
      id: version.id, name: version.name, version: version.version, savedAt: version.savedAt,
      severity: control.severity, defaultSeverity: rule.severity,
      threshold: limit && { label: limit.label, unit: limit.unit, value: override?.threshold ?? limit.value, standard: limit.value },
      exception: version.exceptions.find(e => e.controlId === id && e.tenantId.toLowerCase() === tenant.id.toLowerCase()),
    };
    return {
      key, tenant, title, expected, source: evidence, target: authored ? "Custom check" : "Axis Core", guidance: remediation,
      baseline: { ...origin, controlId: id, revision: authored ? origin.version : revision, scope, sources, access,
        references, workload, mappings, purpose: authored?.purpose ?? "Security", custom },
      outcome: "Not run", observed: sources.length ? "Awaiting assessment" : access, evidence: null,
    };
  }));
}

export function coreCoverage(rows: Assessment[]) {
  const assessed = rows.filter(r => r.outcome === "Passed" || r.outcome === "Failed" || r.outcome === "Investigate").length;
  const manual = rows.filter(r => r.outcome === "Manual evidence").length;
  const excluded = rows.filter(r => r.outcome === "Not applicable").length;
  const unresolved = rows.length - assessed - manual - excluded;
  return [assessed + " of " + (rows.length - excluded) + " assessed", manual && manual + " manual",
    unresolved && unresolved + " unresolved", excluded && excluded + " N/A"].filter(Boolean).join(" · ");
}

const singletons = new Set(["authorizationPolicy", "consentRequests", "securityDefaults", "complianceSettings", "shareSettings",
  "coreMethods", "appRestrictions", "orgSecurity", "transportSecurity", "externalSender", "auditIngestion", "mailThreats", "teamsThreats"]);

// Start every attempt from this release's criteria. Never carry a previous finding into a failed read.
export function evaluateCore(tenant: Customer, selected: Assessment[], read: ReportData | { error: string }, runId: string,
  version?: ProfileVersion): Assessment[] {
  const keys = new Set(selected.map(r => r.key));
  const release = version ? releaseFor(version.release) : currentRelease;
  const byId = new Map(rulesFor(release, version).map(c => [c.id, c]));
  return coreRows([tenant], {}, version).filter(r => keys.has(r.key)).map(row => {
    const baseline = row.baseline!;
    const control = configuredRule(byId.get(baseline.controlId)!, version?.overrides[baseline.controlId]);
    const data = control.sources.length ? read : localEvidence();
    const at = "at" in data && Number.isFinite(Date.parse(data.at)) ? data.at : undefined;
    const missing: string[] = [], warnings: string[] = [];
    const errors: Record<string, string> = {};
    if ("error" in data) errors.connection = data.error;
    else for (const source of control.sources) {
      const values = data[source];
      if (data.errors?.[source] || !Array.isArray(values)) {
        missing.push(source);
        errors[source] = data.errors?.[source] || "Source unavailable";
      } else if (data.warnings?.[source] || singletons.has(source) && values.length !== 1 ||
          values.some(v => !v || typeof v !== "object" || Array.isArray(v))) {
        warnings.push(source);
        errors[source] = data.warnings?.[source] || "Incomplete response";
      }
    }
    const evidence = { ...(control.sources.length ? { collectedAt: at } : { evaluatedAt: at }), errors,
      ...(!("error" in data) && control.sources.includes("shareSettings") && data.shareSettings?.length === 1 &&
        { sharingCapability: data.shareSettings[0]?.sharingCapability }) };
    if ("error" in data || !at || missing.length) {
      const message = "error" in data ? "Could not read the selected tenant." : !at ? "Missing collection time." :
        missing.some(s => /\b403\b|forbidden/i.test(errors[s])) ? "The service denied this read (403)." : "Required evidence unavailable.";
      const observed = message + " Required access · " + baseline.access;
      return { ...row, at, runId, outcome: "Unable to assess", observed, evidence,
        action: evidenceGap("Check access and collection", "The available data cannot establish this control.",
          "Confirm the connection, service availability and existing access (" + baseline.access + "). Retry the read.") };
    }
    const result = warnings.length ? { outcome: "Verify evidence" as const, observed: "Incomplete response · " + warnings.join(", ") } :
      control.evaluate(data);
    const { facts, confidence = "High", ...finding } = result;
    const action = result.outcome === "Failed"
      ? { severity: control.severity, confidence, task: control.title, impact: control.impact, remediation: control.remediation }
      : result.outcome === "Verify evidence" && control.customCheck
        ? evidenceGap("Verify evidence for " + control.title, "The available records cannot establish whether this requirement is met.",
          "Check source coverage and missing values in " + control.evidence + ". Verify the scope and rerun before acting.")
      : result.outcome === "Verify evidence"
        ? evidenceGap("Verify " + control.title.toLowerCase(), control.impact, control.remediation)
        : result.outcome === "Manual evidence" ? evidenceGap("Collect evidence", control.impact, control.remediation) : undefined;
    return { ...row, ...finding, at, runId, action, evidence: { ...evidence, ...facts, observed: result.observed } };
  });
}
