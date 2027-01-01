import type { TenantOverviewData } from "./tauri";
import { costSummary, reportSources, serviceActivitySummary, type Category, type Customer, type Finding, type ReportData } from "./tenantReports";
import { inventoryChecks, type InventoryCheck } from "./tenantChecks";
import { evidenceGap, reportGap, type ReportAction } from "./reportActions";
import { reportPermissions } from "./reportPermissions";
import { criteriaTitle, type Baseline } from "./axisCore";

export const outcomes = ["Failed", "Investigate", "Verify evidence", "Unable to assess", "Manual evidence", "Not run", "Not applicable", "Passed"] as const;
type Outcome = typeof outcomes[number];
export type { InventoryCheck } from "./tenantChecks";
type DeviceCount = { count: number; label: string; filter: "stale" | "unencrypted" | "unreported" | "compliant" | "noncompliant" | "otherCompliance" };
export type CheckInventory = Pick<TenantOverviewData, "at" | "warnings"> &
  Partial<Pick<TenantOverviewData, "devices" | "compliance" | "inventory" | "conflicts">>;
type ReportSummary = { name: Category; counts: Map<string, number>; byTenant: Map<string, Finding[]>;
  data: Record<string, ReportData>; errors: Record<string, string> };

export type Assessment = {
  key: string;
  tenant: Customer;
  title: string;
  outcome: Outcome;
  action?: ReportAction;
  linkedChecks?: Assessment[];
  observed: string;
  expected: string;
  guidance: string;
  at?: string;
  source: string;
  baseline?: Baseline;
  runId?: string;
  affected?: { name: string; status: string }[];
  comparisons?: import("./axisCore/evidence").SettingComparison[];
  evidence: unknown;
  target: "Devices" | "Axis Core" | "Custom check" | Category;
  check?: InventoryCheck;
  detail?: DeviceCount["filter"] | "conflicts" | "policies";
  deviceCounts?: DeviceCount[];
  partial?: boolean;
  needsPrices?: boolean;
};

export const assessmentStamp = (row: Assessment) => [row.key, row.at, row.outcome, row.observed].join("|");
export const incomplete = (row: Assessment) => ["Not run", "Unable to assess", "Verify evidence", "Manual evidence"].includes(row.outcome);

export function assessmentSources(row: Assessment) {
  const b = row.baseline;
  return {
    criteria: b ? criteriaTitle(b) + " · " + b.controlId + " v" + b.revision : "Axis built-in check",
    evidenceSource: row.source,
  };
}

function checkAction(outcome: Outcome, check: InventoryCheck): ReportAction | undefined {
  if (outcome === "Unable to assess" || outcome === "Verify evidence") {
    if (check === "encryption" || check === "compliance") return evidenceGap("Verify device reporting",
      "Protection is unknown for devices with incomplete status.", "Check sync and platform support on unreported devices. Refresh inventory after the next evaluation.");
    return evidenceGap("Collect the missing inventory", "The current inventory cannot establish device coverage.",
      "Check collection warnings and source access, then refresh this inventory.");
  }
  if (outcome !== "Investigate" && outcome !== "Failed") return;
  const [task, impact, remediation] = {
    encryption: ["Review unencrypted devices", "A lost or stolen device could expose business files.",
      "Open the unencrypted device list and check the assigned encryption policy and any errors on each device. Confirm recovery keys are backed up before correcting the issue. Rerun the check after the devices sync."],
    compliance: ["Resolve noncompliance", "Users may lose access or use devices missing required controls.", "Inspect failing settings, fix the cause on affected devices and sync again."],
    sync: ["Review overdue check-ins", "Devices may have missed recent configuration changes.", "Confirm devices are still active and restore management connectivity before refreshing."],
    policies: ["Check compliance coverage", "Devices may lack an applicable compliance policy.", "Confirm intended platforms and enrolment scope, then pilot any missing compliance controls."],
    conflicts: ["Resolve policy conflicts", "Overlapping profiles can leave devices with inconsistent settings.", "Compare conflicting values and targets, align the intended policy and verify on affected devices."],
  }[check];
  return { task, impact, remediation, severity: check === "encryption" ? "High" : "Medium",
    confidence: outcome === "Failed" || check === "conflicts" ? "High" : "Medium" };
}

