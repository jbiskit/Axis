import { useEffect, useMemo, useRef, useState } from "react";
import { PolicySetAssignments } from "./PolicySetAssignments";
import { BooleanToggle } from "./BooleanToggle";
import { AppAssignmentFields, appAssignmentError } from "./AppAssignmentFields";
import {
  assignmentFingerprint,
  fromPolicySet,
  assignmentTargetLabel,
  graphHasAllDevicesTarget,
  graphHasAllUsersTarget,
  summarizeAssignmentDraft,
} from "../../lib/assignmentSummary";
import {
  clampScheduleInterval,
  defaultRemediationSchedule,
  remediationScheduleIntervalLabel,
  remediationScheduleKindLabel,
  scheduleIntervalFieldLabel,
  scheduleIntervalMax,
  summarizeRemediationSchedule,
} from "../../lib/remediationSchedule";
import type {
  AssignmentDraft,
  AssignmentFilter,
  AssignmentFilterMode,
  AssignmentIntent,
  AssignmentTargetKind,
  DirectoryGroup,
  GroupMembershipKind,
  RemediationScheduleKind,
} from "../../types/inventory";
import {
  assignObjectAssignments,
  loadAssignmentWorkspace,
  readAssignmentsForEdit,
  searchDirectoryGroups,
} from "../../lib/tauri";
import { READ_ONLY_WRITE_HINT, useReadOnly } from "../../lib/readOnly";
import { CreateEntraGroupPanel } from "./CreateEntraGroupPanel";
import { IncludeExcludeToggle } from "./IncludeExcludeToggle";
import {
  AssignmentReviewDialog,
  assignmentChangeNeedsReview,
  assignmentMethods,
  assignmentVersion,
  diffAssignments,
  type AssignmentMethod,
  type GroupReplacement,
  type ReviewedTarget,
} from "./AssignmentReviewDialog";

type AssignmentRow = AssignmentDraft & { key: string; previousLocalTime?: boolean };

function toDraft({ key: _key, previousLocalTime: _previous, ...draft }: AssignmentRow): AssignmentDraft {
  return draft;
}

function withRemediationScheduleDefaults(
  draft: AssignmentDraft,
  supportsSchedule: boolean,
): AssignmentDraft {
  if (!supportsSchedule || draft.targetKind === "exclusionGroup") {
    return draft;
  }
  const kind = draft.runSchedule?.kind;
  const validKind =
    kind === "hourly" || kind === "daily" || kind === "runOnce" ? kind : "daily";
  if (draft.runSchedule && kind === validKind) {
    return draft;
  }
  return {
    ...draft,
    runRemediationScript: draft.runRemediationScript ?? true,
    runSchedule: draft.runSchedule
      ? { ...draft.runSchedule, kind: validKind }
      : defaultRemediationSchedule(),
  };
}

function rowKey(
  targetKind: AssignmentTargetKind,
  groupId?: string | null,
  intent?: AssignmentIntent | null,
): string {
  return `${intent ?? ""}:${targetKind}:${groupId ?? ""}`;
}

function draftsToRows(drafts: AssignmentDraft[]): AssignmentRow[] {
  return drafts.map((draft) => ({
    ...draft,
    key: rowKey(draft.targetKind, draft.groupId, draft.intent),
  }));
}

function membershipLabel(kind?: GroupMembershipKind | null): string | null {
  switch (kind) {
    case "assigned":
      return "Assigned";
    case "dynamicUser":
      return "Dynamic user";
    case "dynamicDevice":
      return "Dynamic device";
    case "dynamic":
      return "Dynamic";
    default:
      return null;
  }
}

function groupRowMode(
  rows: AssignmentRow[],
  groupId: string,
): "include" | "exclude" | null {
  const match = rows.find(
    (row) =>
      row.groupId === groupId &&
      (row.targetKind === "group" || row.targetKind === "exclusionGroup"),
  );
  if (!match) return null;
  return match.targetKind === "exclusionGroup" ? "exclude" : "include";
}

function membershipPillClass(kind?: GroupMembershipKind | null): string {
  switch (kind) {
    case "dynamicUser":
      return "axis-pill axis-pill-success";
    case "dynamicDevice":
      return "axis-pill axis-pill-warning";
    case "dynamic":
      return "axis-pill axis-pill-warning";
    default:
      return "axis-pill";
  }
}

function formatFilterOption(filter: AssignmentFilter): string {
  const bits = [filter.displayName];
  if (filter.platform) bits.push(filter.platform);
  return bits.join(" · ");
}

function summarize(rows: AssignmentRow[], supportsIntent: boolean, supportsSchedule: boolean, objectOdataType?: string | null): string {
  if (rows.length === 0) return "No assignments (clear all)";
  return rows
    .map((row) =>
      summarizeAssignmentDraft(row, { supportsIntent, supportsSchedule, objectOdataType }),
    )
    .join(" · ");
}

