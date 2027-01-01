import { controls as original, profile as v1 } from "../axisCoreV1";
import { bsmReference, securityMode } from "./baselineSecurityMode";
import { sharing, teams } from "./collaboration";
import { identity } from "./identity";
import { intune } from "./intune";
import { mail, securitySuite } from "./mail";
import { protection } from "./protection";
import { cisa, type Rule, type Workload } from "./rules";
import { scubaPolicies, type ScubaKey } from "./scuba";

export const profile = { ...v1, version: "2.0.0", evaluatorVersion: "2.0.2", reviewed: "2026-12-30" } as const;
const retained: Record<string, [Workload, ScubaKey?]> = {
  "AX-ENT-01": ["Entra", "AAD.1.1"], "AX-ENT-02": ["Entra"],
  "AX-ENT-03": ["Applications", "AAD.5.1"], "AX-ENT-04": ["Applications", "AAD.5.3"],
  "AX-ENT-05": ["Entra", "AAD.8.1"], "AX-ENT-06": ["Entra", "AAD.8.2"],
  "AX-INT-01": ["Intune"], "AX-INT-02": ["Windows"], "AX-INT-03": ["Windows"],
  "AX-EXO-01": ["Exchange"], "AX-SPO-01": ["SharePoint"],
};
const base = original.map((c): Rule => {
  const [workload, key] = retained[c.id];
  const references = c.references.map(ref => key && ref.title.startsWith("CISA") ? cisa(key) : ref);
  return { ...c, workload, references, mappings: key ? [scubaPolicies[key][0]] : [c.id] };
});

// One result for equivalent requirements, preserving every applicable source row.
const overlap: Record<string, string> = {
  "AX-ENT-01": "AUTH-02", "AX-INT-01": "ROOM-05", "MS.TEAMS.2.2": "AUTH-20", "BSM-AUTH-17": "ROOM-04",
};
export const controls: readonly Rule[] = [
  ...base, ...identity, ...mail, ...securitySuite, ...sharing, ...teams, ...securityMode, ...intune, ...protection,
].map(rule => {
  const key = overlap[rule.id];
  if (!key) return rule;
  const references = rule.references.filter(r => !r.title.includes("Baseline security mode · legacy authentication"));
  return { ...rule, mappings: [...rule.mappings, "BSM-" + key], references: [...references, bsmReference(key)] };
});

export type Release = {
  profile: { id: string; name: string; version: string; evaluatorVersion: string; reviewed: string };
  controls: readonly Rule[];
};

// Keep each published evaluator available for profiles pinned to its release.
export const currentRelease: Release = { profile, controls };
export const releases: readonly Release[] = [currentRelease, {
  profile: v1,
  controls: original.map(c => {
    const source = c.references.find(r => r.title.startsWith("CISA SCuBA · "));
    return { ...c, workload: retained[c.id][0], mappings: [source?.title.slice("CISA SCuBA · ".length) || c.id] };
  }),
}];

export function framework(id: string) {
  if (id.startsWith("CUSTOM-")) return "Custom checks";
  if (id.startsWith("AX-RPT-") || id.startsWith("AX-INV-")) return "Axis rules";
  if (id.startsWith("MS.")) return "CISA SCuBA";
  if (id.startsWith("BSM-")) return "Microsoft 365 Baseline security mode";
  if (id.startsWith("INTUNE-")) return "Microsoft Intune baselines";
  if (id.startsWith("MDO-")) return "Microsoft email and collaboration";
  return "Axis operational checks";
}

// A missing or duplicated mapping makes coverage totals unreliable.
const ids = controls.flatMap(c => c.mappings);
const mode = Object.entries({ AUTH: 22, APPS: 12, FILES: 6, ROOM: 7 }).flatMap(([area, count]) =>
  Array.from({ length: count }, (_, i) => "BSM-" + area + "-" + String(i + 1).padStart(2, "0")));
if (new Set(controls.map(c => c.id)).size !== controls.length || new Set(ids).size !== ids.length ||
    Object.values(scubaPolicies).some(([id]) => !ids.includes(id)) || mode.some(id => !ids.includes(id)) ||
    controls.some(c => !c.references.length || c.references.some(r => !r.revision || !r.url.startsWith("https://")))) {
  throw new Error("Invalid Axis Core release. Check control IDs, references and source coverage.");
}