export function recordsToVerify(group: ReportSummary, tenantId: string) {
  return group.byTenant.get(tenantId)?.filter(r => r.verify) ?? [];
}

export function describeRecord(row: Finding) {
  const detail = [row.status, ...Object.entries(row.fields).filter(([, value]) => value && value !== "—")
    .map(([key, value]) => key + " " + value)].join(" · ");
  return { key: row.key, name: row.extra.Name || row.subject, upn: row.extra.UPN || row.subject, detail };
}

export function accessPolicySummary(rows: Finding[]) {
  const enabled = rows.filter(r => r.extra.State === "enabled");
  const simulated = rows.filter(r => r.extra.State === "enabledForReportingButNotEnforced");
  const disabled = rows.filter(r => r.extra.State === "disabled").length;
  const unknown = rows.filter(r => r.verify).length;
  const exceptions = (list: Finding[]) => list.filter(r => Number(r.fields.Exclusions) > 0).length;
  return [
    enabled.length + " enabled (" + exceptions(enabled) + " with exclusions)",
    simulated.length + " report-only (" + exceptions(simulated) + " with exclusions)",
    disabled + " disabled",
    unknown ? unknown + " with incomplete targeting data" : "",
  ].filter(Boolean).join(" · ");
}

// Summarise a shared evidence gap once per tenant. Keep the affected records available for drill-down.
export function coverageSummary(name: Category, rows: Finding[], data: ReportData) {
  if (name === "DKIM signing" && rows.length) {
    const gaps = rows.filter(r => r.attention).length;
    const unknown = rows.filter(r => r.verify).length;
    return [rows.length - gaps - unknown + "/" + rows.length + " domains verified for signing and DNS",
      gaps && gaps + (gaps === 1 ? " signing gap" : " signing gaps"), unknown && unknown + " to verify"].filter(Boolean).join(" · ");
  }
  if (name === "DLP enforcement" && rows.length) {
    const deployed = rows.filter(r => r.status === "Distributed").length;
    const coverage = rows.find(r => r.fields["Rule coverage"])?.fields["Rule coverage"];
    const policies = data.dlp?.length ?? 0;
    return deployed + "/" + policies + (policies === 1 ? " policy" : " policies") +
      " distributed in enforcement mode · Rule coverage " + (coverage ?? "unconfirmed");
  }
  const gaps = rows.filter(r => r.gap);
  const inventory = rows.filter(r => r.inventoryOnly);
  if (!gaps.length && !inventory.length && name !== "Inactive licences") return "";
  const n = gaps.length;
  switch (name) {
    case "App deployment": {
      const parts = [];
      if (n) {
        parts.push(n + " required with no device results");
        if (data.managedDevices) parts.push(data.managedDevices.length + " visible Intune devices");
        if (data.directoryDevices) {
          const managed = data.directoryDevices.filter(d => d.isManaged === true);
          parts.push(managed.length + " of " + data.directoryDevices.length + " flagged managed in Entra");
        }
      }
      if (inventory.length) {
        const unassigned = inventory.filter(r => r.fields.Assignment === "Unassigned").length;
        parts.push(inventory.length + " inventory only (" + unassigned + " unassigned, " + (inventory.length - unassigned) + " available only)");
      }
      return parts.join(" · ");
    }
    case "Licence optimisation": return inventory.length + " inventory only · Free, developer or trial products without a price override";
    case "SharePoint storage":
    case "OneDrive storage": return n + " below 85% of quota without activity dates · " +
      gaps.filter(r => r.fields["Active files"] === "0").length + " with zero active files in 90 days";
    case "Teams activity": return n + " without activity dates · " +
      gaps.filter(r => r.fields["Active users"] === "0" && r.fields.Guests === "0").length + " with zero active users and guests in 90 days";
    case "Inactive accounts": {
      const attempts = gaps.filter(r => r.status === "Attempt only").length;
      return n + " without successful sign-in dates · " + attempts + " with attempts only, " + (n - attempts) + " without dated attempts";
    }
    case "Inactive licences": {
      const recent = rows.filter(r => r.status === "Recent sign-in").length;
      const older = rows.filter(r => r.status === "Sign-in 90+ days ago").length;
      const undated = rows.filter(r => r.status === "No matched activity").length;
      if (!recent && !older && !undated) return "";
      return [n ? n + " accounts with masked usage identities" : (recent + older + undated) + " without matched usage",
        n ? serviceActivitySummary(data) : "",
        "Entra sign-ins · " + recent + " recent, " + older + " at least 90 days ago, " + undated + " undated"]
        .filter(Boolean).join(" · ");
    }
    case "Subscription lifecycle": return n + " enabled without a lifecycle date · Confirm term with billing";
    case "External forwarding": return n + " system-controlled · Effective mail flow unconfirmed";
    default: return "";
  }
}

