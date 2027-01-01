import { useState } from "react";
import { assessTenant, type Assessment, type CheckInventory, type InventoryCheck } from "../../lib/assessment";
import { profileKey, useAssessmentProfiles, type ProfileVersion } from "../../lib/assessmentProfiles";
import { coreKey, coreRows, recordCore, type CoreResults } from "../../lib/axisCore";
import { inventoryChecks, reportChecks, rulesEvaluatorVersion, rulesVersion } from "../../lib/tenantChecks";
import { sourcesFor } from "../../lib/reportCatalog";
import { recordReports, type Category, type Customer, type ReportData, type ReportRuns } from "../../lib/tenantReports";
import { useReportModel } from "../TenantReports";

type Reads = Record<string, Partial<Record<InventoryCheck, CheckInventory & { runId: string }>>>;
type ReadResult = ReportData | { error: string };

export const allChecksKey = "all-built-in";

export function isAssessmentProfile(id: string, custom?: ProfileVersion) {
  return id === coreKey || id === allChecksKey || !!custom;
}

export function useAssessmentEvidence(tenants: Customer[], criteria: string, category?: Category) {
  const profiles = useAssessmentProfiles();
  const version = profiles.versions.find(v => profileKey(v) === criteria);
  const available = criteria === "" || isAssessmentProfile(criteria, version);
  // A later refresh or failed read must only replace evidence for the version that requested it.
  const bucket = version ? profileKey(version) : "builtin";
  const [reports, setReports] = useState<Record<string, ReportRuns>>({});
  const [inventories, setInventories] = useState<Record<string, Reads>>({});
  const [results, setResults] = useState<CoreResults>({});
  const runs = reports[bucket];
  const reads = inventories[bucket];
  const model = useReportModel(tenants, runs ?? emptyRuns, category, version);
  const selected = version && new Set(version.checks);

  function saveReports(tenant: Customer, names: Category[], data: ReadResult, runId: string, mailbox = data) {
    setReports(previous => {
      const next = recordReports(previous[bucket] ?? {}, tenant, names, data, runId);
      return { ...previous, [bucket]: mailbox === data ? next : recordReports(next, tenant, ["Mailbox capacity"], mailbox, runId) };
    });
  }

  function saveInventory(id: string, checks: InventoryCheck[], data: CheckInventory, runId: string) {
    setInventories(previous => {
      const current = previous[bucket];
      const next = { ...current?.[id] };
      const snapshot = { ...data, runId };
      for (const check of checks) next[check] = snapshot;
      return { ...previous, [bucket]: { ...current, [id]: next } };
    });
  }

  function tenantRows(tenant: Customer, snapshot: (check: InventoryCheck) => CheckInventory | undefined, issue?: string) {
    if (!available) return [];
    const rows = assessTenant(tenant, snapshot, issue, model.groups);
    return rows.flatMap((row): Assessment[] => {
      const name = row.target as Category;
      const rule = row.check ? inventoryChecks[row.check] : reportChecks.get(name);
      if (!rule || selected && !selected.has(rule.id)) return [];
      const check = row.check && reads?.[tenant.id]?.[row.check];
      const severity = version?.overrides[rule.id]?.severity;
      const sources = row.check ? [] : sourcesFor([name]);
      return [{
        ...row,
        key: version ? [tenant.id, bucket, rule.id].join("/") : row.key,
        runId: row.check ? check && check.at === row.at ? check.runId : undefined : runs?.[tenant.id]?.[name]?.runId,
        action: row.action && row.action.severity !== "Unrated" && severity ? { ...row.action, severity } : row.action,
        baseline: {
          id: "axis-rules", version: rulesVersion, name: "Axis rules", evaluatorVersion: rulesEvaluatorVersion, reviewed: "",
          controlId: rule.id, revision: rulesVersion, sources, workload: rule.workload, purpose: rule.purpose,
          scope: rule.source, access: "", references: [], mappings: [rule.id],
          custom: version && {
            id: version.id, name: version.name, version: version.version, savedAt: version.savedAt, severity,
            exception: version.exceptions.find(e => e.controlId === rule.id && e.tenantId.toLowerCase() === tenant.id.toLowerCase()),
          },
        },
      }];
    });
  }

  function checks(standard: Assessment[]) {
    if (!available) return { core: [], rows: [] };
    const core = coreRows(tenants, results, version);
    const rows = criteria === coreKey ? core : version || criteria === allChecksKey ? [...standard, ...core] : standard;
    return { core, rows };
  }

  return {
    profiles, version, model, reads, saveInventory, saveReports, tenantRows, checks,
    resetInventory: () => setInventories({}),
    saveCore: (rows: Assessment[]) => setResults(previous => recordCore(previous, rows)),
  };
}

const emptyRuns: ReportRuns = {};
