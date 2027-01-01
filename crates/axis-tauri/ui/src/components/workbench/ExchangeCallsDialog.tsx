import type { ExchangeCall } from "../../lib/tauri";
import { ModalBackdrop, ModalClose } from "../ui/ModalBackdrop";

function psValue(value: unknown): string {
  if (value === null || value === undefined) return "$null";
  if (typeof value === "number") return String(value);
  if (Array.isArray(value)) return value.length ? value.map(psValue).join(",") : "$null";
  // Hashtables (Purview conditions) are shown as the JSON Axis sends.
  const text = typeof value === "object" ? JSON.stringify(value) : String(value);
  return `'${text.replace(/'/g, "''")}'`;
}

/** The call as an admin would type it in Exchange Online PowerShell. */
export function psLine(call: ExchangeCall): string {
  const parts = Object.entries(call.parameters).map(([name, value]) =>
    typeof value === "boolean" ? `-${name}:$${value}` : `-${name} ${psValue(value)}`,
  );
  return [call.cmdlet, ...parts].join(" ");
}

/** Review step for Defender for Office writes: exactly the calls Axis will send, in order. */
export function ExchangeCallsDialog({
  title,
  calls,
  busy,
  error,
  confirmLabel,
  onConfirm,
  onClose,
}: {
  title: string;
  calls: ExchangeCall[];
  busy: boolean;
  error?: string | null;
  confirmLabel: string;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <ModalBackdrop onDismiss={onClose} disabled={busy}>
      <div className="axis-modal object-action-pane" role="dialog" aria-modal="true">
        <div className="assignment-dialog-head">
          <div>
            <p className="axis-kicker">Review</p>
            <h2>{title}</h2>
          </div>
          <ModalClose />
        </div>
        <p className="muted">Axis sends these Exchange Online PowerShell calls, in this order.</p>
        {error ? <div className="axis-alert axis-alert-danger">{error}</div> : null}
        <ol className="mdo-calls">
          {calls.map((call, index) => (
            <li key={index}>
              <code>{psLine(call)}</code>
            </li>
          ))}
        </ol>
        <div className="object-action-footer">
          <span />
          <div className="device-actions">
            <ModalClose>Cancel</ModalClose>
            <button type="button" className="axis-btn axis-btn-primary" disabled={busy} onClick={onConfirm}>
              {busy ? "Working…" : confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </ModalBackdrop>
  );
}
