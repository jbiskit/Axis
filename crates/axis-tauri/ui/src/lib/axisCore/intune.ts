import { microsoft, verdict } from "../axisCoreV1";
import { control, graph, unknown, type Rule, type Workload } from "./rules";

// Pin the release and expected count on both sides of the collection boundary.
const profiles: [string, Workload, string, string, number, string, string][] = [
  ["windows", "Windows", "Security Baseline for Windows 10 and later", "26H2", 329,
    "windows-mdm-settings?pivots=mdm-26h2", "Windows 10 and later"],
  ["defender", "Defender", "Microsoft Defender for Endpoint Security Baseline", "24H1", 65,
    "defender-settings?pivots=mde-v24h1", "Devices managed with Microsoft Defender for Endpoint"],
  ["edge", "Edge", "Security Baseline for Microsoft Edge", "139", 19,
    "v2-edge-settings?pivots=edge-v139", "Managed Microsoft Edge on Windows"],
  ["apps", "Microsoft 365 Apps", "Microsoft 365 Apps for Enterprise Security Baseline", "2512", 134,
    "v2-office-settings?pivots=v2512", "Microsoft 365 Apps for enterprise on Windows"],
  ["cloudPC", "Windows 365", "Windows 365 Security Baseline", "24H1", 282,
    "windows-365-settings?pivots=win365-24h1", "Windows 365 Cloud PCs"],
  ["cloudAgents", "Windows 365", "Windows 365 for Agents Security Baseline", "24H1", 277,
    "windows-365-agents-settings", "Windows 365 for Agents only"],
  ["hololensStandard", "Intune", "Standard Security Baseline for HoloLens 2", "1", 23,
    "hololens2-standard-settings", "HoloLens 2 standard deployments, as an alternative to Advanced"],
  ["hololensAdvanced", "Intune", "Advanced Security Baseline for HoloLens 2", "1", 51,
    "hololens2-advanced-settings", "HoloLens 2 advanced deployments, as an alternative to Standard"],
  ["openClaw", "Intune", "Local AI Agent Baseline - OpenClaw", "1", 3,
    "openclaw-settings", "OpenClaw deployments only · preview"],
];

export const intune: Rule[] = profiles.map(([id, workload, title, version, count, path, scope]) => {
  const reading = graph(["baselineSettings"], "Intune configuration policies · assignments, settings and Microsoft template defaults", d => {
    const rows = d.baselineSettings!.filter(p => p.id === id);
    const profile = rows[0];
    if (rows.length !== 1 || profile.version !== "Version " + version || profile.settings?.length !== count ||
        new Set(profile.settings.map(s => s.id)).size !== count)
      return unknown("Incomplete or different Microsoft template revision. Refresh the inventory before comparing.");
    const settings = profile.settings;
    const total = (status: string) => settings.filter(v => v.status === status).length;
    const matched = total("Matched"), different = total("Different"), conflicts = total("Conflict");
    const scoped = total("Verify scope"), unassigned = total("Unassigned"), missing = total("Not found");
    const summary = matched + "/" + count + " match broadly · " + different + " different · " + conflicts + " conflicts · " +
      scoped + " check scope · " + unassigned + " unassigned · " + missing + " not found. " +
      profile.policies + (profile.policies === 1 ? " Windows policy. " : " Windows policies. ") +
      (profile.direct ? "Template present." : "No direct template. Confirm applicability and alternative controls.");
    const ok = !profile.direct ? undefined : different || conflicts ? false : matched === count ? true : undefined;
    return { ...verdict(ok, summary, { template: profile.template, direct: profile.direct, policies: profile.policies,
      matched, different, conflicts, scoped, unassigned, missing }), comparisons: settings };
  }, "DeviceManagementConfiguration.Read.All · Intune");
  return control(workload, title, "Match the " + count + " published top-level defaults, including dependent values, for version " + version + ".",
    "Confirm product use and assignments. Examine differences, exclusions, overlapping policies and device deployment before changing a setting.",
    reading, microsoft(title, "intune/device-security/security-baselines/ref-" + path, "Intune " + version + " · 2026-12-29"),
    "INTUNE-" + id.toUpperCase(), version, "Medium", scope + ". All devices or all users is broad scope. Configuration alone cannot prove deployment.");
});
