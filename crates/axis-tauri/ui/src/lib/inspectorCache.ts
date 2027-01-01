import type {
  AssignmentDraft,
  CompliancePolicyStatusReport,
  GraphObjectDetail,
  RemediationDeviceStatusReport,
} from "../types/inventory";

function key(kind: string, id: string): string {
  return `${kind}\0${id}`;
}

type InspectorEntry = {
  detail?: GraphObjectDetail;
  assignments?: AssignmentDraft[];
  run?: RemediationDeviceStatusReport;
  compliance?: CompliancePolicyStatusReport;
  expires: number;
};

const entries = new Map<string, InspectorEntry>();
const MAX_OBJECTS = 48;
const CACHE_MS = 15 * 60 * 1000;

function read(kind: string, id: string) {
  const k = key(kind, id);
  const entry = entries.get(k);
  if (entry && entry.expires <= Date.now()) {
    entries.delete(k);
    return;
  }
  return entry;
}

function store(kind: string, id: string, patch: Partial<InspectorEntry>) {
  const k = key(kind, id);
  const entry = read(kind, id) ?? { expires: Date.now() + CACHE_MS };
  entries.delete(k);
  entries.set(k, { ...entry, ...patch });
  if (entries.size > MAX_OBJECTS) entries.delete(entries.keys().next().value!);
}

export function clearInspectorCache(): void {
  entries.clear();
}

export function readCachedObjectDetail(
  kind: string,
  id: string,
): GraphObjectDetail | null {
  return read(kind, id)?.detail ?? null;
}

export function writeCachedObjectDetail(detail: GraphObjectDetail): void {
  store(detail.kind, detail.id, { detail });
}

export function readCachedAssignmentDrafts(
  kind: string,
  id: string,
): AssignmentDraft[] | null {
  return read(kind, id)?.assignments ?? null;
}

export function writeCachedAssignmentDrafts(
  kind: string,
  id: string,
  drafts: AssignmentDraft[],
): void {
  store(kind, id, { assignments: drafts });
}

export function readCachedRunStatus(
  kind: string,
  scriptId: string,
): RemediationDeviceStatusReport | null {
  return read(kind, scriptId)?.run ?? null;
}

export function writeCachedRunStatus(
  kind: string,
  scriptId: string,
  report: RemediationDeviceStatusReport,
): void {
  store(kind, scriptId, { run: report });
}

export function readCachedComplianceStatus(
  policyId: string,
): CompliancePolicyStatusReport | null {
  return read("compliancePolicy", policyId)?.compliance ?? null;
}

export function writeCachedComplianceStatus(
  policyId: string,
  report: CompliancePolicyStatusReport,
): void {
  store("compliancePolicy", policyId, { compliance: report });
}

export function clearCachedObject(kind: string, id: string): void {
  entries.delete(key(kind, id));
}

export function requestObjectRefresh(id: string): void {
  window.dispatchEvent(new CustomEvent("axis:graph-object-refresh", { detail: { id } }));
}
