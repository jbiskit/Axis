import { useCallback, useEffect, useMemo, useState } from "react";
import type { CatalogCategory, CatalogSettingDetail, CatalogSettingSummary } from "../../types/inventory";
import {
  bundleFromCategoryMap,
  buildSettingInstance,
  collectCatalogDetailsFromPolicySettings,
  collectConfiguredSettingIds,
  defaultDraftForSetting,
  draftFromSettingInstance,
  diffSettingDrafts,
  draftMatchesGraphDefault,
  draftValueSummary,
  groupRowEdits,
  instancesReadyForGraph,
  isFreeformSettingsCatalogPolicy,
  settingDraftSaveError,
  settingInstanceFromRow,
  settingsCatalogPlatformFromGraph,
  type SettingValueDraft,
} from "../../lib/catalog";
import { useConfiguredSearch } from "./useConfiguredSearch";
import { formatCatalogSettingRows, type FormattedSettingChild } from "../../lib/catalogSettingDisplay";
import {
  settingEditIsDirty,
  usePersistedPolicySettingsDraft,
} from "../../lib/inspectorDrafts";
import {
  addSettingsToPolicy,
  catalogIndexStatus,
  ensureCatalogIndex,
  listCatalogCategories,
  loadCategorySettings,
  pauseCatalogIndex,
} from "../../lib/tauri";
import type { ReactNode } from "react";
import { CatalogSettingInstances } from "./CatalogSettingInstances";
import { useInspectorSaveAction } from "./inspectorSave";
import { SettingValueWithDefaultCue } from "./SettingDefaultCue";
import { SettingDescription } from "./SettingDescription";
import { SettingDraftEditor, settingDraftHasDependents } from "./SettingDraftEditor";
import { SettingPicker } from "./SettingPicker";
import { SettingValueDiff } from "./SettingValueDiff";

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function templateFromObject(object: Record<string, unknown>) {
  const reference = asRecord(object.templateReference);
  return {
    templateId: text(reference?.templateId),
    templateFamily: text(reference?.templateFamily),
  };
}

