import { useEffect, useMemo, useState } from "react";
import { useSessionRequest } from "../../hooks/useSessionRequest";
import { fromPolicySet, summarizeAssignmentDraft } from "../../lib/assignmentSummary";
import { clearCachedObject, requestObjectRefresh } from "../../lib/inspectorCache";
import { hasUnsavedInspectorChanges } from "../../lib/inspectorDrafts";
import { useReadOnly } from "../../lib/readOnly";
import { fetchGraphObjectDetail, loadAssignmentWorkspace, removePolicySetMember } from "../../lib/tauri";

type Row = Record<string, unknown>;
type Props = {
  kind: string;
  id: string;
  title: string;
  assignments: Row[];
  disabled?: boolean;
  onRemoved?: () => void;
};

export function PolicySetAssignments(props: Props) {
  const groups = useMemo(() => {
    const sets = new Map<string, Row[]>();
    for (const row of props.assignments.filter(fromPolicySet)) {
      const id = String(row.sourceId ?? "").trim().toLowerCase();
      sets.set(id, [...(sets.get(id) ?? []), row]);
    }
    return [...sets];
  }, [props.assignments]);

  return groups.map(([setId, rows]) => (
    <SetSource key={`${props.id}:${setId}`} {...props} setId={setId} assignments={rows} />
  ));
}

function SetSource({ kind, id, title, setId, assignments, disabled, onRemoved }: Props & { setId: string }) {
  const readOnly = useReadOnly();
  const begin = useSessionRequest();
  const [name, setName] = useState("");
  const [impact, setImpact] = useState<string[]>([]);
  const [labels, setLabels] = useState<string[]>([]);
  const [membership, setMembership] = useState<Parameters<typeof removePolicySetMember>[0] | null>(null);
  const [review, setReview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [removed, setRemoved] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const current = begin();
    setReview(false);
    setMembership(null);
    setName("");
    setError("");
    setLabels([]);
    void (async () => {
      const workspace = await loadAssignmentWorkspace(kind, assignments);
      if (!current()) return;
      const summaries = workspace.drafts.map((draft) => summarizeAssignmentDraft(draft, { supportsIntent: kind === "mobileApp" }));
      setLabels(summaries);
      if (!setId) throw new Error("Graph did not identify the source set. Refresh the policy to check again.");
      const { detail, error } = await fetchGraphObjectDetail("policySet", setId);
      if (!current()) return;
      if (error || !detail) throw new Error(error || "Could not load the source policy set.");
      setName(detail.title);
      const items = detail.extras?.items;
      const members = Array.isArray(items) ? items.filter((item) => String(item?.payloadId).toLowerCase() === id.toLowerCase()) : [];
      const lastModified = detail.object.lastModifiedDateTime;
      if (members.length !== 1 || !members[0].id || typeof lastModified !== "string" ||
          detail.warnings.some((warning) => warning.startsWith("Assignments:"))) {
        throw new Error("Cannot verify membership or targets. Refresh before removing this policy.");
      }
      const targets = detail.assignments.map((row) => row.target);
      const sameTargets = targets.length === assignments.length && targets.every((target, index) =>
        JSON.stringify(target) === JSON.stringify(assignments[index].target));
      const impact = sameTargets ? summaries : (await loadAssignmentWorkspace("policySet", detail.assignments))
        .drafts.map((draft) => summarizeAssignmentDraft(draft));
      if (!current()) return;
      if (!targets.length || impact.length !== targets.length) {
        throw new Error("Cannot verify all policy set targets. Refresh before removing this policy.");
      }
      setMembership({ setId, payloadId: id, itemId: members[0].id, lastModified, targets });
      setImpact(impact);
    })().catch((err) => { if (current()) setError(String(err)); });
  }, [begin, kind, id, setId, assignments]);

  async function remove() {
    if (readOnly || disabled || busy || !membership) return;
    if (hasUnsavedInspectorChanges()) {
      setError("Save or discard your pending edits before removing this membership.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await removePolicySetMember(membership);
      setRemoved(true);
      clearCachedObject("policySet", setId);
      clearCachedObject(kind, id);
      requestObjectRefresh(setId);
      requestObjectRefresh(id);
      onRemoved?.();
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  }

  if (removed) return <p role="status">Removed from {name}. Intune may take a moment to update assignments.</p>;
  return (
    <section className="stack" data-dismiss-busy={busy} style={{ marginTop: "0.85rem", gap: "0.5rem" }}>
      <div className="device-toolbar">
        <strong><span className="axis-pill">Policy set</span> {name || setId || "Source unavailable"}</strong>
        {!readOnly && !review && <button type="button" className="axis-btn" disabled={disabled || !membership}
          title={disabled ? "Finish your direct assignment changes first." : undefined}
          onClick={() => setReview(true)}>Remove from policy set</button>}
      </div>
      <ul className="assignment-rows">
        {assignments.map((row, index) => <li className="assignment-row" key={String(row.id || index)}>
          {labels.length === assignments.length ? labels[index] : String((row.target as Row)?.groupId || "Inherited assignment")}
        </li>)}
      </ul>
      {error && <div role="alert" className="axis-alert axis-alert-danger">{error}</div>}
      {review && membership && <div className="axis-alert axis-alert-warning">
        Remove <strong>{title}</strong> from <strong>{name}</strong>? This removes the policy from the whole set, including these targets.
        <ul>{impact.map((label, i) => <li key={i}>{label}</li>)}</ul>
        <p>The policy, its direct assignments, other set memberships and the set’s group assignments stay in place.</p>
        <div className="device-actions">
          <button type="button" className="axis-btn" disabled={busy} onClick={() => setReview(false)}>Cancel</button>
          <button type="button" className="axis-btn axis-btn-danger" disabled={busy || readOnly || disabled}
            onClick={() => void remove()}>{busy ? "Removing…" : "Confirm removal"}</button>
        </div>
      </div>}
    </section>
  );
}
