import { useEffect, useState } from "react";
import { currentRelease, releases } from "./axisCore/release";
import type { Rule } from "./axisCore/rules";
import { tenantChecks, tenantCheckIds, rulesVersion, type TenantCheck } from "./tenantChecks";
import { severities } from "./reportActions";
import { checkError, customRule, type CustomCheck } from "./customChecks";

export type ProfileCheck = Rule | (TenantCheck & { severity?: never; threshold?: never });
export type CheckOverride = { severity?: Rule["severity"]; threshold?: number };
export type ProfileException = {
  controlId: string;
  tenantId: string;
  owner: string;
  reason: string;
  expires: string;
};
export type ProfileDraft = {
  id: string;
  name: string;
  release: string;
  rulesVersion?: string;
  checks: string[];
  customChecks?: CustomCheck[];
  overrides: Record<string, CheckOverride>;
  exceptions: ProfileException[];
};
export type ProfileVersion = ProfileDraft & { version: number; savedAt: string; note: string };

const storageKey = "axis.assessment.profiles.v1";
export const profileKey = (p: ProfileVersion) => "profile:" + p.id + "@" + p.version;
export const profileTitle = (p: ProfileVersion) => p.name + " · v" + p.version;
export const today = () => new Date().toISOString().slice(0, 10);
export const latestVersions = (versions: ProfileVersion[]) =>
  [...new Map(versions.map(v => [v.id, v])).values()];

export function releaseFor(version: string) {
  const release = releases.find(r => r.profile.version === version);
  if (!release) throw new Error("The installed Axis build cannot evaluate Core " + version + ".");
  return release;
}

export function profileChecks(release: string, customChecks: CustomCheck[] = []): ProfileCheck[] {
  return [...customChecks.map(customRule), ...releaseFor(release).controls, ...tenantChecks];
}

export function profileSources(draft: ProfileDraft) {
  const n = draft.checks.filter(id => tenantCheckIds.has(id)).length;
  const authored = draft.customChecks?.filter(c => draft.checks.includes(c.id)).length ?? 0;
  return [draft.checks.length > n + authored && "Core " + draft.release, n && "Axis rules " + rulesVersion,
    authored && "Custom checks (" + authored + ")"].filter(Boolean).join(" + ") || "No checks selected";
}

export function configuredRule(rule: Rule, override?: CheckOverride): Rule {
  if (!override) return rule;
  const { severity = rule.severity, threshold } = override;
  if (threshold === undefined) return { ...rule, severity };
  const range = rule.threshold;
  if (!range || !Number.isInteger(threshold) || threshold < range.min || threshold > range.max) {
    throw new Error("Invalid threshold for " + rule.title + ".");
  }
  // Preserve the pinned release's mappings, references and access requirements.
  const { expected, scope, remediation, evaluate, evidence } = range.configure(threshold);
  return { ...rule, expected, scope, remediation, evaluate, evidence, severity };
}

export function newProfile(name: string, release: string, seed: "all" | "empty" | "rules" | "combined" | ProfileDraft): ProfileDraft {
  const controls = seed === "combined" ? profileChecks(release) : seed === "rules" ? tenantChecks : releaseFor(release).controls;
  return {
    id: crypto.randomUUID(), name, release,
    checks: typeof seed === "object" ? [...seed.checks] : seed === "empty" ? [] : controls.map(c => c.id),
    customChecks: typeof seed === "object" ? seed.customChecks : undefined,
    overrides: typeof seed === "object" ? { ...seed.overrides } : {},
    exceptions: [],
  };
}

export function editVersion({ id, name, release, checks, customChecks, overrides, exceptions }: ProfileDraft): ProfileDraft {
  return { id, name, release, checks, customChecks, overrides, exceptions };
}

export function releaseChanges(version: string) {
  const previous = releaseFor(version).controls;
  const next = currentRelease.controls;
  const fields: [string, (rule: Rule) => unknown][] = [
    ["Revision", r => r.revision], ["Requirement", r => [r.title, r.expected, r.threshold]],
    ["Scope", r => [r.workload, r.scope]], ["Severity", r => r.severity],
    ["Evidence", r => [r.sources, r.access, r.evidence]], ["Guidance", r => [r.remediation, r.impact]],
    ["References", r => r.references], ["Mappings", r => r.mappings],
  ];
  const before = new Map(previous.map(r => [r.id, r]));
  return {
    added: next.filter(c => !before.has(c.id)),
    removed: previous.filter(c => !next.some(r => r.id === c.id)),
    changed: next.flatMap(c => {
      const old = before.get(c.id);
      if (!old) return [];
      const differences = fields.filter(([, get]) => JSON.stringify(get(old)) !== JSON.stringify(get(c))).map(([label]) => label);
      return differences.length ? [{ before: old, after: c, differences }] : [];
    }),
  };
}

export function adoptRelease(profile: ProfileDraft, additions: string[]): ProfileDraft {
  const chosen = new Set([...profile.checks, ...additions]);
  const checks = profileChecks(currentRelease.profile.version, profile.customChecks).filter(c => chosen.has(c.id)).map(c => c.id);
  return { ...profile, release: currentRelease.profile.version, checks };
}

// Dropping a check in the editor is reversible until the user saves the version.
export function selectedProfile(draft: ProfileDraft): ProfileDraft {
  const included = new Set(draft.checks);
  return { ...editVersion(draft), name: draft.name.trim(),
    ...(draft.checks.some(id => tenantCheckIds.has(id)) && { rulesVersion }),
    overrides: Object.fromEntries(Object.entries(draft.overrides).filter(([id]) => included.has(id))),
    exceptions: draft.exceptions.filter(e => included.has(e.controlId)),
  };
}

