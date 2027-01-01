import { useEffect, useMemo, useState } from "react";
import { ENROLLMENT_AUTOPILOT_DEVICES_PATH, ENROLLMENT_AUTOPILOT_PROFILES_PATH } from "../lib/enrollment";
import { profileType, ringType } from "../lib/deviceConfiguration";
import { parseSearchQuery, tokenMatches, type SearchSource } from "../lib/globalSearch";
import { hrefWithParam } from "../lib/route";
import { scriptWorkbenchPath } from "../lib/scriptKinds";
import {
  fetchAppProtectionPolicies, fetchAutopilotDevices, fetchAutopilotProfiles, fetchCompliancePolicies,
  fetchConfigurationPolicies, fetchDeviceConfigurations, fetchMobileApps, fetchTenantScripts, fetchWindowsUpdatePolicies,
} from "../lib/tauri";
import { useDevices } from "./useDevices";
import { useInventory } from "./useInventory";

const TYPES = {
  devices: ["type:device"],
  catalog: ["type:policy", "type:settings", "type:catalog"],
  compliance: ["type:compliance", "type:policy"],
  configuration: ["type:configuration", "type:profile", "type:policy"],
  mobile: ["type:app", "type:application"],
  scripts: ["type:script", "type:remediation"],
  autopilotDevices: ["type:autopilot", "type:device"],
  autopilotProfiles: ["type:autopilot", "type:profile"],
  windowsUpdate: ["type:update", "type:policy"],
  mam: ["type:protection", "type:policy"],
};
type Family = keyof typeof TYPES;
const families = Object.keys(TYPES) as Family[];

