import { ModalBackdrop, ModalClose } from "../ui/ModalBackdrop";
export function ConfirmActionDialog({
  open,
  title,
  message,
  confirmLabel,
  danger,
  busy,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  if (!open) return null;
  return (
    <ModalBackdrop onDismiss={onCancel} disabled={busy}>
      <div className="axis-modal" role="dialog" aria-modal="true" aria-labelledby="confirm-title">
        <h2 id="confirm-title">{title}</h2>
        <p className="muted">{message}</p>
        <div className="axis-modal-actions">
          <ModalClose>Cancel</ModalClose>
          <button
            type="button"
            className={danger ? "axis-btn axis-btn-danger" : "axis-btn axis-btn-primary"}
            disabled={busy}
            onClick={onConfirm}
          >
            {busy ? "Working…" : confirmLabel}
          </button>
        </div>
      </div>
    </ModalBackdrop>
  );
}
