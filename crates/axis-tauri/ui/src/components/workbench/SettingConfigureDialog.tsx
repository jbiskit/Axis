import { createPortal } from "react-dom";
import type { CatalogSettingDetail } from "../../types/inventory";
import { SettingDraftEditor } from "./SettingDraftEditor";
import type { SettingValueDraft } from "../../lib/catalog";
import { ModalBackdrop, ModalClose } from "../ui/ModalBackdrop";

/**
 * A wide modal for configuring one catalog setting. The three-pane catalog view
 * leaves the inspector too narrow for long descriptions and nested dependents,
 * so configuring happens here instead.
 */
export function SettingConfigureDialog({
  detail,
  draft,
  dependents,
  path,
  source,
  busy = false,
  onChange,
  onApply,
  onClose,
}: {
  detail: CatalogSettingDetail;
  draft: SettingValueDraft;
  dependents: Record<string, CatalogSettingDetail>;
  path?: string | null;
  source?: string | null;
  busy?: boolean;
  onChange: (next: SettingValueDraft) => void;
  onApply: () => void;
  onClose: () => void;
}) {
  const context = [source, path].filter(Boolean).join(" · ");

  return createPortal(
    <ModalBackdrop className="setting-dialog-backdrop" onDismiss={onClose} disabled={busy} draft={draft}>
      <div className="setting-dialog" role="dialog" aria-modal="true" aria-label={detail.displayName}>
        <header className="setting-dialog-head">
          <div style={{ minWidth: 0, flex: 1 }}>
            <h2>{detail.displayName}</h2>
            {context ? <p className="setting-dialog-path">{context}</p> : null}
          </div>
          <ModalClose className="axis-btn axis-btn-ghost">Close</ModalClose>
        </header>

        <div className="setting-dialog-body">
          {detail.description ? (
            <p className="setting-dialog-desc">{detail.description}</p>
          ) : (
            <p className="setting-dialog-help">No catalog description for this setting.</p>
          )}
          {detail.helpText ? <p className="setting-dialog-help">{detail.helpText}</p> : null}
          <SettingDraftEditor
            detail={detail}
            draft={draft}
            dependents={dependents}
            onChange={onChange}
          />
        </div>

        <footer className="setting-dialog-foot">
          <span className="muted" style={{ fontSize: "var(--axis-text-2xs)" }}>
            {detail.id}
          </span>
          <span className="spacer" />
          <ModalClose>Cancel</ModalClose>
          <button type="button" className="axis-btn axis-btn-primary" disabled={busy} onClick={onApply}>
            {busy ? "Saving…" : "Apply"}
          </button>
        </footer>
      </div>
    </ModalBackdrop>,
    document.body,
  );
}
