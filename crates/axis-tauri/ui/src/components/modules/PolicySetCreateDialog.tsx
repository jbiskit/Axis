import { useEffect, useState } from "react";
import { listRoleScopeTags, savePolicySet, type RoleScopeTag } from "../../lib/tauri";
import { PolicySetFields, setDraft, toInput, usePolicySetCandidates, type SetDraft } from "../workbench/PolicySetEditor";
import { Modal } from "./DefenderCreateDialog";
import type { ReviewHelpers } from "./ReviewWorkbench";

/** New policy set: name, description, scope tags and items. Groups are assigned from the inspector afterwards. */
export function PolicySetCreateDialog({ helpers, onClose }: { helpers: ReviewHelpers; onClose: () => void }) {
  const [draft, setDraftState] = useState<SetDraft>(setDraft(null, []));
  const [tags, setTags] = useState<RoleScopeTag[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const candidates = usePolicySetCandidates();

  useEffect(() => {
    listRoleScopeTags()
      .then(setTags)
      .catch((err) => {
        setTags([]);
        setError(`Could not load scope tags. Creating now uses Intune defaults. ${String(err)}`);
      });
  }, []);

  async function create() {
    setBusy(true);
    setError(null);
    try {
      const id = await savePolicySet(toInput(draft));
      helpers.reload();
      helpers.select(id);
      onClose();
    } catch (err) {
      // Stays open with Graph's message so nothing typed is lost. Reload: the set may exist without its items.
      setError(err instanceof Error ? err.message : String(err));
      helpers.reload();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      kicker="New"
      draft={draft}
      title="Create policy set"
      busy={busy}
      error={error}
      onClose={onClose}
      footer={
        <button type="button" className="axis-btn axis-btn-primary" disabled={busy || tags === null || !draft.displayName.trim()} onClick={() => void create()}>
          {busy ? "Creating…" : "Create"}
        </button>
      }
    >
      <PolicySetFields
        draft={draft}
        candidates={candidates.data}
        candidatesError={candidates.error}
        tags={tags}
        disabled={busy}
        onChange={setDraftState}
      />
    </Modal>
  );
}
