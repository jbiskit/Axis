import type { SessionMode } from "../types/glance";
import { SignInLink } from "./SignInLink";
import { ModalBackdrop, ModalClose } from "./ui/ModalBackdrop";

export function ContextSwapDialog({
  targetMode,
  url,
  onCancel,
}: {
  targetMode: SessionMode;
  url: string;
  onCancel: () => void;
}) {
  const elevating = targetMode === "admin";
  return (
    <ModalBackdrop onDismiss={onCancel}>
      <div className="axis-modal context-swap-dialog" role="dialog" aria-modal="true">
        <div className="assignment-dialog-head">
          <div>
            <p className="axis-kicker">Swap context</p>
            <h2>{elevating ? "Read & Write sign-in" : "Read-only sign-in"}</h2>
          </div>
          <ModalClose>Cancel</ModalClose>
        </div>
        <SignInLink url={url} />
      </div>
    </ModalBackdrop>
  );
}

export function MissingContextDialog({
  targetMode,
  onAddRegistration,
  onClose,
}: {
  targetMode: SessionMode;
  onAddRegistration: () => void;
  onClose: () => void;
}) {
  const elevating = targetMode === "admin";
  return (
    <ModalBackdrop onDismiss={onClose}>
      <div className="axis-modal context-swap-dialog" role="dialog" aria-modal="true">
        <div className="assignment-dialog-head">
          <div>
            <p className="axis-kicker">Swap context</p>
            <h2>Add {elevating ? "Read & Write" : "read-only"} access</h2>
          </div>
          <ModalClose />
        </div>
        <p className="muted" style={{ margin: 0 }}>
          {elevating
            ? "This tenant has no saved Read & Write app registration to switch to."
            : "This tenant has no saved read-only app registration to switch to."}
        </p>
        <p className="muted" style={{ margin: "0.75rem 0 0" }}>
          Choose an app registration or Microsoft Graph in Portfolio → Tenants. Your current session stays open during setup.
        </p>
        <div className="axis-modal-actions">
          <ModalClose>Cancel</ModalClose>
          <button type="button" className="axis-btn axis-btn-primary" onClick={onAddRegistration}>
            Add connection in Tenants
          </button>
        </div>
      </div>
    </ModalBackdrop>
  );
}
