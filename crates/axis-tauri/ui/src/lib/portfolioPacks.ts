import type { RestorePlanItem } from "../types/clientContainer";
import type { PackComparePlan } from "./tauri";

export type PortfolioPack = { id: string; name: string; root: string; keys: string[] };
export type PackResult = {
  matched: number; different: number; missing: number; held: number;
  plan: PackComparePlan;
  clientId: string;
};
export type PackCoverage = {
  id: string; name: string; at: string;
  compared: Record<string, PackResult>;
  errors: Record<string, string>;
};

const storageKey = "axis.portfolio.packs.v1";

export function readPortfolioPacks(): PortfolioPack[] {
  const rows: PortfolioPack[] = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
  const valid = (value: unknown) => typeof value === "string" && !!value.trim();
  if (!Array.isArray(rows) || !rows.every(row => row && valid(row.id) && valid(row.name) && valid(row.root) &&
    Array.isArray(row.keys) && row.keys.length && row.keys.every(valid) && new Set(row.keys).size === row.keys.length)) {
    throw new Error("Axis could not read the policy pack definitions on this device.");
  }
  return rows;
}

export function savePortfolioPacks(rows: PortfolioPack[]) {
  localStorage.setItem(storageKey, JSON.stringify(rows));
}

export function packOutcome(item: RestorePlanItem) {
  if (item.status === "identical") return "Matched";
  if (item.status === "willAdd") return "Missing";
  if (item.status === "settingsDiffer" && item.liveId) return "Different";
  return "Held";
}

export function assignmentStatus(item: RestorePlanItem) {
  if (!item.assignmentReview) return "";
  const { expected, live } = item.assignmentReview;
  if (!item.liveId) return "New policy will be unassigned";
  if (!live || !expected) return "Review targets";
  return expected.length === live.length && expected.every(t => live.includes(t)) ? "Targets match" : "Targets differ";
}

export function assignmentSummary(item: RestorePlanItem) {
  if (!item.assignmentReview) return "";
  const { expected, live } = item.assignmentReview;
  const describe = (targets: string[] | null) => targets === null ? "unknown" :
    targets.map(t => t === "allUsers" ? "All users" : t === "allDevices" ? "All devices" : "Group " + t).join(", ") || "unassigned";
  return assignmentStatus(item) + " · Pack " + describe(expected) + (item.liveId ? " · Live " + describe(live) : "");
}

export function summarizePlan(plan: PackComparePlan, clientId: string): PackResult {
  const result = { matched: 0, different: 0, missing: 0, held: 0, plan, clientId };
  for (const item of plan.items) {
    switch (packOutcome(item)) {
      case "Matched": result.matched++; break;
      case "Different": result.different++; break;
      case "Missing": result.missing++; break;
      case "Held": result.held++; break;
    }
  }
  return result;
}
