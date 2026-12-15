import type { RestorePlanItem } from "../types/clientContainer";
import type { PackApplyChangesResult } from "./tauri";

export function reviewedIds(items: RestorePlanItem[]): Record<string, string> {
  const ids: Record<string, string> = {};
  for (const item of items) {
    if (item.liveId) ids[item.key] = item.liveId;
  }
  return ids;
}

/** Replace a single failed row, retaining prior outcomes from the rest of the batch. */
export function mergeRetry<T extends PackApplyChangesResult>(previous: T, retry: PackApplyChangesResult): T {
  const replacement = retry.items[0];
  if (!replacement || retry.items.length !== 1 ||
      !previous.items.some((item) => item.key === replacement.key && item.status === "failed")) {
    throw new Error("Could not match the retry result. Compare again before continuing.");
  }
  return {
    ...previous,
    items: previous.items.map((item) => item.key === replacement.key
      ? { ...replacement, retryWithAssignments: item.retryWithAssignments }
      : item),
    added: previous.added + retry.added,
    updated: previous.updated + retry.updated,
    skipped: previous.skipped + retry.skipped,
    failed: previous.failed - 1 + retry.failed,
    warnings: [...new Set([...previous.warnings, ...retry.warnings])],
  };
}
