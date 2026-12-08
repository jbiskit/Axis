import { useSyncExternalStore } from "react";

// Off until turned on in Settings: the chat sends questions and tenant data to an outside model provider.
const TENANT_CHAT_KEY = "axis.tenantChat";
const CHANGE_EVENT = "axis-tenant-chat";

function loadTenantChat(): boolean {
  try {
    return window.localStorage.getItem(TENANT_CHAT_KEY) === "1";
  } catch {
    return false;
  }
}

export function saveTenantChat(value: boolean): void {
  try {
    window.localStorage.setItem(TENANT_CHAT_KEY, value ? "1" : "0");
  } catch {
    /* ignore quota / private mode */
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

function subscribe(onChange: () => void) {
  // `storage` covers popout windows; the custom event covers this one.
  window.addEventListener("storage", onChange);
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(CHANGE_EVENT, onChange);
  };
}

/** The title-bar chat button and panel show only while Settings › Tenant chat is on. */
export function useTenantChat(): boolean {
  return useSyncExternalStore(subscribe, loadTenantChat, () => false);
}
