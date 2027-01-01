import { useEffect, useState } from "react";
import {
  cancelPendingLeave,
  confirmPendingLeave,
  hasUnsavedInspectorChanges,
  subscribeUnsavedLeave,
} from "../../lib/inspectorDrafts";
import { DiscardChangesDialog } from "../ui/useDialogDismiss";

export function UnsavedLeaveGuard() {
  const [open, setOpen] = useState(false);

  useEffect(() => subscribeUnsavedLeave(() => setOpen(true)), []);

  useEffect(() => {
    function onBeforeUnload(event: BeforeUnloadEvent) {
      if (!hasUnsavedInspectorChanges()) return;
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, []);

  return open && (
    <DiscardChangesDialog
      onContinue={() => {
        cancelPendingLeave();
        setOpen(false);
      }}
      onDiscard={() => {
        confirmPendingLeave();
        setOpen(false);
      }}
    />
  );
}
