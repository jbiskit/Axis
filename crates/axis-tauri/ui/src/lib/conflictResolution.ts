import type { DevicePolicyState, ManagedDeviceDetail, PolicySettingIssue } from "../types/inventory";
import { catalogConflictValue } from "./catalogSettingDisplay";
import { fetchGraphObjectDetail, fetchPolicySettingIssues } from "./tauri";
import { isConflictPolicyState } from "../components/devices/deviceHelpers";

export const policyKind = "configurationPolicy";

export async function readPolicy(id: string) {
  const { detail, error } = await fetchGraphObjectDetail(policyKind, id);
  if (error || !detail?.settings || !Array.isArray(detail.assignments) || detail.warnings.length) {
    throw new Error(error || detail?.warnings.join(" ") || "Could not load the complete policy.");
  }
  if (detail.object.settingCount != null && detail.object.settingCount !== detail.settings.length) {
    throw new Error("The policy setting count changed. Refresh before reviewing.");
  }
  if (detail.id !== id || detail.settings.some((row) => !row.settingInstance)) {
    throw new Error("Could not verify the requested policy and its setting instances.");
  }
  return { ...detail, settings: detail.settings };
}

export type LivePolicy = Awaited<ReturnType<typeof readPolicy>>;

export function policyVersion(detail: LivePolicy) {
  return JSON.stringify([
    detail.id, detail.object.lastModifiedDateTime,
    detail.assignments.map((row) => JSON.stringify(row)).sort(),
    detail.settings.map((row) => JSON.stringify(row.settingInstance)).sort(),
  ]);
}

export function inheritedSets(policy: LivePolicy) {
  return [...new Set(policy.assignments
    .filter((row) => String(row.source).toLowerCase() === "policysets")
    .map((row) => String(row.sourceId || "Unknown policy set")))];
}

export type ConflictPair = {
  peer: DevicePolicyState;
  rows: { key: string; name: string; ids: [string, string] }[];
};

export async function findConflictPairs(device: ManagedDeviceDetail, anchor: DevicePolicyState, signal: AbortSignal) {
  const pairs: ConflictPair[] = [];
  const warnings: string[] = [];
  async function readIssues(policy: DevicePolicyState) {
    const result = await fetchPolicySettingIssues({
      deviceId: device.id, policyId: policy.id, reportUserId: anchor.reportUserId, deviceUserId: device.userId,
    });
    if (result.error) throw new Error(result.error);
    return result.issues.filter((row) => isConflictPolicyState(row.state) && row.settingInstanceId);
  }
  const source = await readIssues(anchor);
  for (const peer of device.configurationStates) {
    if (signal.aborted) break;
    if (peer.id === anchor.id || peer.source !== policyKind || !isConflictPolicyState(peer.state)) continue;
    let issues: PolicySettingIssue[];
    try {
      issues = await readIssues(peer);
    } catch (error) {
      warnings.push(peer.displayName + " · " + String(error));
      continue;
    }
    const rows: ConflictPair["rows"] = [];
    for (const row of source) {
      const matches = issues.filter((other) => other.settingInstanceId === row.settingInstanceId);
      if (!matches.length) continue;
      if (!row.itemId || matches.length !== 1 || !matches[0].itemId ||
          source.filter((other) => other.settingInstanceId === row.settingInstanceId).length !== 1) {
        warnings.push(row.settingName + " · Could not identify a unique setting in both policies.");
        continue;
      }
      rows.push({ key: row.settingInstanceId!, name: row.settingName, ids: [row.itemId, matches[0].itemId] });
    }
    if (rows.length) pairs.push({ peer, rows });
  }
  return { pairs, warnings };
}

type Instance = Record<string, unknown> & {
  settingDefinitionId: string;
  choiceSettingValue?: { children?: Instance[] };
};

// A nested choice must be submitted through its original parent, with sibling settings intact.
function locate(settings: LivePolicy["settings"], id: string) {
  const found: { root: Instance; node: Instance; siblings?: Instance[] }[] = [];
  function visit(root: Instance, node: Instance, siblings?: Instance[]) {
    if (node.settingDefinitionId === id) found.push({ root, node, siblings });
    const children = node.choiceSettingValue?.children;
    children?.forEach((child) => visit(root, child, children));
  }
  for (const row of settings) {
    const root = row.settingInstance as Instance;
    if (root) visit(root, root);
  }
  if (found.length !== 1) throw new Error("Cannot safely edit this missing, grouped or repeated setting. Open the policy editor.");
  return found[0];
}

function canCopy(value: unknown): boolean {
  if (!value || typeof value !== "object") return true;
  return Object.entries(value).every(([key, item]) => {
    if (key === "@odata.type" && /secret/i.test(String(item))) return false;
    if (item != null && ["settingInstanceTemplateReference", "settingValueTemplateReference",
      "groupSettingValue", "groupSettingCollectionValue", "auditRuleInformation"].includes(key)) return false;
    return canCopy(item);
  });
}

export function conflictValue(policy: LivePolicy, id: string) {
  return catalogConflictValue(policy.settings, id, id, "");
}

export function planSettings(
  winner: LivePolicy, target: LivePolicy, rows: ConflictPair["rows"], winnerIndex: number, remove: boolean,
) {
  const settings = target.settings.map(({ settingInstance }) => ({ settingInstance: structuredClone(settingInstance) }));
  const changes = new Map<string, Instance>();
  const removals: string[] = [];
  const selected = new Set<string>();
  for (const row of rows) {
    const from = row.ids[winnerIndex];
    const to = row.ids[1 - winnerIndex];
    if (selected.has(to)) throw new Error("A setting occurs more than once. Review each instance separately.");
    selected.add(to);
    const source = locate(winner.settings, from);
    const { root, node, siblings } = locate(settings, to);
    const before = conflictValue(target, to);
    const after = conflictValue(winner, from);
    if (!before || !after) throw new Error("Could not verify both values.");
    if (!remove && before === after) throw new Error(row.name + " already displays the same value. Refresh or review it separately.");
    if (remove) {
      if (!siblings) {
        removals.push(to);
        continue;
      }
      siblings.splice(siblings.indexOf(node), 1);
    } else {
      if (from !== to) throw new Error(row.name + " uses different definitions. Remove the duplicate setting or change assignments.");
      if (!canCopy(source.node) || !canCopy(node)) {
        throw new Error("Use the policy editor for secrets, templates or grouped values.");
      }
      const copy = structuredClone(source.node);
      if (siblings) siblings[siblings.indexOf(node)] = copy;
      else {
        changes.set(to, copy);
        continue;
      }
    }
    changes.set(root.settingDefinitionId, root);
  }
  if (removals.length >= settings.length) throw new Error("Intune requires at least one setting in the policy.");
  for (const id of changes.keys()) {
    if (removals.includes(id) || (selected.has(id) && rows.some((r) => {
      const child = r.ids[1 - winnerIndex];
      return child !== id && locate(target.settings, child).root.settingDefinitionId === id;
    }))) throw new Error("Review a parent setting and its children separately.");
  }
  return { settings: [...changes.values()], removals };
}
