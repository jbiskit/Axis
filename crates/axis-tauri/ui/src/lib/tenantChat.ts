import { useSyncExternalStore } from "react";
import { emitTo } from "@tauri-apps/api/event";
import { navigate, parseHash, PORTFOLIO_PATH, PORTFOLIO_SETTINGS } from "./route";

// Off until turned on in Settings: the chat sends questions and tenant data to an outside model provider.
const TENANT_CHAT_KEY = "axis.tenantChat";
const CHANGE_EVENT = "axis-tenant-chat";
const SOURCE_KEY = "axis.chat.source";
const REVISION_KEY = "axis.chat.connectionRevision";
export const EFFORT_KEY = "axis.chat.effort";
export const chatModelKey = (family: "anthropic" | "bedrock") => `axis.chat.model.${family}`;
export const CHAT_SOURCES = {
  key: "Anthropic API key",
  bedrock: "Amazon Bedrock API key",
  aws: "AWS profile / SSO",
  ant: "Anthropic CLI",
};
export type ChatSource = keyof typeof CHAT_SOURCES;
export type SavedConnection = Exclude<ChatSource, "ant"> | "openai";

export function chatFamily(source: ChatSource) {
  return source === "bedrock" || source === "aws" ? "bedrock" : "anthropic";
}

export function selectedChatSource(): ChatSource | null {
  return localStorage.getItem(SOURCE_KEY) as ChatSource | null;
}

export function selectChatSource(source: ChatSource | null) {
  if (source) localStorage.setItem(SOURCE_KEY, source);
  else localStorage.removeItem(SOURCE_KEY);
  // Replacing a key under the same provider must also start a fresh conversation.
  localStorage.setItem(REVISION_KEY, crypto.randomUUID());
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export function useChatRevision() {
  return useSyncExternalStore(subscribe, () => localStorage.getItem(REVISION_KEY));
}

export const AI_SETTINGS_EVENT = "open-ai-settings";

export function openAiSettings() {
  const { pathname } = parseHash();
  if (pathname === "/popout") {
    void emitTo("main", AI_SETTINGS_EVENT);
    return;
  }
  const section = document.getElementById("ai-settings");
  if (section) section.scrollIntoView({ block: "start" });
  else navigate((pathname === PORTFOLIO_PATH ? PORTFOLIO_SETTINGS : "/intune/app-settings") + "?section=ai");
}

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

/** The title-bar chat button and panel show only while Settings › AI is on. */
export function useTenantChat(): boolean {
  return useSyncExternalStore(subscribe, loadTenantChat, () => false);
}
