import { useState } from "react";
import { useInventory } from "../../hooks/useInventory";
import { saveAssignmentFilter } from "../../lib/tauri";
import { AssignmentFilterFields, filterDraft, type FilterDraft } from "../workbench/AssignmentFilterEditor";
import { Modal } from "./DefenderCreateDialog";
import { loaderFor, type ReviewHelpers } from "./ReviewWorkbench";

/** New assignment filter: blank or a copy of one in this tenant. Intune checks the rule when it's created. */
export function AssignmentFilterCreateDialog({ helpers, onClose }: { helpers: ReviewHelpers; onClose: () => void }) {
  const existing = useInventory(loaderFor("assignmentFilter"), true, true).items.filter((row) => typeof row.id === "string");
  const [draft, setDraft] = useState<FilterDraft>(filterDraft(null));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function startFrom(value: string) {
    const source = existing.find((row) => row.id === value);
    setDraft(source ? { ...filterDraft(source), displayName: `${String(source.displayName ?? "")} (copy)` } : filterDraft(null));
  }

  async function create() {
    setBusy(true);
    setError(null);
    try {
      const id = await saveAssignmentFilter(draft);
      helpers.reload();
      helpers.select(id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  const ready = draft.displayName.trim() !== "" && draft.rule.trim() !== "" && draft.platform !== "";
  return (
    <Modal
      kicker="New"
      draft={draft}
      title="Assignment filter"
      busy={busy}
      error={error}
      onClose={onClose}
      footer={
        <button type="button" className="axis-btn axis-btn-primary" disabled={busy || !ready} onClick={() => void create()}>
          {busy ? "Creating…" : "Create"}
        </button>
      }
    >
      <label className="device-field">
        Start from
        <select className="axis-input" defaultValue="" disabled={busy} onChange={(event) => startFrom(event.target.value)}>
          <option value="">Blank</option>
          {existing.map((row) => (
            <option key={String(row.id)} value={String(row.id)}>
              Copy of {String(row.displayName ?? row.id)}
            </option>
          ))}
        </select>
      </label>
      <AssignmentFilterFields draft={draft} creating disabled={busy} onChange={setDraft} />
    </Modal>
  );
}