function filled(value: unknown, max: number): value is string {
  return typeof value === "string" && !!value.trim() && value.length <= max;
}

export function validException(e: ProfileException) {
  return filled(e.tenantId, 128) && filled(e.owner, 120) && filled(e.reason, 2000) &&
    typeof e.expires === "string" && /^\d{4}-\d\d-\d\d$/.test(e.expires) &&
    Number.isFinite(Date.parse(e.expires)) && new Date(e.expires).toISOString().startsWith(e.expires);
}

function validate(v: ProfileVersion, head?: ProfileVersion) {
  if (!v || !filled(v.id, 64) || !/^[a-z0-9-]+$/i.test(v.id) || !filled(v.name, 100) ||
      !filled(v.note, 1000) || !filled(v.savedAt, 40) || !Number.isFinite(Date.parse(v.savedAt)) ||
      v.version !== (head?.version ?? 0) + 1 || !Array.isArray(v.checks) || !v.checks.length ||
      new Set(v.checks).size !== v.checks.length || !Array.isArray(v.exceptions) ||
      !v.overrides || typeof v.overrides !== "object" || Array.isArray(v.overrides)) {
    throw new Error("Invalid assessment profile or version history.");
  }
  if (v.customChecks !== undefined && !Array.isArray(v.customChecks)) throw new Error("Invalid custom checks.");
  const customIds = new Set<string>();
  const names = new Set(profileChecks(v.release).map(c => c.title.toLowerCase()));
  for (const check of v.customChecks ?? []) {
    const error = checkError(check);
    if (error) throw new Error(v.name + " · " + error);
    const name = check.title.trim().toLowerCase();
    if (customIds.has(check.id) || names.has(name)) throw new Error("Duplicate custom check in " + v.name + ".");
    customIds.add(check.id);
    names.add(name);
  }
  const rules = new Map(profileChecks(v.release, v.customChecks).map(c => [c.id, c]));
  if (v.checks.some(id => tenantCheckIds.has(id)) && v.rulesVersion !== rulesVersion) {
    throw new Error("Unsupported Axis rules version in " + v.name + ".");
  }
  if (v.checks.some(id => !rules.has(id))) throw new Error("Unknown check in " + v.name + ".");
  for (const [id, override] of Object.entries(v.overrides)) {
    if (customIds.has(id) || !v.checks.includes(id) || !override || typeof override !== "object" || Array.isArray(override) ||
        Object.keys(override).some(k => k !== "threshold" && k !== "severity") ||
        (override.severity !== undefined && !severities.slice(0, 4).includes(override.severity))) {
      throw new Error("Invalid check settings in " + v.name + ".");
    }
    const rule = rules.get(id)!;
    if ("purpose" in rule) {
      if (override.threshold !== undefined) throw new Error("Unsupported threshold in " + v.name + ".");
    } else configuredRule(rule, override);
  }
  const exceptions = new Set<string>();
  for (const e of v.exceptions) {
    if (!e || !v.checks.includes(e.controlId) || !validException(e)) throw new Error("Invalid exception in " + v.name + ".");
    const key = e.controlId + "/" + e.tenantId.toLowerCase();
    if (exceptions.has(key)) throw new Error("There is already an exception for that tenant and check.");
    exceptions.add(key);
  }
}

function readVersions(): ProfileVersion[] {
  const rows: ProfileVersion[] = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
  if (!Array.isArray(rows)) throw new Error("Invalid assessment library.");
  const heads = new Map<string, ProfileVersion>();
  for (const row of rows) {
    validate(row, heads.get(row?.id));
    heads.set(row.id, row);
  }
  return rows;
}

function loadLibrary() {
  try {
    return { versions: readVersions(), error: "" };
  } catch (e) {
    return { versions: [], error: "Cannot open local assessment profiles. Saved data is unchanged. " + String(e) };
  }
}

export function useAssessmentProfiles() {
  const [library, setLibrary] = useState(loadLibrary);
  useEffect(() => {
    function changed(e: StorageEvent) {
      if (!e.key || e.key === storageKey) setLibrary(loadLibrary());
    }
    window.addEventListener("storage", changed);
    return () => window.removeEventListener("storage", changed);
  }, []);

  async function publish(draft: ProfileDraft, baseVersion: number, note: string) {
    const commit = () => {
      const versions = readVersions();
      const heads = latestVersions(versions);
      const prior = heads.find(p => p.id === draft.id);
      if ((prior?.version ?? 0) !== baseVersion) {
        throw new Error("This profile was updated in another window. Reopen the latest version before saving.");
      }
      const next: ProfileVersion = { ...selectedProfile(draft), version: baseVersion + 1, note: note.trim(), savedAt: new Date().toISOString() };
      if (heads.some(p => p.id !== next.id && p.name.toLowerCase() === next.name.toLowerCase())) {
        throw new Error("Choose a unique profile name.");
      }
      validate(next, prior);
      const updated = [...versions, next];
      localStorage.setItem(storageKey, JSON.stringify(updated));
      setLibrary({ versions: updated, error: "" });
      return next;
    };
    return navigator.locks ? navigator.locks.request(storageKey, commit) : commit();
  }

  return { ...library, publish };
}
