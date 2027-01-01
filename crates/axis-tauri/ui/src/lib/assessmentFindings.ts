import { assessmentStamp, type Assessment } from "./assessment";
import { comparePriority } from "./reportActions";

export function isFinding(row: Assessment) {
  return row.outcome === "Failed" || row.outcome === "Investigate";
}

export const contributingChecks = (row: Assessment) => row.linkedChecks ?? [row];
export const reportCheck = (row: Assessment) =>
  row.linkedChecks?.find(check => check.target !== "Axis Core") ?? row;
export const reviewedFinding = (row: Assessment, reviewed: Set<string>) =>
  contributingChecks(row).every(check => reviewed.has(assessmentStamp(check)));

const sharingControls = new Set(["AX-SPO-01", "MS.SHAREPOINT.1.1", "AX-RPT-SHARING-DEFAULTS"]);

// The SCuBA rule also fails for new authenticated guests. Only the Anyone setting is shared.
// Combine after filtering so a single selected control retains its own verdict and guidance.
export function consolidateFindings(rows: Assessment[]): Assessment[] {
  const groups = new Map<string, Assessment[]>();
  for (const row of rows) {
    const { baseline, evidence } = row;
    if (!isFinding(row) || row.linkedChecks || !baseline || !sharingControls.has(baseline.controlId) ||
        !row.runId || !row.at || !evidence || typeof evidence !== "object" ||
        !("sharingCapability" in evidence) || evidence.sharingCapability !== "externalUserAndGuestSharing") continue;
    const key = JSON.stringify([row.tenant.id, row.runId, row.at, baseline.custom?.id, baseline.custom?.version]);
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  const merged = new Map<Assessment, Assessment | null>();
  for (const checks of groups.values()) {
    if (checks.length < 2 || new Set(checks.map(c => c.baseline!.controlId)).size !== checks.length) continue;
    const strict = checks.find(c => c.baseline!.controlId === "MS.SHAREPOINT.1.1");
    const primary = strict ?? checks.find(c => c.target === "Axis Core");
    const report = checks.find(c => c.target === "Sharing defaults");
    const highest = [...checks].sort(comparePriority)[0].action;
    if (!primary?.baseline || !highest) continue;
    const remediation = "Identify sites and links that need anonymous access. Review guest workflows, then restrict the tenant sharing limit to " +
      (strict ? "existing guests or internal users." : "authenticated users.") +
      (report ? " Check guest resharing and invitation restrictions separately." : "");
    const references = checks.flatMap(c => c.baseline!.references);
    for (const row of checks) merged.set(row, null);
    merged.set(primary, {
      ...primary, linkedChecks: checks, title: "SharePoint external sharing",
      observed: report?.observed ?? "Anyone links are permitted at tenant level.",
      guidance: remediation,
      action: { ...highest, task: "Restrict SharePoint external sharing", remediation,
        impact: "Anyone links can be forwarded and opened without signing in. Individual sites can be more restrictive." },
      baseline: { ...primary.baseline, mappings: checks.flatMap(c => c.baseline!.mappings),
        references: [...new Map(references.map(ref => [ref.url, ref])).values()] },
    });
  }
  return merged.size ? rows.flatMap(row => merged.has(row) ? merged.get(row) ?? [] : row) : rows;
}
