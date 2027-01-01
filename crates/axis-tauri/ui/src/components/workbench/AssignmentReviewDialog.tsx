import { useEffect, useState } from "react";
import { assignmentFingerprint, fromPolicySet, summarizeAssignmentDraft } from "../../lib/assignmentSummary";
import { readAssignmentsForEdit, loadAssignmentWorkspace } from "../../lib/tauri";
import type { AssignmentDraft, DirectoryGroup } from "../../types/inventory";
import { ModalBackdrop, ModalClose } from "../ui/ModalBackdrop";

/** Graph accepts the full list for each object. */
export type AssignmentDiff = {
  added: AssignmentDraft[];
  removed: AssignmentDraft[];
  changed: Array<{ before: AssignmentDraft; after: AssignmentDraft }>;
  kept: number;
};

function identity(draft: AssignmentDraft): string {
  return `${draft.intent ?? ""}:${draft.targetKind}:${draft.groupId?.toLowerCase() ?? ""}`;
}

export const assignmentMethods = {
  add: "Add missing assignments",
  update: "Update existing assignments",
  swap: "Replace a group",
  replace: "Replace all assignments",
};

export type AssignmentMethod = keyof typeof assignmentMethods;
export type GroupReplacement = { from: DirectoryGroup; to: DirectoryGroup };

function bulkAssignments(
  current: AssignmentDraft[], requested: AssignmentDraft[], method: AssignmentMethod, swap?: GroupReplacement,
) {
  if (method === "replace") return requested;
  if (method === "swap") {
    if (!swap || swap.from.id.toLowerCase() === swap.to.id.toLowerCase()) {
      throw new Error("Select two different groups.");
    }
    const { from, to } = swap;
    const matches = (row: AssignmentDraft) => row.groupId?.toLowerCase() === from.id.toLowerCase();
    if (!current.some(matches)) return current;
    if (current.some((row) => row.groupId?.toLowerCase() === to.id.toLowerCase())) {
      throw new Error(`${to.displayName} is already assigned. Review this object separately.`);
    }
    return current.map((row) => matches(row)
      ? { ...row, groupId: to.id, groupName: to.displayName, groupMembership: to.membership }
      : row);
  }
  const merged = [...current];
  for (const draft of requested) {
    if (method === "update") {
      const matches = current.filter((row) => draft.groupId
        ? row.groupId?.toLowerCase() === draft.groupId.toLowerCase()
        : row.targetKind === draft.targetKind);
      if (matches.length > 1) throw new Error("Multiple assignments match this target. Edit this object separately.");
      if (matches.length) merged[current.indexOf(matches[0])] = draft;
      continue;
    }
    if (merged.some((item) => identity(item) === identity(draft))) continue;
    if (draft.groupId && merged.some((item) => item.groupId?.toLowerCase() === draft.groupId?.toLowerCase())) {
      throw new Error(`${draft.groupName || draft.groupId} already has a different assignment. Review its inclusion, exclusion or intent separately.`);
    }
    merged.push(draft);
  }
  return merged;
}

export function assignmentVersion(assignments: Record<string, unknown>[]) {
  return JSON.stringify(assignments.map((row) => JSON.stringify(row)).sort());
}

export function diffAssignments(before: AssignmentDraft[], after: AssignmentDraft[]): AssignmentDiff {
  const beforeById = new Map(before.map((draft) => [identity(draft), draft]));
  const afterIds = new Set(after.map(identity));
  const diff: AssignmentDiff = { added: [], removed: [], changed: [], kept: 0 };
  for (const draft of after) {
    const previous = beforeById.get(identity(draft));
    if (!previous) diff.added.push(draft);
    else if (assignmentFingerprint([previous]) !== assignmentFingerprint([draft]))
      diff.changed.push({ before: previous, after: draft });
    else diff.kept += 1;
  }
  diff.removed = before.filter((draft) => !afterIds.has(identity(draft)));
  return diff;
}

const isBroad = (draft: AssignmentDraft) =>
  draft.targetKind === "allUsers" || draft.targetKind === "allDevices";

