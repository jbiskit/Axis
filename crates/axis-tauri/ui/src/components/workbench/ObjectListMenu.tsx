import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type MouseEvent,
  type ReactNode,
} from "react";
import {
  canDeleteGraphKind,
  canDuplicateGraphKind,
  canEditGraphMetadata,
  canEditScopeTags,
  copyDisplayName,
} from "../../lib/duplicateObject";
import {
  assignObjectAssignments,
  deleteGraphObject,
  duplicateGraphObject,
  previewMobileAppDelete,
  type MobileAppDeleteLink,
  exportSelectedObjects,
  fetchGraphObjectDetail,
  fetchObjectScopeTags,
  listRoleScopeTags,
  updateObjectMetadata,
  updateObjectScopeTags,
  type RoleScopeTag,
} from "../../lib/tauri";
import { requestObjectRefresh } from "../../lib/inspectorCache";
import { useSessionRequest } from "../../hooks/useSessionRequest";
import type { AssignmentDraft, DuplicatedObject } from "../../types/inventory";
import { READ_ONLY_WRITE_HINT, useReadOnly } from "../../lib/readOnly";
import {
  ContextMenu,
  ContextMenuToast,
  type ContextMenuItem,
  type ContextMenuState,
} from "../ui/ContextMenu";
import { AssignmentsEditor } from "./AssignmentsEditor";
import { CloseButton } from "../ui/CloseButton";
import { BooleanToggle } from "./BooleanToggle";
import { PolicyCompareDialog } from "./BaselineMergeDialog";

export type ObjectListTarget = {
  id: string;
  kind: string;
  title: string;
};

const ObjectDeleteContext = createContext<((target: ObjectListTarget) => void) | null>(null);

function TrashIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13M10 11v5M14 11v5" />
    </svg>
  );
}

const deletedFrom = (kind: string) =>
  kind.startsWith("mdo:") ? "Exchange Online" : kind.startsWith("purview:") ? "Microsoft Purview" : "Microsoft Intune";

export function ObjectDeleteButton({
  target,
  onDeleted,
}: {
  target: ObjectListTarget;
  onDeleted?: (target: ObjectListTarget) => void;
}) {
  const openDelete = useContext(ObjectDeleteContext);
  const readOnly = useReadOnly();
  const [localOpen, setLocalOpen] = useState(false);
  if (!canDeleteGraphKind(target.kind)) return null;

  return (
    <>
      <button
        type="button"
        className="axis-btn axis-btn-icon object-delete-icon"
        aria-label={`Delete ${target.title}`}
        title={readOnly ? READ_ONLY_WRITE_HINT : `Delete ${target.title}`}
        disabled={readOnly}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          if (openDelete) openDelete(target);
          else setLocalOpen(true);
        }}
      >
        <TrashIcon />
      </button>
      {localOpen ? (
        <DeleteObjectDialog
          target={target}
          onClose={() => setLocalOpen(false)}
          onDeleted={onDeleted}
        />
      ) : null}
    </>
  );
}

type PaneMode = "duplicate" | "metadata";
type PaneState = { mode: PaneMode; target: ObjectListTarget } | null;

export type ObjectListActionContext = {
  busy: boolean;
  readOnly: boolean;
  openDelete: (target: ObjectListTarget) => void;
  openDuplicate: (target: ObjectListTarget) => void;
  openMetadata: (target: ObjectListTarget) => void;
  openScopeTags: (target: ObjectListTarget) => void;
};

export type ObjectListActionDef = {
  id: string;
  label: string;
  danger?: boolean;
  separatorBefore?: boolean;
  available: (target: ObjectListTarget) => boolean;
  disabled?: (target: ObjectListTarget, ctx: ObjectListActionContext) => boolean;
  run: (target: ObjectListTarget, ctx: ObjectListActionContext) => void | Promise<void>;
};

/** Shared row actions. Add future object actions here. */
export const OBJECT_LIST_ACTIONS: ObjectListActionDef[] = [
  {
    id: "edit-metadata",
    label: "Edit details…",
    available: (target) => canEditGraphMetadata(target.kind),
    disabled: (_target, ctx) => ctx.busy || ctx.readOnly,
    run: (target, ctx) => ctx.openMetadata(target),
  },
  {
    id: "scope-tags",
    label: "Scope tags…",
    available: (target) => canEditScopeTags(target.kind),
    disabled: (_target, ctx) => ctx.busy || ctx.readOnly,
    run: (target, ctx) => ctx.openScopeTags(target),
  },
  {
    id: "duplicate",
    label: "Duplicate…",
    available: (target) => canDuplicateGraphKind(target.kind),
    disabled: (_target, ctx) => ctx.busy || ctx.readOnly,
    run: (target, ctx) => ctx.openDuplicate(target),
  },
  {
    id: "delete",
    label: "Delete…",
    danger: true,
    separatorBefore: true,
    available: (target) => canDeleteGraphKind(target.kind),
    disabled: (_target, ctx) => ctx.busy || ctx.readOnly,
    run: (target, ctx) => ctx.openDelete(target),
  },
];

export function listTargetProps(id: string, title: string, kind: string) {
  return {
    "data-list-id": id,
    "data-list-title": title,
    "data-list-kind": kind,
  };
}

