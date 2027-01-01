import type { ReportSource } from "./tenantReports";

// These scopes remain opt-in at sign-in. Only the Read-only manifest includes the first group by default.
// https://learn.microsoft.com/en-us/graph/permissions-reference
type ReportPermission = { label: string; name: string; id: string; sources: ReportSource[] };

export const assessmentManifestPermissions: ReportPermission[] = [
  { label: "Identity risk", name: "IdentityRiskyUser.Read.All", id: "d04bb851-cb7c-4146-97c7-ca3e71baf56c", sources: ["riskyUsers"] },
  { label: "Defender incidents", name: "SecurityIncident.Read.All", id: "b9abcc4f-94fc-4457-9141-d20ce80ec952", sources: ["incidents"] },
  { label: "SharePoint sharing defaults", name: "SharePointTenantSettings.Read.All", id: "2ef70e10-5bfd-4ede-a5f6-67720500b258", sources: ["shareSettings"] },
  { label: "Microsoft 365 service health", name: "ServiceHealth.Read.All", id: "55896846-df78-47a7-aa94-8d3d4442ca7f", sources: ["serviceIssues"] },
  { label: "Purview audit searches across all services", name: "AuditLogsQuery.Read.All", id: "1d9e7ac3-0eca-442c-82f9-e92625af6e6d", sources: ["auditSearches"] },
];

export const reportPermissions: ReportPermission[] = [
  ...assessmentManifestPermissions,
  { label: "Windows 365 Cloud PCs", name: "CloudPC.Read.All", id: "5252ec4e-fd40-4d92-8c68-89dd1d3c6110", sources: ["cloudPcs", "cloudSettings", "cloudProvisioning"] },
];

export function matchesScope(scope: string, name: string) {
  return scope.replace(/^https:\/\/graph\.microsoft\.com\//i, "").toLowerCase() === name.toLowerCase();
}
