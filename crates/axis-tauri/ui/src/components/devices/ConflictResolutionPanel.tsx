import { useEffect, useRef, useState } from "react";
import { useNativeDialogDismiss } from "../ui/useDialogDismiss";
import {
  conflictValue, findConflictPairs, inheritedSets, planSettings, policyKind, policyVersion, readPolicy,
  type ConflictPair, type LivePolicy,
} from "../../lib/conflictResolution";
import { assignmentFingerprint, summarizeAssignmentDraft } from "../../lib/assignmentSummary";
import { clearCachedObject, requestObjectRefresh } from "../../lib/inspectorCache";
import { READ_ONLY_WRITE_HINT, useReadOnly } from "../../lib/readOnly";
import {
  addSettingsToPolicy, assignObjectAssignments, configurationPolicyImpact, fetchGraphObjectDetail, loadAssignmentWorkspace,
  saveTextFile, searchDirectoryGroups, syncManagedDevice,
} from "../../lib/tauri";
import type { AssignmentDraft, AssignmentWorkspaceResponse, DevicePolicyState, ManagedDeviceDetail } from "../../types/inventory";
import { MultiPicker } from "../ui/MultiPicker";
import { IncludeExcludeToggle } from "../workbench/IncludeExcludeToggle";
import "../../styles/conflict-resolution.css";

type Props = {
  device: ManagedDeviceDetail;
  anchor: DevicePolicyState;
  initialKey?: string;
  onClose: (changed: boolean) => void;
};

const actions = {
  match: "Match the winning values",
  remove: "Remove settings from the other policy",
  exclude: "Exclude groups from the other policy",
  unassign: "Remove an inclusion from the other policy",
  filter: "Adjust an assignment filter",
};
type Action = keyof typeof actions;
type Review = {
  drafts?: AssignmentDraft[];
  edits?: ReturnType<typeof planSettings>;
  workspace: AssignmentWorkspaceResponse;
};

