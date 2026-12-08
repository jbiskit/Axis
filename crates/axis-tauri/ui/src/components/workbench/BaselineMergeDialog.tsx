import { useEffect, useMemo, useState } from "react";
import {
  catalogDescriptionFromPolicy,
  catalogPlatformFromPolicy,
  catalogSettingsFromPolicy,
  normalizeIntunePolicyExport,
} from "../../lib/baselines/policyExport";
import {
  allConflictsResolved,
  applyMergeResolutions,
  defaultResolutions,
  planPolicyMerge,
  settingDefinitionIdFromRow,
  settingDisplayLabel,
  settingValueFingerprint,
  settingValueSummary,
  type MergePlanOk,
  type MergeSourcePolicy,
} from "../../lib/baselines/mergePolicyExports";
import { asRecord } from "../../lib/baselines/settingLeaves";
import { tokenForSource } from "../../lib/baselines/sources";
import { requestObjectRefresh } from "../../lib/inspectorCache";
import { addSettingsToPolicy, createSettingsCatalogPolicy, deleteGraphObject, fetchBaselineExport, fetchGraphObjectDetail } from "../../lib/tauri";
import { navigate } from "../../lib/route";
import type { BaselineReferenceSourceInput, E8BaselineReference } from "../../types/inventory";
import { CloseButton } from "../ui/CloseButton";
import { BooleanToggle } from "./BooleanToggle";

type MergeReference = E8BaselineReference & { sourceId: string; sourceName: string };

/** One setting as shown in the comparison grid. */
type Cell = { summary: string; fingerprint: string };

/** A loaded policy: merge input plus display text per setting id (from rows that still carry definitions). */
type LoadedSource = MergeSourcePolicy & { cells: Record<string, Cell & { label: string }> };

/** A policy to compare. `policyId` marks a live tenant policy that can be merged into. */
export type CompareItem = {
  key: string;
  name: string;
  policyId?: string;
  load: () => Promise<LoadedSource>;
};

type LoadRow = { key: string; name: string; status: "loading" | "ready" | "error"; error: string | null };

function templateFamilyFromPolicy(policy: Record<string, unknown>): string | undefined {
  const family = asRecord(policy.templateReference)?.templateFamily;
  return typeof family === "string" ? family : undefined;
}

/** Builds a merge source from a policy object whose `settings` are Graph setting rows. */
function sourceFromPolicy(key: string, fallbackName: string, policy: Record<string, unknown>): LoadedSource {
  const raw = Array.isArray(policy.settings) ? policy.settings.map(asRecord).filter((row): row is Record<string, unknown> => Boolean(row)) : [];
  const settings = catalogSettingsFromPolicy(policy);
  if (settings.length === 0) throw new Error("No Settings Catalog settings in this policy.");
  const cells: LoadedSource["cells"] = {};
  raw.forEach((row, index) => {
    const id = settingDefinitionIdFromRow(row);
    if (!id || cells[id]) return;
    // Fingerprint the stripped row so it matches what the merge plan compares.
    cells[id] = { label: settingDisplayLabel(row, id), summary: settingValueSummary(row), fingerprint: settingValueFingerprint(settings[index] ?? row) };
  });
  const name =
    (typeof policy.name === "string" && policy.name.trim()) ||
    (typeof policy.displayName === "string" && policy.displayName.trim()) ||
    fallbackName;
  return {
    key,
    name,
    platform: catalogPlatformFromPolicy(policy),
    technologies: typeof policy.technologies === "string" ? policy.technologies : undefined,
    templateFamily: templateFamilyFromPolicy(policy),
    description: catalogDescriptionFromPolicy(policy),
    settings,
    cells,
  };
}

async function loadReference(reference: MergeReference, sources: BaselineReferenceSourceInput[]): Promise<LoadedSource> {
  const response = await fetchBaselineExport(reference.downloadUrl, tokenForSource(sources, reference.sourceId));
  if (response.error || response.document == null) throw new Error(response.error ?? "The baseline export was empty.");
  const fileName = reference.downloadUrl.split(/[\\/]/).pop() ?? `${reference.name}.json`;
  const policy = normalizeIntunePolicyExport(response.document, fileName);
  return sourceFromPolicy(`ref:${reference.sourceId}:${reference.id}`, reference.name, policy);
}

async function loadLivePolicy(id: string, name: string): Promise<LoadedSource> {
  const response = await fetchGraphObjectDetail("configurationPolicy", id);
  if (response.error || !response.detail) throw new Error(response.error ?? "Could not read the policy.");
  return sourceFromPolicy(`live:${id}`, name, { ...response.detail.object, settings: response.detail.settings ?? [] });
}