/** Adding groups to one object saves straight away. Anything that removes, rewrites, or broadens is reviewed. */
export function assignmentChangeNeedsReview(diff: AssignmentDiff): boolean {
  return diff.removed.length > 0 || diff.changed.length > 0 || diff.added.some(isBroad);
}

export type ReviewedTarget = {
  id: string;
  title: string;
  odataType?: string | null;
  drafts: AssignmentDraft[];
  version?: string;
};

type TargetReview = {
  id: string;
  title: string;
  plan?: ReviewedTarget;
  inherited?: number;
  diff: AssignmentDiff | null;
  error: string | null;
};

export function AssignmentReviewDialog({
  kind,
  objectOdataType,
  targets,
  drafts,
  baseline,
  method,
  swap,
  supportsIntent,
  supportsSchedule,
  busy,
  onCancel,
  onConfirm,
}: {
  kind: string;
  objectOdataType?: string | null;
  targets: Array<{ id: string; title: string; odataType?: string | null }>;
  drafts: AssignmentDraft[];
  /** Current assignments when there is one target; bulk saves read each object's own. */
  baseline: AssignmentDraft[] | null;
  method: AssignmentMethod;
  swap?: GroupReplacement;
  supportsIntent: boolean;
  supportsSchedule: boolean;
  busy: boolean;
  onCancel: () => void;
  onConfirm: (targets: ReviewedTarget[]) => void;
}) {
  const [reviews, setReviews] = useState<TargetReview[] | null>(
    baseline
      ? targets.map((target) => ({ ...target, plan: { ...target, drafts }, diff: diffAssignments(baseline, drafts), error: null }))
      : null,
  );

  useEffect(() => {
    if (baseline) return;
    setReviews(null);
    let cancelled = false;
    void (async () => {
      const results: TargetReview[] = [];
      // Small batches keep a large selection from tripping Graph throttling.
      for (let index = 0; index < targets.length; index += 4) {
        const chunk = targets.slice(index, index + 4);
        results.push(
          ...(await Promise.all(
            chunk.map(async (target): Promise<TargetReview> => {
              try {
                const { assignments, appType } = await readAssignmentsForEdit(kind, target.id);
                const odataType = appType ?? target.odataType ?? objectOdataType;
                const direct = assignments.filter((row) => !fromPolicySet(row));
                const workspace = await loadAssignmentWorkspace(kind, direct, odataType, true);
                if (workspace.error || !workspace.capabilities.writable) {
                  return { ...target, diff: null, error: workspace.error || "Assignments are read-only." };
                }
                const next = bulkAssignments(workspace.drafts, drafts, method, swap);
                const diff = diffAssignments(workspace.drafts, next);
                const plan = diff.added.length || diff.removed.length || diff.changed.length
                  ? { ...target, odataType, drafts: next, version: assignmentVersion(assignments) }
                  : undefined;
                return { ...target, plan, diff, inherited: assignments.length - direct.length, error: null };
              } catch (error) {
                return {
                  ...target,
                  diff: null,
                  error: error instanceof Error ? error.message : String(error),
                };
              }
            }),
          )),
        );
        if (cancelled) return;
      }
      if (!cancelled) setReviews(results);
    })();
    return () => {
      cancelled = true;
    };
  }, [method, swap, baseline, drafts, kind, objectOdataType, targets]);

  const summary = (draft: AssignmentDraft) => summarizeAssignmentDraft(draft, { supportsIntent, supportsSchedule, objectOdataType });
  const totals = (reviews ?? []).reduce(
    (sum, review) => ({
      removed: sum.removed + (review.diff?.removed.length ?? 0),
      added: sum.added + (review.diff?.added.length ?? 0),
      changed: sum.changed + (review.diff?.changed.length ?? 0),
      unknown: sum.unknown + (review.diff ? 0 : 1),
    }),
    { removed: 0, added: 0, changed: 0, unknown: 0 },
  );
  const broad = drafts.filter(isBroad);
  const clearing = method === "replace" && drafts.length === 0;
  const plans = reviews?.flatMap((review) => review.plan ? [review.plan] : []) ?? [];

  return (
    <ModalBackdrop onDismiss={onCancel} disabled={busy}>
      <div className="axis-modal axis-modal-wide object-action-pane" role="alertdialog" aria-modal="true">
        <div className="assignment-dialog-head">
          <div>
            <p className="axis-kicker">Review direct assignments</p>
            <h2>
              {clearing ? "Clear direct assignments" : assignmentMethods[method]} on {targets.length}{" "}
              {targets.length === 1 ? "object" : "objects"}?
            </h2>
          </div>
          <ModalClose />
        </div>
        <p style={{ margin: 0 }}>
          {method === "swap" && swap
            ? `Replace ${swap.from.displayName} (${swap.from.id}) with ${swap.to.displayName} (${swap.to.id}). Each assignment keeps its settings.`
            : method === "update"
            ? "Only existing matches receive the drafted settings. Other targets are unchanged."
            : method === "add"
            ? "Only missing targets will be added. Existing targets keep their filters, schedules and settings."
            : "Saving replaces each assignment list. Any target omitted from the draft will be removed."}
        </p>
        {broad.length > 0 ? (
          <div className="axis-alert axis-alert-warning">
            {broad.map((draft) => summary(draft)).join(" and ")} reaches every{" "}
            {broad.some((draft) => draft.targetKind === "allDevices") ? "device" : "user"} in the tenant.
          </div>
        ) : null}
        {reviews === null ? (
          <p className="muted">Reading current assignments for {targets.length} objects…</p>
        ) : (
          <>
            <p className="muted" style={{ margin: 0, fontSize: "0.8125rem" }}>
              {totals.removed} removed · {totals.added} added · {totals.changed} changed
              {totals.unknown ? ` · ${totals.unknown} need attention` : ""}
            </p>
            <div style={{ maxHeight: "50vh", overflow: "auto" }} className="stack">
              {reviews.map((review) => (
                <section key={review.id}>
                  <h3 style={{ margin: "0 0 0.3rem", fontSize: "0.85rem" }}>{review.title}</h3>
                  {Boolean(review.inherited) && <p className="muted">Inherited from policy sets · {review.inherited} unchanged</p>}
                  {review.error ? (
                    <p className="setting-field-error" style={{ margin: 0 }}>
                      {review.error} Retry or remove this object from the selection before saving.
                    </p>
                  ) : review.diff &&
                    review.diff.removed.length + review.diff.added.length + review.diff.changed.length === 0 ? (
                    <p className="muted" style={{ margin: 0, fontSize: "0.8125rem" }}>No change.</p>
                  ) : review.diff ? (
                    <ul style={{ margin: 0, paddingLeft: "1.1rem", fontSize: "0.8125rem" }}>
                      {review.diff.removed.map((draft) => (
                        <li key={`r-${summary(draft)}`} className="setting-field-error">
                          Remove · {summary(draft)}
                        </li>
                      ))}
                      {review.diff.changed.map(({ before, after }) => (
                        <li key={`c-${summary(after)}`}>
                          Change · {summary(before)} → {summary(after)}
                        </li>
                      ))}
                      {review.diff.added.map((draft) => (
                        <li key={`a-${summary(draft)}`}>Add · {summary(draft)}</li>
                      ))}
                      {review.diff.kept ? (
                        <li className="muted">{review.diff.kept} unchanged</li>
                      ) : null}
                    </ul>
                  ) : null}
                </section>
              ))}
            </div>
          </>
        )}
        <div className="object-action-footer">
          <span className="muted" style={{ fontSize: "0.75rem" }}>
            This save is recorded in Write activity, where it can be undone while undo is on in Settings.
          </span>
          <div className="device-actions">
            <ModalClose>Cancel</ModalClose>
            <button
              type="button"
              className={totals.removed > 0 || clearing ? "axis-btn axis-btn-danger" : "axis-btn axis-btn-primary"}
              disabled={busy || !plans.length || totals.unknown > 0}
              onClick={() => onConfirm(plans)}
            >
              {busy ? "Saving…" : clearing ? "Clear direct assignments" : assignmentMethods[method]}
            </button>
          </div>
        </div>
      </div>
    </ModalBackdrop>
  );
}