export function reportAssessment(tenant: Customer, group: ReportSummary): Assessment {
  const { name, counts, data, errors } = group;
  const { required, source, unit, expected, guidance, empty, area, costField } = reportSources[name];
  const read = data[tenant.id];
  const total = counts.get(tenant.id);
  const rows = group.byTenant.get(tenant.id) ?? [];
  const uncertain = rows.filter(r => r.verify).length;
  const partial = Object.values(read?.warnings ?? {});
  const optionalMissing = Object.keys(read?.errors ?? {});
  const inventory = rows.filter(r => r.inventoryOnly).length;
  const applicable = rows.length - inventory;
  const coverage = read && coverageSummary(name, rows, read);
  const eligible = name === "Licence optimisation" ? rows.filter(r => r.status === "Price needed").length : 0;
  const needsPrices = eligible > 0 && !rows.some(r => Number.isFinite(Number(r.extra["Current monthly"])));
  let outcome: Outcome;
  let observed: string;
  if (total == null) {
    outcome = read || errors[tenant.id] ? "Unable to assess" : "Not run";
    observed = read || errors[tenant.id] ? "Required evidence unavailable" : "Awaiting report";
  } else if (needsPrices) {
    outcome = "Unable to assess";
    observed = "Enter seat prices to compare licences · " + eligible + " eligible";
  } else if (inventory && !applicable) {
    outcome = partial.length ? "Unable to assess" : "Not applicable";
    observed = "";
  } else if (!rows.length && empty !== "clear") {
    outcome = partial.length || empty === "unknown" ? "Unable to assess" : empty === "review" ? "Verify evidence" : "Not applicable";
    observed = empty === "review" ? "No visible records. Verify intended coverage." : "No applicable records returned";
  } else {
    outcome = total ? "Investigate" : partial.length || uncertain && uncertain === applicable && !rows.some(r => r.gap) ? "Unable to assess" :
      uncertain ? "Verify evidence" : "Passed";
    observed = unit[0].toUpperCase() + unit.slice(1) + " · " + total + (uncertain ? " · " + uncertain + " to verify" : "") +
      " · " + applicable + (inventory ? " in scope" : applicable === 1 ? " record" : " records");
    if (name === "Conditional Access posture") observed = accessPolicySummary(rows);
    if (name === "Sharing defaults" && total) {
      observed = rows.filter(r => r.attention || r.verify).map(r => r.subject + " " + r.status.toLowerCase()).join(" · ");
    }
    if (name === "Subscription capacity") {
      const available = rows.filter(r => r.status === "Available seats" && r.extra["Applies to"] === "User");
      const priced = available.reduce((n, r) => n + (r.fields.Basis === "Priced" ? Number(r.fields.Available) : 0), 0);
      const inventory = available.filter(r => !["Priced", "Unpriced"].includes(r.fields.Basis)).length;
      if (priced) observed += " · " + priced + " priced spare seats";
      if (inventory) observed += " · " + inventory + (inventory === 1 ? " SKU" : " SKUs") + " counted as inventory only";
    }
    if (coverage && (name === "DKIM signing" || name === "DLP enforcement" ||
        !total && uncertain === applicable && rows.every(r => r.inventoryOnly || r.gap))) observed = "";
  }
  if (coverage) observed = [observed, coverage].filter(Boolean).join(" · ");
  const cost = costSummary(rows, costField);
  if (cost && !needsPrices) observed += " · " + cost;
  if (partial.length) observed += " · Partial coverage";
  if (optionalMissing.length) observed += " · Optional evidence unavailable";
  let action = rows[0]?.action;
  if (needsPrices) action = reportGap(name, "Price needed");
  else if (name === "Endpoint health" && /NotLicensed|no Defender for Endpoint licen[cs]e/i.test(errors[tenant.id] ?? "")) {
    action = evidenceGap("Verify Defender entitlement", "Axis could not collect endpoint telemetry for this tenant.",
      "Check whether an active Defender for Endpoint service plan is available. If the tenant uses another product, obtain health evidence there.");
  } else if (errors[tenant.id]) {
    const denied = /403|forbidden|permission|access denied|unauthori[sz]ed/i.test(errors[tenant.id]);
    const scope = reportPermissions.find(p => p.sources.some(s => required.includes(s)))?.name;
    action = evidenceGap(denied ? "Verify read access" : "Restore report access",
      "This source was unavailable. Its findings and coverage are unknown.",
      denied ? "Check " + (scope ? scope + ", " : "") + "the reporting role and service licence against the source error. Rerun with an authorised read connection."
        : "Check the source error, connection and service availability. Rerun this report when the source is available.");
  } else if (!action && (outcome === "Unable to assess" || outcome === "Verify evidence")) action = reportGap(name);
  return {
    action, key: tenant.id + "/" + name, tenant: { id: tenant.id, name: tenant.name }, title: name, expected, guidance, outcome, observed,
    source: area + " · " + source, target: name, at: read?.at, partial: partial.length > 0 || optionalMissing.length > 0, needsPrices,
    evidence: { sources: required, records: read ? rows.length : undefined, count: total, unit, uncertain, partial,
      ...(name === "Sharing defaults" && read?.shareSettings?.length === 1 && { sharingCapability: read.shareSettings[0]?.sharingCapability }),
      ...(read ? { applicable, inventoryOnly: inventory, coverage } : {}),
      error: errors[tenant.id], unavailable: optionalMissing },
  };
}