export function ConflictResolutionPanel({ device, anchor, initialKey, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [pairs, setPairs] = useState<ConflictPair[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [pairIndex, setPairIndex] = useState(0);
  const [policies, setPolicies] = useState<LivePolicy[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saved, setSaved] = useState("");
  const readOnly = useReadOnly();
  const [synced, setSynced] = useState(false);
  const pair = pairs[pairIndex];

  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setLoading(true);
    setPairs([]);
    setPolicies([]);
    setWarnings([]);
    setError("");
    setCounts({});
    configurationPolicyImpact().then((result) => {
      if (!signal.aborted) setCounts(result);
    }).catch(() => { /* Show unknown coverage when Intune has no report. */ });
    findConflictPairs(device, anchor, signal).then(({ pairs, warnings }) => {
      if (signal.aborted) return;
      setWarnings(warnings);
      setPairIndex(Math.max(0, pairs.findIndex((p) => p.rows.some((r) => r.key === initialKey))));
      setPairs(pairs);
      if (!pairs.length) setLoading(false);
    }).catch((err) => {
      if (!signal.aborted) { setError(String(err)); setLoading(false); }
    });
    return () => controller.abort();
  }, [anchor, device, initialKey, reload]);

  useEffect(() => {
    if (!pair) return;
    let cancelled = false;
    setLoading(true);
    setError("");
    Promise.all([readPolicy(anchor.id), readPolicy(pair.peer.id)])
      .then((result) => { if (!cancelled) setPolicies(result); })
      .catch((err) => { if (!cancelled) setError(String(err)); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [anchor.id, pair]);

  async function sync() {
    setBusy(true);
    setError("");
    try {
      const result = await syncManagedDevice(device.id);
      if (!result.ok || result.error) throw new Error(result.error || "Sync failed.");
      setSynced(true);
    } catch (err) { setError(String(err)); }
    finally { setBusy(false); }
  }

  const { requestDismiss, confirmation, dialogProps } = useNativeDialogDismiss(dialog, () => onClose(Boolean(saved)), dirty && !saved, busy);
  return (
    <dialog ref={dialog} className="axis-modal conflict-panel" aria-labelledby="resolve-title"
      {...dialogProps}>
      {confirmation}
      <header>
        <div>
          <span className="muted">{device.deviceName} · Settings Catalog</span>
          <h2 id="resolve-title">{saved ? "Pending verification" : "Resolve policy conflicts"}</h2>
        </div>
        <button className="axis-btn" disabled={busy} onClick={requestDismiss}>Close</button>
      </header>
      {saved ? (
        <div className="stack">
          <p role="status">{saved}</p>
          <p>Intune may continue to report the conflict until the next check-in. Refresh the device to verify the result.</p>
          <button className="axis-btn" disabled={busy || synced || readOnly} onClick={sync}>
            {synced ? "Sync requested" : "Sync this device"}
          </button>
        </div>
      ) : (
        <>
          <div className="conflict-context">
            <strong>{anchor.displayName}</strong>
            <button className="axis-link" disabled={busy} onClick={() => setReload(reload + 1)}>Refresh</button>
          </div>
          {warnings.map((warning, i) => <p className="axis-alert axis-alert-warning" key={i}>{warning}</p>)}
          {pairs.length > 1 && (
            <label>Compare with
              <select className="axis-input" disabled={busy} value={pairIndex} onChange={(e) => {
                setPolicies([]); setPairIndex(Number(e.target.value));
              }}>
                {pairs.map((p, i) => <option key={p.peer.id} value={i}>{p.peer.displayName} ({p.rows.length})</option>)}
              </select>
            </label>
          )}
          {loading ? <p role="status">Checking device conflicts and current policy settings…</p>
            : !pair && !error ? <p>No matching pair of editable Settings Catalog policies was found.</p> : null}
          {pair && policies.length === 2 && !loading && (
            <ResolutionEditor key={pair.peer.id} device={device} policies={policies} pair={pair}
              initialKey={initialKey} counts={counts} busy={busy} setBusy={setBusy} setDirty={setDirty} onSaved={setSaved} />
          )}
        </>
      )}
      {error && <p role="alert" className="axis-alert axis-alert-danger">{error}</p>}
    </dialog>
  );
}

function ResolutionEditor({ device, policies, pair, initialKey, counts, busy, setBusy, setDirty, onSaved }: {
  device: ManagedDeviceDetail;
  policies: LivePolicy[];
  pair: ConflictPair;
  initialKey?: string;
  counts: Record<string, number>;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  setDirty: (dirty: boolean) => void;
  onSaved: (message: string) => void;
}) {
  const readOnly = useReadOnly();
  const [winnerIndex, setWinnerIndex] = useState(0);
  const [action, setAction] = useState<Action>("match");
  const [keys, setKeys] = useState<string[]>(initialKey ? [initialKey] : []);
  const [workspace, setWorkspace] = useState<AssignmentWorkspaceResponse>();
  const [setLabels, setSetLabels] = useState<string[]>([]);
  const [groupIds, setGroupIds] = useState<string[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [assignment, setAssignment] = useState(-1);
  const [filterId, setFilterId] = useState("");
  const [filterMode, setFilterMode] = useState<"include" | "exclude">("exclude");
  const [review, setReview] = useState<Review>();
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const [error, setError] = useState("");
  const winner = policies[winnerIndex];
  const target = policies[1 - winnerIndex];
  const selected = pair.rows.filter((row) => keys.includes(row.key));
  const settingsAction = action === "match" || action === "remove";
  const keysChanged = initialKey ? keys.length !== 1 || keys[0] !== initialKey : keys.length > 0;
  const dirty = !!review || winnerIndex !== 0 || action !== "match" || keysChanged ||
    groupIds.length > 0 || assignment !== -1 || !!filterId || filterMode !== "exclude";
  useEffect(() => {
    setDirty(dirty);
    return () => setDirty(false);
  }, [dirty, setDirty]);
  const incompatible = selected.some((row) => row.ids[0] !== row.ids[1]);
  const inherited = inheritedSets(target).length > 0;
  const groupOptions = [...device.deviceGroups, ...device.userGroups].map((g) => ({
    id: g.id, label: g.displayName, detail: g.membershipKind + " membership",
  }));

  useEffect(() => {
    if (review) {
      reviewHeading.current?.focus();
      reviewHeading.current?.closest("dialog")?.scrollTo(0, 0);
    }
  }, [review]);

  useEffect(() => {
    let cancelled = false;
    setWorkspace(undefined);
    setError("");
    setGroupIds([]);
    setAssignment(-1);
    setFilterId("");
    setSetLabels([]);
    const sets = inheritedSets(target);
    const shared = inheritedSets(winner);
    Promise.all(sets.map(async (id) => {
      const { detail } = await fetchGraphObjectDetail("policySet", id).catch(() => ({ detail: null }));
      const items = detail?.extras?.items;
      return [detail?.title || id, Array.isArray(items) ? items.length + " items" : "",
        shared.includes(id) ? "includes both policies" : ""].filter(Boolean).join(" · ");
    })).then((labels) => { if (!cancelled) setSetLabels(labels); });
    loadAssignmentWorkspace(policyKind, target.assignments, null, !inherited).then((value) => {
      if (cancelled) return;
      if (value.error) setError(value.error);
      else if (value.drafts.length !== target.assignments.length) setError("Could not verify all assignment targets.");
      else setWorkspace(value);
    }).catch((err) => { if (!cancelled) setError(String(err)); });
    return () => { cancelled = true; };
  }, [target, winner, inherited]);

  function prepare() {
    if (!workspace) return;
    setError("");
    try {
      if (JSON.stringify(target.settings.map((r) => r.settingInstance)).match(/"@odata.type":"[^"]*secret/i)) {
        throw new Error("This policy contains a secret that cannot be backed up here. Use its policy editor.");
      }
      if (settingsAction) {
        if (!selected.length) throw new Error("Select at least one conflict.");
        const edits = planSettings(winner, target, selected, winnerIndex, action === "remove");
        setReview({ edits, workspace });
      } else {
        if (inherited || !workspace.capabilities.writable) throw new Error("This policy does not support direct assignment changes.");
        const drafts = [...workspace.drafts];
        if (action === "exclude") {
          if (!groupIds.length) throw new Error("Select a group to exclude.");
          for (const id of groupIds) {
            if (drafts.some((d) => d.groupId?.toLowerCase() === id.toLowerCase())) {
              throw new Error("This group is already assigned. Review the existing inclusion or exclusion.");
            }
            drafts.push({ targetKind: "exclusionGroup", groupId: id, groupName: names[id] });
          }
        } else {
          const draft = drafts[assignment];
          if (!draft || draft.targetKind === "exclusionGroup") throw new Error("Select an inclusion.");
          if (action === "unassign") drafts.splice(assignment, 1);
          else {
            const filter = workspace.filters.find((f) => f.id === filterId);
            drafts[assignment] = { ...draft, filterId: filter?.id, filterName: filter?.displayName,
              filterMode: filter ? filterMode : undefined };
          }
        }
        if (assignmentFingerprint(drafts) === assignmentFingerprint(workspace.drafts)) throw new Error("No assignment changes.");
        setReview({ drafts, workspace });
      }
    } catch (err) { setError(String(err)); }
  }

  async function apply() {
    if (readOnly || busy || !review) return;
    setBusy(true);
    setError("");
    try {
      const backup = await saveTextFile({
        title: "Save the original policy and assignments before applying",
        suggestedName: "axis-before-resolution-" + target.id + ".json",
        contents: JSON.stringify({ object: target.object, settings: target.settings.map(({ settingInstance }) => ({ settingInstance })),
          assignments: target.assignments }, null, 2),
      });
      if (!backup) return;
      const current = await Promise.all(policies.map((p) => readPolicy(p.id)));
      if (current.some((p, i) => policyVersion(p) !== policyVersion(policies[i]))) {
        throw new Error("A policy changed after review. Refresh and review again.");
      }
      if (review.drafts) {
        const result = await assignObjectAssignments({ kind: policyKind, id: target.id, drafts: review.drafts });
        if (!result.ok || result.error) throw new Error(result.error || "Assignment update failed.");
      } else if (review.edits) {
        const result = await addSettingsToPolicy(target.id, review.edits.settings, review.edits.removals);
        if (result.error || !result.policy) throw new Error(result.error || "Policy update failed.");
      }
      clearCachedObject(policyKind, target.id);
      requestObjectRefresh(target.id);
      onSaved("Updated " + target.title + ". Original policy saved to " + backup);
    } catch (err) { setError(String(err)); }
    finally { setBusy(false); }
  }

  return (
    <div className="stack">
      {review ? (
        <>
          <h3 ref={reviewHeading} tabIndex={-1}>Review impact</h3>
          <strong>{actions[action]}</strong>
          <div>Unchanged · {winner.title} <small className="muted">{winner.id}</small></div>
          <div>Updating · {target.title} <small className="muted">{target.id}</small></div>
          <div className="axis-alert axis-alert-warning">
            {review.drafts
              ? "Assignment changes apply to the entire policy, including all " + target.settings.length + " top-level settings."
              : "This change applies to everyone targeted by the policy, including other devices."}
            {" "}Current reported device count · {counts[target.id] ?? "Unknown"}. Actual impact depends on group membership and filters.
          </div>
          {review.drafts && !review.drafts.some((d) => d.targetKind !== "exclusionGroup") &&
            <strong className="axis-alert axis-alert-danger">This will remove the last inclusion. The policy will have no included targets.</strong>}
          <AssignmentList title="Current assignments" drafts={review.workspace.drafts} />
          {review.drafts && <AssignmentList title="Proposed assignments" drafts={review.drafts} />}
          {review.drafts && action === "exclude" && <p>
            {groupIds.some((id) => groupOptions.some((g) => g.id === id))
              ? "A selected group appears in the device or user memberships. Verify the inclusion and exclusion target the same scope."
              : "No selected group appears in the loaded memberships. This exclusion may leave this device in conflict."}
          </p>}
          {review.drafts && action === "filter" && <p>{workspace?.filters.find((f) => f.id === filterId)?.rule ||
            (filterId ? "Filter rule unavailable" : "Removing the filter may expand coverage.")}</p>}
          {review.edits && <p>{selected.length} selected · Changes include dependent values. Review the full setting data below.</p>}
        </>
      ) : (
        <>
          <label>Winning policy · stays unchanged
            <select className="axis-input" value={winnerIndex} onChange={(e) => {
              setWinnerIndex(Number(e.target.value));
              if (!settingsAction) setAction("match");
            }}>
              {policies.map((p, i) => <option key={p.id} value={i}>{p.title}</option>)}
            </select>
          </label>
          <label>Action on {target.title}
            <select className="axis-input" value={action} onChange={(e) => { setAction(e.target.value as Action); setError(""); }}>
              {Object.entries(actions).map(([id, label]) =>
                <option key={id} value={id} disabled={inherited && id !== "match" && id !== "remove"}>{label}</option>)}
            </select>
          </label>
          {!settingsAction && workspace && (
            <>
              <p className="axis-alert axis-alert-warning">Assignment changes affect every setting in this policy.</p>
              <AssignmentList title="Current assignments" drafts={workspace.drafts} />
              {action === "exclude" ? (
                <MultiPicker label="Exclude groups" value={groupIds} names={names} local={groupOptions}
                  onName={(option) => setNames((prev) => ({ ...prev, [option.id]: option.label }))}
                  onChange={setGroupIds} search={async (query) => {
                    const result = await searchDirectoryGroups(query);
                    if (result.error) { setError(result.error); return []; }
                    return result.groups.map((g) => ({ id: g.id, label: g.displayName, detail: g.membership }));
                  }} />
              ) : (
                <label>Inclusion
                  <select className="axis-input" value={assignment} onChange={(e) => setAssignment(Number(e.target.value))}>
                    <option value={-1}>Select an inclusion</option>
                    {workspace.drafts.map((d, i) => d.targetKind !== "exclusionGroup" &&
                      <option value={i} key={i}>{summarizeAssignmentDraft(d)}</option>)}
                  </select>
                </label>
              )}
              {action === "filter" && (
                <>
                  {workspace.filtersError && <p role="alert">{workspace.filtersError}</p>}
                  <label>Filter
                    <select className="axis-input" value={filterId} onChange={(e) => setFilterId(e.target.value)}>
                      <option value="">No filter</option>
                      {workspace.filters.map((f) => <option key={f.id} value={f.id}>{f.displayName} · {f.platform}</option>)}
                    </select>
                  </label>
                  {filterId && <IncludeExcludeToggle value={filterMode} onChange={setFilterMode}
                    includeLabel="Include matching devices" excludeLabel="Exclude matching devices" />}
                </>
              )}
            </>
          )}
        </>
      )}
      {inherited && <div className="axis-alert axis-alert-warning">
        Assignments are inherited. An exclusion on a policy set affects every item in that set.
        <ul>{(setLabels.length ? setLabels : inheritedSets(target)).map((label, i) => <li key={i}>{label}</li>)}</ul>
      </div>}
      {settingsAction && (
        <>
          {!review && <label><input type="checkbox" checked={selected.length === pair.rows.length}
            onChange={(e) => setKeys(e.target.checked ? pair.rows.map((r) => r.key) : [])} /> Select all · {selected.length} of {pair.rows.length}</label>}
          <div className="conflict-comparison">
            <div className="conflict-values"><strong>Current · {target.title}</strong><strong>{review ? "Proposed" : "Winner · " + winner.title}</strong></div>
            {(review ? selected : pair.rows).map((row) => (
              <div key={row.key} className="conflict-row">
                <label>
                  {!review && <input type="checkbox" checked={keys.includes(row.key)}
                    onChange={(e) => setKeys(e.target.checked ? [...keys, row.key] : keys.filter((k) => k !== row.key))} />}
                  <strong> {row.name}</strong>
                </label>
                <div className="conflict-values">
                  <span>{conflictValue(target, row.ids[1 - winnerIndex]) ?? "Unavailable"}</span>
                  <span>{review && action === "remove" && <strong>Removed from target · winner retains<br /></strong>}
                    {conflictValue(winner, row.ids[winnerIndex]) ?? "Unavailable"}</span>
                </div>
              </div>
            ))}
          </div>
          {action === "match" && incompatible &&
            <p className="axis-alert axis-alert-warning">Different setting definitions. To keep only the winning policy in control, choose removal.</p>}
        </>
      )}
      {review?.edits && <details>
        <summary>Full setting changes · JSON</summary>
        <pre className="export-json">{JSON.stringify({
          before: target.settings.map((s) => s.settingInstance as Record<string, unknown>).filter((instance) =>
            review.edits!.removals.includes(String(instance.settingDefinitionId)) ||
            review.edits!.settings.some((edit) => edit.settingDefinitionId === instance.settingDefinitionId)),
          after: review.edits.settings,
          removedDefinitionIds: review.edits.removals,
        }, null, 2)}</pre>
      </details>}
      {readOnly && <p>{READ_ONLY_WRITE_HINT}</p>}
      {error && <p role="alert" className="axis-alert axis-alert-danger">{error}</p>}
      {review && <p className="muted">Choose a secure location for the original policy JSON. Cancelling the file dialog leaves the tenant unchanged.</p>}
      <footer>
        {review ? <>
          <button className="axis-btn" disabled={busy} onClick={() => { setReview(undefined); setError(""); }}>Back</button>
          <button type="button" className="axis-btn axis-btn-primary" disabled={busy || readOnly} onClick={apply}>{busy ? "Applying…" : "Save backup and apply"}</button>
        </> : (
          <button type="button" className="axis-btn axis-btn-primary" onClick={prepare}
            disabled={!workspace || (settingsAction && !selected.length) || (action === "match" && incompatible)}>
            Review impact
          </button>
        )}
      </footer>
    </div>
  );
}

function AssignmentList({ drafts, title }: { drafts: AssignmentDraft[]; title: string }) {
  return <div><strong>{title}</strong>
    {drafts.length ? <ul>{drafts.map((d, i) => <li key={i}>{summarizeAssignmentDraft(d)} {d.groupId && <small className="muted">{d.groupId}</small>}</li>)}</ul> : <p>None</p>}
  </div>;
}
