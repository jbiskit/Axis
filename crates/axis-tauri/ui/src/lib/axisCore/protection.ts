import { microsoft, verdict } from "../axisCoreV1";
import type { ReportData, ReportSource } from "../tenantReports";
import type { Protection, SettingComparison } from "./evidence";
import { control, read, unknown, type Rule } from "./rules";

const guidance = [
  ["malwareFiltering", "Anti-malware", "anti-malware-policy-settings", "Check blocked types, ZAP, quarantine and notification settings."],
  ["inboundSpam", "Inbound anti-spam", "anti-spam-policy-settings", "Check detection thresholds, actions, quarantine, bulk mail and bypass lists."],
  ["forwarding", "Outbound anti-spam", "anti-spam-policy-settings", "Review recipient limits, forwarding and restricted sender behaviour."],
  ["antiPhish", "Anti-phishing", "anti-phishing-policy-settings-in-microsoft-defender-for-office-365", "Check spoof intelligence, DMARC, impersonation targets, actions and warnings."],
  ["mailThreats", "Collaboration and Safe Documents", "safe-attachments-settings", "Check file scanning and Safe Documents licensing and enforcement."],
  ["safeAttachments", "Safe Attachments", "safe-attachments-settings", "Review detonation, encrypted files, redirection and quarantine."],
  ["safeLinks", "Safe Links", "safe-links-policy-settings", "Review URL inspection, click controls and exceptions across applications."],
  ["teamsThreats", "Teams message protection", "microsoft-teams-protection-settings-in-microsoft-defender-for-office-365", "Check Teams ZAP and high-confidence phishing and malware quarantine policies."],
] as const;

export type ProtectionSource = typeof guidance[number][0];
const access = "Exchange Online · read threat protection policies and rules";
const global = (key: ProtectionSource) => key === "mailThreats" || key === "teamsThreats";
const usesPresets = (key: ProtectionSource) => !global(key) && key !== "forwarding";
const sources = (key: ProtectionSource): ReportSource[] => usesPresets(key) ? [key, "mailPresets"] : [key];

function policies(data: ReportData, key: ProtectionSource) {
  const presets = usesPresets(key) ? data.mailPresets!.filter(p => p.state !== "Disabled" &&
    (key === "antiPhish" || p.layer === (key === "safeLinks" || key === "safeAttachments" ? "Defender for Office 365" : "Exchange Online Protection"))) : [];
  const applicable: { policy: Protection; label: string }[] = [];
  let fallback = 0, unresolved = 0, disabled = 0;
  for (const { protection: policy } of data[key] ?? []) {
    if (!policy?.settings || !Object.keys(policy.settings).length) { unresolved++; continue; }
    let label: string;
    if (global(key) || policy.default) {
      fallback++;
      label = global(key) ? "Organisation" : "Default";
    } else if (policy.builtIn) {
      if (policy.rule !== "Enabled" || policy.exceptions) unresolved++;
      else fallback++;
      label = "Built-in";
    } else if (policy.preset === "Strict" || policy.preset === "Standard") {
      if (!presets.some(p => p.strict === policy.strict)) { disabled++; continue; }
      label = policy.preset;
    } else if (policy.rule === "Enabled") {
      label = "Custom " + (applicable.length + 1);
    } else {
      if (policy.rule !== "Disabled") unresolved++;
      disabled++;
      continue;
    }
    applicable.push({ policy, label });
  }
  // Preset priority, targeting and exceptions can change the effective settings for each user.
  const incomplete = fallback !== 1 || unresolved > 0 || presets.length > 0;
  return { applicable, incomplete, scope: [applicable.length + (applicable.length === 1 ? " policy compared" : " policies compared"), disabled + " inactive or unlinked",
    ...(incomplete ? ["verify fallback, targeting or preset priority"] : [])].join(" · ") + "." };
}

type Check = (value: (name: string) => string | boolean | number | null | undefined, policy: Protection) => boolean | undefined;
export function policyCheck(key: ProtectionSource, evidence: string, check: Check, confirm?: string) {
  return read(sources(key), access, evidence, d => {
    const { applicable, incomplete, scope } = policies(d, key);
    if (!applicable.length) return unknown(scope + " Check service availability and assignments.");
    const values = applicable.map(({ policy }) => check(name => policy.settings[name]?.actual, policy));
    const matched = values.filter(v => v === true).length, different = values.filter(v => v === false).length;
    const summary = matched + " matching · " + different + " different · " + (values.length - matched - different) + " unknown. " + scope;
    if (incomplete || different && matched || values.some(v => v == null)) return unknown(summary + " Verify effective recipient scope.");
    if (confirm && !different) return unknown(summary + " " + confirm);
    return verdict(!different, summary);
  });
}

function compare(d: ReportData, key: ProtectionSource) {
  const { applicable, incomplete, scope } = policies(d, key);
  if (!applicable.length) return unknown(scope + " Check availability and assignments.");
  const comparisons: SettingComparison[] = [];
  for (const { policy, label } of applicable) {
    for (const [id, { standard, strict, actual }] of Object.entries(policy.settings)) {
      const list = standard === "empty" || standard === "configured";
      const expected = policy.strict || standard === strict ? String(strict) : standard + " (Standard) / " + strict + " (Strict)";
      const match = list ? typeof actual === "number" && (standard === "empty" ? actual === 0 : actual > 0)
        : actual === strict || !policy.strict && actual === standard;
      const status = actual == null ? "Unavailable" : match ? "Matched" : "Different";
      const unavailable = id === "UseTranslatedNotificationText" && policy.settings.CustomNotificationText?.actual === 0 ?
        "Not returned · no custom notification text to translate" : "Not returned";
      comparisons.push({ id, name: label + " · " + id, expected, status,
        observed: actual == null ? unavailable : String(actual) + (list ? actual === 1 ? " entry" : " entries" : "") });
    }
  }
  const different = comparisons.filter(c => c.status === "Different").length;
  const missing = comparisons.filter(c => c.status === "Unavailable").length;
  const matched = comparisons.length - different - missing;
  const summary = matched + " matching · " + different + " different · " + missing + " unavailable. " + scope;
  return { ...verdict(different ? false : missing || incomplete ? undefined : true, summary,
    { matched, different, missing, incomplete }), comparisons, confidence: incomplete ? "Medium" as const : "High" as const };
}

const mdo = "defender-office-365/recommended-settings-for-eop-and-office365#";
export const protection: Rule[] = guidance.map(([key, title, anchor, action]) => {
  const rule = control("Defender", title + " · Microsoft recommendations",
    "Compare each policy value to Microsoft Standard or Strict. Strict presets require Strict values.",
    action + " Confirm effective scope, licensing and approved deviations before changing any setting.",
    read(sources(key), access, "Exchange Online · " + title + " configuration and assignment state", d => compare(d, key)),
    microsoft(title + " settings", mdo + anchor, "2026-08-10"), "MDO-" + key.toUpperCase(), "1", "Medium",
    "Configuration differences against recommended settings. Check delivery, recipient coverage and policy precedence separately.");
  if (key === "antiPhish") rule.references.push(microsoft("Anti-phishing for cloud mailboxes",
    mdo + "anti-phishing-policy-settings-for-all-cloud-mailboxes", "2026-08-10"));
  return rule;
});