export function useTenantSearch(query: string) {
  const { tokens } = parseSearchQuery(query);
  const selected = query ? families.filter((key) => tokens.every((token) => tokenMatches(token, TYPES[key]))) : [];
  const filter = selected.join(",");
  const [ready, setReady] = useState("");
  // Wait for the first pause in typing. Further text searches filter these same lists locally.
  useEffect(() => {
    if (!filter) {
      setReady("");
      return;
    }
    if (ready === filter) return;
    const timer = window.setTimeout(() => setReady(filter), 250);
    return () => window.clearTimeout(timer);
  }, [query, filter, ready]);

  const wants = (family: Family) => ready === filter && selected.includes(family);
  const devices = useDevices(wants("devices"), true);
  const catalog = useInventory(fetchConfigurationPolicies, wants("catalog"), true);
  const configuration = useInventory(fetchDeviceConfigurations, wants("configuration"), true);
  const compliance = useInventory(fetchCompliancePolicies, wants("compliance"), true);
  const mobile = useInventory(fetchMobileApps, wants("mobile"), true, "mobile:all:all");
  const scripts = useInventory(fetchTenantScripts, wants("scripts"), true);
  const autopilotDevices = useInventory(fetchAutopilotDevices, wants("autopilotDevices"), true);
  const autopilotProfiles = useInventory(fetchAutopilotProfiles, wants("autopilotProfiles"), true);
  const windowsUpdate = useInventory(fetchWindowsUpdatePolicies, wants("windowsUpdate"), true);
  const mam = useInventory(fetchAppProtectionPolicies, wants("mam"), true);

  const includeUpdateRings = wants("windowsUpdate") && !windowsUpdate.error && !windowsUpdate.truncated;
  const searchSources = useMemo<SearchSource[]>(() => {
    const sources: SearchSource[] = [
      {
        group: "Devices",
        tokens: TYPES.devices,
        href: (id) => hrefWithParam("/intune/devices/all", new URLSearchParams(), "device", id),
        rows: devices.items.map((device) => ({
          id: device.id,
          title: device.deviceName || "Untitled device",
          meta: [device.operatingSystem, device.complianceState].filter(Boolean).join(" · ") || null,
        })),
      },
      {
        group: "Policies",
        tokens: TYPES.catalog,
        href: (id) =>
          hrefWithParam("/intune/policies/settings-catalog", new URLSearchParams(), "policy", id),
        rows: catalog.items.map((policy) => ({
          id: policy.id,
          title: policy.name,
          meta: policy.platforms ?? null,
        })),
      },
      {
        group: "Device Configuration",
        tokens: TYPES.configuration,
        href: (id) => hrefWithParam("/intune/policies/device-configuration", new URLSearchParams(), "policy", id),
        rows: configuration.items.filter((item) => item.odataType !== ringType || !includeUpdateRings).map((item) => ({
          id: item.id, title: item.name, meta: profileType(item.odataType),
        })),
      },
      {
        group: "Compliance",
        tokens: TYPES.compliance,
        href: (id) =>
          hrefWithParam("/intune/policies/compliance", new URLSearchParams(), "policy", id),
        rows: compliance.items.map((policy) => ({
          id: policy.id,
          title: policy.name,
          meta: policy.platforms ?? null,
        })),
      },
      {
        group: "Apps",
        tokens: TYPES.mobile,
        href: (id) => hrefWithParam("/intune/apps/tenant", new URLSearchParams(), "app", id),
        rows: mobile.items.map((app) => ({
          id: app.id,
          title: app.displayName,
          meta: [app.appTypeLabel ?? app.kind, app.platform].filter(Boolean).join(" · ") || null,
        })),
      },
      {
        group: "Scripts",
        tokens: TYPES.scripts,
        href: (id) => {
          const kind = scripts.items.find((item) => item.id === id)?.kind;
          return hrefWithParam(scriptWorkbenchPath(kind), new URLSearchParams(), "script", id);
        },
        rows: scripts.items.map((script) => ({
          id: script.id,
          title: script.displayName,
          meta: script.kind ?? null,
        })),
      },
      {
        group: "Autopilot devices",
        tokens: TYPES.autopilotDevices,
        href: (id) =>
          hrefWithParam(ENROLLMENT_AUTOPILOT_DEVICES_PATH, new URLSearchParams(), "autopilot", id),
        rows: autopilotDevices.items.map((device) => ({
          id: device.id,
          title: device.serialNumber || device.id,
          meta: device.model ?? null,
        })),
      },
      {
        group: "Autopilot profiles",
        tokens: TYPES.autopilotProfiles,
        href: (id) =>
          hrefWithParam(ENROLLMENT_AUTOPILOT_PROFILES_PATH, new URLSearchParams(), "profile", id),
        rows: autopilotProfiles.items.map((profile) => ({
          id: profile.id,
          title: profile.displayName,
          meta: profile.deviceJoinType ?? null,
        })),
      },
      {
        group: "Windows Update",
        tokens: TYPES.windowsUpdate,
        href: (id) => {
          const family = windowsUpdate.items.find((item) => item.id === id)?.family;
          const path = family === "feature" ? "feature-updates" : family === "quality" ? "quality-updates" :
            family === "drivers" ? "driver-updates" : "update-rings";
          return hrefWithParam(`/intune/windows-update/${path}`, new URLSearchParams(), "policy", id);
        },
        rows: windowsUpdate.items.map((policy) => ({
          id: policy.id,
          title: policy.name,
          meta: policy.family ?? null,
        })),
      },
      {
        group: "App protection",
        tokens: TYPES.mam,
        href: (id) => hrefWithParam("/intune/apps/protection", new URLSearchParams(), "policy", id),
        rows: mam.items.map((policy) => ({
          id: policy.id,
          title: policy.displayName,
          meta: policy.odataType ?? null,
        })),
      },
    ];
    return sources.filter((source) => source.rows.length > 0);
  }, [
    autopilotDevices.items,
    autopilotProfiles.items,
    catalog.items,
    compliance.items,
    configuration.items,
    includeUpdateRings,
    devices.items,
    mam.items,
    mobile.items,
    scripts.items,
    windowsUpdate.items,
  ]);

  const inventories = { devices, catalog, configuration, compliance, mobile, scripts, autopilotDevices, autopilotProfiles, windowsUpdate, mam };
  const loading = selected.some((key) => ready !== filter || inventories[key].loading);
  const partial = selected.some((key) => inventories[key].error || inventories[key].truncated);
  return { sources: searchSources, loading, partial };
}
