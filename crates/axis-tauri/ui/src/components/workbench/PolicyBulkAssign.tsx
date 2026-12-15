import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  allFilteredAreSelected,
  clearSelectionIds,
  pruneSelectionIds,
  toggleSelectionId,
} from "../../lib/listSelection";
import { READ_ONLY_WRITE_HINT, useReadOnly } from "../../lib/readOnly";
import { readAssignmentsForEdit } from "../../lib/tauri";
import type { CatalogPolicySummary } from "../../types/inventory";
import { AssignmentsEditor } from "./AssignmentsEditor";
import { CloseButton } from "../ui/CloseButton";

export function useCheckedIds(visibleIds: readonly string[]) {
  const [checkedIds, setCheckedIds] = useState<Set<string>>(() => new Set());
  const [bulkEditorOpen, setBulkEditorOpen] = useState(false);
  const [bulkTargetIds, setBulkTargetIds] = useState<string[]>([]);
  const visibleKey = visibleIds.join("\0");

  useEffect(() => {
    const allowed = visibleKey.length === 0 ? [] : visibleKey.split("\0");
    setCheckedIds((current) => {
      const next = pruneSelectionIds(current, allowed);
      if (next.size === current.size && [...next].every((id) => current.has(id))) {
        return current;
      }
      return next;
    });
  }, [visibleKey]);

  const allSelected = allFilteredAreSelected(checkedIds, visibleIds);

  function toggle(id: string) {
    setCheckedIds((current) => toggleSelectionId(current, id));
  }

  function toggleAll() {
    if (allSelected) {
      setCheckedIds(clearSelectionIds());
      return;
    }
    setCheckedIds(new Set(visibleIds));
  }

  /** Select or clear a subset without touching other checked ids. */
  function setMany(ids: readonly string[], selected: boolean) {
    setCheckedIds((current) => {
      const next = new Set(current);
      for (const id of ids) {
        if (selected) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }

  function clear() {
    setCheckedIds(clearSelectionIds());
    setBulkEditorOpen(false);
    setBulkTargetIds([]);
  }

  function openBulkEditor() {
    setBulkTargetIds([...checkedIds]);
    setBulkEditorOpen(true);
  }

  function closeBulkEditor() {
    setBulkEditorOpen(false);
    setBulkTargetIds([]);
  }

  return {
    checkedIds,
    bulkEditorOpen,
    bulkTargetIds,
    allSelected,
    toggle,
    toggleAll,
    setMany,
    clear,
    openBulkEditor,
    closeBulkEditor,
  };
}

export function SelectCheckbox({
  checked,
  indeterminate = false,
  disabled,
  label,
  onChange,
}: {
  checked: boolean;
  indeterminate?: boolean;
  disabled?: boolean;
  label: string;
  onChange: () => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate && !checked;
  }, [indeterminate, checked]);
  return (
    <label className="axis-check" onClick={(event) => event.stopPropagation()}>
      <input
        ref={ref}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={onChange}
        aria-label={label}
      />
    </label>
  );
}

export function BulkAssignBar({
  count,
  onEdit,
  onClear,
  extra,
  editDisabled = false,
  editHint,
  editLabel = "Update assignments",
}: {
  count: number;
  onEdit?: () => void;
  onClear: () => void;
  extra?: ReactNode;
  editDisabled?: boolean;
  editHint?: string;
  /** Primary action label (defaults to assignment bulk-edit). */
  editLabel?: string;
}) {
  const readOnly = useReadOnly();
  if (count === 0) return null;
  const primaryDisabled = readOnly || editDisabled;
  return (
    <div className="bulk-assign-bar">
      <p className="bulk-assign-count">
        {count} selected
      </p>
      <div className="device-actions">
        {extra}
        {onEdit ? (
        <button
          type="button"
          className="axis-btn axis-btn-primary"
          disabled={primaryDisabled}
          title={readOnly ? READ_ONLY_WRITE_HINT : editHint}
          onClick={onEdit}
        >
          {editLabel}
        </button>
        ) : null}
        <button type="button" className="axis-btn" onClick={onClear}>
          Clear selection
        </button>
      </div>
    </div>
  );
}

export function AssignmentsDialog({
  open,
  kind,
  policies,
  onClose,
  onSaved,
}: {
  open: boolean;
  kind: string;
  policies: CatalogPolicySummary[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [seed, setSeed] = useState<Awaited<ReturnType<typeof readAssignmentsForEdit>> | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const targetKey = policies.map((policy) => policy.id).join("\0");
  const mixedApps = kind === "mobileApp" && policies.some((p) => p.odataType !== policies[0].odataType);
  const odataType = mixedApps ? null : seed?.appType ?? policies[0]?.odataType ?? null;

  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) {
      setSeed(null);
      setLoadError(null);
      return;
    }
    let cancelled = false;
    setLoadError(null);
    if (policies.length !== 1) {
      setSeed({ assignments: [], appType: undefined });
      return () => {
        cancelled = true;
      };
    }
    setSeed(null);
    const policy = policies[0];
    void readAssignmentsForEdit(kind, policy.id)
      .then((rows) => {
        if (!cancelled) setSeed(rows);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setLoadError(error instanceof Error ? error.message : "Failed to load assignments.");
      });
    return () => {
      cancelled = true;
    };
  }, [kind, open, targetKey]);

  const names = useMemo(
    () => policies.map((policy) => policy.name).join(", "),
    [policies],
  );

  if (!open || policies.length === 0) return null;

  return (
    <div
      className="axis-modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="axis-modal axis-modal-wide"
        role="dialog"
        aria-modal="true"
        aria-labelledby="assignments-dialog-title"
      >
        <div className="assignment-dialog-head">
          <div>
            <p className="axis-kicker">{policies.length > 1 ? "Bulk" : "Assignments"}</p>
            <h2 id="assignments-dialog-title">
              {policies.length > 1
                ? `${policies.length} ${bulkNoun(kind, policies.length)}`
                : policies[0]?.name ?? "Assignments"}
            </h2>
            <p className="muted" style={{ margin: "0.35rem 0 0", fontSize: "0.75rem" }}>
              {policies.length > 1
                ? "Review changes for each selection before saving."
                : "Save writes this assignment list to Graph."}
            </p>
            <p className="muted" style={{ margin: "0.25rem 0 0", fontSize: "0.75rem" }} title={names}>
              {policies.length <= 8
                ? names
                : `${policies
                    .slice(0, 8)
                    .map((policy) => policy.name)
                    .join(", ")} +${policies.length - 8} more`}
            </p>
          </div>
          <CloseButton onClick={onClose} />
        </div>
        {loadError ? (
          <div className="axis-alert axis-alert-danger">{loadError} Close and retry before editing.</div>
        ) : seed == null ? (
          <p className="muted">Loading current assignments…</p>
        ) : (
          <AssignmentsEditor
            kind={kind}
            targets={policies.map((policy) => ({ id: policy.id, title: policy.name, odataType: seed.appType ?? policy.odataType }))}
            title={policies.length === 1 ? policies[0].name : `${policies.length} ${bulkNoun(kind, policies.length)}`}
            assignments={seed.assignments}
            objectOdataType={odataType}
            onSaved={onSaved}
          />
        )}
      </div>
    </div>
  );
}

function bulkNoun(kind: string, count: number): string {
  const plural = count !== 1;
  if (kind === "mobileApp") return plural ? "apps" : "app";
  if (kind.startsWith("script:")) {
    if (kind.endsWith("remediation")) return plural ? "remediations" : "remediation";
    if (kind.endsWith("compliance")) return plural ? "compliance scripts" : "compliance script";
    return plural ? "scripts" : "script";
  }
  return plural ? "policies" : "policy";
}
