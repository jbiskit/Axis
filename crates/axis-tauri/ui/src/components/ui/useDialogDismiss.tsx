import { useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState, type ComponentProps, type RefObject } from "react";
import { createPortal } from "react-dom";

export function DiscardChangesDialog({ onContinue, onDiscard }: {
  onContinue: () => void;
  onDiscard: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const message = useId();

  // The confirmation must also sit above editors opened with showModal().
  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);

  return createPortal(
    <dialog ref={dialog} className="axis-modal discard-changes" closedby="any"
      aria-labelledby={title} aria-describedby={message}
      onClick={event => event.stopPropagation()}
      onKeyDown={event => {
        event.stopPropagation();
        if (event.key === "Escape" && event.repeat) event.preventDefault();
      }}
      onCancel={event => {
        event.stopPropagation();
        event.preventDefault();
        onContinue();
      }}>
      <h2 id={title}>Unsaved changes</h2>
      <p id={message}>Closing now will discard your unsaved changes.</p>
      <div className="axis-modal-actions">
        <button type="button" className="axis-btn" onClick={onContinue}>Continue editing</button>
        <button type="button" className="axis-btn axis-btn-danger" onClick={onDiscard}>Discard changes</button>
      </div>
    </dialog>,
    document.body
  );
}

type Guard = boolean | (() => boolean);
const active = (guard: Guard) => typeof guard === "function" ? guard() : guard;

export function useDialogDismiss(
  root: RefObject<HTMLElement | null>, onDismiss: () => void, dirty: Guard, busy: Guard = false
) {
  const [asking, setAsking] = useState(false);

  function requestDismiss() {
    if (active(busy) || asking) return;
    if (active(dirty)) setAsking(true);
    else onDismiss();
  }

  function dismissOutside() {
    if (!asking && !active(busy) && !active(dirty)) onDismiss();
  }

  // A disabled or removed control can leave focus on the document body.
  const handleEscape = useEffectEvent((event: KeyboardEvent) => {
    if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
    const dialogs = document.querySelectorAll("dialog:modal");
    const stack = dialogs.length ? dialogs : document.querySelectorAll("[data-dismiss-layer]");
    if (stack[stack.length - 1] !== root.current) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!event.repeat) requestDismiss();
  });

  useEffect(() => {
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, []);

  const confirmation = asking && <DiscardChangesDialog
    onContinue={() => setAsking(false)}
    onDiscard={() => {
      setAsking(false);
      if (!active(busy)) onDismiss();
    }}
  />;

  return { requestDismiss, dismissOutside, confirmation };
}

export function useNativeDialogDismiss(
  dialog: RefObject<HTMLDialogElement | null>, onDismiss: () => void, dirty: boolean, busy = false
) {
  const { requestDismiss, confirmation } = useDialogDismiss(dialog, onDismiss, dirty, busy);
  // Repeated native Escape requests can be non-cancelable. Catch the key before the browser closes the editor.
  const dialogProps: ComponentProps<"dialog"> = {
    closedby: busy || dirty ? "none" : "any",
    onCancel(event) {
      event.preventDefault();
      requestDismiss();
    },
  };
  return { requestDismiss, confirmation, dialogProps };
}