export type AssignmentEditorTarget = { id: string; title: string; odataType?: string | null };

export function AssignmentsEditor({
  kind,
  id,
  title,
  targets,
  assignments,
  objectOdataType,
  onSaved,
  draftMode = false,
  draftHint,
  onDraftChange,
}: {
  kind: string;
  id?: string;
  title: string;
  targets?: AssignmentEditorTarget[];
  assignments: Record<string, unknown>[];
  objectOdataType?: string | null;
  onSaved?: () => void;
  draftMode?: boolean;
  draftHint?: string;
  onDraftChange?: (drafts: AssignmentDraft[], writable: boolean, valid: boolean) => void;
}) {
  const readOnly = useReadOnly();
  const resolvedTargets = useMemo<AssignmentEditorTarget[]>(() => {
    if (targets && targets.length > 0) return targets;
    if (id) return [{ id, title }];
    return [];
  }, [targets, id, title]);
  const isBulk = resolvedTargets.length > 1;
  const [bulkMethod, setBulkMethod] = useState<AssignmentMethod>("add");
  const method = isBulk ? bulkMethod : "replace";
  const swapping = method === "swap";
  const [fromGroup, setFromGroup] = useState<DirectoryGroup>();
  const [toGroup, setToGroup] = useState<DirectoryGroup>();
  const appType = objectOdataType?.split(".").pop()?.replace(/^#/, "").toLowerCase() ?? "";
  const supportsAppSettings = kind === "mobileApp" &&
    ["win32lobapp", "win32catalogapp", "wingetapp", "windowsautoupdatecatalogapp"].includes(appType);
  const workspaceId = resolvedTargets.map((target) => target.id).join("\0");
  const assignmentsKey = useMemo(() => JSON.stringify(assignments ?? []), [assignments]);
  const onDraftChangeRef = useRef(onDraftChange);
  onDraftChangeRef.current = onDraftChange;
  const [rows, setRows] = useState<AssignmentRow[]>([]);
  const [baselineFingerprint, setBaselineFingerprint] = useState("");
  const [baselineDrafts, setBaselineDrafts] = useState<AssignmentDraft[]>([]);
  const [review, setReview] = useState<{
    drafts: AssignmentDraft[];
    baseline: AssignmentDraft[] | null;
    swap?: GroupReplacement;
  } | null>(null);
  const [filters, setFilters] = useState<AssignmentFilter[]>([]);
  const [filtersError, setFiltersError] = useState<string | null>(null);
  const [filtersLoading, setFiltersLoading] = useState(true);
  const [writable, setWritable] = useState(false);
  const [supportsIntent, setSupportsIntent] = useState(false);
  const [supportsSchedule, setSupportsSchedule] = useState(false);
  const [supportsAllDevices, setSupportsAllDevices] = useState(true);
  const [supportsAllUsers, setSupportsAllUsers] = useState(true);
  const [supportsFilters, setSupportsFilters] = useState(kind !== "autopilotProfile");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [groupQuery, setGroupQuery] = useState("");
  const [groupHits, setGroupHits] = useState<DirectoryGroup[]>([]);
  const [groupPickerMode, setGroupPickerMode] = useState<"include" | "exclude">("include");
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [saveBusy, setSaveBusy] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setFiltersLoading(true);
    setWritable(false);
    setBulkMethod("add");
    setFromGroup(undefined);
    setToGroup(undefined);
    setReview(null);
    setLoadError(null);
    setSaveError(null);
    setSaveMessage(null);
    void loadAssignmentWorkspace(
      kind,
      isBulk || draftMode ? [] : assignments.filter((row) => !fromPolicySet(row)),
      objectOdataType,
      !draftMode,
    )
      .then((response) => {
        if (cancelled) return;
        const nextRows = draftsToRows(
          response.drafts.map((draft) =>
            withRemediationScheduleDefaults(draft, response.capabilities.supportsSchedule),
          ),
        );
        setRows(nextRows);
        setBaselineFingerprint(assignmentFingerprint(nextRows));
        setBaselineDrafts(nextRows);
        setFilters(response.filters);
        setFiltersError(response.filtersError);
        setWritable(response.capabilities.writable && !response.error);
        setSupportsIntent(response.capabilities.supportsIntent);
        setSupportsSchedule(response.capabilities.supportsSchedule);
        setSupportsAllDevices(response.capabilities.supportsAllDevices !== false);
        setSupportsAllUsers(response.capabilities.supportsAllUsers !== false);
        setSupportsFilters(response.capabilities.supportsFilters !== false);
        setLoadError(response.error);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setLoadError(error instanceof Error ? error.message : "Failed to load assignments.");
      })
      .finally(() => {
        if (!cancelled) setFiltersLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [kind, workspaceId, isBulk, draftMode, assignmentsKey, objectOdataType]);

  useEffect(() => {
    setGroupQuery("");
    setGroupHits([]);
  }, [kind, workspaceId]);

  useEffect(() => {
    if (groupQuery.trim().length < 2) {
      setGroupHits([]);
      setSearchError(null);
      return;
    }
    const handle = window.setTimeout(() => {
      void (async () => {
        setSearching(true);
        setSearchError(null);
        try {
          const response = await searchDirectoryGroups(groupQuery);
          setGroupHits(response.groups);
          setSearchError(response.error);
        } catch (error) {
          setGroupHits([]);
          const message = error instanceof Error ? error.message : "Group search failed.";
          setSearchError(
            /403|401|permission|accessdenied|forbidden/i.test(message)
              ? "Missing Group.Read.All — re-consent or ask an admin to grant it."
              : message,
          );
        } finally {
          setSearching(false);
        }
      })();
    }, 300);
    return () => window.clearTimeout(handle);
  }, [groupQuery]);

  const summary = useMemo(
    () => summarize(rows, supportsIntent, supportsSchedule, objectOdataType),
    [rows, supportsIntent, supportsSchedule, objectOdataType],
  );
  const dirty = useMemo(
    () => assignmentFingerprint(rows) !== baselineFingerprint,
    [rows, baselineFingerprint],
  );

  const invalidSettings = !swapping && supportsAppSettings && rows.some((row) =>
    row.targetKind !== "exclusionGroup" && appAssignmentError(row.appSettings));

  useEffect(() => {
    if (!draftMode || filtersLoading) return;
    onDraftChangeRef.current?.(
      rows.map(toDraft),
      writable,
      !invalidSettings,
    );
  }, [draftMode, filtersLoading, rows, writable, invalidSettings]);

  const hiddenDeviceAssignments = useMemo(() => {
    if (supportsAllDevices || isBulk || draftMode) return false;
    return graphHasAllDevicesTarget(assignments);
  }, [assignments, supportsAllDevices, isBulk, draftMode]);

  const hiddenUserAssignments = useMemo(() => {
    if (supportsAllUsers || isBulk || draftMode) return false;
    return graphHasAllUsersTarget(assignments);
  }, [assignments, supportsAllUsers, isBulk, draftMode]);

  const addRow = (targetKind: AssignmentTargetKind, group?: DirectoryGroup) => {
    if (targetKind === "allDevices" && !supportsAllDevices) return;
    if (targetKind === "allUsers" && !supportsAllUsers) return;
    const intent = supportsIntent ? "required" : undefined;
    const key = rowKey(targetKind, group?.id, intent);
    setRows((current) => {
      if (current.some((row) => row.key === key)) return current;
      const cleaned =
        group && (targetKind === "group" || targetKind === "exclusionGroup")
          ? current.filter(
              (row) =>
                !(
                  row.groupId === group.id &&
                  (row.targetKind === "group" || row.targetKind === "exclusionGroup")
                ),
            )
          : current;
      const scheduleDefaults =
        supportsSchedule && targetKind !== "exclusionGroup"
          ? {
              runRemediationScript: true,
              runSchedule: defaultRemediationSchedule(),
            }
          : {};
      return [
        ...cleaned,
        {
          key,
          targetKind,
          groupId: group?.id,
          groupName: group?.displayName,
          groupMembership: group?.membership,
          intent,
          ...scheduleDefaults,
        },
      ];
    });
    setSaveMessage(null);
  };

  const setRowFilter = (key: string, filterId: string) => {
    setRows((current) =>
      current.map((row) => {
        if (row.key !== key) return row;
        if (!filterId) {
          return {
            ...row,
            filterId: undefined,
            filterName: undefined,
            filterMode: undefined,
          };
        }
        const match = filters.find((filter) => filter.id === filterId);
        return {
          ...row,
          filterId,
          filterName: match?.displayName ?? filterId,
          filterMode: row.filterMode ?? "include",
        };
      }),
    );
  };

  const setRowFilterMode = (key: string, filterMode: AssignmentFilterMode) => {
    setRows((current) =>
      current.map((row) => (row.key === key ? { ...row, filterMode } : row)),
    );
  };

  const setRowIntent = (key: string, intent: AssignmentIntent) => {
    setRows((current) =>
      current.map((row) => {
        if (row.key !== key) return row;
        const next = { ...row, intent, key: rowKey(row.targetKind, row.groupId, intent) };
        const time = row.appSettings?.installTimeSettings;
        if (intent === "available" && time) {
          next.previousLocalTime = time.useLocalTime;
          next.appSettings = {
            ...row.appSettings,
            installTimeSettings: time.startDateTime ? { startDateTime: time.startDateTime } : null,
          };
        } else if (row.intent === "available" && row.previousLocalTime) {
          next.appSettings = { ...row.appSettings, installTimeSettings: { ...time, useLocalTime: true } };
          next.previousLocalTime = undefined;
        }
        return next;
      }),
    );
  };

  const setRowGroupMode = (key: string, exclude: boolean) => {
    setRows((current) =>
      current.map((row) => {
        if (row.key !== key) return row;
        if (row.targetKind !== "group" && row.targetKind !== "exclusionGroup") return row;
        const targetKind: AssignmentTargetKind = exclude ? "exclusionGroup" : "group";
        if (row.targetKind === targetKind) return row;
        const nextKey = rowKey(targetKind, row.groupId, row.intent);
        if (current.some((other) => other.key === nextKey && other.key !== key)) {
          return row;
        }
        const scheduleDefaults =
          supportsSchedule && !exclude
            ? {
                runRemediationScript: row.runRemediationScript ?? true,
                runSchedule: row.runSchedule ?? defaultRemediationSchedule(),
              }
            : {
                runRemediationScript: undefined,
                runSchedule: undefined,
              };
        return {
          ...row,
          targetKind,
          key: nextKey,
          appSettings: exclude ? undefined : row.appSettings,
          previousLocalTime: exclude ? undefined : row.previousLocalTime,
          filterId: exclude ? undefined : row.filterId,
          filterName: exclude ? undefined : row.filterName,
          filterMode: exclude ? undefined : row.filterMode,
          ...scheduleDefaults,
        };
      }),
    );
    setSaveMessage(null);
  };

  const setRowRunRemediationScript = (key: string, runRemediationScript: boolean) => {
    setRows((current) =>
      current.map((row) => (row.key === key ? { ...row, runRemediationScript } : row)),
    );
  };

  const setRowScheduleKind = (key: string, kind: RemediationScheduleKind) => {
    setRows((current) =>
      current.map((row) => {
        if (row.key !== key) return row;
        const currentSchedule = row.runSchedule ?? defaultRemediationSchedule();
        return {
          ...row,
          runSchedule: {
            ...currentSchedule,
            kind,
            interval: 1,
            date: kind === "runOnce" ? currentSchedule.date ?? "" : undefined,
          },
        };
      }),
    );
  };

  const setRowScheduleInterval = (key: string, interval: number) => {
    setRows((current) =>
      current.map((row) => {
        if (row.key !== key) return row;
        const currentSchedule = row.runSchedule ?? defaultRemediationSchedule();
        return {
          ...row,
          runSchedule: {
            ...currentSchedule,
            interval: clampScheduleInterval(currentSchedule.kind, interval),
          },
        };
      }),
    );
  };

  const setRowScheduleTime = (key: string, time: string) => {
    setRows((current) =>
      current.map((row) => {
        if (row.key !== key) return row;
        const currentSchedule = row.runSchedule ?? defaultRemediationSchedule();
        return { ...row, runSchedule: { ...currentSchedule, time } };
      }),
    );
  };

  const setRowScheduleDate = (key: string, date: string) => {
    setRows((current) =>
      current.map((row) => {
        if (row.key !== key) return row;
        const currentSchedule = row.runSchedule ?? defaultRemediationSchedule();
        return { ...row, runSchedule: { ...currentSchedule, date } };
      }),
    );
  };

  const setRowScheduleUseUtc = (key: string, useUtc: boolean) => {
    setRows((current) =>
      current.map((row) => {
        if (row.key !== key) return row;
        const currentSchedule = row.runSchedule ?? defaultRemediationSchedule();
        return { ...row, runSchedule: { ...currentSchedule, useUtc } };
      }),
    );
  };

  const removeRow = (key: string) => {
    setRows((current) => current.filter((row) => row.key !== key));
    setSaveMessage(null);
  };

  /** Bulk saves, and single saves that remove, rewrite, or broaden assignments, are reviewed first. */
  function requestSave() {
    const drafts = rows.map(toDraft);
    if (isBulk) {
      setReview({
        drafts: swapping ? [] : drafts,
        baseline: null,
        swap: swapping && fromGroup && toGroup ? { from: fromGroup, to: toGroup } : undefined,
      });
      return;
    }
    if (assignmentChangeNeedsReview(diffAssignments(baselineDrafts, drafts))) {
      setReview({ drafts, baseline: baselineDrafts });
      return;
    }
    void save(resolvedTargets.map((target) => ({ ...target, drafts })));
  }

  async function save(saveTargets: ReviewedTarget[]) {
    if (!canSave) return;
    setSaveBusy(true);
    setSaveError(null);
    setSaveMessage(null);
    try {
      if (saveTargets.length === 0) {
        setSaveError("No policies selected.");
        return;
      }
      const drafts = swapping ? [] : rows.map(toDraft);
      if (
        !supportsAllDevices &&
        drafts.some((draft) => draft.targetKind === "allDevices")
      ) {
        setSaveError("This enrollment configuration cannot be assigned to All devices.");
        return;
      }
      if (!supportsAllUsers && drafts.some((draft) => draft.targetKind === "allUsers")) {
        setSaveError("Device limit restrictions can only be assigned to groups.");
        return;
      }
      const failures: string[] = [];
      for (const target of saveTargets) {
        try {
          if (target.version !== undefined) {
            const current = await readAssignmentsForEdit(kind, target.id);
            if (assignmentVersion(current.assignments) !== target.version) {
              throw new Error("Assignments changed after review. Review again before saving.");
            }
          }
          const response = await assignObjectAssignments({
            kind,
            id: target.id,
            drafts: target.drafts,
            objectOdataType: target.odataType ?? objectOdataType,
          });
          if (!response.ok) failures.push(`${target.title}: ${response.error ?? "Save failed"}`);
        } catch (error) {
          failures.push(`${target.title}: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
      const okCount = saveTargets.length - failures.length;
      if (failures.length) {
        setSaveError(
          `Updated ${okCount}/${saveTargets.length}. ${failures.join(" · ")}`,
        );
        // Keep partial failures visible. Reopening review reads the successful targets again.
        return;
      }
      setSaveMessage(
        drafts.length || swapping
          ? isBulk
            ? `Updated assignments on ${okCount} of ${resolvedTargets.length} selected objects.`
            : `Updated assignments (${drafts.length}).`
          : isBulk
            ? `Cleared direct assignments on ${okCount} policies.`
            : "Cleared direct assignments.",
      );
      setBaselineFingerprint(assignmentFingerprint(drafts));
      setBaselineDrafts(drafts);
      onSaved?.();
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Save failed");
    } finally {
      setSaveBusy(false);
    }
  }

  const saveBlockedReason = readOnly
    ? READ_ONLY_WRITE_HINT
    : !writable
      ? "Assignment writes for this object type are not wired yet."
      : undefined;
  const hasChanges = swapping
    ? Boolean(fromGroup && toGroup && fromGroup.id.toLowerCase() !== toGroup.id.toLowerCase())
    : isBulk ? method === "replace" || rows.length > 0 : dirty;
  const canSave = !readOnly && writable && !invalidSettings && !loadError && !filtersLoading && !saveBusy && hasChanges;
  const saveClassName = !hasChanges
    ? "axis-btn"
    : rows.length > 0 || swapping
      ? "axis-btn axis-btn-primary"
      : "axis-btn axis-btn-danger";

  return (
    <section className="axis-panel assignment-editor" data-dismiss-busy={saveBusy} data-prevent-dismiss={
      dirty || (isBulk && method !== "add") || !!fromGroup || !!toGroup
    }>
      {!draftMode && !isBulk && resolvedTargets[0] && (
        <PolicySetAssignments kind={kind} id={resolvedTargets[0].id} title={title} assignments={assignments}
          disabled={saveBusy || Boolean(review) || dirty} onRemoved={onSaved} />
      )}
      {!draftMode && <strong>Direct assignments</strong>}
      <div className="assignment-editor-head">
        <div>
          <p className="muted" style={{ margin: 0 }}>
            {draftMode
              ? draftHint ??
                `${title} — adjust the assignments that will be applied to the new copy.`
              : isBulk
              ? method === "add"
                ? "Add missing targets to each selection. Existing assignments stay in place."
                : method === "update"
                ? "Update matching targets only. The draft replaces their include or exclude mode, filters, intent and schedules."
                : swapping
                ? "Swap one group wherever it is assigned. Keep each inclusion, exclusion, filter, intent and schedule."
                : "Replace direct assignments on each selection. Policy set assignments stay in place."
              : `Saving changes only the direct assignments on ${title}. Policy set assignments are managed separately.`}
          </p>
          {isBulk && (
            <label className="device-field">
              Assignment method
              <select className="axis-input" value={method} disabled={saveBusy || Boolean(review)}
                onChange={(event) => {
                  setBulkMethod(event.target.value as AssignmentMethod);
                  setSaveError(null);
                  setSaveMessage(null);
                }}>
                {Object.entries(assignmentMethods).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select>
            </label>
          )}
        </div>
        {!draftMode ? <button
          type="button"
          className={saveClassName}
          disabled={!canSave}
          title={
            saveBlockedReason ??
            (hasChanges ? undefined : "No assignment changes to save.")
          }
          onClick={requestSave}
        >
          {saveBusy
            ? "Saving…"
            : isBulk
              ? `Review changes · ${resolvedTargets.length}`
              : rows.length > 0 ? `Update assignments (${rows.length})` : "Clear direct assignments"}
        </button> : null}
      </div>

      {loadError ? <div className="axis-alert axis-alert-danger">{loadError}</div> : null}
      {kind === "mobileApp" && isBulk && !appType && !swapping && (
        <p className="muted">Select apps of the same type to configure notifications and scheduling. New assignments use each app type’s defaults.</p>
      )}
      {draftMode && !filtersLoading && !writable ? (
        <div className="axis-alert axis-alert-warning">
          Assignment copying is not available for this object type. The copy will be unassigned.
        </div>
      ) : null}
      {saveError ? <div className="axis-alert axis-alert-danger">{saveError}</div> : null}
      {saveMessage ? <div className="axis-alert axis-alert-info">{saveMessage}</div> : null}
      {!supportsAllUsers ? (
        <div className="axis-alert axis-alert-info">
          {kind === "policySet" ? "Policy sets" : "Device limit restrictions"} apply to <strong>groups</strong> only — not All users or All
          devices.
          {hiddenUserAssignments || hiddenDeviceAssignments
            ? " Graph may still report a broad assignment on this object (often the tenant default); it is hidden here. Save to replace with group targets."
            : null}
        </div>
      ) : !supportsAllDevices ? (
        <div className="axis-alert axis-alert-info">
          Enrollment restrictions apply to <strong>users and groups</strong> only — not All
          devices.
          {hiddenDeviceAssignments
            ? " Graph reports an All devices assignment on this object (often the tenant default); it is hidden here. Save to replace with user or group targets."
            : null}
        </div>
      ) : null}

      {swapping ? (
        <div className="stack">
          <div><strong>Current group</strong> · {fromGroup?.displayName ?? "Choose below"} <small>{fromGroup?.id}</small></div>
          <div><strong>Replacement group</strong> · {toGroup?.displayName ?? "Choose below"} <small>{toGroup?.id}</small></div>
          {fromGroup && fromGroup.id === toGroup?.id && <p role="alert">Choose two different groups.</p>}
        </div>
      ) : <div className="assignment-quick">
        <p className="muted" style={{ margin: 0 }}>
          Quick targets
        </p>
        <div className="assignment-actions">
          {supportsAllUsers ? (
            <button type="button" className="axis-btn" onClick={() => addRow("allUsers")}>
              All users
            </button>
          ) : null}
          {supportsAllDevices ? (
            <button type="button" className="axis-btn" onClick={() => addRow("allDevices")}>
              All devices
            </button>
          ) : null}
          <IncludeExcludeToggle
            value={groupPickerMode}            includeLabel="Include"
            excludeLabel="Exclude"
            ariaLabel="Add group as include or exclude"
            onChange={setGroupPickerMode}
          />
        </div>
      </div>}

      <label className="device-field">
        {swapping ? "Find current or replacement group" : groupPickerMode === "exclude" ? "Find group to exclude" : "Find group to include"}
        <input
          className="axis-input"
          value={groupQuery}
          onChange={(event) => setGroupQuery(event.target.value)}
          placeholder="Type at least 2 characters…"        />
      </label>

      {searching ? <p className="muted">Searching…</p> : null}
      {searchError ? <p className="muted" style={{ color: "var(--axis-danger)" }}>{searchError}</p> : null}
      {!searching &&
      !searchError &&
      groupQuery.trim().length >= 2 &&
      groupHits.length === 0 ? (
        <p className="muted">No groups matched.</p>
      ) : null}
      {groupHits.length > 0 ? (
        <ul className="assignment-hits">
          {groupHits.map((group) => {
            if (swapping) return (
              <li className="assignment-hit" key={group.id}>
                <div className="assignment-hit-name">{group.displayName}<br /><small>{group.id}</small></div>
                <span className="assignment-hit-actions">
                  <button type="button" className="axis-btn" onClick={() => setFromGroup(group)}>Current</button>
                  <button type="button" className="axis-btn" onClick={() => setToGroup(group)}>Replacement</button>
                </span>
              </li>
            );
            const assignedMode = groupRowMode(rows, group.id);
            return (
              <li
                key={group.id}
                className={assignedMode ? "assignment-hit is-assigned" : "assignment-hit"}
              >
                <button
                  type="button"
                  className="assignment-hit-name assignment-hit-pick"
                  onClick={() =>
                    addRow(
                      groupPickerMode === "exclude" ? "exclusionGroup" : "group",
                      group,
                    )
                  }
                >
                  <span>{group.displayName}</span>
                  <span
                    className={membershipPillClass(group.membership)}
                    title={group.membershipRule ?? undefined}
                  >
                    {membershipLabel(group.membership)}
                  </span>
                </button>
                <span className="assignment-hit-actions">
                  <IncludeExcludeToggle
                    value={assignedMode}
                    ariaLabel={`Add ${group.displayName} as an assignment`}
                    onChange={(mode) =>
                      addRow(mode === "exclude" ? "exclusionGroup" : "group", group)
                    }
                  />
                </span>
              </li>
            );
          })}
        </ul>
      ) : null}

      {!swapping && <>
      {method !== "update" && <CreateEntraGroupPanel
        disabled={readOnly}
        namePlaceholder="e.g. Contoso — Policy pilots"
        successHint={
          groupPickerMode === "exclude"
            ? "and added as an exclusion. Save assignments to apply."
            : "and added as an include. Save assignments to apply."
        }
        onCreated={(group) =>
          addRow(groupPickerMode === "exclude" ? "exclusionGroup" : "group", group)
        }
      />}

      <div>
        <div className="assignment-list-head">
          <p className="muted" style={{ margin: 0 }}>
            Assignments
          </p>
          {supportsFilters && filtersLoading ? (
            <p className="muted" style={{ margin: 0 }}>
              Loading filters…
            </p>
          ) : supportsFilters && filtersError ? (
            <p className="muted" style={{ margin: 0, color: "var(--axis-danger)" }}>
              {filtersError}
            </p>
          ) : supportsFilters ? (
            <p className="muted" style={{ margin: 0 }}>
              {filters.length} filter{filters.length === 1 ? "" : "s"} available
            </p>
          ) : null}
        </div>
        <ul className="assignment-rows">
          {rows.length === 0 ? (
            <li className="muted">
              {method !== "replace" ? "Select targets for the draft. You can " : <>No targets — save to <strong>clear direct assignments</strong>. Or{" "}</>}
              {supportsAllUsers
                ? supportsAllDevices
                  ? "add All users, All devices, or include/exclude a group above."
                  : "add All users or include/exclude a group above."
                : "include/exclude a group above."}
            </li>
          ) : (
            rows.map((row) => (
              <li key={row.key} className="assignment-row">
                <div className="assignment-row-top">
                  <div className="assignment-hit-name">
                    <span className={row.targetKind === "exclusionGroup" ? "muted" : undefined}>
                      {assignmentTargetLabel(row)}
                    </span>
                    {membershipLabel(row.groupMembership) ? (
                      <span
                        className={membershipPillClass(row.groupMembership)}
                        title={row.groupId ?? undefined}
                      >
                        {membershipLabel(row.groupMembership)}
                      </span>
                    ) : null}
                  </div>
                  <div className="assignment-row-actions">
                    {row.targetKind === "group" || row.targetKind === "exclusionGroup" ? (
                      <IncludeExcludeToggle
                        value={row.targetKind === "exclusionGroup" ? "exclude" : "include"}                        ariaLabel={`Include or exclude ${row.groupName || row.groupId || "group"}`}
                        onChange={(mode) => setRowGroupMode(row.key, mode === "exclude")}
                      />
                    ) : null}
                    <button
                      type="button"
                      className="axis-btn axis-btn-ghost"                      onClick={() => removeRow(row.key)}
                    >
                      Remove
                    </button>
                  </div>
                </div>
                {supportsIntent ? (
                  <label className="assignment-filter">
                    <span>Intent</span>
                    <select
                      className="axis-input"
                      value={row.intent ?? "required"}                      onChange={(event) =>
                        setRowIntent(row.key, event.target.value as AssignmentIntent)
                      }
                    >
                      <option value="available">Available</option>
                      <option value="required">Required</option>
                      <option value="uninstall">Uninstall</option>
                    </select>
                  </label>
                ) : null}
                {supportsAppSettings && row.targetKind !== "exclusionGroup" && (
                  <AppAssignmentFields row={row} appType={appType} onChange={(appSettings) => {
                    setRows((current) => current.map((item) => item.key === row.key ? { ...item, appSettings } : item));
                    setSaveMessage(null);
                  }} />
                )}
                {supportsFilters && row.targetKind !== "exclusionGroup" ? (
                  <div className="assignment-filter-row">
                    <label className="assignment-filter">
                      <span>Filter</span>
                      <select
                        className="axis-input"
                        value={row.filterId ?? ""}
                        disabled={filters.length === 0 && !row.filterId}
                        onChange={(event) => setRowFilter(row.key, event.target.value)}
                        aria-label={`Filter for ${assignmentTargetLabel(row)}`}
                      >
                        <option value="">None</option>
                        {filters.map((filter) => (
                          <option key={filter.id} value={filter.id}>
                            {formatFilterOption(filter)}
                          </option>
                        ))}
                        {row.filterId && !filters.some((filter) => filter.id === row.filterId) ? (
                          <option value={row.filterId}>{row.filterName || row.filterId}</option>
                        ) : null}
                      </select>
                    </label>
                    {row.filterId ? (
                      <IncludeExcludeToggle
                        value={row.filterMode ?? "include"}                        includeLabel="Include"
                        excludeLabel="Exclude"
                        ariaLabel={`Filter mode for ${assignmentTargetLabel(row)}`}
                        onChange={(mode) =>
                          setRowFilterMode(row.key, mode as AssignmentFilterMode)
                        }
                      />
                    ) : null}
                  </div>
                ) : row.targetKind === "exclusionGroup" ? (
                  <p className="muted" style={{ margin: 0, fontSize: "0.6875rem" }}>
                    Exclusion groups do not use assignment filters.
                  </p>
                ) : null}
                {supportsSchedule && row.targetKind !== "exclusionGroup" ? (
                  <div className="assignment-schedule">
                    <p className="muted" style={{ margin: "0.35rem 0 0.5rem", fontSize: "0.6875rem" }}>
                      Schedule
                      {row.runSchedule
                        ? ` · ${summarizeRemediationSchedule(row.runSchedule, row.runRemediationScript)}`
                        : ""}
                    </p>
                    <div className="assignment-filter-row">
                      <label className="assignment-filter">
                        <span>Frequency</span>
                        <select
                          className="axis-input"
                          value={row.runSchedule?.kind ?? "daily"}
                          onChange={(event) =>
                            setRowScheduleKind(row.key, event.target.value as RemediationScheduleKind)
                          }
                        >
                          <option value="hourly">Hourly</option>
                          <option value="daily">Daily</option>
                          <option value="runOnce">Once</option>
                        </select>
                      </label>
                      {row.runSchedule?.kind !== "runOnce" ? (
                        <label className="assignment-filter">
                          <span>{scheduleIntervalFieldLabel(row.runSchedule?.kind ?? "daily")}</span>
                          <input
                            className="axis-input"
                            type="number"
                            min={1}
                            max={scheduleIntervalMax(row.runSchedule?.kind ?? "daily")}
                            value={row.runSchedule?.interval ?? 1}
                            onChange={(event) =>
                              setRowScheduleInterval(row.key, Number(event.target.value))
                            }
                            aria-label={`${scheduleIntervalFieldLabel(row.runSchedule?.kind ?? "daily")} for ${assignmentTargetLabel(row)}`}
                          />
                        </label>
                      ) : null}
                      {row.runSchedule?.kind !== "hourly" ? (
                        <label className="assignment-filter">
                          <span>Time</span>
                          <input
                            className="axis-input"
                            type="time"
                            value={row.runSchedule?.time ?? "08:00"}
                            onChange={(event) => setRowScheduleTime(row.key, event.target.value)}
                            aria-label={`Schedule time for ${assignmentTargetLabel(row)}`}
                          />
                        </label>
                      ) : null}
                      {row.runSchedule?.kind === "runOnce" ? (
                        <label className="assignment-filter">
                          <span>Date</span>
                          <input
                            className="axis-input"
                            type="date"
                            value={row.runSchedule?.date ?? ""}
                            onChange={(event) => setRowScheduleDate(row.key, event.target.value)}
                            aria-label={`Schedule date for ${assignmentTargetLabel(row)}`}
                          />
                        </label>
                      ) : null}
                    </div>
                    <div className="assignment-filter-row">
                      {row.runSchedule?.kind !== "hourly" ? (
                        <label className="axis-check">
                          <BooleanToggle
                            checked={row.runSchedule?.useUtc ?? false}
                            ariaLabel={`Use UTC for ${assignmentTargetLabel(row)}`}
                            onChange={(next) => setRowScheduleUseUtc(row.key, next)}
                          />
                          Use UTC
                        </label>
                      ) : null}
                      <label className="axis-check">
                        <BooleanToggle
                          checked={row.runRemediationScript ?? true}
                          ariaLabel={`Run remediation script for ${assignmentTargetLabel(row)}`}
                          onChange={(next) => setRowRunRemediationScript(row.key, next)}
                        />
                        Run remediation script
                      </label>
                      {row.runSchedule ? (
                        <span className="muted" style={{ fontSize: "0.6875rem" }}>
                          {remediationScheduleKindLabel(row.runSchedule.kind)} ·{" "}
                          {remediationScheduleIntervalLabel(
                            row.runSchedule.kind,
                            row.runSchedule.interval,
                          )}
                        </span>
                      ) : null}
                    </div>
                  </div>
                ) : null}
              </li>
            ))
          )}
        </ul>
      </div>

      <p className="assignment-summary">{method !== "replace" && !rows.length ? "No targets selected" : summary}</p>
      {rows.length > 0 ? (
        <button
          type="button"
          className="axis-btn axis-btn-ghost"          onClick={() => setRows([])}
        >
          Clear list
        </button>
      ) : null}
      </>}
      {review ? (
        <AssignmentReviewDialog
          kind={kind}
          objectOdataType={objectOdataType}
          targets={resolvedTargets}
          drafts={review.drafts}
          baseline={review.baseline}
          method={method}
          swap={review.swap}
          supportsIntent={supportsIntent}
          supportsSchedule={supportsSchedule}
          busy={saveBusy}
          onCancel={() => setReview(null)}
          onConfirm={(reviewedTargets) => {
            void save(reviewedTargets).finally(() => setReview(null));
          }}
        />
      ) : null}
    </section>
  );
}
