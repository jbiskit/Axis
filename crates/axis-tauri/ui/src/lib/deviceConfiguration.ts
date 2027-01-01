import { deviceConfigurationSchema } from "./tauri";
import { humanizeSettingToken } from "./catalogSettingDisplay";

export const ringType = "#microsoft.graph.windowsUpdateForBusinessConfiguration";
export const domainType = "#microsoft.graph.windowsDomainJoinConfiguration";
export function profileType(type?: string | null) {
  if (type === ringType) return "Windows update ring";
  const token = type?.split(".").pop();
  return token ? humanizeSettingToken(token.replace(/(\d)([A-Z])/g, "$1 $2")) : "Classic profile";
}

export function profilePlatform(type?: string | null) {
  const key = type?.split(".").pop()?.toLowerCase() ?? "";
  if (key.startsWith("windows") || key.startsWith("sharedpc")) return "Windows";
  if (key.startsWith("android")) return "Android";
  if (key.startsWith("macos")) return "macOS";
  if (key.startsWith("ios")) return "iOS";
  return null;
}

export type Field = { key: string; type: string; nullable: boolean; options: string[]; label?: string; description?: string };
type Profiles = Map<string, Field[]>;
const metadata = new Set(["id", "createdDateTime", "lastModifiedDateTime", "version", "supportsScopeTags", "roleScopeTagIds",
  "assignments", "isAssigned", "deviceStatuses", "deviceStatusOverview", "userStatuses", "userStatusOverview", "extras",
  "isKioskModeExitCodeSet", "isPasswordSet", "isSharedSecretSet"]);
export const profileKey = (key: string) => !key.includes("@") && !metadata.has(key) && !/^is[A-Z].*Set$/.test(key);

function parseSchema(xml: string): Profiles {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  const schema = Array.from(doc.getElementsByTagNameNS("*", "Schema")).find((el) => el.getAttribute("Namespace") === "microsoft.graph");
  if (!schema) throw new Error("Microsoft Graph did not return a usable profile schema.");
  const entities = new Map<string, Element>();
  const enums = new Map<string, string[]>();
  for (const el of Array.from(schema.children)) {
    const name = el.getAttribute("Name")!;
    if (el.localName === "EntityType") entities.set(name, el);
    if (el.localName === "EnumType" && el.getAttribute("IsFlags") !== "true") {
      enums.set(name, Array.from(el.children).filter((c) => c.localName === "Member").map((c) => c.getAttribute("Name")!));
    }
  }
  const result: Profiles = new Map();
  for (const [name, entity] of entities) {
    if (entity.getAttribute("Abstract") === "true" || name === "unsupportedDeviceConfiguration" || name === "deviceConfiguration") continue;
    const chain: Element[] = [];
    let current: Element | undefined = entity;
    while (current && !chain.includes(current)) {
      chain.unshift(current);
      const base: string | undefined = current.getAttribute("BaseType")?.split(".").pop();
      if (!base || current.getAttribute("Name") === "deviceConfiguration") break;
      current = entities.get(base);
    }
    if (chain[0]?.getAttribute("Name") !== "deviceConfiguration") continue;
    const fields: Field[] = [];
    for (const el of chain.flatMap((item) => Array.from(item.children))) {
      const key = el.getAttribute("Name") ?? "";
      if (el.localName !== "Property" || !profileKey(key)) continue;
      const type = el.getAttribute("Type") ?? "";
      const annotation = (term: string) => Array.from(el.children).find((a) => a.getAttribute("Term")?.endsWith(term))?.getAttribute("String") ?? undefined;
      fields.push({ key, type, nullable: el.getAttribute("Nullable") !== "false",
        options: enums.get(type.split(".").pop()!) ?? [], label: annotation(".DisplayName"), description: annotation(".Description") });
    }
    result.set("#microsoft.graph." + name, fields);
  }
  if (!result.has(domainType)) throw new Error("Device configuration types are unavailable.");
  return result;
}

let pending: Promise<Profiles> | undefined;
export function profileSchema() {
  return pending ??= deviceConfigurationSchema().then(parseSchema).catch((error) => {
    pending = undefined;
    throw error;
  });
}