export function targetFromContextEvent(event: MouseEvent): ObjectListTarget | null {
  const el = (event.target as HTMLElement | null)?.closest("[data-list-id]");
  if (!(el instanceof HTMLElement)) return null;
  const id = el.dataset.listId?.trim();
  const kind = el.dataset.listKind?.trim();
  if (!id || !kind) return null;
  return {
    id,
    kind,
    title: el.dataset.listTitle?.trim() || id,
  };
}

function itemsForTarget(
  target: ObjectListTarget,
  ctx: ObjectListActionContext,
  extra?: (target: ObjectListTarget) => ContextMenuItem[],
): ContextMenuItem[] {
  const items: ContextMenuItem[] = OBJECT_LIST_ACTIONS.filter((action) =>
    action.available(target),
  ).map((action) => ({
    id: action.id,
    label: action.label,
    danger: action.danger,
    separatorBefore: action.separatorBefore,
    disabled: action.disabled?.(target, ctx) ?? false,
    run: () => action.run(target, ctx),
  }));
  return [...items, ...(extra?.(target) ?? [])];
}

function ObjectActionPane({
  state,
  onClose,
  onDuplicated,
  onMetadataUpdated,
  setBusy,
  showToast,
}: {
  state: Exclude<PaneState, null>;
  onClose: () => void;
  onDuplicated?: (
    created: { id: string; title: string; kind: string },
    source: ObjectListTarget,
  ) => void;
  onMetadataUpdated?: (
    updated: { id: string; title: string; kind: string; description?: string | null },
    source: ObjectListTarget,
  ) => void;
  setBusy: (busy: boolean) => void;
  showToast: (text: string, tone?: "info" | "danger") => void;
}) {
  const { mode, target } = state;
  const [name, setName] = useState(
    mode === "duplicate" ? copyDisplayName(target.title) : target.title,
  );
  const [description, setDescription] = useState("");
  const [sourceAssignments, setSourceAssignments] = useState<Record<string, unknown>[]>([]);
  const [assignmentDrafts, setAssignmentDrafts] = useState<AssignmentDraft[]>([]);
  const [assignmentsWritable, setAssignmentsWritable] = useState(false);
  const [assignmentsReady, setAssignmentsReady] = useState(mode !== "duplicate");
  const [objectOdataType, setObjectOdataType] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingCopy, setPendingCopy] = useState<{
    object: DuplicatedObject;
    step: "definitions" | "assignments";
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setPendingCopy(null);
    setError(null);
    void fetchGraphObjectDetail(target.kind, target.id)
      .then((response) => {
        if (cancelled) return;
        if (!response.detail) {
          setError(response.error ?? "Could not load object details.");
          return;
        }
        const value = response.detail.object.description;
        setDescription(typeof value === "string" ? value : "");
        setSourceAssignments(response.detail.assignments ?? []);
        const odata = response.detail.object["@odata.type"];
        setObjectOdataType(typeof odata === "string" ? odata : null);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Could not load object details.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [target.id, target.kind]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape" && !saving) onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, saving]);

  async function submit() {
    const nextName = name.trim();
    if (!nextName) {
      setError("Name is required.");
      return;
    }
    setSaving(true);
    setBusy(true);
    setError(null);
    try {
      if (mode === "duplicate") {
        let copy = pendingCopy?.object;
        if (pendingCopy?.step !== "assignments") {
          const response = await duplicateGraphObject(target.kind, target.id, {
            displayName: nextName,
            description,
            copyAssignments: false,
            resumeId: copy?.id,
          });
          if (!response.object) {
            setError(response.error ?? "Duplicate failed.");
            return;
          }
          copy = response.object;
          if (response.error) {
            setPendingCopy({ object: copy, step: "definitions" });
            setError(response.error);
            return;
          }
        }
        if (!copy) throw new Error("Cannot verify the copy. Refresh the list.");
        if (assignmentsWritable && assignmentDrafts.length > 0) {
          setPendingCopy({ object: copy, step: "assignments" });
          const result = await assignObjectAssignments({
            kind: target.kind,
            id: copy.id,
            drafts: assignmentDrafts,
            objectOdataType,
          });
          if (!result.ok) {
            setError(result.error || "Assignment update failed.");
            return;
          }
        }
        showToast(`Created “${copy.title}”.`);
        onDuplicated?.(copy, target);
      } else {
        const response = await updateObjectMetadata({
          kind: target.kind,
          id: target.id,
          name: nextName,
          description,
        });
        if (response.error || !response.object) {
          setError(response.error ?? "Update failed.");
          return;
        }
        showToast(`Updated “${response.object.title}”.`);
        onMetadataUpdated?.(response.object, target);
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed.");
    } finally {
      setSaving(false);
      setBusy(false);
    }
  }

  const handleDraftChange = useCallback((drafts: AssignmentDraft[], writable: boolean, valid: boolean) => {
    setAssignmentDrafts(drafts);
    setAssignmentsWritable(writable);
    setAssignmentsReady(valid);
  }, []);

  return (
    <div
      className="axis-modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !saving) onClose();
      }}
    >
      <div className="axis-modal object-action-pane" role="dialog" aria-modal="true">
        <div className="assignment-dialog-head">
          <div>
            <p className="axis-kicker">{mode === "duplicate" ? "Duplicate" : "Metadata"}</p>
            <h2>{mode === "duplicate" ? `Copy ${target.title}` : target.title}</h2>
          </div>
          <CloseButton onClick={onClose} disabled={saving} />
        </div>
        {pendingCopy ? (
          <div className="axis-alert axis-alert-warning">
            The copy already exists ({pendingCopy.object.id}). Retry continues on this copy.
          </div>
        ) : null}
        {error ? <div className="axis-alert axis-alert-danger">{error}</div> : null}
        {loading ? <p className="muted">Loading object details…</p> : null}
        <div className="object-action-fields">
          <label className="device-field">
            Name
            <input
              className="axis-input"
              value={name}
              disabled={saving || !!pendingCopy}
              autoFocus
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <label className="device-field">
            Description
            <textarea
              className="axis-input object-action-description"
              value={description}
              disabled={saving || loading || !!pendingCopy}
              rows={5}
              onChange={(event) => setDescription(event.target.value)}
            />
          </label>
          {mode === "duplicate" && !loading && !pendingCopy ? (
            <AssignmentsEditor
              kind={target.kind}
              title={name.trim() || target.title}
              assignments={sourceAssignments}
              objectOdataType={objectOdataType}
              draftMode
              onDraftChange={handleDraftChange}
            />
          ) : null}
        </div>
        <div className="object-action-footer">
          <p className="muted">
            {pendingCopy
              ? pendingCopy.step === "definitions"
                ? "Only missing settings will be copied before applying the selected assignments."
                : "Only the pending assignments will be retried."
              : mode === "duplicate"
              ? assignmentsWritable && assignmentDrafts.length > 0
                ? `${assignmentDrafts.length} assignment${assignmentDrafts.length === 1 ? "" : "s"} will be applied.`
                : "The copy will be created unassigned."
              : "Changes are written directly to Microsoft Graph."}
          </p>
          <div className="device-actions">
            <button type="button" className="axis-btn" disabled={saving} onClick={onClose}>
              {pendingCopy ? "Close" : "Cancel"}
            </button>
            <button
              type="button"
              className="axis-btn axis-btn-primary"
              disabled={saving || loading || !assignmentsReady || !name.trim()}
              onClick={() => void submit()}
            >
              {saving ? "Saving…" : pendingCopy ? `Retry ${pendingCopy.step}` : mode === "duplicate" ? "Create copy" : "Save changes"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function AppDeleteImpact({
  targets,
  onReady,
}: {
  targets: ObjectListTarget[];
  onReady: (ready: boolean) => void;
}) {
  const appIds = targets.filter((target) => target.kind === "mobileApp").map((target) => target.id);
  const appKey = appIds.join("\n");
  const [links, setLinks] = useState<MobileAppDeleteLink[] | null>(null);
  const [checkError, setCheckError] = useState<string | null>(null);

  useEffect(() => {
    if (appIds.length === 0) {
      setLinks([]);
      setCheckError(null);
      onReady(true);
      return;
    }
    let cancelled = false;
    setLinks(null);
    setCheckError(null);
    onReady(false);
    void previewMobileAppDelete(appIds)
      .then((rows) => {
        if (cancelled) return;
        setLinks(rows);
        onReady(true);
      })
      .catch((err) => {
        if (cancelled) return;
        setLinks([]);
        setCheckError(err instanceof Error ? err.message : String(err));
        onReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, [appKey, onReady]);

  if (appIds.length === 0) return null;
  if (links === null) return <p className="muted">Checking dependency and supersedence links…</p>;
  if (checkError) {
    return <p className="muted">Could not check dependency links. {checkError}</p>;
  }
  if (links.length === 0) return null;
  const selected = new Set(targets.map((target) => target.id.toLowerCase()));
  const names = new Map(targets.map((target) => [target.id.toLowerCase(), target.title]));
  return (
    <div className="axis-alert axis-alert-warning app-delete-impact">
      <p>Confirming delete removes the link.</p>
      <ul>
        {links.map((link) => (
          <li key={`${link.sourceId}|${link.targetId}|${link.relationship}|${link.relationshipType}`}>
            {deleteImpactSentence(link, selected, names)}
          </li>
        ))}
      </ul>
    </div>
  );
}

function deleteImpactSentence(
  link: MobileAppDeleteLink,
  selected: Set<string>,
  names: Map<string, string>,
): string {
  const parent = names.get(link.sourceId.toLowerCase()) || link.sourceName;
  const child = names.get(link.targetId.toLowerCase()) || link.targetName;
  const parentSelected = selected.has(link.sourceId.toLowerCase());
  const childSelected = selected.has(link.targetId.toLowerCase());
  const linkName = link.relationship === "supersedence" ? "supersedence link" : "dependency link";
  const lead =
    link.relationship === "supersedence"
      ? link.relationshipType === "replace"
        ? `${parent} supersedes and replaces ${child}.`
        : `${parent} supersedes ${child}.`
      : link.relationshipType === "autoInstall"
        ? `${child} is a dependency for ${parent}. Intune installs ${child} automatically before ${parent}.`
        : `${child} is a dependency for ${parent}. ${parent} requires ${child} to be installed already.`;
  if (parentSelected && childSelected) {
    return `${lead} Both apps are selected, so both are deleted and this ${linkName} is removed.`;
  }
  const stays = parentSelected ? child : parent;
  return `${lead} Deleting this application will remove the ${linkName}. ${stays} stays in Intune.`;
}

function DeleteObjectDialog({
  target,
  onClose,
  onDeleted,
  setBusy,
  showToast,
}: {
  target: ObjectListTarget;
  onClose: () => void;
  onDeleted?: (target: ObjectListTarget) => void;
  setBusy?: (busy: boolean) => void;
  showToast?: (text: string, tone?: "info" | "danger") => void;
}) {
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [linksReady, setLinksReady] = useState(target.kind !== "mobileApp");

  async function confirmDelete() {
    setDeleting(true);
    setBusy?.(true);
    setError(null);
    try {
      const response = await deleteGraphObject(target.kind, target.id);
      if (!response.ok) {
        setError(response.error ?? "Delete failed.");
        return;
      }
      showToast?.(`Deleted “${target.title}”.`);
      window.dispatchEvent(
        new CustomEvent("axis:graph-object-deleted", { detail: { id: target.id } }),
      );
      onDeleted?.(target);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed.");
    } finally {
      setDeleting(false);
      setBusy?.(false);
    }
  }

  return (
    <div
      className="axis-modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !deleting) onClose();
      }}
    >
      <div className="axis-modal object-action-pane" role="alertdialog" aria-modal="true">
        <div className="assignment-dialog-head">
          <div>
            <p className="axis-kicker">Delete</p>
            <h2>Delete {target.title}?</h2>
          </div>
          <CloseButton onClick={onClose} disabled={deleting} />
        </div>
        {error ? <div className="axis-alert axis-alert-danger">{error}</div> : null}
        <p>
          This permanently deletes the object from {deletedFrom(target.kind)}. This action cannot be undone.
        </p>
        <AppDeleteImpact targets={[target]} onReady={setLinksReady} />
        <div className="object-action-footer">
          <span />
          <div className="device-actions">
            <button type="button" className="axis-btn" disabled={deleting} onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              className="axis-btn axis-btn-danger"
              disabled={deleting || !linksReady}
              onClick={() => void confirmDelete()}
            >
              {deleting ? "Deleting…" : "Delete"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

type TagChoice = "add" | "remove";

/** Adds / removes scope tags across one or more objects; untouched tags stay as they are per object. */
function ScopeTagsDialog({
  targets,
  onClose,
}: {
  targets: ObjectListTarget[];
  onClose: () => void;
}) {
  const [tags, setTags] = useState<RoleScopeTag[] | null>(null);
  // null entry = that object's tags could not be read; it still gets the add/remove.
  const [current, setCurrent] = useState<(string[] | null)[] | null>(null);
  const [choices, setChoices] = useState<Record<string, TagChoice>>({});
  const [saving, setSaving] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const targetKey = targets.map((target) => `${target.kind}:${target.id}`).join("\n");

  const beginRead = useSessionRequest(targetKey);
  useEffect(() => {
    const active = beginRead();
    let stopped = false;
    let cursor = 0;
    let completed = 0;
    const results = Array<string[] | null>(targets.length).fill(null);
    setTags(null);
    setCurrent(null);
    setChoices({});
    setError(null);
    setProgress(0);

    // Schedule only a few desktop commands at a time. Closing the dialog or
    // changing sessions stops the queue without dispatching the rest.
    async function readNext() {
      while (!stopped && active() && cursor < targets.length) {
        const index = cursor++;
        const target = targets[index];
        try {
          results[index] = await fetchObjectScopeTags(target.kind, target.id);
        } catch {
          // Keep the corresponding row unknown. Save reads each live tag set again.
        }
        completed++;
        if (!stopped && active() && (completed % 10 === 0 || completed === targets.length)) {
          setProgress(completed);
        }
      }
    }
    void Promise.all([
      listRoleScopeTags(),
      Promise.all(Array.from({ length: Math.min(4, targets.length) }, readNext)),
    ])
      .then(([tagList]) => {
        if (!active()) return;
        setTags([...tagList].sort((a, b) => compareTagName(a, b)));
        setCurrent(results);
        const unread = results.filter((ids) => ids === null).length;
        if (unread > 0) {
          setError(`Could not read current tags for ${unread} object${unread === 1 ? "" : "s"}.`);
        }
      })
      .catch((err: unknown) => {
        stopped = true;
        if (active()) setError(err instanceof Error ? err.message : "Could not load scope tags.");
      });
    return () => { stopped = true; };
  }, [beginRead, targetKey]);

  const known = (current ?? []).filter((ids): ids is string[] => ids !== null);
  const countFor = (tagId: string) => known.filter((ids) => ids.includes(tagId)).length;
  const changes = Object.entries(choices);
  const add = changes.filter(([, choice]) => choice === "add").map(([id]) => id);
  const remove = changes.filter(([, choice]) => choice === "remove").map(([id]) => id);

  function toggle(tagId: string, checked: boolean) {
    const count = countFor(tagId);
    const next: TagChoice = checked ? "add" : "remove";
    setChoices((value) => {
      const copy = { ...value };
      const unchanged =
        known.length > 0 && (next === "add" ? count === known.length : count === 0);
      if (unchanged) delete copy[tagId];
      else copy[tagId] = next;
      return copy;
    });
  }

  async function save() {
    setSaving(true);
    setProgress(0);
    setError(null);
    const failures: string[] = [];
    for (const target of targets) {
      try {
        await updateObjectScopeTags({ kind: target.kind, id: target.id, add, remove });
        requestObjectRefresh(target.id);
      } catch (err) {
        failures.push(`${target.title}: ${err instanceof Error ? err.message : String(err)}`);
      }
      setProgress((value) => value + 1);
    }
    setSaving(false);
    if (failures.length > 0) {
      setError(
        `${targets.length - failures.length} updated; ${failures.length} failed. ${failures.slice(0, 3).join(" ")}`,
      );
      return;
    }
    onClose();
  }

  const loading = tags === null && !error;
  const many = targets.length > 1;

  return (
    <div
      className="axis-modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !saving) onClose();
      }}
    >
      <div className="axis-modal object-action-pane" role="dialog" aria-modal="true">
        <div className="assignment-dialog-head">
          <div>
            <p className="axis-kicker">Scope tags</p>
            <h2>{many ? `${targets.length} selected objects` : targets[0]?.title}</h2>
          </div>
          <CloseButton onClick={onClose} disabled={saving} />
        </div>
        {error ? <div className="axis-alert axis-alert-danger">{error}</div> : null}
        {loading ? (
          <p className="muted">{many ? `Reading scope tags for ${progress} of ${targets.length} objects…` : "Loading scope tags…"}</p>
        ) : null}
        {tags ? (
          <div className="object-action-fields scope-tag-list">
            {tags.length === 0 ? <p className="muted">This tenant has no scope tags.</p> : null}
            {tags.map((tag) => {
              const count = countFor(tag.id);
              const choice = choices[tag.id];
              const all = known.length > 0 && count === known.length;
              const checked = choice ? choice === "add" : all;
              const mixed = !choice && count > 0 && !all;
              return (
                <label key={tag.id} className="scope-tag-row">
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={saving}
                    ref={(el) => {
                      if (el) el.indeterminate = mixed;
                    }}
                    onChange={(event) => toggle(tag.id, event.target.checked)}
                  />
                  <span>
                    {tag.displayName || tag.id}
                    {tag.description ? <span className="muted"> — {tag.description}</span> : null}
                  </span>
                  {many ? (
                    <span className="muted scope-tag-count">
                      {choice === "add"
                        ? "add to all"
                        : choice === "remove"
                          ? "remove from all"
                          : `on ${count} of ${known.length}`}
                    </span>
                  ) : null}
                </label>
              );
            })}
          </div>
        ) : null}
        <div className="object-action-footer">
          <p className="muted">
            {saving
              ? `Updating ${progress} of ${targets.length}…`
              : changes.length === 0
                ? "Tick a tag to add it, clear it to remove it."
                : `${add.length} to add, ${remove.length} to remove. Other tags stay as they are. An object left with no tags gets Default.`}
          </p>
          <div className="device-actions">
            {changes.length > 0 && !saving ? (
              <button type="button" className="axis-btn" onClick={() => setChoices({})}>
                Reset
              </button>
            ) : null}
            <button type="button" className="axis-btn" disabled={saving} onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              className="axis-btn axis-btn-primary"
              disabled={saving || changes.length === 0}
              onClick={() => void save()}
            >
              {saving ? "Saving…" : many ? `Update ${targets.length}` : "Save tags"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function compareTagName(a: RoleScopeTag, b: RoleScopeTag): number {
  // Default ("0") first, then by name.
  if (a.id === "0") return -1;
  if (b.id === "0") return 1;
  return (a.displayName || a.id).localeCompare(b.displayName || b.id);
}

/** Bulk bar button: edit scope tags on every selected object that supports them. */
export function BulkScopeTagsAction({ targets }: { targets: ObjectListTarget[] }) {
  const readOnly = useReadOnly();
  const [open, setOpen] = useState(false);
  const taggable = targets.filter((target) => canEditScopeTags(target.kind));
  if (readOnly || taggable.length === 0) return null;
  return (
    <>
      <button type="button" className="axis-btn" onClick={() => setOpen(true)}>
        {taggable.length === 1 ? "Scope tags" : `Scope tags (${taggable.length})`}
      </button>
      {open ? <ScopeTagsDialog targets={taggable} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

/** Inspector header button for one object. */
export function ObjectScopeTagsButton({ target }: { target: ObjectListTarget }) {
  const readOnly = useReadOnly();
  const [open, setOpen] = useState(false);
  if (!canEditScopeTags(target.kind)) return null;
  return (
    <>
      <button
        type="button"
        className="axis-btn"
        disabled={readOnly}
        title={readOnly ? READ_ONLY_WRITE_HINT : `Edit scope tags on ${target.title}`}
        onClick={() => setOpen(true)}
      >
        Scope tags
      </button>
      {open ? <ScopeTagsDialog targets={[target]} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

export function BulkExportAction({ targets }: { targets: ObjectListTarget[] }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  if (targets.length === 0) return null;

  async function runExport() {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const result = await exportSelectedObjects(
        targets.map((target) => ({
          kind: target.kind,
          id: target.id,
          title: target.title,
        })),
      );
      if (!result) return;
      const warning =
        result.warnings.length > 0
          ? ` ${result.warnings.length} warning${result.warnings.length === 1 ? "" : "s"}.`
          : "";
      setDone(
        result.filesWritten === 1
          ? `Saved ${result.path}.${warning}`
          : `Saved ${result.filesWritten} files to ${result.path}.${warning}`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Export failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        className="axis-btn"
        disabled={busy}
        title={
          targets.length === 1
            ? "Save this object as JSON"
            : "Save each selected object as JSON in a folder"
        }
        onClick={() => void runExport()}
      >
        {busy ? "Exporting…" : targets.length === 1 ? "Export" : `Export ${targets.length}`}
      </button>
      {error ? (
        <span className="muted" style={{ color: "var(--axis-danger)", fontSize: "0.75rem" }}>
          {error}
        </span>
      ) : null}
      {done && !busy ? (
        <span className="muted" style={{ fontSize: "0.75rem" }} title={done}>
          Saved
        </span>
      ) : null}
    </>
  );
}

export function BulkListActions({
  targets,
  onDeleted,
}: {
  targets: ObjectListTarget[];
  onDeleted?: (deleted: ObjectListTarget[]) => void;
}) {
  return (
    <>
      <BulkExportAction targets={targets} />
      <BulkScopeTagsAction targets={targets} />
      {/* An empty delete clears the selection and reloads the list, which is what a rename needs. */}
      <BulkRenameAction targets={targets} onRenamed={() => onDeleted?.([])} />
      <BulkCompareAction targets={targets} onMerged={() => onDeleted?.([])} />
      {onDeleted ? <BulkDeleteAction targets={targets} onDeleted={onDeleted} /> : null}
    </>
  );
}

/** Compare and merge two or more selected Settings Catalog policies. */
export function BulkCompareAction({ targets, onMerged }: { targets: ObjectListTarget[]; onMerged?: () => void }) {
  const [open, setOpen] = useState(false);
  const policies = targets.filter((target) => target.kind === "configurationPolicy");
  if (policies.length < 2) return null;
  return (
    <>
      <button type="button" className="axis-btn" title="Compare the selected policies side by side and merge them" onClick={() => setOpen(true)}>
        Compare ({policies.length})
      </button>
      {open ? (
        <PolicyCompareDialog
          policies={policies.map((target) => ({ id: target.id, name: target.title }))}
          onClose={() => setOpen(false)}
          onDone={() => {
            setOpen(false);
            onMerged?.();
          }}
        />
      ) : null}
    </>
  );
}

/** Kinds whose name the generic metadata PATCH can change (`can_update_object_metadata`). */
function canRenameKind(kind: string): boolean {
  return canEditGraphMetadata(kind) || kind === "policySet" || kind === "assignmentFilter";
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function renameWith(name: string, find: string, replace: string, matchCase: boolean): string {
  if (!find) return name;
  return name.replace(new RegExp(escapeRegExp(find), matchCase ? "g" : "gi"), () => replace);
}

/** Splits a name into plain text and the parts `find` matches, for the rename preview. */
function renameParts(name: string, find: string, matchCase: boolean): Array<{ text: string; match: boolean }> {
  if (!find) return [{ text: name, match: false }];
  const pattern = new RegExp(escapeRegExp(find), matchCase ? "g" : "gi");
  const parts: Array<{ text: string; match: boolean }> = [];
  let last = 0;
  for (const found of name.matchAll(pattern)) {
    const at = found.index ?? 0;
    if (at > last) parts.push({ text: name.slice(last, at), match: false });
    parts.push({ text: found[0], match: true });
    last = at + found[0].length;
  }
  if (last < name.length) parts.push({ text: name.slice(last), match: false });
  return parts;
}

export function BulkRenameAction({ targets, onRenamed }: { targets: ObjectListTarget[]; onRenamed?: () => void }) {
  const readOnly = useReadOnly();
  const [open, setOpen] = useState(false);
  const renamable = targets.filter((target) => canRenameKind(target.kind));
  if (readOnly || renamable.length === 0) return null;
  return (
    <>
      <button type="button" className="axis-btn" title="Find and replace text in the selected names" onClick={() => setOpen(true)}>
        {renamable.length === 1 ? "Rename" : `Rename (${renamable.length})`}
      </button>
      {open ? <BulkRenameDialog targets={renamable} onClose={() => setOpen(false)} onRenamed={onRenamed} /> : null}
    </>
  );
}

function BulkRenameDialog({
  targets,
  onClose,
  onRenamed,
}: {
  targets: ObjectListTarget[];
  onClose: () => void;
  onRenamed?: () => void;
}) {
  const [find, setFind] = useState("");
  const [replace, setReplace] = useState("");
  const [matchCase, setMatchCase] = useState(false);
  const [saving, setSaving] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const preview = targets.map((target) => ({ target, next: renameWith(target.title, find, replace, matchCase).trim() }));
  const changes = preview.filter(({ target, next }) => next && next !== target.title);
  const blank = preview.filter(({ target, next }) => !next && find && target.title).length;

  async function save() {
    setSaving(true);
    setProgress(0);
    setError(null);
    const failures: string[] = [];
    let renamed = 0;
    for (const { target, next } of changes) {
      try {
        const response = await updateObjectMetadata({ kind: target.kind, id: target.id, name: next });
        if (response.error) failures.push(`${target.title}: ${response.error}`);
        else {
          renamed++;
          requestObjectRefresh(target.id);
        }
      } catch (err) {
        failures.push(`${target.title}: ${err instanceof Error ? err.message : String(err)}`);
      }
      setProgress((value) => value + 1);
    }
    setSaving(false);
    if (renamed > 0) onRenamed?.();
    if (failures.length > 0) {
      setError(`${renamed} renamed; ${failures.length} failed. ${failures.slice(0, 3).join(" ")}`);
      return;
    }
    onClose();
  }

  return (
    <div
      className="axis-modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !saving) onClose();
      }}
    >
      <div className="axis-modal object-action-pane" role="dialog" aria-modal="true">
        <div className="assignment-dialog-head">
          <div>
            <p className="axis-kicker">Find and replace in names</p>
            <h2>{targets.length === 1 ? targets[0].title : `${targets.length} selected objects`}</h2>
          </div>
          <CloseButton onClick={onClose} disabled={saving} />
        </div>
        {error ? <div className="axis-alert axis-alert-danger">{error}</div> : null}
        <div className="object-action-fields">
          <label className="device-field">
            Find
            <input className="axis-input" value={find} autoFocus disabled={saving} onChange={(event) => setFind(event.target.value)} />
          </label>
          <label className="device-field">
            Replace with
            <input className="axis-input" value={replace} disabled={saving} placeholder="Leave empty to remove the text" onChange={(event) => setReplace(event.target.value)} />
          </label>
          <label className="wufb-toggle-row">
            <BooleanToggle checked={matchCase} disabled={saving} ariaLabel="Match case" onChange={setMatchCase} />
            <span>Match case</span>
          </label>
          {find ? (
            <div style={{ maxHeight: "20rem", overflow: "auto" }}>
              <table className="axis-table rename-diff" style={{ fontSize: "0.8rem" }}>
                <thead>
                  <tr>
                    <th>Current name</th>
                    <th>New name</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.map(({ target, next }) => {
                    const parts = renameParts(target.title, find, matchCase);
                    const changed = Boolean(next) && next !== target.title;
                    return (
                      <tr key={target.id} className={changed ? undefined : "muted"}>
                        <td>
                          {parts.map((part, index) =>
                            part.match ? (
                              <del key={index} className="rename-diff-removed">
                                {part.text}
                              </del>
                            ) : (
                              <span key={index}>{part.text}</span>
                            ),
                          )}
                        </td>
                        <td>
                          {!next ? (
                            <em>No name would be left; skipped</em>
                          ) : !changed ? (
                            <em>No match</em>
                          ) : (
                            parts.map((part, index) =>
                              part.match ? (
                                replace ? (
                                  <ins key={index} className="rename-diff-added">
                                    {replace}
                                  </ins>
                                ) : null
                              ) : (
                                <span key={index}>{part.text}</span>
                              ),
                            )
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>
        <div className="object-action-footer">
          <p className="muted">
            {saving
              ? `Renaming ${progress} of ${changes.length}…`
              : !find
                ? "Type the text to find in the selected names."
                : `${changes.length} of ${targets.length} will be renamed.${blank ? ` ${blank} skipped: no name would be left.` : ""}`}
          </p>
          <div className="device-actions">
            <button type="button" className="axis-btn" disabled={saving} onClick={onClose}>
              Cancel
            </button>
            <button type="button" className="axis-btn axis-btn-primary" disabled={saving || changes.length === 0} onClick={() => void save()}>
              {saving ? "Renaming…" : `Rename ${changes.length}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function BulkDeleteAction({
  targets,
  onDeleted,
}: {
  targets: ObjectListTarget[];
  onDeleted: (deleted: ObjectListTarget[]) => void;
}) {
  const readOnly = useReadOnly();
  const deletableTargets = targets.filter((target) => canDeleteGraphKind(target.kind));
  const [open, setOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [linksReady, setLinksReady] = useState(true);
  if (readOnly) return null;

  async function confirmDelete() {
    setDeleting(true);
    setProgress(0);
    setError(null);
    const deleted: ObjectListTarget[] = [];
    const failures: string[] = [];
    for (const target of deletableTargets) {
      try {
        const response = await deleteGraphObject(target.kind, target.id);
        if (response.ok) deleted.push(target);
        else failures.push(`${target.title}: ${response.error ?? "Delete failed."}`);
      } catch (err) {
        failures.push(`${target.title}: ${err instanceof Error ? err.message : "Delete failed."}`);
      }
      setProgress((value) => value + 1);
    }
    for (const target of deleted) {
      window.dispatchEvent(
        new CustomEvent("axis:graph-object-deleted", { detail: { id: target.id } }),
      );
    }
    if (deleted.length > 0) onDeleted(deleted);
    setDeleting(false);
    if (failures.length > 0) {
      setError(
        `${deleted.length} deleted; ${failures.length} failed. ${failures.slice(0, 3).join(" ")}`,
      );
      return;
    }
    setOpen(false);
  }

  return (
    <>
      {deletableTargets.length === 0 ? null : (
      <button
        type="button"
        className="axis-btn bulk-delete-button"
        onClick={() => {
          setError(null);
          setProgress(0);
          setLinksReady(deletableTargets.every((target) => target.kind !== "mobileApp"));
          setOpen(true);
        }}
      >
        <TrashIcon />
        Delete
      </button>
      )}
      {open ? (
        <div
          className="axis-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !deleting) setOpen(false);
          }}
        >
          <div className="axis-modal object-action-pane" role="alertdialog" aria-modal="true">
            <div className="assignment-dialog-head">
              <div>
                <p className="axis-kicker">Bulk delete</p>
                <h2>Delete {deletableTargets.length} selected objects?</h2>
              </div>
              <CloseButton onClick={() => setOpen(false)} disabled={deleting} />
            </div>
            {error ? <div className="axis-alert axis-alert-danger">{error}</div> : null}
            <p>
              These objects will be permanently deleted from{" "}
              {deletedFrom(deletableTargets[0]?.kind ?? "")}. This action cannot be undone.
            </p>
            <AppDeleteImpact targets={deletableTargets} onReady={setLinksReady} />
            {deleting ? (
              <p className="muted">
                Deleting {progress} of {deletableTargets.length}…
              </p>
            ) : null}
            <div className="object-action-footer">
              <span />
              <div className="device-actions">
                <button
                  type="button"
                  className="axis-btn"
                  disabled={deleting}
                  onClick={() => setOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="axis-btn axis-btn-danger"
                  disabled={deleting || !linksReady}
                  onClick={() => void confirmDelete()}
                >
                  {deleting ? "Deleting…" : `Delete ${deletableTargets.length}`}
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}

export function ObjectListMenuHost({
  children,
  extraActions,
  onDuplicated,
  onMetadataUpdated,
  onDeleted,
}: {
  children: ReactNode;
  extraActions?: (target: ObjectListTarget) => ContextMenuItem[];
  onDuplicated?: (
    created: { id: string; title: string; kind: string },
    source: ObjectListTarget,
  ) => void;
  onMetadataUpdated?: (
    updated: { id: string; title: string; kind: string; description?: string | null },
    source: ObjectListTarget,
  ) => void;
  onDeleted?: (target: ObjectListTarget) => void;
}) {
  const readOnly = useReadOnly();
  const [menu, setMenu] = useState<ContextMenuState>(null);
  const [pane, setPane] = useState<PaneState>(null);
  const [deleteTarget, setDeleteTarget] = useState<ObjectListTarget | null>(null);
  const [tagTarget, setTagTarget] = useState<ObjectListTarget | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ text: string; tone: "info" | "danger" } | null>(
    null,
  );

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 6000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const showToast = useCallback((text: string, tone: "info" | "danger" = "info") => {
    setToast({ text, tone });
  }, []);

  const ctx = useMemo<ObjectListActionContext>(
    () => ({
      busy,
      readOnly,
      openDelete: (target) => setDeleteTarget(target),
      openDuplicate: (target) => setPane({ mode: "duplicate", target }),
      openMetadata: (target) => setPane({ mode: "metadata", target }),
      openScopeTags: (target) => setTagTarget(target),
    }),
    [busy, readOnly],
  );

  function onContextMenu(event: MouseEvent<HTMLDivElement>) {
    const target = targetFromContextEvent(event);
    if (!target) return;
    const items = itemsForTarget(target, ctx, extraActions);
    if (items.length === 0) return;
    event.preventDefault();
    event.stopPropagation();
    setMenu({ x: event.clientX, y: event.clientY, items });
  }

  return (
    <div className="object-list-menu-host" onContextMenu={onContextMenu}>
      <ObjectDeleteContext.Provider value={(target) => setDeleteTarget(target)}>
        {children}
      </ObjectDeleteContext.Provider>
      <ContextMenu state={menu} onClose={() => setMenu(null)} />
      {pane ? (
        <ObjectActionPane
          key={`${pane.mode}:${pane.target.kind}:${pane.target.id}`}
          state={pane}
          onClose={() => setPane(null)}
          onDuplicated={onDuplicated}
          onMetadataUpdated={onMetadataUpdated}
          setBusy={setBusy}
          showToast={showToast}
        />
      ) : null}
      {deleteTarget ? (
        <DeleteObjectDialog
          key={`${deleteTarget.kind}:${deleteTarget.id}`}
          target={deleteTarget}
          onClose={() => setDeleteTarget(null)}
          onDeleted={onDeleted}
          setBusy={setBusy}
          showToast={showToast}
        />
      ) : null}
      {tagTarget ? (
        <ScopeTagsDialog
          key={`${tagTarget.kind}:${tagTarget.id}`}
          targets={[tagTarget]}
          onClose={() => setTagTarget(null)}
        />
      ) : null}
      {toast ? <ContextMenuToast tone={toast.tone}>{toast.text}</ContextMenuToast> : null}
    </div>
  );
}
