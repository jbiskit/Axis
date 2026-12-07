import { useEffect, useState } from "react";
import { fetchMdoCatalog, fetchPurviewCatalog } from "../tauri";

/** Control type per Exchange cmdlet parameter, read from the service when the catalog was built. */
export type MdoParam = {
  type:
    | "bool"
    | "int"
    | "text"
    | "list"
    | "enum"
    | "quarantineTag"
    | "flags"
    | "date"
    // Purview: a single hashtable, a list of them, DLP sensitive info types, JSON text, and flags sent as "A, B".
    | "keyValues"
    | "hashtables"
    | "sensitiveInfo"
    | "json"
    | "multi";
  options?: string[];
  /** `flags`: one bit per permission (`EndUserQuarantinePermissionsValue`), in portal order. Bits without a
   * portal name have no control there and are kept as they are. */
  bits?: Array<{ name: string; bit: number; portal?: string }>;
  min?: number;
  max?: number;
  /** `int`: a slider from `min` to `max`. */
  slider?: boolean;
  /** Slider value names from `min` up, in Microsoft Learn's wording. */
  levels?: string[];
  group?: string;
  /** The Defender portal's name for the setting, from Microsoft Learn. */
  portal?: string;
  /** `enum`: the portal's wording per value, from Microsoft Learn. */
  values?: Record<string, string>;
  /** The portal has no control for it (Microsoft Learn); listed under "PowerShell only". */
  powershellOnly?: boolean;
  /** Shown only while the settings it depends on hold these values, as in the portal. In an object every
   * setting must match (a list of values means any of them); in a list of objects any one object must. */
  showWhen?: MdoCondition | MdoCondition[];
  /** `enum`: the values the portal offers. The rest are listed as PowerShell only. */
  portalOptions?: string[];
  /** Microsoft Learn's syntax for each value; the planner refuses values that don't fit. */
  format?: "email" | "domain" | "nameEmail" | "fileType" | "xheader";
  /** The only values Microsoft Learn lists, such as language codes. */
  allowed?: string[];
  maxLength?: number;
  /** Purview: Set- changes this list through these parameters (locations, published labels). */
  add?: string;
  remove?: string;
  /** Purview: only New- takes it, so it can't change after creation. */
  createOnly?: boolean;
  /** Purview: only Set- takes it. */
  setOnly?: boolean;
  /** Purview: Learn lists the parameter without describing it. */
  undocumented?: boolean;
  /** `keyValues`: the keys Microsoft Learn documents. */
  keys?: string[];
};

export type MdoCondition = Record<string, unknown>;

/** Whether the portal shows `name` for this row: what it depends on is shown and holds an allowed value. */
export function mdoShown(params: Record<string, MdoParam>, row: Record<string, unknown>, name: string, seen: string[] = []): boolean {
  const when = params[name]?.showWhen;
  if (!when || seen.includes(name)) return true;
  const holds = (condition: MdoCondition) =>
    Object.entries(condition).every(
      ([key, allowed]) =>
        (Array.isArray(allowed) ? allowed : [allowed]).includes(row[key]) && mdoShown(params, row, key, [...seen, name]),
    );
  return Array.isArray(when) ? when.some(holds) : holds(when);
}

export type MdoKindCatalog = {
  /** Set- cmdlet, for the Microsoft Learn link. */
  cmdlet: string;
  ruleCmdlet?: string;
  createCmdlet?: string;
  params: Record<string, MdoParam>;
  ruleParams?: Record<string, MdoParam>;
  createOnly?: Record<string, MdoParam>;
  standard?: Record<string, unknown>;
  strict?: Record<string, unknown>;
  /** Purview kinds. */
  removeCmdlet?: string;
  nameMaxLength?: number;
  /** The Set- parameter that turns it on or off, and its values. */
  state?: { param: string; on: unknown; off: unknown };
  /** No Microsoft Learn reference pages (insider risk). */
  undocumented?: boolean;
  /** DLP rules: matched to their policy by `link`. */
  rules?: { cmdlet: string; createCmdlet: string; removeCmdlet: string; link: string; state: { param: string; on: unknown; off: unknown }; params: Record<string, MdoParam> };
};

export type MdoCatalog = Record<string, MdoKindCatalog>;

