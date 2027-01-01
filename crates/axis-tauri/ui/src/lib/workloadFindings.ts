import { isMobileAppId } from "./appKinds";
import { sharePointIdcrl } from "./axisCore/collaboration";
import { dkimEvidence, securitySuite } from "./axisCore/mail";
import { auditEventKey, STALE_DEVICE_DAYS } from "../types/glance";
import { capacityBasis, count, DAY, elapsedDays, recentUsage, reportRowKey, size, type UsageRow } from "./reportEvidence";
import type { Category, Customer, Finding, ReportData } from "./tenantReports";

type Attributes = Record<string, string | number | boolean | null | undefined>;
const display = (fields: Attributes) => Object.fromEntries(Object.entries(fields).map(([k, value]) => [
  k, value == null || value === "" ? "Unknown" : typeof value === "boolean" ? value ? "Yes" : "No" : String(value),
]));
const date = (v?: string | null) => v?.slice(0, 10);
const daysLeft = (at: string, end?: string) => {
  const delta = Date.parse(end ?? "") - Date.parse(at);
  return Number.isFinite(delta) ? Math.ceil(delta / DAY) : null;
};
const daysAgo = (r: UsageRow) => elapsedDays(r["Report Refresh Date"], r["Last Activity Date"]);
function ruleScope(p: NonNullable<ReportData["forwarding"]>[number]) {
  if (!p.ruleScope) return {};
  const describe = (counts: typeof p.ruleScope.included) => Object.entries(counts)
    .filter(([, n]) => n != null).map(([type, n]) => n + " " + type).join(", ") || "Not reported";
  return { "Target entries": describe(p.ruleScope.included), "Exclusion entries": describe(p.ruleScope.excluded) };
}
function policyLabels(value: string | string[] | undefined) {
  const items = typeof value === "string" ? value.split(",") : value;
  if (!Array.isArray(items) || items.some(v => typeof v !== "string")) return null;
  return items.map(v => v.trim()).filter(Boolean);
}
const priority = (row: Finding) => row.attention ? 0 : row.verify ? 1 : 2;
const dlpChecks = securitySuite.filter(control => control.sources.includes("coreDlp"));

const workbenches: Partial<Record<Category, string>> = {
  "Credential expiry": "/entra/applications/credentials",
  "MFA capability": "/entra/authentication-methods/registration",
  "Conditional Access posture": "/entra/conditional-access/policies",
  "Policy deployment": "/intune/endpoint-security/assignment-failures",
  "Windows updates": "/intune/windows-update/deployment-status",
  "Secure Score actions": "/defender/posture/secure-score",
  "Endpoint health": "/defender/endpoints/devices",
  "Anti-phishing": "/defender/email/anti-phishing",
  "Safe Links": "/defender/email/safe-links",
  "Safe Attachments": "/defender/email/safe-attachments",
  "Sensitivity label coverage": "/purview/information-protection/sensitivity-labels",
  "DKIM signing": "/defender/email/dkim",
  "External forwarding": "/defender/email/outbound-spam",
  "DLP enforcement": "/purview/dlp/policies",
  "Label publishing": "/purview/information-protection/label-policies",
  "Retention actions": "/purview/data-lifecycle/retention-labels",
};