export function PolicySettingsEditor({
  policyId,
  object,
  settings,
  onSaved,
}: {
  policyId: string;
  object: Record<string, unknown>;
  settings: Record<string, unknown>[];
  onSaved: () => void;
}) {
  const template = templateFromObject(object);
  const freeform = isFreeformSettingsCatalogPolicy(template);
  const platform = settingsCatalogPlatformFromGraph(text(object.platforms));
  const byId = useMemo(() => collectCatalogDetailsFromPolicySettings(settings), [settings]);
  const formatted = useMemo(() => formatCatalogSettingRows(settings), [settings]);

  const { edits, setEdits, stagedRemoves, setStagedRemoves, editingId, setEditingId } =
    usePersistedPolicySettingsDraft(policyId);
  const [adding, setAdding] = useState(false);
  const [picked, setPicked] = useState<Map<string, CatalogSettingSummary>>(() => new Map());
  const [focusId, setFocusId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [indexHint, setIndexHint] = useState("");
  const [categories, setCategories] = useState<CatalogCategory[]>([]);
  const [catalogById, setCatalogById] = useState<Record<string, CatalogSettingDetail>>({});
  const [confirmSave, setConfirmSave] = useState(false);
  const [addFromSearch, setAddFromSearch] = useState(false);
  const { needle, searchField } = useConfiguredSearch(policyId);
  const [includeUnconfigured, setShowUnconfigured] = useState(false);
  const showUnconfigured = includeUnconfigured && !needle;
  useEffect(() => {
    setAdding(false);
    setAddFromSearch(false);
    setPicked(new Map());
    setFocusId(null);
    setError(null);
    setMessage(null);
    setConfirmSave(false);
  }, [policyId]);

  useEffect(() => {
    if (!adding) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setAdding(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [adding]);

  useEffect(() => {
    let cancelled = false;
    void listCatalogCategories(platform).then((response) => {
      if (!cancelled) setCategories(response.categories ?? []);
    });
    return () => {
      cancelled = true;
    };
  }, [platform]);

  useEffect(() => {
    if (!adding) return;
    let cancelled = false;
    void ensureCatalogIndex(platform).then((state) => {
      if (!cancelled) {
        setIndexHint(
          state.status === "loading" || (state.loaded > 0 && !state.complete)
            ? `Indexing ${state.loaded.toLocaleString()} settings…`
            : state.complete
              ? `${state.loaded.toLocaleString()} settings searchable`
              : "",
        );
      }
    });
    const timer = window.setInterval(() => {
      void catalogIndexStatus(platform).then((state) => {
        if (cancelled) return;
        setIndexHint(
          state.status === "loading" || (state.loaded > 0 && !state.complete)
            ? `Indexing ${state.loaded.toLocaleString()} settings…`
            : state.complete
              ? `${state.loaded.toLocaleString()} settings searchable`
              : "",
        );
      });
    }, 2500);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      void pauseCatalogIndex();
    };
  }, [adding, platform]);

  function upsertEdit(
    definitionId: string,
    detail: CatalogSettingDetail,
    dependents: Record<string, CatalogSettingDetail>,
    draft: SettingValueDraft,
    added: boolean,
  ) {
    setEdits((current) => {
      if (current[definitionId]) return current;
      return { ...current, [definitionId]: { detail, dependents, draft, original: draft, added } };
    });
    setEditingId(definitionId);
    setError(null);
    setMessage(null);
    setStagedRemoves((current) => {
      if (!current[definitionId]) return current;
      const next = { ...current };
      delete next[definitionId];
      return next;
    });
  }

  function patchDraft(definitionId: string, draft: SettingValueDraft) {
    setEdits((current) => {
      const existing = current[definitionId];
      if (!existing) return current;
      return { ...current, [definitionId]: { ...existing, draft } };
    });
  }

  function revertEdit(definitionId: string) {
    setEdits((current) => {
      const next = { ...current };
      delete next[definitionId];
      return next;
    });
    if (editingId === definitionId) setEditingId(null);
  }

  function openExisting(definitionId: string, instance: Record<string, unknown>) {
    const bundled = bundleFromCategoryMap(definitionId, byId);
    const detail = bundled?.detail ?? byId[definitionId];
    if (!detail) {
      setError("This setting’s catalog definition was not returned with the policy.");
      return;
    }
    const dependents = bundled?.dependents ?? {};
    setAdding(false);
    setAddFromSearch(false);
    upsertEdit(
      definitionId,
      detail,
      dependents,
      draftFromSettingInstance(instance, detail, dependents),
      false,
    );
  }

  function addUnconfigured(definitionId: string) {
    const bundled = bundleFromCategoryMap(definitionId, byId);
    const detail = bundled?.detail ?? byId[definitionId];
    if (!detail) {
      setError("This setting’s catalog definition was not returned with the policy.");
      return;
    }
    const dependents = bundled?.dependents ?? {};
    setAdding(false);
    setAddFromSearch(false);
    upsertEdit(definitionId, detail, dependents, defaultDraftForSetting(detail, dependents), true);
  }

  /** Stage every picked catalog setting as a new setting with its default value. */
  async function addPicked(summaries: CatalogSettingSummary[]) {
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      const loaded: Record<string, CatalogSettingDetail> = {};
      const categoryIds = new Set(
        summaries.map((summary) => summary.categoryId).filter((id): id is string => Boolean(id)),
      );
      for (const categoryId of categoryIds) {
        const response = await loadCategorySettings(categoryId, platform);
        if (response.error) throw new Error(response.error);
        Object.assign(loaded, response.load?.byId ?? {});
      }
      setCatalogById((current) => ({ ...current, ...loaded }));
      const skipped: string[] = [];
      let first: string | null = null;
      for (const summary of summaries) {
        const bundled = bundleFromCategoryMap(summary.id, loaded);
        const detail = bundled?.detail ?? loaded[summary.id];
        if (!detail) {
          skipped.push(summary.displayName);
          continue;
        }
        const dependents = bundled?.dependents ?? {};
        upsertEdit(summary.id, detail, dependents, defaultDraftForSetting(detail, dependents), true);
        first ??= summary.id;
      }
      setAddFromSearch(true);
      setEditingId(summaries.length === 1 ? first : null);
      setFocusId(first);
      setAdding(false);
      setPicked(new Map());
      if (skipped.length) setError(`Could not load: ${skipped.join(", ")}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load settings");
    } finally {
      setBusy(false);
    }
  }

  const categoryById = useMemo(() => new Map(categories.map((item) => [item.id, item])), [categories]);
  const categoryLabel = (id?: string | null) => {
    const parts: string[] = [];
    let current = id ? categoryById.get(id) : undefined;
    while (current && parts.length < 8) {
      parts.unshift(current.displayName);
      current = current.parentCategoryId ? categoryById.get(current.parentCategoryId) : undefined;
    }
    return parts.join(" › ") || "Other";
  };
  const detailFor = (id: string) => edits[id]?.detail ?? byId[id] ?? catalogById[id];

  const dirtyEdits = useMemo(
    () =>
      Object.values(edits).filter((edit) => settingEditIsDirty(edit) && !stagedRemoves[edit.detail.id]),
    [edits, stagedRemoves],
  );
  const removedList = useMemo(() => Object.values(stagedRemoves), [stagedRemoves]);
  const pendingCount = dirtyEdits.length + removedList.length;

  const saveDrafts = useCallback(async () => {
    const pending = Object.values(edits).filter(
      (edit) => settingEditIsDirty(edit) && !stagedRemoves[edit.detail.id],
    );
    const removeIds = Object.keys(stagedRemoves);
    if (pending.length === 0 && removeIds.length === 0) return;
    const unsupported = pending.find((edit) => edit.draft.kind === "unsupported");
    if (unsupported) {
      setError(unsupported.draft.kind === "unsupported" ? unsupported.draft.reason : "Save failed");
      return;
    }
    const incomplete = pending
      .map((edit) => settingDraftSaveError(edit.detail, edit.draft, edit.dependents))
      .find((message) => message);
    if (incomplete) {
      setError(incomplete);
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const instances = instancesReadyForGraph(
        pending.map((edit) => ({
          instance: buildSettingInstance(edit.detail, edit.draft, edit.dependents),
          detail: edit.detail,
          byId: { ...byId, ...catalogById, ...edit.dependents },
        })),
        undefined,
        true,
      );
      const response = await addSettingsToPolicy(policyId, instances, removeIds, groupRowEdits(pending));
      if (response.error) throw new Error(response.error);
      const parts: string[] = [];
      if (pending.length === 1) parts.push(`saved “${pending[0].detail.displayName}”`);
      else if (pending.length > 1) parts.push(`saved ${pending.length} settings`);
      if (removeIds.length === 1) parts.push(`removed “${stagedRemoves[removeIds[0]]!.displayName}”`);
      else if (removeIds.length > 1) parts.push(`removed ${removeIds.length} settings`);
      setMessage(`Wrote to Graph: ${parts.join(", ")}.`);
      setEditingId(null);
      setEdits({});
      setStagedRemoves({});
      setAdding(false);
      setAddFromSearch(false);
      setConfirmSave(false);
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setBusy(false);
    }
  }, [byId, catalogById, edits, onSaved, policyId, stagedRemoves]);

  useInspectorSaveAction({
    onSave: () => setConfirmSave(true),
    disabled: busy || pendingCount === 0,
    busy,
  });
  const existingIds = useMemo(() => collectConfiguredSettingIds(settings), [settings]);
  const unconfigured = useMemo(
    () =>
      Object.values(byId).filter(
        (detail) => !existingIds.has(detail.id) && !stagedRemoves[detail.id],
      ),
    [byId, existingIds, stagedRemoves],
  );
  const lastSettingTitle = "Intune requires at least one setting on a Settings Catalog policy.";
  const remainingConfigured = (extraRemoveId?: string) => {
    const removeIds = new Set(Object.keys(stagedRemoves));
    if (extraRemoveId) removeIds.add(extraRemoveId);
    const kept = formatted.filter((row) => !removeIds.has(row.definitionId)).length;
    const adds = Object.values(edits).filter(
      (edit) =>
        settingEditIsDirty(edit) && !existingIds.has(edit.detail.id) && !removeIds.has(edit.detail.id),
    ).length;
    return kept + adds;
  };
  const activeEdit = editingId ? edits[editingId] ?? null : null;
  const addingNewSetting = Boolean(
    addFromSearch &&
      activeEdit &&
      !existingIds.has(activeEdit.detail.id) &&
      !stagedRemoves[activeEdit.detail.id],
  );
  const pendingAdds = Object.values(edits).filter(
    (edit) =>
      !existingIds.has(edit.detail.id) &&
      !stagedRemoves[edit.detail.id] &&
      edit.detail.id !== editingId,
  );

  function groupByCategory(items: { categoryId?: string | null; node: ReactNode }[]) {
    const groups = new Map<string, ReactNode[]>();
    for (const item of items) {
      const label = categoryLabel(item.categoryId);
      groups.set(label, [...(groups.get(label) ?? []), item.node]);
    }
    const labels = [...groups.keys()].sort((a, b) =>
      a === "Other" ? 1 : b === "Other" ? -1 : a.localeCompare(b),
    );
    return labels.map((label) => (
      <section key={label} className="setting-group">
        <h4 className="setting-group-head">
          {label}
          <span className="setting-group-count">{groups.get(label)!.length}</span>
        </h4>
        <ul className="setting-instance-list">{groups.get(label)}</ul>
      </section>
    ));
  }

  function childMatches(child: FormattedSettingChild): boolean {
    return [child.label, child.value].some((text) => text.toLowerCase().includes(needle))
      || Boolean(child.children?.some(childMatches));
  }
  const visibleRows = !needle ? formatted : formatted.filter((row) =>
    [row.displayName, row.definitionId, row.valueSummary, categoryLabel(detailFor(row.definitionId)?.categoryId)]
      .some((text) => text.toLowerCase().includes(needle)) || row.children.some(childMatches),
  );

  const focusDetail = focusId ? detailFor(focusId) : undefined;
  const focusRow = focusId ? formatted.find((row) => row.definitionId === focusId) : undefined;
  const focusEdit = focusId ? edits[focusId] : undefined;
  const focusDescription = focusDetail?.description ?? focusRow?.description;
  const contextColumn = (
    <aside className="setting-context" aria-label="Setting details">
      {focusDetail || focusRow ? (
        <>
          <p className="axis-kicker">{categoryLabel(focusDetail?.categoryId)}</p>
          <h4 className="setting-context-title">{focusDetail?.displayName ?? focusRow?.displayName}</h4>
          <p className="setting-context-label">Value</p>
          <p className="setting-context-value">
            {focusEdit
              ? draftValueSummary(focusEdit.detail, focusEdit.draft, focusEdit.dependents)
              : focusRow?.valueSummary ?? "Not configured"}
          </p>
          {focusDescription ? (
            <SettingDescription key={focusId} text={focusDescription} className="is-context" />
          ) : null}
          {focusDetail?.helpText && focusDetail.helpText !== focusDescription ? (
            <p className="muted setting-context-help">{focusDetail.helpText}</p>
          ) : null}
          {focusDetail?.options.length ? (
            <>
              <p className="setting-context-label">Options</p>
              <ul className="setting-context-options">
                {focusDetail.options.map((option) => {
                  const isDefault = option.isDefault || option.itemId === focusDetail.defaultOptionId;
                  return (
                    <li key={option.itemId} className={isDefault ? "is-default" : undefined}>
                      {option.displayName}
                      {isDefault ? <span className="muted"> · default</span> : null}
                    </li>
                  );
                })}
              </ul>
            </>
          ) : null}
          <p className="setting-context-label">Graph ID</p>
          <code className="setting-context-id">{focusId}</code>
        </>
      ) : (
        <p className="muted">Select a setting to see its details.</p>
      )}
    </aside>
  );

  return (
    <div className="stack">
      <div className="device-toolbar">
        <p className="muted" style={{ margin: 0 }}>
          {pendingCount > 0
            ? `${pendingCount} unsaved change${pendingCount === 1 ? "" : "s"}. Save from the object header.`
            : freeform
              ? "Change a configured value, remove a setting, or search the catalog to add another setting to this policy."
              : "Template-backed policy — change a configured value, add a setting from this template, or mark one back as not configured."}
        </p>
        <button
          type="button"
          className="axis-btn"
          onClick={() => {
            setAdding(true);
            setError(null);
          }}
        >
          Add settings
        </button>
        {!needle && unconfigured.length > 0 ? (
          <button
            type="button"
            className="axis-btn"
            onClick={() => setShowUnconfigured((open) => !open)}
          >
            {showUnconfigured ? "Hide not configured" : `Show not configured (${unconfigured.length})`}
          </button>
        ) : null}
      </div>
      {error ? <div className="axis-alert axis-alert-danger">{error}</div> : null}
      {message ? <div className="axis-alert axis-alert-info">{message}</div> : null}
      {adding ? (
        <div
          className="settings-drawer-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !busy) setAdding(false);
          }}
        >
          <aside className="settings-drawer" role="dialog" aria-modal="true" aria-labelledby="add-settings-title">
            <header className="settings-drawer-head">
              <div>
                <p className="axis-kicker">Settings catalog</p>
                <h3 id="add-settings-title">Add settings</h3>
                {indexHint ? <p className="muted settings-drawer-hint">{indexHint}</p> : null}
              </div>
              <button type="button" className="axis-btn" onClick={() => setAdding(false)}>
                Close
              </button>
            </header>
            <div className="settings-drawer-body">
              <SettingPicker
                platform={platform}
                categories={categories}
                picked={picked}
                autoFocus
                disabledIds={existingIds}
                onTogglePick={(setting) =>
                  setPicked((current) => {
                    const next = new Map(current);
                    if (next.has(setting.id)) next.delete(setting.id);
                    else next.set(setting.id, setting);
                    return next;
                  })
                }
                onTogglePickMany={(list, pick) =>
                  setPicked((current) => {
                    const next = new Map(current);
                    for (const setting of list) {
                      if (pick) next.set(setting.id, setting);
                      else next.delete(setting.id);
                    }
                    return next;
                  })
                }
              />
            </div>
            <footer className="settings-drawer-tray">
              {picked.size > 0 ? (
                <ul className="settings-drawer-picked">
                  {[...picked.values()].map((setting) => (
                    <li key={setting.id}>
                      <span title={categoryLabel(setting.categoryId)}>{setting.displayName}</span>
                      <button
                        type="button"
                        aria-label={`Unpick ${setting.displayName}`}
                        onClick={() =>
                          setPicked((current) => {
                            const next = new Map(current);
                            next.delete(setting.id);
                            return next;
                          })
                        }
                      >
                        ×
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted">Tick settings to add them. They're added with their default values; save from the object header.</p>
              )}
              <div className="settings-drawer-actions">
                {picked.size > 0 ? (
                  <button type="button" className="axis-btn" disabled={busy} onClick={() => setPicked(new Map())}>
                    Clear
                  </button>
                ) : null}
                <button
                  type="button"
                  className="axis-btn axis-btn-primary"
                  disabled={busy || picked.size === 0}
                  onClick={() => void addPicked([...picked.values()])}
                >
                  {busy
                    ? "Adding…"
                    : picked.size
                      ? `Add ${picked.size} setting${picked.size === 1 ? "" : "s"}`
                      : "Add settings"}
                </button>
              </div>
            </footer>
          </aside>
        </div>
      ) : null}
      {addingNewSetting && activeEdit ? (
        <section className="policy-setting-editor is-added">
          <div className="device-toolbar">
            <div>
              <p className="setting-instance-name" style={{ margin: 0 }}>
                {activeEdit.detail.displayName}
                <span className="setting-unsaved-pill is-added">New</span>
              </p>
              <p className="muted" style={{ margin: "0.2rem 0 0", fontSize: "0.75rem" }}>
                <SettingValueWithDefaultCue
                  show={draftMatchesGraphDefault(activeEdit.detail, activeEdit.draft)}
                >
                  {draftValueSummary(activeEdit.detail, activeEdit.draft, activeEdit.dependents)}
                </SettingValueWithDefaultCue>
              </p>
            </div>
            <button
              type="button"
              className="axis-btn"
              onClick={() => revertEdit(activeEdit.detail.id)}
            >
              Cancel
            </button>
          </div>
          {activeEdit.detail.description ? (
            <SettingDescription
              key={activeEdit.detail.id}
              text={activeEdit.detail.description}
              className="policy-setting-editor-desc"
            />
          ) : null}
          <SettingDraftEditor
            detail={activeEdit.detail}
            draft={activeEdit.draft}
            dependents={activeEdit.dependents}
            onChange={(draft) => patchDraft(activeEdit.detail.id, draft)}
          />
          {settingEditIsDirty(activeEdit) ? (
            <SettingValueDiff
              added
              lines={diffSettingDrafts(
                activeEdit.detail,
                activeEdit.original,
                activeEdit.draft,
                activeEdit.dependents,
                { added: true },
              )}
            />
          ) : null}
        </section>
      ) : null}
      {formatted.length > 0 && searchField}
      {needle && !visibleRows.length && <p role="status" className="muted">No configured settings match your search.</p>}
      {visibleRows.length > 0 || pendingAdds.length > 0 || (showUnconfigured && unconfigured.length > 0) ? (
        <div className="setting-editor-wrap">
        <div className="setting-editor-body">
        <div className="setting-groups">
        {groupByCategory([
          ...pendingAdds.map((edit) => ({ categoryId: edit.detail.categoryId, node: (
            <li
              key={`add:${edit.detail.id}`}
              className={`setting-instance-row is-added${focusId === edit.detail.id ? " is-focused" : ""}`}
              onClick={() => setFocusId(edit.detail.id)}
            >
              <div className="setting-instance-head">
                <div className="setting-instance-title-block">
                  <p className="setting-instance-name">
                    {edit.detail.displayName}
                    <span className="setting-unsaved-pill is-added">New</span>
                  </p>
                  {edit.detail.description ? <SettingDescription text={edit.detail.description} /> : null}
                </div>
                <div className="setting-instance-value">
                  <SettingValueWithDefaultCue show={draftMatchesGraphDefault(edit.detail, edit.draft)}>
                    {draftValueSummary(edit.detail, edit.draft, edit.dependents)}
                  </SettingValueWithDefaultCue>
                  {settingEditIsDirty(edit) ? (
                    <SettingValueDiff
                      added
                      lines={diffSettingDrafts(
                        edit.detail,
                        edit.original,
                        edit.draft,
                        edit.dependents,
                        { added: true },
                      )}
                    />
                  ) : null}
                </div>
                <div className="setting-instance-actions">
                  <button
                    type="button"
                    className="axis-btn"
                    onClick={() => {
                      setEditingId(edit.detail.id);
                      setAdding(false);
                    }}
                  >
                    Edit
                  </button>
                  <button type="button" className="axis-btn" onClick={() => revertEdit(edit.detail.id)}>
                    Cancel
                  </button>
                </div>
              </div>
            </li>
          ) })),
          ...visibleRows.map((row) => {
            const instance =
              settings
                .map((item) => settingInstanceFromRow(item))
                .find((item) => item && item.settingDefinitionId === row.definitionId) ?? {};
            const canEdit = Boolean(byId[row.definitionId]) && !row.unsupportedEditor;
            const rowRemoved = Boolean(stagedRemoves[row.definitionId]);
            const rowEdit = rowRemoved ? undefined : edits[row.definitionId];
            const rowEditing = !rowRemoved && editingId === row.definitionId && Boolean(rowEdit);
            const rowDirty = Boolean(rowEdit && settingEditIsDirty(rowEdit));
            const canStageRemove = rowRemoved || remainingConfigured(row.definitionId) >= 1;
            return { categoryId: detailFor(row.definitionId)?.categoryId, node: (
              <li
                key={row.key}
                className={`setting-instance-row${rowEditing ? " is-editing" : ""}${rowDirty ? " is-dirty" : ""}${rowRemoved ? " is-removed" : ""}${canEdit && !rowRemoved ? " is-activatable" : ""}${focusId === row.definitionId ? " is-focused" : ""}`}
                title={canEdit && !rowRemoved ? "Double-click to edit" : undefined}
                onClick={() => setFocusId(row.definitionId)}
                onMouseDown={(event) => {
                  if (canEdit && !rowRemoved && event.detail > 1) event.preventDefault();
                }}
                onDoubleClick={(event) => {
                  if (!canEdit || rowRemoved) return;
                  if (
                    event.target instanceof Element &&
                    event.target.closest("button, a, input, textarea, select, label")
                  ) {
                    return;
                  }
                  openExisting(row.definitionId, instance);
                }}
              >
                <div className="setting-instance-head">
                  <div className="setting-instance-title-block">
                    <p className="setting-instance-name">
                      {row.displayName}
                      {rowRemoved ? (
                        <span className="setting-unsaved-pill is-removed">Removed</span>
                      ) : rowDirty ? (
                        <span className="setting-unsaved-pill">Unsaved</span>
                      ) : null}
                    </p>
                    {row.description ? <SettingDescription text={row.description} /> : null}
                  </div>
                  <div className="setting-instance-value">
                    {rowRemoved ? (
                      <SettingValueDiff
                        removed
                        lines={[{ label: "Value", before: row.valueSummary, after: "Removed" }]}
                      />
                    ) : rowEditing && rowEdit ? (
                      <SettingDraftEditor
                        detail={rowEdit.detail}
                        draft={rowEdit.draft}
                        dependents={rowEdit.dependents}
                        onChange={(draft) => patchDraft(row.definitionId, draft)}
                        compact
                      />
                    ) : rowDirty && rowEdit ? (
                      <SettingValueDiff
                        lines={diffSettingDrafts(
                          rowEdit.detail,
                          rowEdit.original,
                          rowEdit.draft,
                          rowEdit.dependents,
                        )}
                      />
                    ) : rowEdit ? (
                      <SettingValueWithDefaultCue
                        show={draftMatchesGraphDefault(rowEdit.detail, rowEdit.draft)}
                      >
                        {draftValueSummary(rowEdit.detail, rowEdit.draft, rowEdit.dependents)}
                      </SettingValueWithDefaultCue>
                    ) : (
                      <SettingValueWithDefaultCue show={row.matchesGraphDefault}>
                        {row.valueSummary}
                      </SettingValueWithDefaultCue>
                    )}
                    {rowEditing && rowDirty && rowEdit ? (
                      <SettingValueDiff
                        lines={diffSettingDrafts(
                          rowEdit.detail,
                          rowEdit.original,
                          rowEdit.draft,
                          rowEdit.dependents,
                        )}
                      />
                    ) : null}
                  </div>
                  <div className="setting-instance-actions">
                    {canEdit && !rowRemoved ? (
                      <button
                        type="button"
                        className="axis-btn"
                        onClick={() => {
                          if (rowEditing) {
                            revertEdit(row.definitionId);
                            return;
                          }
                          openExisting(row.definitionId, instance);
                        }}
                      >
                        {rowEditing ? "Revert" : "Edit"}
                      </button>
                    ) : !rowRemoved ? (
                      <span className="muted" style={{ fontSize: "0.72rem" }}>
                        View only
                      </span>
                    ) : null}
                    <button
                      type="button"
                      className="axis-btn"
                      disabled={busy || !canStageRemove}
                      title={
                        !canStageRemove
                          ? lastSettingTitle
                          : rowRemoved
                            ? "Keep this setting on the policy"
                            : freeform
                              ? "Stage removal; save from the object header"
                              : "Mark back as not configured; save from the object header"
                      }
                      onClick={() => {
                        if (rowRemoved) {
                          setStagedRemoves((current) => {
                            const next = { ...current };
                            delete next[row.definitionId];
                            return next;
                          });
                          return;
                        }
                        revertEdit(row.definitionId);
                        setStagedRemoves((current) => ({
                          ...current,
                          [row.definitionId]: {
                            definitionId: row.definitionId,
                            displayName: row.displayName,
                            valueSummary: row.valueSummary,
                          },
                        }));
                      }}
                    >
                      {rowRemoved ? "Undo" : freeform ? "Remove" : "Not configured"}
                    </button>
                  </div>
                </div>
                {row.unsupportedEditor ? (
                  <p className="setting-instance-note">
                    Group/collection editor is not in this pass — values stay as a summary.
                  </p>
                ) : null}
                {rowEditing && rowEdit && settingDraftHasDependents(rowEdit.draft) ? (
                  <div className="policy-setting-inline-editor">
                    <SettingDraftEditor
                      detail={rowEdit.detail}
                      draft={rowEdit.draft}
                      dependents={rowEdit.dependents}
                      onChange={(draft) => patchDraft(row.definitionId, draft)}
                      dependentsOnly
                    />
                  </div>
                ) : null}
              </li>
            ) };
          }),
          ...(showUnconfigured ? unconfigured.map((detail) => {
            const rowEdit = edits[detail.id];
            const rowEditing = editingId === detail.id && Boolean(rowEdit);
            const rowDirty = Boolean(rowEdit && settingEditIsDirty(rowEdit));
            return { categoryId: detail.categoryId, node: (
              <li
                key={`unconfigured:${detail.id}`}
                className={`setting-instance-row is-unconfigured${rowEditing ? " is-editing" : ""}${rowDirty ? " is-dirty" : ""}${focusId === detail.id ? " is-focused" : ""}`}
                onClick={() => setFocusId(detail.id)}
              >
                <div className="setting-instance-head">
                  <div className="setting-instance-title-block">
                    <p className="setting-instance-name">{detail.displayName}</p>
                    {detail.description ? <SettingDescription text={detail.description} /> : null}
                  </div>
                  <div className="setting-instance-value">
                    {rowEditing && rowEdit ? (
                      <SettingDraftEditor
                        detail={rowEdit.detail}
                        draft={rowEdit.draft}
                        dependents={rowEdit.dependents}
                        onChange={(draft) => patchDraft(detail.id, draft)}
                        compact
                      />
                    ) : rowDirty && rowEdit ? (
                      <SettingValueDiff
                        added
                        lines={diffSettingDrafts(
                          rowEdit.detail,
                          rowEdit.original,
                          rowEdit.draft,
                          rowEdit.dependents,
                          { added: true },
                        )}
                      />
                    ) : (
                      <span className="muted">Not configured</span>
                    )}
                    {rowEditing && rowDirty && rowEdit ? (
                      <SettingValueDiff
                        added
                        lines={diffSettingDrafts(
                          rowEdit.detail,
                          rowEdit.original,
                          rowEdit.draft,
                          rowEdit.dependents,
                          { added: true },
                        )}
                      />
                    ) : null}
                  </div>
                  <div className="setting-instance-actions">
                    {rowEditing ? (
                      <button type="button" className="axis-btn" onClick={() => revertEdit(detail.id)}>
                        Revert
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="axis-btn"
                        disabled={busy}
                        onClick={() => addUnconfigured(detail.id)}
                      >
                        Add
                      </button>
                    )}
                  </div>
                </div>
                {rowEditing && rowEdit && settingDraftHasDependents(rowEdit.draft) ? (
                  <div className="policy-setting-inline-editor">
                    <SettingDraftEditor
                      detail={rowEdit.detail}
                      draft={rowEdit.draft}
                      dependents={rowEdit.dependents}
                      onChange={(draft) => patchDraft(detail.id, draft)}
                      dependentsOnly
                    />
                  </div>
                ) : null}
              </li>
            ) };
          }) : []),
        ])}
        </div>
        {contextColumn}
        </div>
        </div>
      ) : needle ? null : unconfigured.length > 0 ? (
        <p className="muted">
          No settings are configured on this policy yet. Show not configured settings to add from the
          template, or use Add setting.
        </p>
      ) : settings.length === 0 ? (
        <p className="muted">
          No settings on this policy yet. Use Add setting to search the catalog and save here.
        </p>
      ) : (
        <CatalogSettingInstances settings={settings} />
      )}
      {confirmSave && pendingCount > 0 ? (
        <div
          className="axis-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !busy) setConfirmSave(false);
          }}
        >
          <div className="axis-modal axis-modal-wide" role="dialog" aria-modal="true" aria-labelledby="save-settings-title">
            <div className="assignment-dialog-head">
              <div>
                <p className="axis-kicker">Save to Graph</p>
                <h2 id="save-settings-title">
                  Save {pendingCount} change{pendingCount === 1 ? "" : "s"}?
                </h2>
                <p className="muted" style={{ margin: "0.35rem 0 0", fontSize: "0.75rem" }}>
                  These values will be written to Intune. Review the before and after for each change.
                </p>
              </div>
            </div>
            <ul className="setting-save-summary">
              {dirtyEdits.map((edit) => {
                const added = !existingIds.has(edit.detail.id);
                return (
                  <li key={edit.detail.id} className={`setting-save-summary-item${added ? " is-added" : ""}`}>
                    <p className="setting-instance-name">
                      {edit.detail.displayName}
                      {added ? <span className="setting-unsaved-pill is-added">New</span> : null}
                    </p>
                    <SettingValueDiff
                      added={added}
                      lines={diffSettingDrafts(
                        edit.detail,
                        edit.original,
                        edit.draft,
                        edit.dependents,
                        { added },
                      )}
                    />
                  </li>
                );
              })}
              {removedList.map((item) => (
                <li key={item.definitionId} className="setting-save-summary-item is-removed">
                  <p className="setting-instance-name">
                    {item.displayName}
                    <span className="setting-unsaved-pill is-removed">Removed</span>
                  </p>
                  <SettingValueDiff
                    removed
                    lines={[{ label: "Value", before: item.valueSummary, after: "Removed" }]}
                  />
                </li>
              ))}
            </ul>
            <div className="axis-modal-actions">
              <button
                type="button"
                className="axis-btn"
                disabled={busy}
                onClick={() => setConfirmSave(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="axis-btn axis-btn-primary"
                disabled={busy}
                onClick={() => void saveDrafts()}
              >
                {busy ? "Saving…" : "Save to Graph"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