let pending: Promise<MdoCatalog> | null = null;

export function loadMdoCatalog(): Promise<MdoCatalog> {
  pending ??= Promise.all([fetchMdoCatalog(), fetchPurviewCatalog()]).then(([mdo, purview]) => ({ ...mdo, ...purview }));
  return pending;
}

export function useMdoCatalog(): MdoCatalog | null {
  const [catalog, setCatalog] = useState<MdoCatalog | null>(null);
  useEffect(() => {
    let live = true;
    void loadMdoCatalog().then((loaded) => live && setCatalog(loaded));
    return () => {
      live = false;
    };
  }, []);
  return catalog;
}

/** Parameter name in words, keeping acronyms: "EnableATPForSPOTeamsODB" → "Enable ATP for SPO teams ODB". */
export function paramLabel(name: string): string {
  const words = name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .split(" ");
  return words.map((word, index) => (index === 0 || /^[A-Z0-9]{2,}$/.test(word) ? word : word.toLowerCase())).join(" ");
}

/** Microsoft Learn page for a cmdlet, optionally at one parameter. */
export function learnUrl(cmdlet: string, parameter?: string): string {
  const page = `https://learn.microsoft.com/powershell/module/exchangepowershell/${cmdlet.toLowerCase()}`;
  return parameter ? `${page}#-${parameter.toLowerCase()}` : page;
}

/** Kinds whose policies have a rule: scope, priority and on/off. */
export const MDO_RULE_KINDS = new Set([
  "mdo:antiPhish",
  "mdo:antiSpam",
  "mdo:outboundSpam",
  "mdo:antiMalware",
  "mdo:safeLinks",
  "mdo:safeAttachments",
]);
/** Kinds Axis can create objects in. Global settings and presets exist once; presets are turned on in the portal. */
export const MDO_CREATE_KINDS = new Set([...MDO_RULE_KINDS, "mdo:quarantine", "mdo:allowBlock", "mdo:dkim"]);
export const MDO_DELETE_KINDS = new Set([...MDO_RULE_KINDS, "mdo:quarantine", "mdo:allowBlock"]);

const BUILT_IN_QUARANTINE = new Set(["AdminOnlyAccessPolicy", "DefaultFullAccessPolicy", "DefaultFullAccessWithNotificationPolicy"]);

/** Mirrors `mdo_read_only_reason` in exchange_write.rs. */
export function mdoReadOnlyReason(kind: string, row: Record<string, unknown>): string | null {
  if (kind !== "mdo:presetPolicies" && (row.RecommendedPolicyType === "Standard" || row.RecommendedPolicyType === "Strict")) {
    return "This policy belongs to a preset security policy. Change who it applies to under Preset policies.";
  }
  if (row.IsBuiltInProtection === true) return "Built-in protection is managed by Microsoft.";
  if (kind === "mdo:quarantine" && BUILT_IN_QUARANTINE.has(String(row.Name ?? ""))) {
    return "Built-in quarantine policies can't be changed.";
  }
  return null;
}

export function mdoCanDelete(kind: string, row: Record<string, unknown>): boolean {
  if (PURVIEW_KINDS.has(kind)) return true;
  return MDO_DELETE_KINDS.has(kind) && !mdoReadOnlyReason(kind, row) && row.IsDefault !== true;
}

/** Purview kinds written through Security & Compliance PowerShell (`purview.rs`). */
export const PURVIEW_KINDS = new Set([
  "purview:dlp",
  "purview:label",
  "purview:labelPolicy",
  "purview:adaptiveScope",
  "purview:insiderRisk",
  "purview:collection",
]);
/** Kinds with an on/off switch (the catalog's `state`). */
export const PURVIEW_SWITCH_KINDS = new Set(["purview:dlp", "purview:insiderRisk", "purview:collection"]);

/** Outbound spam rules scope senders; every other rule scopes recipients. */
export function scopeKeys(kind: string): { users: string; groups: string; domains: string } {
  return kind === "mdo:outboundSpam"
    ? { users: "From", groups: "FromMemberOf", domains: "SenderDomainIs" }
    : { users: "SentTo", groups: "SentToMemberOf", domains: "RecipientDomainIs" };
}
