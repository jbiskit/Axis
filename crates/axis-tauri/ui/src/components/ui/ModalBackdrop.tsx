import { createContext, useContext, useRef, useState, type ReactNode } from "react";
import { CloseButton } from "./CloseButton";
import { useDialogDismiss } from "./useDialogDismiss";

const DismissContext = createContext<{ requestDismiss: () => void; disabled?: boolean } | null>(null);

export function ModalClose({ children, className = "axis-btn" }: { children?: ReactNode; className?: string }) {
  const dismiss = useContext(DismissContext);
  if (!dismiss) throw new Error("ModalClose requires a ModalBackdrop");
  const { requestDismiss, disabled } = dismiss;
  return children === undefined
    ? <CloseButton onClick={requestDismiss} disabled={disabled} />
    : <button type="button" className={className} onClick={requestDismiss} disabled={disabled}>{children}</button>;
}

type Props = {
  children: ReactNode;
  onDismiss: () => void;
  disabled?: boolean;
  dirty?: boolean;
  /** Immutable, JSON-compatible form values present when the dialog opens. */
  draft?: unknown;
  className?: string;
};

export function ModalBackdrop({ children, onDismiss, disabled, dirty, draft, className = "axis-modal-backdrop" }: Props) {
  const [initial] = useState(() => draft);
  const backdrop = useRef<HTMLDivElement>(null);
  const outside = useRef(false);
  const { requestDismiss, dismissOutside, confirmation } = useDialogDismiss(
    backdrop,
    onDismiss,
    () => !!dirty || !!backdrop.current?.querySelector('[data-prevent-dismiss="true"]') ||
      (draft !== initial && JSON.stringify(draft) !== JSON.stringify(initial)),
    () => !!disabled || !!backdrop.current?.querySelector('[data-dismiss-busy="true"]')
  );

  return (
    <div
      ref={backdrop}
      data-dismiss-layer=""
      className={className}
      role="presentation"
      onPointerDownCapture={event => {
        outside.current = event.button === 0 && event.target === event.currentTarget;
      }}
      onPointerUpCapture={event => {
        if (event.target !== event.currentTarget) outside.current = false;
      }}
      onClick={event => {
        if (event.target !== event.currentTarget) return;
        event.stopPropagation();
        // A drag between the backdrop and the form can also produce a click here.
        if (!outside.current) return;
        outside.current = false;
        dismissOutside();
      }}
    >
      <DismissContext.Provider value={{ requestDismiss, disabled }}>{children}</DismissContext.Provider>
      {confirmation}
    </div>
  );
}
