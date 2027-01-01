import { STALE_DEVICE_DAYS } from "../types/glance";
import { categories, reportSources, type Category, type ReportDefinition } from "./reportCatalog";

export type Purpose = ReportDefinition["purpose"];
export type InventoryCheck = "encryption" | "compliance" | "sync" | "policies" | "conflicts";
export type TenantCheck = Pick<ReportDefinition, "id" | "purpose" | "source" | "expected" | "guidance"> & {
  title: string; workload: string;
};

// Stored profiles refer to stable check IDs, never a report's display name.
export const rulesVersion = "1.0.0";
export const rulesEvaluatorVersion = "1.0.2";
export const inventoryChecks: Record<InventoryCheck, TenantCheck> = {
  encryption: {
    id: "AX-INV-ENCRYPTION", title: "Device encryption", workload: "Intune", purpose: "Security",
    source: "Managed device inventory", expected: "All managed devices report encryption.",
    guidance: "Unencrypted means the device reported encryption is off. Unreported means its encryption status is unknown. Check the last sync for those devices separately.",
  },
  compliance: {
    id: "AX-INV-COMPLIANCE", title: "Device compliance", workload: "Intune", purpose: "Security",
    source: "Managed device inventory", expected: "Every managed device reports compliant.",
    guidance: "Review noncompliant devices and resolve errors or pending evaluations before reassessing.",
  },
  sync: {
    id: "AX-INV-SYNC", title: "Device check-in", workload: "Intune", purpose: "Operations",
    source: "Managed device inventory", expected: "Last sync within " + STALE_DEVICE_DAYS + " days.",
    guidance: "Check whether devices with old or missing sync dates are still in service.",
  },
  policies: {
    id: "AX-INV-POLICIES", title: "Compliance policy presence", workload: "Intune", purpose: "Operations",
    source: "Compliance policy inventory", expected: "At least one compliance policy exists.",
    guidance: "Check platform coverage and assignments separately. Presence alone does not establish enforcement.",
  },
  conflicts: {
    id: "AX-INV-CONFLICTS", title: "Policy conflicts", workload: "Intune", purpose: "Operations",
    source: "Intune conflict summary", expected: "No reported configuration conflicts.",
    guidance: "Compare settings and review overlapping assignments before changing policy values.",
  },
};

export const reportChecks = new Map<Category, TenantCheck>(categories.map(title => {
  const { id, area, purpose, source, expected, guidance } = reportSources[title];
  return [title, { id, title, workload: area, purpose, source, expected, guidance }];
}));
export const tenantChecks = [...Object.values(inventoryChecks), ...reportChecks.values()];
export const tenantCheckIds = new Set(tenantChecks.map(c => c.id));
if (tenantCheckIds.size !== tenantChecks.length) throw new Error("Duplicate Axis rule ID.");