/** Pack library: combine baseline exports into a new tenant policy. */
export function BaselineMergeDialog({
  references,
  sources,
  kicker,
  onClose,
  onDone,
}: {
  references: MergeReference[];
  sources: BaselineReferenceSourceInput[];
  kicker: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const referenceKey = references.map((reference) => `${reference.sourceId}:${reference.id}`).join("\0");
  const items = useMemo<CompareItem[]>(
    () =>
      references.map((reference) => ({
        key: `ref:${reference.sourceId}:${reference.id}`,
        name: reference.name,
        load: () => loadReference(reference, sources),
      })),
    // Keyed on ids: callers pass fresh arrays on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [referenceKey, sources],
  );
  return <CompareMergeDialog items={items} kicker={kicker} onClose={onClose} onDone={onDone} />;
}

/** Tenant lists: compare selected Settings Catalog policies and merge them. */
export function PolicyCompareDialog({
  policies,
  onClose,
  onDone,
}: {
  policies: Array<{ id: string; name: string }>;
  onClose: () => void;
  onDone: () => void;
}) {
  const policyKey = policies.map((policy) => policy.id).join("\0");
  const items = useMemo<CompareItem[]>(
    () => policies.map((policy) => ({ key: `live:${policy.id}`, name: policy.name, policyId: policy.id, load: () => loadLivePolicy(policy.id, policy.name) })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [policyKey],
  );
  return <CompareMergeDialog items={items} kicker="Compare and merge" onClose={onClose} onDone={onDone} />;
}

const STATUS_LABEL = { same: "Same", different: "Different", partial: "Only in some" } as const;

function CompareMergeDialog({
  items,
  kicker,
  onClose,
  onDone,
}: {
  items: CompareItem[];
  kicker: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const [rows, setRows] = useState<LoadRow[]>([]);
  const [loaded, setLoaded] = useState<LoadedSource[]>([]);
  const [plan, setPlan] = useState<MergePlanOk | null>(null);
  const [planError, setPlanError] = useState<string | null>(null);
  const [resolutions, setResolutions] = useState<Record<string, string>>({});
  const [onlyDifferences, setOnlyDifferences] = useState(true);
  const [target, setTarget] = useState("new");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [platform, setPlatform] = useState<"windows" | "macos">("windows");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [maximized, setMaximized] = useState(false);
  const [deleteOn, setDeleteOn] = useState(false);
  const [deleteIds, setDeleteIds] = useState<string[]>([]);
  const [confirming, setConfirming] = useState(false);
  /** Link to the merged policy once the merge ran but some deletes failed. */
  const [finished, setFinished] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setRows(items.map((item) => ({ key: item.key, name: item.name, status: "loading", error: null })));
    setLoaded([]);
    setPlan(null);
    setPlanError(null);
    setResolutions({});
    setError(null);
    void (async () => {
      const ready: LoadedSource[] = [];
      for (const item of items) {
        if (cancelled) return;
        try {
          const source = await item.load();
          if (cancelled) return;
          ready.push(source);
          setRows((current) => current.map((row) => (row.key === item.key ? { ...row, status: "ready" } : row)));
        } catch (err) {
          if (cancelled) return;
          const message = err instanceof Error ? err.message : String(err);
          setRows((current) => current.map((row) => (row.key === item.key ? { ...row, status: "error", error: message } : row)));
        }
      }
      if (cancelled) return;
      setLoaded(ready);
      if (ready.length < 2) {
        setPlanError(ready.length === 0 ? "None of the selected policies could be read." : "Need at least two readable Settings Catalog policies to compare.");
        return;
      }
      const nextPlan = planPolicyMerge(ready);
      if (!nextPlan.ok) {
        // The comparison still shows; only merging is unavailable.
        setPlanError(`Merge unavailable: ${nextPlan.error}`);
        return;
      }
      setPlan(nextPlan);
      setResolutions(defaultResolutions(nextPlan));
      setName(nextPlan.defaultName);
      setDescription(nextPlan.description);
      setPlatform(nextPlan.platform);
    })();
    return () => {
      cancelled = true;
    };
  }, [items]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape" && !saving) onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, saving]);

  const grid = useMemo(() => {
    const ids: string[] = [];
    const seen = new Set<string>();
    for (const source of loaded) {
      for (const id of Object.keys(source.cells)) {
        if (!seen.has(id)) {
          seen.add(id);
          ids.push(id);
        }
      }
    }
    return ids
      .map((id) => {
        const cells = loaded.map((source) => source.cells[id]);
        const present = cells.filter((cell): cell is NonNullable<typeof cell> => Boolean(cell));
        const differs = new Set(present.map((cell) => cell.fingerprint)).size > 1;
        const status: keyof typeof STATUS_LABEL = differs ? "different" : present.length < loaded.length ? "partial" : "same";
        return { id, label: present[0]?.label ?? id, cells, status };
      })
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [loaded]);

  const counts = {
    same: grid.filter((row) => row.status === "same").length,
    different: grid.filter((row) => row.status === "different").length,
    partial: grid.filter((row) => row.status === "partial").length,
  };
  const shown = onlyDifferences ? grid.filter((row) => row.status !== "same") : grid;
  const conflictIds = new Set(plan?.conflicts.map((conflict) => conflict.settingKey) ?? []);
  const winnerOf = (id: string) => resolutions[id] ?? plan?.conflicts.find((conflict) => conflict.settingKey === id)?.defaultSourceKey;

  const stillLoading = rows.some((row) => row.status === "loading");
  const loadErrors = rows.filter((row) => row.status === "error");
  const liveTargets = items.filter((item) => item.policyId && loaded.some((source) => source.key === item.key));
  const intoExisting = target !== "new";
  const canMerge =
    plan != null && !stillLoading && allConflictsResolved(plan, resolutions) && (intoExisting || name.trim().length > 0);
  const mergedSettings = useMemo(() => (plan ? applyMergeResolutions(plan, resolutions) : []), [plan, resolutions]);
  // The policy being merged into is never offered for deletion.
  const deletable = liveTargets.filter((item) => item.policyId !== target);
  const toDelete = deleteOn ? deletable.filter((item) => deleteIds.includes(item.policyId!)) : [];
  const toDeleteKey = toDelete.map((item) => item.policyId).join(",");

  useEffect(() => setConfirming(false), [toDeleteKey, target]);

  async function merge() {
    if (!plan || !canMerge) return;
    if (toDelete.length > 0 && !confirming) {
      setConfirming(true);
      return;
    }
    setConfirming(false);
    setSaving(true);
    setError(null);
    try {
      let resultId: string;
      if (intoExisting) {
        const response = await addSettingsToPolicy(target, mergedSettings);
        if (response.error) {
          setError(response.error);
          return;
        }
        requestObjectRefresh(target);
        resultId = target;
      } else {
        const response = await createSettingsCatalogPolicy({ name: name.trim(), description, platform, settings: mergedSettings });
        if (response.error || !response.policy) {
          setError(response.error ?? "Create failed.");
          return;
        }
        resultId = response.policy.id;
      }
      const href = `/intune/policies/settings-catalog?platform=${platform}&policy=${encodeURIComponent(resultId)}`;
      // Originals are deleted only after the merge succeeded.
      const failures: string[] = [];
      for (const item of toDelete) {
        try {
          const response = await deleteGraphObject("configurationPolicy", item.policyId!);
          if (response.ok) window.dispatchEvent(new CustomEvent("axis:graph-object-deleted", { detail: { id: item.policyId } }));
          else failures.push(`${item.name}: ${response.error ?? "Delete failed."}`);
        } catch (err) {
          failures.push(`${item.name}: ${err instanceof Error ? err.message : "Delete failed."}`);
        }
      }
      if (failures.length > 0) {
        setFinished(href);
        setError(`The merge was saved. ${toDelete.length - failures.length} of ${toDelete.length} original policies deleted; ${failures.length} failed. ${failures.join(" ")}`);
        return;
      }
      onDone();
      navigate(href);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Merge failed.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="axis-modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !saving) onClose();
      }}
    >
      <div
        className="axis-modal axis-modal-wide"
        role="dialog"
        aria-modal="true"
        style={{
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          maxWidth: "98vw",
          maxHeight: "96vh",
          ...(maximized
            ? { width: "98vw", height: "96vh" }
            : { width: "min(96vw, 1200px)", height: "min(85vh, 52rem)", minWidth: "min(40rem, 96vw)", minHeight: "24rem", resize: "both" }),
        }}
      >
        <div className="assignment-dialog-head">
          <div>
            <p className="axis-kicker">{kicker}</p>
            <h2>
              Compare {items.length} polic{items.length === 1 ? "y" : "ies"}
            </h2>
            <p className="muted" style={{ margin: "0.35rem 0 0", fontSize: "0.75rem" }}>
              Settings are matched by setting definition. Where values differ, click the value to keep in the merge.
            </p>
          </div>
          <div style={{ display: "flex", gap: "0.35rem", alignItems: "flex-start" }}>
            <button
              type="button"
              className="axis-btn axis-btn-ghost"
              title={maximized ? "Restore the window size; drag the bottom-right corner to resize" : "Fill the screen"}
              onClick={() => setMaximized((value) => !value)}
            >
              {maximized ? "Restore" : "Maximize"}
            </button>
            <CloseButton onClick={finished ? onDone : onClose} disabled={saving} />
          </div>
        </div>

        {error ? <div className="axis-alert axis-alert-danger" role="alert">{error}</div> : null}
        {planError ? <div className="axis-alert axis-alert-warning">{planError}</div> : null}
        {stillLoading ? <p className="muted">Reading and comparing policies…</p> : null}
        {loadErrors.length > 0 ? (
          <div className="axis-alert axis-alert-warning">
            {loadErrors.length} polic{loadErrors.length === 1 ? "y" : "ies"} could not be read and {loadErrors.length === 1 ? "is" : "are"} left out.
            <ul style={{ margin: "0.4rem 0 0", paddingLeft: "1.1rem" }}>
              {loadErrors.map((row) => (
                <li key={row.key}>
                  {row.name}: {row.error}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {loaded.length >= 2 ? (
          <div className="object-action-fields" style={{ flex: 1, minHeight: 0, overflow: "auto", display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "1rem", flexWrap: "wrap" }}>
              <span className="muted" style={{ fontSize: "0.8rem" }}>
                {grid.length} settings · {counts.different} different · {counts.partial} only in some · {counts.same} same
              </span>
              <label className="wufb-toggle-row" style={{ marginLeft: "auto" }}>
                <BooleanToggle checked={onlyDifferences} ariaLabel="Show only differences" onChange={setOnlyDifferences} />
                <span>Only differences</span>
              </label>
            </div>
            <div style={{ flex: "1 0 12rem", minHeight: "12rem", overflow: "auto" }}>
              <table className="axis-table" style={{ fontSize: "0.8rem" }}>
                <thead>
                  <tr>
                    <th>Setting</th>
                    <th>Status</th>
                    {loaded.map((source) => (
                      <th key={source.key}>{source.name}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {shown.length === 0 ? (
                    <tr>
                      <td colSpan={loaded.length + 2} className="muted">
                        The selected policies configure every setting the same way.
                      </td>
                    </tr>
                  ) : null}
                  {shown.map((row) => {
                    const pickable = conflictIds.has(row.id) && !saving;
                    const winner = winnerOf(row.id);
                    return (
                      <tr key={row.id}>
                        <td title={row.id}>{row.label}</td>
                        <td>
                          <span className={`axis-pill${row.status === "different" ? " is-warning" : ""}`}>{STATUS_LABEL[row.status]}</span>
                        </td>
                        {row.cells.map((cell, index) => {
                          const source = loaded[index];
                          if (!cell) {
                            return (
                              <td key={source.key} className="muted">
                                Not configured
                              </td>
                            );
                          }
                          if (!pickable && !conflictIds.has(row.id)) {
                            return <td key={source.key}>{cell.summary}</td>;
                          }
                          const chosen = winner === source.key;
                          return (
                            <td
                              key={source.key}
                              style={chosen ? { background: "var(--axis-accent-soft)", boxShadow: "inset 3px 0 0 var(--axis-accent)" } : undefined}
                            >
                              <label className="axis-check" style={{ alignItems: "flex-start", gap: "0.4rem", cursor: pickable ? "pointer" : undefined }}>
                                <input
                                  type="radio"
                                  name={`winner-${row.id}`}
                                  checked={chosen}
                                  disabled={!pickable}
                                  onChange={() => setResolutions((current) => ({ ...current, [row.id]: source.key }))}
                                />
                                <span style={chosen ? { fontWeight: 600 } : undefined}>{cell.summary}</span>
                              </label>
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {plan ? (
              <>
                <label className="device-field">
                  Merge into
                  <select className="axis-input" value={target} disabled={saving} onChange={(event) => setTarget(event.target.value)}>
                    <option value="new">A new policy</option>
                    {liveTargets.map((item) => (
                      <option key={item.policyId} value={item.policyId}>
                        {item.name} (update this policy)
                      </option>
                    ))}
                  </select>
                </label>
                {intoExisting ? (
                  <p className="muted" style={{ margin: 0, fontSize: "0.75rem" }}>
                    The chosen values and every setting from the other policies are written into this policy. Its other settings, name and assignments stay. The other policies are not changed.
                  </p>
                ) : (
                  <>
                    <label className="device-field">
                      Policy name
                      <input className="axis-input" value={name} disabled={saving} onChange={(event) => setName(event.target.value)} />
                    </label>
                    <label className="device-field">
                      Description
                      <textarea className="axis-input object-action-description" value={description} rows={2} disabled={saving} onChange={(event) => setDescription(event.target.value)} />
                    </label>
                    <label className="device-field">
                      Platform
                      <select className="axis-input" value={platform} disabled={saving} onChange={(event) => setPlatform(event.target.value as "windows" | "macos")}>
                        <option value="windows">Windows</option>
                        <option value="macos">macOS</option>
                      </select>
                    </label>
                  </>
                )}
                {deletable.length > 0 ? (
                  <div className="stack" style={{ gap: "0.4rem" }}>
                    <label className="wufb-toggle-row">
                      <BooleanToggle
                        checked={deleteOn}
                        disabled={saving}
                        ariaLabel="Delete original policies after merging"
                        onChange={(next) => {
                          setDeleteOn(next);
                          if (next && deleteIds.length === 0) setDeleteIds(deletable.map((item) => item.policyId!));
                        }}
                      />
                      <span>Delete original policies after merging</span>
                    </label>
                    {deleteOn ? (
                      <>
                        <div style={{ display: "flex", gap: "0.4rem" }}>
                          <button type="button" className="axis-btn" disabled={saving} onClick={() => setDeleteIds(deletable.map((item) => item.policyId!))}>
                            Select all
                          </button>
                          <button type="button" className="axis-btn" disabled={saving} onClick={() => setDeleteIds([])}>
                            Clear
                          </button>
                        </div>
                        {deletable.map((item) => (
                          <label key={item.policyId} className="axis-check" style={{ justifyContent: "flex-start" }}>
                            <input
                              type="checkbox"
                              checked={deleteIds.includes(item.policyId!)}
                              disabled={saving}
                              onChange={(event) =>
                                setDeleteIds((current) =>
                                  event.target.checked ? [...current, item.policyId!] : current.filter((id) => id !== item.policyId),
                                )
                              }
                            />
                            <span>{item.name}</span>
                          </label>
                        ))}
                        <p className="muted" style={{ margin: 0, fontSize: "0.75rem" }}>
                          Deleted policies take their assignments with them.{" "}
                          {intoExisting ? "The policy you merge into keeps its own assignments." : "The new policy is created unassigned."} Deleting can't be undone. Policies are deleted only after the merge is saved.
                        </p>
                      </>
                    ) : null}
                  </div>
                ) : null}
              </>
            ) : null}
          </div>
        ) : null}

        <div className="object-action-footer">
          <p className="muted" style={confirming ? { color: "var(--axis-danger)" } : undefined}>
            {confirming
              ? `This deletes ${toDelete.length} polic${toDelete.length === 1 ? "y" : "ies"} after merging and can't be undone. Click again to confirm.`
              : plan
              ? `${mergedSettings.length} settings in the merge · ${plan.conflicts.length} conflict${plan.conflicts.length === 1 ? "" : "s"} resolved.${intoExisting ? "" : " The new policy is created unassigned."}`
              : "Assignments are not merged."}
          </p>
          <div className="device-actions">
            {finished ? (
              <>
                <button type="button" className="axis-btn" onClick={onDone}>
                  Close
                </button>
                <button
                  type="button"
                  className="axis-btn axis-btn-primary"
                  onClick={() => {
                    onDone();
                    navigate(finished);
                  }}
                >
                  Open merged policy
                </button>
              </>
            ) : (
              <>
                <button type="button" className="axis-btn" disabled={saving} onClick={confirming ? () => setConfirming(false) : onClose}>
                  {confirming ? "Back" : plan ? "Cancel" : "Close"}
                </button>
                {plan ? (
                  <button
                    type="button"
                    className={`axis-btn ${toDelete.length > 0 ? "axis-btn-danger" : "axis-btn-primary"}`}
                    disabled={saving || !canMerge}
                    onClick={() => void merge()}
                  >
                    {saving
                      ? "Merging…"
                      : toDelete.length > 0
                        ? `${confirming ? "Confirm: merge" : "Merge"} and delete ${toDelete.length}`
                        : intoExisting
                          ? "Merge into policy"
                          : "Create merged policy"}
                  </button>
                ) : null}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