export function workloadFindings(tenant: Customer, data: ReportData, category: Category): Finding[] {
  const rows: Finding[] = [];
  // null means the evidence is inconclusive, even if a source returned a row.
  function add(id: string | undefined, subject: string | undefined, status: string, attention: boolean | null,
    fields: Attributes, extra: Attributes = {}) {
    const row: Finding = {
      key: reportRowKey(tenant.id, category, data.at, id, rows.length),
      tenant, subject: subject || id || "Unnamed record " + (rows.length + 1), status,
      attention: attention === true, verify: attention === null, fields: display(fields), extra: display(extra),
    };
    const path = workbenches[category];
    if (id && path) row.href = path + "?object=" + encodeURIComponent(id);
    if (id && category === "Compliance deployment") row.href = "/intune/policies/compliance?policy=" + encodeURIComponent(id);
    if (id && category === "Device posture") row.href = "/intune/devices/all?device=" + encodeURIComponent(id);
    if (id && category === "App deployment" && isMobileAppId(id)) row.href = "/intune/apps/tenant?app=" + id;
    rows.push(row);
    return row;
  }

  switch (category) {
    case "Subscription lifecycle": {
      const products = new Map(data.products?.map(p => [p.skuId, p]));
      for (const item of data.subscriptions ?? []) {
        if (item.status === "Deleted") continue;
        const days = daysLeft(data.at, item.nextLifecycleDateTime);
        const exception = ["Warning", "Suspended", "LockedOut"].includes(item.status);
        const issue = exception ? true : !item.status || item.status !== "Enabled" || days == null ? null : days <= 60;
        const product = products.get(item.skuId);
        const missing = item.status === "Enabled" && days === null && !item.nextLifecycleDateTime;
        const row = add(item.id, product?.name || item.skuPartNumber || item.skuId,
          exception ? item.status : missing ? "Enabled · No date" : issue === null ? "Verify lifecycle" :
            days! < 0 ? "Date passed" : issue ? "Due within 60 days" : "Later",
          issue, { Transition: missing ? "Not supplied" : date(item.nextLifecycleDateTime), "Days left": missing ? "—" : days,
            Seats: item.totalLicenses, Basis: product ? capacityBasis(product, data.subscriptions) : undefined, Trial: item.isTrial },
          { "Subscription ID": item.id, "Product ID": item.skuId, SKU: item.skuPartNumber, State: item.status });
        if (missing) row.gap = "No lifecycle date";
      }
      rows.sort((a,b) => (a.fields.Transition ?? "").localeCompare(b.fields.Transition));
      break;
    }
    case "Copilot adoption":
      for (const item of data.copilot ?? []) {
        const active = count(item["Active Usage Days for all apps"]);
        const prompts = count(item["Prompts submitted for all apps"]);
        const age = daysAgo(item);
        const used = (active ?? 0) > 0 || (prompts ?? 0) > 0 || (age !== null && age < 90);
        const stale = !recentUsage(item, data.at);
        const idle = !used && (active === 0 || age !== null && age >= 90);
        add(undefined, item["User Principal Name"] || item["Display Name"],
          stale ? "Verify report date" : used ? "Active" : idle ? "No use observed" : "Unknown",
          stale || (!used && !idle) ? null : idle,
          { "Last activity": item["Last Activity Date"], "Active days": active, Prompts: prompts },
          { Name: item["Display Name"], "Report date": item["Report Refresh Date"],
            ...Object.fromEntries(Object.entries(item).filter(([k,v]) => k.endsWith(" Last Activity Date") && v)) });
      }
      break;
    case "SharePoint storage":
    case "OneDrive storage": {
      const sites = category === "SharePoint storage";
      for (const r of (sites ? data.sites : data.drives) ?? []) {
        const used = count(r["Storage Used (Byte)"]);
        const quota = count(r["Storage Allocated (Byte)"]);
        const percent = used != null && quota ? used / quota * 100 : undefined;
        const high = percent !== undefined && percent >= 85;
        const age = daysAgo(r);
        const dormant = age !== null && age >= 90 && (used ?? 0) > 0 && count(r["Active File Count"]) === 0;
        const stale = !recentUsage(r, data.at);
        const unknown = stale || (!high && !dormant && (age === null || percent === undefined));
        const undated = unknown && !stale && percent !== undefined && !r["Last Activity Date"];
        const owner = r["Owner Principal Name"] || r["Owner Display Name"];
        const row = add(r["Site Id"], (sites ? r["Site URL"] : owner) || r["Site URL"] || owner,
          stale ? "Verify report date" : high && dormant ? "High use and inactive" : high ? "Near quota" :
            dormant ? "Inactive with data" : undated ? "Below 85% · Undated" : unknown ? "Verify usage" : "Below threshold",
          unknown ? null : high || dormant, { Used: size(used), Quota: size(quota || null),
            "Active files": count(r["Active File Count"]), "Last activity": r["Last Activity Date"] || "Undated" },
          { Owner: owner, URL: r["Site URL"], Files: count(r["File Count"]),
            "Report date": r["Report Refresh Date"] });
        row.percent = percent;
        if (undated) row.gap = "No last activity date";
      }
      rows.sort((a,b) => (b.percent ?? -1) - (a.percent ?? -1));
      break;
    }
    case "SharePoint external sharing":
    case "OneDrive external sharing":
      for (const item of (category === "SharePoint external sharing" ? data.siteSharing : data.driveSharing) ?? []) {
        const shared = count(item["Shared Externally File Count"]);
        const unknown = shared == null || !recentUsage(item, data.at);
        add(undefined, item["User Principal Name"], unknown ? "Verify usage" : shared ? "Shared externally" : "None reported",
          unknown ? null : !!shared, { "External files": shared, "Internal files": count(item["Shared Internally File Count"]),
            "Last activity": item["Last Activity Date"] }, { "Report date": item["Report Refresh Date"] });
      }
      rows.sort((a,b) => Number(b.fields["External files"]) - Number(a.fields["External files"]));
      break;
    case "Sharing defaults":
      for (const s of data.shareSettings ?? []) {
        const sharing = s.sharingCapability;
        const known = ["externalUserAndGuestSharing", "externalUserSharingOnly", "existingExternalUserSharingOnly", "disabled"].includes(sharing ?? "");
        add("link", "Anyone links", !known ? "Unknown" : sharing === "externalUserAndGuestSharing" ? "Permitted" : "Restricted",
          known ? sharing === "externalUserAndGuestSharing" : null, { Setting: sharing }, { "Domain restrictions": s.sharingDomainRestrictionMode });
        const legacy = sharePointIdcrl(data.at, s.isLegacyAuthProtocolsEnabled);
        const retired = legacy.outcome === "Not applicable";
        const record = add("idcrl", "Legacy client authentication (IDCRL)", retired ? "Retired" : legacy.outcome,
          legacy.outcome === "Verify evidence" ? null : legacy.outcome === "Failed",
          { "Graph flag": s.isLegacyAuthProtocolsEnabled }, { Evidence: legacy.observed });
        record.inventoryOnly = retired;
        for (const [name, setting, expected] of [
          ["Guest resharing", s.isResharingByExternalUsersEnabled, false],
          ["Invitation account matching", s.isRequireAcceptingUserToMatchInvitedUserEnabled, true],
        ] as const) {
          const known = typeof setting === "boolean";
          add(name, name, !known ? "Unknown" : setting ? "Enabled" : "Disabled",
            known ? setting !== expected : null, { Setting: setting }, { Expected: expected });
        }
      }
      break;
    case "Teams activity":
      for (const r of data.teams ?? []) {
        const guests = count(r.Guests);
        const active = count(r["Active Users"] ?? r["Active users"]);
        const age = daysAgo(r);
        const stale = !recentUsage(r, data.at);
        const dormant = age !== null && age >= 90 && active === 0;
        const issue = dormant || (guests ?? 0) > 0;
        const unknown = stale || (!issue && (guests == null || active == null || age == null));
        const undated = !stale && !issue && active != null && guests != null && !r["Last Activity Date"];
        const row = add(r["Team Id"], r["Team Name"], stale ? "Verify report date" : dormant ? "Inactive" :
          issue ? "Guest activity" : undated ? "Activity undated" : unknown ? "Verify usage" : "Recent activity", unknown ? null : issue,
          { "Active users": active, Guests: guests, "Last activity": r["Last Activity Date"] || "Undated" },
          { "Team ID": r["Team Id"], Type: r["Team Type"] ?? r["Team type"], "Report date": r["Report Refresh Date"] });
        if (undated) row.gap = "No last activity date";
      }
      break;
    case "Service health":
      for (const r of data.serviceIssues ?? []) {
        add(r.id, r.title, r.isResolved == null ? "Unknown" : r.isResolved ? "Resolved" : "Unresolved",
          r.isResolved == null ? null : !r.isResolved, { Service: r.service, State: r.status, Since: date(r.startDateTime) },
          { "Issue ID": r.id, Classification: r.classification, Updated: r.lastModifiedDateTime });
      }
      break;
    case "MFA capability":
      for (const u of data.registrations ?? []) {
        const capable = u.isMfaCapable;
        add(u.id, u.userPrincipalName || u.userDisplayName,
          capable == null ? "Unknown" : capable ? "MFA capable" : u.isMfaRegistered ? "Method not allowed" : "Not MFA capable",
          capable == null ? null : !capable,
          { Admin: u.isAdmin, Registered: u.isMfaRegistered, Passwordless: u.isPasswordlessCapable },
          { Name: u.userDisplayName, "User ID": u.id, "Registration updated": u.lastUpdatedDateTime });
      }
      rows.sort((a,b) => Number(b.fields.Admin === "Yes") - Number(a.fields.Admin === "Yes"));
      break;
    case "Inactive accounts":
    case "Guest access": {
      const guest = category === "Guest access";
      for (const u of data.signIns ?? []) {
        if (u.accountEnabled === false || u.userType && u.userType !== (guest ? "Guest" : "Member")) continue;
        const last = u.signInActivity?.lastSuccessfulSignInDateTime;
        const age = elapsedDays(data.at, last);
        const pending = guest && u.externalUserState === "PendingAcceptance";
        const oldInvite = pending && (elapsedDays(data.at, u.createdDateTime) ?? 0) >= 30;
        const unknown = !u.userType || u.accountEnabled == null || (age === null && !oldInvite);
        const issue = oldInvite || (age ?? 0) >= 90;
        const missing = !guest && u.userType === "Member" && u.accountEnabled === true && !last;
        const attempts = [u.signInActivity?.lastSignInDateTime, u.signInActivity?.lastNonInteractiveSignInDateTime];
        const attempt = attempts.filter((d): d is string => elapsedDays(data.at, d) !== null)
          .sort((a, b) => Date.parse(b) - Date.parse(a))[0];
        const row = add(u.id, u.userPrincipalName || u.displayName, missing ? (attempt ? "Attempt only" : "No sign-in dates") :
          unknown ? "Verify access" : oldInvite ? "Pending 30+ days" : issue ? "Inactive 90+ days" : "Recent sign-in", unknown ? null : issue,
          { "Last success": missing ? "Not reported" : date(last), "Days ago": missing ? "—" : age,
            ...(!guest ? { "Latest attempt": date(attempt) || "—" } : {}), Created: date(u.createdDateTime) },
          { Name: u.displayName, "User ID": u.id, "Account enabled": u.accountEnabled, Type: u.userType,
            ...(guest ? { Invitation: u.externalUserState } : { "Interactive attempt": attempts[0], "Non-interactive attempt": attempts[1],
              "Account age (days)": elapsedDays(data.at, u.createdDateTime) }), "Successful sign-in": last });
        if (missing) row.gap = "No successful sign-in date";
      }
      break;
    }
    case "Credential expiry":
      for (const credential of data.credentials ?? []) {
        const days = daysLeft(data.at, credential.endDateTime);
        add(credential.id, credential.appName || credential.appId,
          days == null ? "Unknown" : Date.parse(credential.endDateTime!) <= Date.parse(data.at) ? "Expired" :
            days <= 30 ? "Expiring soon" : "Current", days == null ? null : days <= 30,
          { Type: credential.credentialType, Expires: date(credential.endDateTime), "Days left": days },
          { Credential: credential.displayName, Source: credential.source, "Application ID": credential.appId,
            "Object ID": credential.objectId, "Starts UTC": credential.startDateTime, "Ends UTC": credential.endDateTime });
      }
      break;
    case "Conditional Access posture":
      for (const policy of data.accessPolicies ?? []) {
        const counts = [policy.excludedUsers, policy.excludedGroups, policy.excludedRoles];
        const excluded = !!policy.targets?.length || counts.some(n => (n ?? 0) > 0);
        const enabled = policy.state === "enabled";
        const reportOnly = policy.state === "enabledForReportingButNotEnforced";
        const issue = reportOnly || policy.state === "disabled" || excluded;
        const unknown = !reportOnly && policy.state !== "disabled" && (!enabled || !excluded && counts.some(n => n == null));
        const row = add(policy.id, policy.name, reportOnly ? "Report only" : policy.state === "disabled" ? "Disabled" :
          unknown ? "Verify targeting" : excluded ? "Enabled with exclusions" : "Enabled", unknown ? null : issue,
          { "Exclusions": policy.targets?.length ?? (counts.every(n => n != null) ? counts.reduce<number>((sum,n) => sum + (n ?? 0), 0) : null),
            "Excluded users": policy.excludedUsers, Groups: policy.excludedGroups, Roles: policy.excludedRoles },
          { "Policy ID": policy.id, State: policy.state, Controls: policy.grants?.join(", "), Modified: policy.modified });
        if (policy.id && policy.revision && policy.targets?.length) {
          row.policy = { id: policy.id, revision: policy.revision, targets: policy.targets };
        }
      }
      break;
    case "Identity risk":
      for (const person of data.riskyUsers ?? []) {
        if (person.isDeleted) continue;
        const issue = ["atRisk", "confirmedCompromised"].includes(person.riskState);
        const known = issue || ["none", "confirmedSafe", "remediated", "dismissed"].includes(person.riskState);
        add(person.id, person.userPrincipalName || person.userDisplayName, person.riskState || "Unknown", known ? issue : null,
          { Risk: person.riskLevel, Updated: date(person.riskLastUpdatedDateTime) }, { Name: person.userDisplayName, "User ID": person.id });
      }
      break;
    case "Directory device activity":
      for (const device of data.directoryDevices ?? []) {
        if (device.accountEnabled === false) continue;
        const age = elapsedDays(data.at, device.approximateLastSignInDateTime);
        const unknown = age == null || device.accountEnabled == null;
        const stale = age !== null && age >= 90;
        add(device.id, device.displayName, unknown ? "Verify sign-in" : stale ? "Inactive 90+ days" : "Recent activity",
          unknown ? null : stale, { Platform: device.operatingSystem, "Approx. last sign-in": date(device.approximateLastSignInDateTime),
            "Days ago": age, Managed: device.isManaged }, { "Device ID": device.deviceId, "Object ID": device.id,
            Registered: device.registrationDateTime, Trust: device.trustType, Compliant: device.isCompliant });
      }
      break;
    case "Sign-in events":
      for (const event of data.signInEvents ?? []) {
        const code = count(event.errorCode);
        const legacy = /^(Exchange ActiveSync|IMAP4?|MAPI|SMTP|POP3?)$/i.test(event.client ?? "");
        const issue = event.conditionalAccess === "failure" ? "Conditional Access failure" : code ? "Interrupted or failed" :
          legacy ? "Legacy client" : "";
        const unknown = !issue && (code === null || !event.client || !["success", "notApplied"].includes(event.conditionalAccess ?? ""));
        add(event.id, event.user || event.app, issue || (unknown ? "Verify outcome" : "Succeeded"), unknown ? null : !!issue,
          { "Time UTC": event.time?.replace("T", " ").slice(0, 19), App: event.app, Client: event.client, "Error code": code },
          { "Conditional Access": event.conditionalAccess, Interactive: event.interactive, Resource: event.resource,
            "Failure reason": event.reason || "—", "Correlation ID": event.correlationId, "Event ID": event.id });
      }
      return rows.sort((a,b) => b.fields["Time UTC"].localeCompare(a.fields["Time UTC"]));
    case "Intune changes":
    case "Directory changes": {
      const intune = category === "Intune changes";
      for (const event of (intune ? data.intuneEvents : data.directoryEvents) ?? []) {
        const age = elapsedDays(data.at, event.at);
        if (age !== null && age >= (intune ? 30 : 7)) continue;
        const outcome = event.result?.toLowerCase();
        const failure = ["failure", "failed", "error", "timeout"].includes(outcome ?? "");
        const row = add(event.id, event.activity, event.result || "Unknown",
          failure ? true : age !== null && ["success", "succeeded"].includes(outcome ?? "") ? false : null,
          { "Time UTC": event.at?.replace("T", " ").slice(0, 19), Actor: event.actor, Targets: event.targets?.join(", ") },
          { Category: event.category, "Changed fields": event.properties?.join(", ") || "No fields reported",
            "Event ID": event.id, ...(intune ? {} : { "Correlation ID": event.correlationId }) });
        if (intune && event.id) {
          const key = auditEventKey({ id: event.id, activityDateTime: event.at });
          row.href = "/intune/activity?source=intune&event=" + encodeURIComponent(key);
        }
      }
      // Keep the timeline chronological so related operations can be read together.
      return rows.sort((a,b) => b.fields["Time UTC"].localeCompare(a.fields["Time UTC"]));
    }
    case "Device posture":
      for (const d of data.managedDevices ?? []) {
        const last = elapsedDays(data.at, d.lastSyncDateTime);
        const problems = [
          d.isEncrypted === false && "Unencrypted",
          ["noncompliant", "error", "conflict", "ingraceperiod"].includes(d.complianceState?.toLowerCase() ?? "") && d.complianceState,
          last !== null && Date.parse(data.at) - Date.parse(d.lastSyncDateTime!) > DAY * STALE_DEVICE_DAYS && "Stale",
        ].filter(Boolean);
        const unknown = !problems.length && (d.isEncrypted == null || d.complianceState !== "compliant" || last === null);
        add(d.id, d.deviceName, problems.join(" · ") || (unknown ? "Verify state" : "Healthy"), unknown ? null : !!problems.length,
          { Platform: d.operatingSystem, Compliance: d.complianceState, Encrypted: d.isEncrypted, "Last sync": date(d.lastSyncDateTime) },
          { UPN: d.userPrincipalName, "OS version": d.osVersion, Ownership: d.managedDeviceOwnerType,
            "Device ID": d.id, "Last sync UTC": d.lastSyncDateTime });
      }
      break;
    case "Unassigned configuration":
      for (const p of data.configuration ?? []) {
        const row = add(p.id, p.name, p.isAssigned == null ? "Unknown" : p.isAssigned ? "Assigned" : "Unassigned",
          p.isAssigned == null ? null : !p.isAssigned, { Platform: p.platforms, Technology: p.technologies, Modified: date(p.lastModifiedDateTime) },
          { "Policy ID": p.id, Family: p.templateReference?.templateFamily });
        if (p.id && (!p.templateReference?.templateFamily || p.templateReference.templateFamily === "none")) {
          row.href = "/intune/policies/settings-catalog?policy=" + encodeURIComponent(p.id);
        }
      }
      break;
    case "Policy deployment":
    case "Compliance deployment":
      for (const p of (category === "Policy deployment" ? data.deployments : data.complianceDeployments) ?? []) {
        const issues = [p.error, p.conflict, p.noncompliant].map(count);
        const problem = issues.some(n => n !== null && n > 0);
        const unknown = !problem && (issues.includes(null) || !count(p.compliant));
        add(p.policyId, p.policyName, problem ? "Deployment issue" : unknown ? "Verify coverage" : "No issues reported",
          unknown ? null : problem, { Errors: p.error, Conflicts: p.conflict, Noncompliant: p.noncompliant, Compliant: p.compliant },
          { "Policy ID": p.policyId, Platform: p.platform, "Not applicable": p.notApplicable });
      }
      break;
    case "App deployment": {
      const byApp = new Map<string, NonNullable<ReportData["appAssignments"]>[number] | undefined>();
      for (const app of data.appAssignments ?? []) {
        const id = app.id?.toLowerCase();
        if (id) byApp.set(id, byApp.has(id) ? undefined : app);
      }
      for (const r of data.installations ?? []) {
        const counts = [r.failed, r.installed, r.pending, r.notInstalled, r.notApplicable].map(count);
        const [failed, installed] = counts;
        const app = byApp.get(r.appId?.toLowerCase());
        const targets = app?.assignments;
        const complete = app && !app.truncated && Array.isArray(targets) && app.isAssigned === !!targets.length;
        const included = complete && targets.filter(a =>
          /^(?:#microsoft\.graph\.)?(?:allDevices|allLicensedUsers|group)AssignmentTarget$/i.test(a.target ?? ""));
        const assignment = !complete ? "Unknown" : !targets.length ? "Unassigned" :
          included && included.some(a => a.intent === "required") ? "Required" :
          included && included.length === targets.length &&
            included.every(a => a.intent === "available" || a.intent === "availableWithoutEnrollment") ? "Available only" : "Other / mixed";
        const empty = counts.every(n => n === 0);
        const inventory = empty && (assignment === "Unassigned" || assignment === "Available only");
        const status = failed ? "Failed installs" : counts.includes(null) ? "Incomplete counts" : inventory ? "Inventory only" :
          empty ? "No device results" : !installed ? "No confirmed installs" : "No failures reported";
        const row = add(r.appId, r.appName, status, failed ? true : !inventory && (counts.includes(null) || !installed) ? null : false,
          { Assignment: assignment, Failed: failed, Installed: installed, Pending: r.pending, "Not installed": r.notInstalled },
          { "Application ID": r.appId, "Not applicable": r.notApplicable, "Assignments": targets?.length,
            "Device results": empty ? "None reported" : counts.includes(null) ? "Incomplete" : "Reported" });
        row.inventoryOnly = inventory;
        if (empty && assignment === "Required") row.gap = "Required apps without device results";
      }
      rows.sort((a,b) => Number(b.fields.Failed) - Number(a.fields.Failed));
      break;
    }
    case "Windows updates":
      for (const p of data.updates ?? []) {
        const errors = count(p.NumberOfDevicesWithErrors);
        add(p.id, p.PolicyName || p.PolicyId, errors === null ? "Unknown" : errors ? "Update errors" : "No errors reported",
          errors === null ? null : errors > 0, { Type: p.UpdateType, "Devices with errors": errors,
            Release: p.FeatureUpdateVersion || date(p.ExpediteQUReleaseDate) }, { "Policy ID": p.PolicyId });
      }
      break;
    case "Enrollment and connectors":
      for (const c of data.connectors ?? []) {
        add(c.key, c.name || c.area, c.status === "notConfigured" ? "Not configured" : c.status,
          c.status === "unknown" ? null : c.status === "warning" || c.status === "error",
          { Service: c.area, Expiry: date(c.expires) || "—", "Last sync": date(c.lastSync) || "—" }, { Detail: c.detail });
      }
      break;
    case "Secure Score actions":
      for (const r of data.scoreControls ?? []) {
        if (r.deprecated || r.maximum === 0) continue;
        const gap = r.maximum != null && r.score != null && r.score >= 0 && r.maximum >= r.score
          ? Number((r.maximum - r.score).toFixed(2)) : null;
        add(r.id, r.title, gap === null ? "Unknown" : gap ? "Improvement" : "Full points",
          gap === null ? null : gap > 0, { "Point gap": gap, Score: r.score, Maximum: r.maximum, Service: r.service },
          { Category: r.category, Effort: r.cost, "User impact": r.impact, "Score date": date(r.at), "Control ID": r.id });
      }
      rows.sort((a,b) => Number(b.fields["Point gap"]) - Number(a.fields["Point gap"]));
      break;
    case "Endpoint health":
      for (const d of data.endpoints ?? []) {
        const exposure = d.ExposureLevel?.toLowerCase();
        const sensor = d.SensorHealthState?.toLowerCase();
        const onboarding = d.OnboardingStatus?.toLowerCase();
        const unknown = (v?: string) => !v || ["unknown", "n/a", "none", "unsupported"].includes(v);
        const issue = [exposure === "high" && "High exposure", !unknown(sensor) && sensor !== "active" && "Check sensor",
          !unknown(onboarding) && onboarding !== "onboarded" && "Check onboarding"].filter(Boolean);
        const verify = !issue.length && [sensor, exposure, onboarding].some(unknown);
        add(d.id, d.DeviceName, issue.join(" · ") || (verify ? "Verify state" : "No issues reported"), verify ? null : !!issue.length,
          { Sensor: d.SensorHealthState, Onboarding: d.OnboardingStatus, Exposure: d.ExposureLevel, Seen: date(d.LastSeen) },
          { Platform: d.OSPlatform, "Defender device ID": d.id });
      }
      break;
    case "Incident review": {
      for (const r of data.incidents ?? []) {
        const issue = ["active", "inProgress", "awaitingAction"].includes(r.status);
        const known = issue || ["resolved", "redirected"].includes(r.status);
        add(r.id, r.displayName, r.status || "Unknown", known ? issue : null,
          { Severity: r.severity, Owner: r.assignedTo || "Unassigned", Updated: date(r.lastUpdateDateTime) },
          { Classification: r.classification, Created: r.createdDateTime, "Incident ID": r.id });
      }
      const severities = ["high", "medium", "low", "informational"];
      const severity = (row: Finding) => {
        const rank = severities.indexOf(row.fields.Severity);
        return rank < 0 ? severities.length : rank;
      };
      rows.sort((a,b) => severity(a) - severity(b));
      break;
    }
    case "External forwarding":
      for (const p of data.forwarding ?? []) {
        const mode = p.AutoForwardingMode;
        const issue = mode === "On" ? true : mode === "Off" ? false : null;
        const row = add(p.id, p.Name, mode === "Automatic" ? "System-controlled" : issue == null ? "Verify mode" : issue ? "Policy allows" : "Policy blocks", issue,
          { Mode: mode, Rule: p.IsDefault ? "Default" : p.ruleState, Priority: p.IsDefault ? "Last" : p.priority },
          { "Policy ID": p.id, Modified: p.WhenChangedUTC, ...ruleScope(p) });
        if (mode === "Automatic") row.gap = "Effective forwarding unverified";
      }
      break;
    case "DKIM signing": {
      const remaining = new Set(data.dkim);
      const accepted = data.errors.domainAuthentication ? [] : data.domainAuthentication ?? [];
      for (const { domain, dkim } of accepted) {
        const { matches, config, ok } = dkimEvidence(data, domain, dkim);
        for (const p of matches) remaining.delete(p);
        const status = dkim === false ? "No selector key" : ok === false ? "Check signing" :
          ok ? "Signing and DNS valid" : "Verify signing";
        const row = add(config?.id, domain, status, ok == null ? null : !ok,
          { Signing: config?.Enabled, Configuration: !matches.length ? "Not returned" : matches.length > 1 ? "Multiple" : config?.Status,
            "Selector key": dkim }, { "Configuration ID": matches.map(p => p.id).join(", ") });
        if (row.verify) row.gap = !config ? "No unique signing configuration" :
          dkim == null ? "Selector lookup inconclusive" : "Signing status unconfirmed";
      }
      // Keep configurations visible even when the accepted-domain read is incomplete.
      for (const p of remaining) {
        const issue = p.Enabled === false || !!p.Status && !["Valid", "Unknown"].includes(p.Status);
        const row = add(p.id, p.Domain || p.Name, issue ? "Check signing" : "Verify domain scope", issue ? true : null,
          { Signing: p.Enabled, Configuration: p.Status, "Selector key": undefined }, { "Configuration ID": p.id });
        if (row.verify) row.gap = "No matching accepted domain and DNS evidence";
      }
      break;
    }
    case "Anti-phishing":
    case "Safe Links":
    case "Safe Attachments": {
      const policies = category === "Anti-phishing" ? data.antiPhish : category === "Safe Links" ? data.safeLinks : data.safeAttachments;
      for (const p of policies ?? []) {
        const checks: Record<string, boolean | undefined> = category === "Anti-phishing" ?
          { "Spoof intelligence": p.EnableSpoofIntelligence, "Honour DMARC": p.HonorDmarcPolicy } :
          category === "Safe Links" ? { Email: p.EnableSafeLinksForEmail, Teams: p.EnableSafeLinksForTeams, Office: p.EnableSafeLinksForOffice,
            "Scan URLs": p.ScanUrls, "Bypass blocked": p.AllowClickThrough == null ? undefined : !p.AllowClickThrough } :
          { Enabled: p.Enable, "Block or Dynamic Delivery": p.Action ? ["Block", "DynamicDelivery"].includes(p.Action) : undefined };
        const disabled = p.ruleState === "Disabled" || p.Enabled === false;
        const issue = disabled || Object.values(checks).includes(false);
        const verify = !issue && (Object.values(checks).some(v => v !== true) || !!p.evidenceIssue || (!p.IsDefault || p.IsBuiltInProtection) && p.ruleState !== "Enabled");
        add(p.id, p.Name, disabled ? "Disabled" : issue ? "Check settings" : verify ? "Verify protection" : "Configured",
          verify ? null : issue, { Rule: p.IsDefault ? "Default" : p.ruleState, ...checks },
          { "Policy ID": p.id, Priority: p.priority, Modified: p.WhenChangedUTC,
            ...(category === "Safe Attachments" ? { Action: p.Action, ...ruleScope(p),
              "Rule source": p.evidenceSource || (p.ruleState ? "Attachment rule" : "Unconfirmed"),
              ...(p.evidenceIssue ? { "Read issue": p.evidenceIssue } : {}) } : {}) });
      }
      break;
    }
    case "DLP enforcement":
    case "Label publishing": {
      const dlp = category === "DLP enforcement";
      for (const p of (dlp ? data.dlp : data.labelPolicies) ?? []) {
        const labels = policyLabels(p.Labels);
        const total = dlp ? count(p.ruleCount) : labels?.length;
        const distribution = p.DistributionStatus?.toLowerCase();
        const test = dlp && p.Mode?.startsWith("Test");
        const problem = p.Mode === "Disable" || p.Enabled === false ? "Disabled" : test ? "Simulation" :
          total === 0 ? (dlp ? "No rules" : "No labels") : distribution && /fail|error|partial/.test(distribution) ? "Distribution issue" : "";
        const verify = !problem && (total == null || (dlp && (p.Mode !== "Enable" || p.Enabled !== true)) || distribution !== "success");
        add(p.id, p.DisplayName || p.Name, problem || (verify ? "Verify distribution" : "Distributed"),
          verify ? null : !!problem, { [dlp ? "Rules" : "Labels"]: total, Distribution: p.DistributionStatus, Modified: date(p.WhenChangedUTC) },
          { "Policy ID": p.id, "Distribution source": p.evidenceSource || "Policy list",
            ...(p.evidenceSource ? { "List status": p.listDistribution } : {}), ...(p.evidenceIssue ? { "Read issue": p.evidenceIssue } : {}),
            ...(dlp ? { Mode: p.Mode } : { "Published labels": labels?.join(", ") }) });
      }
      // Core evaluates coverage across policies. Never attribute a tenant-wide gap to a single policy.
      if (dlp && rows.some(r => !r.attention && !r.verify)) {
        const complete = data.coreDlp?.length === rows.length && !data.errors.coreDlp && !data.warnings?.coreDlp;
        const results = complete ? dlpChecks.map(c => ({ check: c, ...c.evaluate(data) })) : [];
        const failed = results.filter(r => r.outcome === "Failed").length;
        const passed = results.filter(r => r.outcome === "Passed").length;
        const unresolved = results.length - passed - failed;
        const coverage = results.length ? [passed + "/" + results.length + " met", failed && failed + " failed",
          unresolved && unresolved + " to verify"].filter(Boolean).join(" · ") : "unavailable";
        const issue = failed ? true : !results.length || unresolved ? null : false;
        const row = add(undefined, "Tenant DLP rule coverage", issue == null ? "Verify coverage" : issue ? "Coverage gaps" : "Requirements met",
          issue, { "Rule coverage": coverage }, Object.fromEntries(results.map(r =>
            [r.check.id + " · " + r.check.title, r.outcome + " · " + r.observed])));
        if (row.verify) row.gap = complete ? "Incomplete rule conditions or actions" : "Rule coverage unavailable or policy counts differ";
      }
      break;
    }
    case "Sensitivity label coverage": {
      const published = (data.labelPolicies ?? []).map(p => ({ name: p.Name || p.id, labels: policyLabels(p.Labels)?.map(v => v.toLowerCase()) }));
      const incomplete = published.some(p => !p.labels);
      for (const l of data.labels ?? []) {
        if (l.IsLabelGroup) continue;
        const keys = [l.ImmutableId, l.Guid, l.id, l.Name].filter(Boolean).map(k => String(k).toLowerCase());
        const matches = published.filter(p => p.labels?.some(k => keys.includes(k)));
        const verify = !matches.length && (incomplete || !keys.length);
        add(l.id, l.DisplayName || l.Name, matches.length ? "Policy match" : verify ? "Verify publishing" : "No policy match",
          verify ? null : !matches.length, { Policies: matches.length, Parent: l.ParentName || "—",
            Scope: Array.isArray(l.ContentType) ? l.ContentType.join(", ") : l.ContentType },
          { "Label ID": l.ImmutableId || l.id, Name: l.Name, "Matched policies": matches.map(p => p.name).join(", ") || "—" });
      }
      break;
    }
    case "Purview audit searches":
      for (const q of data.auditSearches ?? []) {
        const limited = q.isRecordCountLimitExceeded;
        const issue = !!limited || q.status === "failed" || q.status === "cancelled";
        add(q.id, q.displayName, limited ? "Record limit reached" : q.status || "Unknown",
          issue ? true : q.status === "succeeded" ? false : null, {
            From: date(q.filterStartDateTime), Until: date(q.filterEndDateTime), "Approx. records": q.approximateReturnedRecordCount,
          }, {
            "Search ID": q.id, State: q.status, "Start UTC": q.filterStartDateTime, "End UTC": q.filterEndDateTime,
            Services: q.serviceFilters?.join(", ") || "No service filter", Operations: q.operationFilters?.join(", ") || "No operation filter",
          });
      }
      rows.sort((a,b) => b.fields.Until.localeCompare(a.fields.Until));
      break;
    case "Retention actions":
      for (const r of data.retention ?? []) {
        const action = r.actionAfterRetentionPeriod;
        const review = action === "delete" || action === "startDispositionReview";
        add(r.id, r.displayName, review ? "Review action" : action === "none" ? "No end action" : "Unknown",
          review || action === "none" ? review : null, { Action: action, Trigger: r.retentionTrigger, "Retention days": r.retentionDuration?.days },
          { "Label ID": r.id, Behaviour: r.behaviorDuringRetentionPeriod, Duration: r.retentionDuration?.["@odata.type"], Modified: r.lastModifiedDateTime });
      }
      break;
    case "Cloud PC provisioning":
      for (const p of data.cloudProvisioning ?? []) {
        const n = count(p.assignments);
        add(p.id, p.displayName, n === null ? "Verify assignments" : n ? "Assigned" : "Unassigned",
          n === null ? null : !n, { Assignments: n, Image: p.image, Type: p.type, SSO: p.sso }, { "Policy ID": p.id });
      }
      break;
    case "Cloud PC local admins":
      for (const p of data.cloudSettings ?? []) {
        const n = count(p.assignments);
        const verify = n === null || p.localAdminEnabled == null;
        const issue = !!n && p.localAdminEnabled === true;
        add(p.id, p.displayName, verify ? "Verify settings" : issue ? "Local admin" : n ? "Standard user" : "Unassigned",
          verify ? null : issue, { Assignments: n, "Local admin": p.localAdminEnabled, "User reset": p.resetEnabled },
          { "Settings ID": p.id });
      }
      break;
    case "Cloud PC lifecycle":
      for (const pc of data.cloudPcs ?? []) {
        const status = pc.status;
        const issue = status && ["notProvisioned", "failed", "inGracePeriod", "provisionedWithWarnings", "resizePendingLicense"].includes(status);
        add(pc.id, pc.managedDeviceName || pc.displayName, status || "Unknown", issue ? true : status === "provisioned" ? false : null,
          { User: pc.userPrincipalName, Plan: pc.servicePlanName, "Grace ends": date(pc.gracePeriodEndDateTime) || "—" },
          { "Cloud PC ID": pc.id, "Last login result": pc.lastLoginResult?.time, Modified: pc.lastModifiedDateTime });
      }
      break;
  }
  return rows.sort((a,b) => priority(a) - priority(b));
}