export function assessTenant(customer: Customer, snapshot: (check: InventoryCheck) => CheckInventory | undefined, issue: string | undefined,
  groups: ReportSummary[]): Assessment[] {
  const tenant = { id: customer.id, name: customer.name };
  const rows: Assessment[] = [];
  const unavailable = (data?: CheckInventory) => data?.warnings.join(" ") || issue || "Inventory unavailable";
  type DeviceResult = [Outcome, string | DeviceCount[], unknown];
  function device(id: InventoryCheck, detail: Assessment["detail"],
    evaluate: (data: TenantOverviewData["devices"]) => DeviceResult) {
    const { title, expected, guidance, source } = inventoryChecks[id];
    const inventory = snapshot(id);
    const devices = inventory?.devices;
    const [outcome, result, evidence]: DeviceResult = !inventory && !issue
      ? ["Not run", "Awaiting assessment", null] : !devices?.complete ? ["Unable to assess", unavailable(inventory), inventory?.warnings]
      : !devices.total ? ["Not applicable", "No managed devices", { total: 0 }] : evaluate(devices);
    rows.push({ key: tenant.id + "/" + id, check: id, tenant, title, expected, guidance, outcome, evidence,
      observed: typeof result === "string" ? result : result.map(p => p.label).join(" · "),
      deviceCounts: Array.isArray(result) ? result : undefined,
      at: inventory?.at, source, target: "Devices", detail: outcome === "Passed" ? undefined : detail });
  }

  const devices = snapshot("encryption")?.devices;
  device("encryption", (devices?.encryptionReported ?? 0) > (devices?.encrypted ?? 0) ? "unencrypted" : "unreported", d => {
      const reported = d.encryptionReported ?? 0;
      const encrypted = d.encrypted;
      const missing = d.total - reported;
      const off = encrypted == null ? null : reported - encrypted;
      const counts: DeviceCount[] = [];
      if (off != null && reported) counts.push({ count: off, label: off + " unencrypted", filter: "unencrypted" });
      counts.push({ count: missing, label: missing + " unreported", filter: "unreported" });
      return [off == null || !reported ? "Unable to assess" : off > 0 ? "Failed" : missing ? "Verify evidence" : "Passed",
        counts, { total: d.total, reported, encrypted }];
    });
  const compliance = snapshot("compliance")?.compliance;
  device("compliance", compliance?.noncompliant ? "noncompliant" : "otherCompliance", d => {
      if (!compliance) return ["Unable to assess", "Compliance counts unavailable", d.byCompliance];
      const c = compliance;
      const counts: DeviceCount[] = [
        { count: c.compliant, label: c.compliant + "/" + d.total + " compliant", filter: "compliant" },
        { count: c.noncompliant, label: c.noncompliant + " noncompliant", filter: "noncompliant" },
      ];
      const other = d.total - c.compliant - c.noncompliant;
      if (other > 0) counts.push({ count: other, label: other + " other", filter: "otherCompliance" });
      return [c.noncompliant ? "Failed" : c.compliant === d.total ? "Passed" : "Verify evidence", counts, d.byCompliance];
    });
  device("sync", "stale", d =>
    [d.stale ? "Investigate" : "Passed", [{ count: d.stale, label: d.stale + "/" + d.total + " stale or missing a sync date", filter: "stale" }],
        { active: d.active, stale: d.stale }]);

  const policyData = snapshot("policies");
  const policies = policyData?.inventory?.filter(item => item.id === "CompliancePolicies" || item.id === "CompliancePoliciesV2") ?? [];
  const count = policies.reduce((sum, p) => sum + (p.error ? 0 : p.count), 0);
  const incomplete = policies.length !== 2 || policies.some(p => p.error);
  rows.push({ key: tenant.id + "/policies", check: "policies", tenant, ...inventoryChecks.policies,
    outcome: !policyData && !issue ? "Not run" : count ? "Passed" : incomplete ? "Unable to assess" : "Investigate",
    observed: !policyData && !issue ? "Awaiting assessment" : !count && incomplete ? policies.find(p => p.error)?.error || unavailable(policyData) : (incomplete ? "At least " : "") + count + " policies",
    evidence: policies, at: policyData?.at, target: "Devices", detail: "policies" });

  const conflictData = snapshot("conflicts");
  const conflicts = conflictData?.conflicts;
  rows.push({ key: tenant.id + "/conflicts", check: "conflicts", tenant, ...inventoryChecks.conflicts,
    outcome: !conflictData && !issue ? "Not run" : conflicts?.summaryCount ? "Investigate" : !conflicts || conflicts.warning ? "Unable to assess" : "Passed",
    observed: !conflictData && !issue ? "Awaiting assessment" : !conflicts ? unavailable(conflictData) : conflicts.summaryCount ? conflicts.summaryCount + " reported conflicts" +
      (conflicts.warning ? " · Partial coverage" : "") : conflicts.warning || "No reported conflicts",
    evidence: conflicts, at: conflictData?.at, target: "Devices", detail: "conflicts" });

  for (const row of rows) if (row.check) row.action = checkAction(row.outcome, row.check);
  for (const group of groups) rows.push(reportAssessment(tenant, group));
  return rows;
}
