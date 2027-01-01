import type { ReportData, ReportSource } from "../tenantReports";
import { adjustable, verdict, type Observation } from "../axisCoreV1";
import { graph, manual, outside, population, sc, unknown, type Rule } from "./rules";
import type { AccessPolicy } from "./evidence";

const roles = ["Global Administrator", "Privileged Role Administrator", "User Administrator", "SharePoint Administrator",
  "Exchange Administrator", "Hybrid Identity Administrator", "Application Administrator", "Cloud Application Administrator"];
const global = roles[0];
function hasPlan(data: ReportData, name: string) {
  return data.products?.some(p => p.capabilityStatus === "Enabled" && p.servicePlans?.some(s =>
    s.servicePlanName === name && s.provisioningStatus === "Success"));
}

function canCheckPim(data: ReportData) {
  return hasPlan(data, "AAD_PREMIUM_P2") || hasPlan(data, "AAD_GOVERNANCE");
}
const pimEvidence = "No active Entra ID P2 or Governance plan confirmed. Verify licensing and any external privileged access system.";
function privilegedIds(data: ReportData, names = roles) {
  const matches = data.roles?.filter(r => r.isBuiltIn && names.includes(r.displayName)) ?? [];
  return names.every(name => matches.some(r => r.displayName === name)) ? matches.map(r => r.id) : [];
}

type Grant = "mfa" | "phishing-resistant MFA" | "managed device" | "compliant device" | "block";
type Target = "all" | "userRisk" | "signInRisk" | "deviceCode" | "admin" | "register" | "portals" | "enroll" | "intune";

function grants(policy: AccessPolicy, grant: Grant) {
  const items = policy.grants ?? [];
  const strength = policy.strength;
  const resistant = strength === "00000000-0000-0000-0000-000000000004";
  const mfa = resistant || strength === "00000000-0000-0000-0000-000000000002" || strength === "00000000-0000-0000-0000-000000000003";
  const options = items.map(item => grant === "block" ? item === "block" : grant === "mfa" ? item === "mfa" :
    grant === "managed device" ? ["compliantDevice", "domainJoinedDevice"].includes(item) :
    grant === "compliant device" && item === "compliantDevice");
  if (strength) options.push(grant === "phishing-resistant MFA" ? resistant : grant === "mfa" && mfa);
  if (policy.alternative) options.push(false);
  if (options.some(Boolean)) return options.every(Boolean) || policy.operator === "AND" ? "required" : "partial";
  return strength && !mfa && (grant === "mfa" || grant === "phishing-resistant MFA") ? "partial" : "absent";
}

function covers(p: AccessPolicy, target: Target) {
  if (!p.simple || !p.clients?.includes("all")) return false;
  if (target === "register" ? !p.register : !p.allApps && !(target === "portals" || target === "intune" || target === "enroll" ? p[target] : false)) return false;
  if (target === "userRisk" ? !p.userRisk?.includes("high") : p.userRisk?.length) return false;
  if (target === "signInRisk" ? !p.signInRisk?.includes("high") : p.signInRisk?.length) return false;
  return target === "deviceCode" ? p.flow?.split(",").some(v => v.trim() === "deviceCodeFlow") : !p.flow || p.flow === "none";
}

export function access(grant: Grant, target: Target) {
  const admin = target === "admin" || target === "portals";
  const sources: ReportSource[] = ["accessBlocks"];
  if (admin) sources.push("roles");
  if (target.endsWith("Risk")) sources.push("products");
  return graph(sources, "Conditional Access · state, grants, authentication strength and conditions", data => {
    if (target.endsWith("Risk") && !hasPlan(data, "AAD_PREMIUM_P2"))
      return unknown("No active Entra ID P2 service plan confirmed. Verify Identity Protection eligibility before requiring risk controls.");
    const high = admin ? privilegedIds(data) : [];
    const covered = new Set<string>();
    let partial = 0, reportOnly = 0;
    for (const p of data.accessBlocks ?? []) {
      if (p.state === "disabled") continue;
      const enforcement = grants(p, grant);
      if (enforcement === "absent") continue;
      const matches = enforcement === "required" && covers(p, target);
      if (p.state === "enabledForReportingButNotEnforced") {
        if (matches && (p.everyone === true || admin && p.roles?.some(id => high.includes(id)))) reportOnly++;
        continue;
      }
      if (p.state !== "enabled" || !matches) { partial++; continue; }
      if (p.everyone === true) return verdict(true, "An enabled policy requires " + grant + " across the specified population and resources.");
      if (admin) for (const id of p.roles ?? []) if (high.includes(id)) covered.add(id);
      partial++;
    }
    if (target === "admin" && high.length && high.every(id => covered.has(id))) return verdict(true, "Enabled policies cover all " + high.length + " privileged roles.");
    if (partial) return unknown(partial + " scoped or alternative grants. Verify exclusions, assignments and overlapping coverage.");
    const blocked = target === "userRisk" ? "high-risk users" : target === "signInRisk" ? "high-risk sign-ins" : "device code flow";
    const reason = grant === "block" ? "No enabled policy blocks " + blocked + "." :
      "No enabled Conditional Access policy requires " + grant + " for this scope.";
    return verdict(false, reason + " Matching report-only policies · " + reportOnly + ".");
  }, "Policy.Read.All" + (admin ? " · RoleManagement.Read.Directory" : "") + (target.endsWith("Risk") ? " · Entra ID P2" : " · Conditional Access"));
}

const methodSource = (fn: (value: NonNullable<ReportData["coreMethods"]>[number]) => Observation) =>
  graph(["coreMethods"], "Authentication methods policy", d => fn(d.coreMethods![0]));

export function appRestrictions(type: "passwordAddition" | "passwordLifetime" | "asymmetricKeyLifetime", limit?: number, appsOnly = false) {
  const certificate = type === "asymmetricKeyLifetime";
  return graph(["appRestrictions"], "Default app management policy and assigned overrides · " +
    (appsOnly ? "applications" : "applications and service principals"), d => {
    const policy = d.appRestrictions![0];
    if (type === "passwordLifetime" && appRestrictions("passwordAddition").evaluate(d).outcome === "Passed")
      return outside("New application passwords are blocked across both policy scopes.");
    if (policy.enabled === false) return verdict(false, "The default application management policy is disabled.");
    if (policy.enabled !== true) return unknown("The default policy state is missing.");
    const scopes = appsOnly ? [policy.apps] : [policy.apps, policy.principals];
    const result = population(scopes, scope => {
      const rows = certificate ? scope?.keyCredentials : scope?.passwordCredentials;
      if (!rows) return;
      const rules = rows.filter(r => r.type === type);
      if (!rules.length) return false;
      let uncertain = false;
      for (const r of rules) {
        if (r.state === "disabled") return false;
        if (r.state !== "enabled" || !r.since) { uncertain = true; continue; }
        if (!/^0001-01-01T00:00:00(?:\.0+)?Z$/.test(r.since)) return false;
        if (limit) {
          const days = r.lifetime?.match(/^P(\d+)D(?:T0S)?$/)?.[1];
          if (!days) uncertain = true;
          // Entra evaluates a strict upper bound, so 181 days enforces a 180-day maximum.
          else if (+days > limit + 1 || +days === 0) return false;
        }
      }
      return uncertain ? undefined : true;
    }, "credential policy scopes");
    if (!policy.overrides) {
      const issue = policy.overrideError === 403 ? "App-specific reads denied (403)." : "App-specific policies unavailable.";
      return verdict(result.outcome === "Failed" ? false : undefined, result.observed + " " + issue);
    }
    const overrides = policy.overrides.filter(o =>
      (certificate ? o.rules.keyCredentials : o.rules.passwordCredentials)?.some(r => r.type === type));
    if (overrides.length) return verdict(result.outcome === "Failed" ? false : undefined, result.observed +
      " Check " + overrides.length + " assigned overrides against approved exceptions.");
    return result;
  }, "Policy.Read.All · Application.Read.All for app overrides");
}

export const consent = (cisa: boolean) => graph(["authorizationPolicy"], "Default user self-consent policy assignments", d => {
  const policies = d.authorizationPolicy![0].grantPolicies;
  if (!policies) return unknown("No permission grant policy identifiers were returned.");
  const self = policies.map(p => p.toLowerCase()).filter(p => p.startsWith("managepermissiongrantsforself."));
  if (!self.length) return verdict(true, "Default users have no self-consent policy assignment.");
  if (cisa && self.some(p => p.endsWith(".microsoft-user-default-recommended")))
    return verdict(false, "Microsoft-managed consent is assigned. SCuBA requires an explicit restriction on third-party self-consent.");
  if (self.some(p => p.endsWith(".microsoft-user-default-legacy"))) return verdict(false, "Default users can grant unrestricted self-consent.");
  return unknown(self.length + " self-consent policies. Confirm permitted publishers, delegated permissions and low-risk classifications.");
});

function assignments(test: "global" | "ratio" | "synced" | "permanent" | "pam", adminLimit = 8) {
  const sources: ReportSource[] = ["roles", "instances"];
  if (test !== "permanent" && test !== "pam") sources.push("roleIdentities", "eligibleRoles");
  else sources.push("products");
  if (test === "synced") sources.push("domainPolicy");
  return graph(sources, "Directory roles · assignment schedules and eligible principals", d => {
    const ids = privilegedIds(d);
    const globalId = privilegedIds(d, [global])[0];
    if (!ids.length || !globalId) return unknown("Could not resolve all " + roles.length + " privileged built-in roles.");
    const active = d.instances!.filter(r => ids.includes(r.roleDefinitionId));
    if (test === "permanent" || test === "pam") {
      if (!canCheckPim(d)) return unknown(pimEvidence);
      if (!active.length) return unknown("No active privileged assignments were visible.");
      const field = test === "pam" ? "startDateTime" : "endDateTime";
      const gaps = active.filter(r => r[field] === null);
      if (active.some(r => r[field] === undefined || r[field] != null && !Number.isFinite(Date.parse(r[field]))) && !gaps.length)
        return unknown("Privileged assignment dates are incomplete.");
      if (test === "pam") return { ...verdict(!gaps.length, gaps.length + "/" + active.length +
        " active assignments lack start dates. This is CISA’s PIM indicator. Confirm the provisioning trail for external systems."), confidence: "Medium" };
      return verdict(!gaps.length, gaps.length + "/" + active.length + " active assignments have no expiry.");
    }
    const members = [...active, ...d.eligibleRoles!.filter(r => ids.includes(r.roleDefinitionId))];
    const users = new Map(d.roleIdentities!.map(u => [u.id, u]));
    const unknownMembers = members.filter(r => !users.has(r.principalId)).length;
    const privileged = new Set(members.filter(r => users.has(r.principalId)).map(r => r.principalId));
    const admins = new Set(members.filter(r => r.roleDefinitionId === globalId && privileged.has(r.principalId)).map(r => r.principalId));
    if (!members.length || !users.size) return unknown("Privileged membership or user inventory is empty.");
    const complete = !unknownMembers;
    const summary = admins.size + " Global Administrators among " + privileged.size + " privileged users. Unresolved principals · " + unknownMembers + ".";
    if (test === "global") return verdict(admins.size > adminLimit ? false : complete ? admins.size >= 2 : undefined, summary);
    if (test === "ratio") return verdict(complete ? admins.size >= 2 && admins.size <= adminLimit && admins.size <= privileged.size - admins.size : undefined, summary);
    const synced = [...privileged].filter(id => users.get(id)?.linked);
    const federated = d.domainPolicy?.some(r => r.verified && r.type === "Federated");
    const reported = [...privileged].every(id => users.get(id)?.reported);
    return verdict(synced.length ? false : complete && reported && !federated && d.domainPolicy?.length ? true : undefined,
      synced.length + "/" + privileged.size + " privileged users have on-premises identity links." +
      (!reported ? " Identity attributes incomplete." : "") + (federated ? " Confirm identity authority on federated domains." : "") +
      (unknownMembers ? " Resolve group and workload principals." : ""));
  }, "RoleManagement.Read.Directory · User.Read.All where user resolution is required");
}

function pim(check: "approval" | "assign" | "global" | "other") {
  return graph(["roles", "roleRules", "products"], "Directory PIM role policies · approval and notification rules", data => {
    if (!canCheckPim(data)) return unknown(pimEvidence);
    const ids = privilegedIds(data, check === "other" ? roles.slice(1) : check === "assign" ? roles : [global]);
    const result = population(ids, id => {
      const rules = data.roleRules?.find(r => r.role === id)?.rules;
      if (!rules) return;
      if (check === "approval") return rules.find(r => r.id === "Approval_EndUser_Assignment")?.approved ?? undefined;
      const names = check === "assign" ? ["Notification_Admin_Admin_Assignment", "Notification_Admin_Admin_Eligibility"] : ["Notification_Admin_EndUser_Assignment"];
      const selected = names.map(name => rules.find(r => r.id === name));
      if (selected.some(r => r?.recipients === 0 || r?.level === "Critical")) return false;
      return selected.every(r => r && r.channel === "Email" && r.level === "All" && (r.recipients ?? 0) > 0) ? true : undefined;
    }, "privileged role policies");
    return { ...result, observed: result.observed + (check === "approval" ? " Global Administrator activation must require approval." :
      " Check explicit monitoring recipients and the notification level for " +
        (check === "assign" ? "active and eligible assignments." : "role activation.")) };
  }, "RoleManagement.Read.Directory · Privileged Identity Management");
}

const riskScope = "High risk across all users, resources and client types. Check licensing and Entra ID Protection signal availability.";
const strength = "Test phishing-resistant methods and emergency access before enforcing the required strength.";
const privilegedScope = "CISA’s " + roles.length + " highly privileged built-in roles. Group and non-user assignments need separate resolution.";
const appScope = "Tenant defaults for app objects and service principals. Check any assigned overrides separately.";
const credentials = "Inventory affected integrations, migrate to managed identities or certificates and stage the credential restriction.";
const notify = "Review PIM notification rules, specify monitored recipients and confirm delivery with the operations team.";
const apps = "Applications";
const priv = "Privilege";

export const identity: Rule[] = [
  sc("AAD.2.1", "Entra", "Block high-risk users", "Enforce a block for users rated high risk.",
    "Check risky users, define a secure recovery path and pilot a high-user-risk block.", access("block", "userRisk"), riskScope),
  sc("AAD.2.2", "Entra", "Notify administrators of high-risk users", "A monitored team receives high-user-risk alerts.",
    "Check Identity Protection notification recipients and record a delivery test.",
    manual("Supply the current Users at risk detected notification settings and evidence of delivery.")),
  sc("AAD.2.3", "Entra", "Block high-risk sign-ins", "Enforce a block on high-risk sign-ins.",
    "Investigate risk detections and pilot a sign-in risk block with an emergency access plan.", access("block", "signInRisk"), riskScope),
  sc("AAD.3.1", "Entra", "Phishing-resistant MFA for users", "All users must meet a phishing-resistant authentication strength.",
    strength, access("phishing-resistant MFA", "all")),
  sc("AAD.3.2", "Entra", "Require multifactor authentication", "Enforced Conditional Access requires MFA across users and resources.",
    "Review legacy dependencies, registration gaps, emergency access and current MFA coverage before rollout.", access("mfa", "all")),
  sc("AAD.3.3", "Entra", "Authenticator sign-in context", "When enabled, Authenticator shows application and location for everyone and software OATH is off.",
    "Verify both sign-in context features, their exclusions and software OATH for Microsoft Authenticator.",
    methodSource(p => {
      const auth = p.methods?.find(m => m.id === "MicrosoftAuthenticator");
      if (auth?.state === "disabled") return outside("Microsoft Authenticator is disabled.");
      if (auth?.state !== "enabled") return unknown("Authenticator method state unavailable.");
      const features = [auth.app, auth.location];
      if (auth.softwareOath || features.some(f => f?.state === "disabled" || f?.excluded))
        return verdict(false, "Software OATH " + (auth.softwareOath ? "enabled" : auth.softwareOath === false ? "disabled" : "unknown") +
          " · " + features.map((f, i) => (i ? "location " : "app name ") + (f?.state || "unknown") + (f?.excluded ? " with exclusions" : "")).join(" · ") + ".");
      const ok = features.filter(f => f?.state === "enabled" && f.all && !f.excluded).length;
      return verdict(ok === 2 && auth.softwareOath === false ? true : undefined, ok + "/2 context features explicitly enabled for everyone.");
    })),
  sc("AAD.3.4", "Entra", "Finish authentication methods migration", "The unified authentication methods policy has completed migration.",
    "Check legacy MFA and password reset coverage, migrate required methods and confirm completion.",
    methodSource(p => p.migration ? verdict(p.migration === "migrationComplete", "Migration state · " + p.migration) : unknown("Migration state unavailable."))),
  sc("AAD.3.5", "Entra", "Disable SMS, voice and email OTP", "All three weaker methods are disabled.",
    "Review external identities and recovery needs, then phase out weak methods after enrolling stronger alternatives.",
    methodSource(p => {
      const methods = ["Sms", "Voice", "Email"].map(id => p.methods?.find(m => m.id === id));
      const enabled = methods.filter(m => m?.state === "enabled").map(m => m!.id);
      return enabled.length ? verdict(false, "Enabled methods · " + enabled.join(", ")) :
        methods.every(m => m?.state === "disabled") && p.migration === "migrationComplete" ?
          verdict(true, "All three methods are disabled.") : unknown("Confirm all three method states and legacy migration.");
    })),
  sc("AAD.3.6", priv, "Phishing-resistant MFA for privileged roles", "Require phishing-resistant MFA for all " + roles.length + " privileged roles.",
    strength, access("phishing-resistant MFA", "admin"), privilegedScope, "Critical"),
  sc("AAD.3.7", "Entra", "Managed devices for sign-in", "Require a compliant or hybrid joined device for access.",
    "Verify enrolment and platform coverage before staging a managed-device grant.", access("managed device", "all")),
  sc("AAD.3.8", "Entra", "Managed devices for MFA registration", "Protect the Register security information action with a managed-device grant.",
    "Design a secure bootstrap process and review registration policies.", access("managed device", "register")),
  sc("AAD.3.9", "Entra", "Block device code flow", "Enforced policies block device code authentication.",
    "Review legitimate device code usage and pilot a block on the authentication flow.", access("block", "deviceCode")),
  sc("AAD.4.1", "Entra", "Deliver identity logs to security operations", "The monitoring service receives Entra security logs.",
    "Check diagnostic destinations and verify recent events in the monitoring system.",
    manual("Provide the diagnostic export configuration and the latest successful ingestion time from the SOC.")),
  sc("AAD.5.2", apps, "Restrict delegated application consent", "Self-consent is disabled or limited to approved low-risk permissions.",
    "Review self-consent policies and low-risk permission classifications against the approved list.", consent(true)),
  sc("AAD.5.5", apps, "Block new application passwords", "Password additions are disabled for all creation dates.",
    credentials, appRestrictions("passwordAddition"), appScope),
  adjustable("Maximum password lifetime", 180, days => sc("AAD.5.6", apps, "Application password lifetime",
    "A password lifetime cap of " + days + " days or less covers both scopes.",
    credentials + " In Entra use a maximum lifetime of " + (days + 1) + " days for the exclusive limit.", appRestrictions("passwordLifetime", days), appScope)),
  adjustable("Maximum certificate lifetime", 365, days => sc("AAD.5.7", apps, "Application certificate lifetime",
    "The maximum certificate lifetime is " + days + " days or less.",
    "Automate certificate rotation before enforcing the exclusive " + (days + 1) + "-day limit.", appRestrictions("asymmetricKeyLifetime", days), appScope)),
  sc("AAD.6.1", "Entra", "Avoid scheduled cloud password expiry", "Verified, managed root domains use the non-expiring password setting.",
    "Confirm compromised-password response and MFA, then align expiry with the identity authority.",
    graph(["domainPolicy"], "Verified domain password validity", d => {
      const domains = d.domainPolicy!.filter(r => r.verified && r.root);
      if (domains.length && domains.every(r => r.type === "Federated")) return outside("All verified root domains are federated. Confirm expiry at the identity provider.");
      return population(domains.filter(r => r.type === "Managed"), r => r.reported ? r.days === 2147483647 || r.days === null : undefined, "managed root domains");
    }, "Domain.Read.All or equivalent directory access")),
  adjustable("Maximum Global Administrators", 8, max => sc("AAD.7.1", priv, "Global Administrator headcount",
    "Between two and " + (max === 8 ? "eight" : max) + " unique users hold active or eligible Global Administrator access.",
    "Confirm emergency access and delegate routine work to narrower roles.", assignments("global", max), privilegedScope), "users"),
  adjustable("Maximum Global Administrators", 8, max => sc("AAD.7.2", priv, "Use narrower privileged roles",
    "Two to " + (max === 8 ? "eight" : max) + " Global Administrators, no more than users with other privileged roles only.",
    "Map administrative tasks to the least privileged roles and remove unnecessary standing elevation.", assignments("ratio", max), privilegedScope), "users"),
  sc("AAD.7.3", priv, "Cloud-only privileged identities", "Privileged accounts are independent of on-premises and federated identity providers.",
    "Check source of authority and separate administrative identities from synced everyday accounts.", assignments("synced"), privilegedScope),
  sc("AAD.7.4", priv, "Avoid permanent privileged assignments", "No active high-privilege assignment is permanent.",
    "Review each permanent grant and emergency access design. Prefer eligible or time-limited access.", assignments("permanent"), privilegedScope),
  sc("AAD.7.5", priv, "Provision privileged access through PAM", "All high-privilege grants originate in a controlled privileged access process.",
    "Reconcile assignment times against PIM or PAM approvals and investigate unmatched grants.", assignments("pam"), privilegedScope),
  sc("AAD.7.6", priv, "Approve Global Administrator activation", "The role requires approval before activation.",
    "Verify independent approvers, escalation procedures and emergency access.", pim("approval")),
  sc("AAD.7.7", priv, "Alert on privileged role assignments", "Administrators receive alerts for active and eligible assignments.",
    notify, pim("assign"), privilegedScope),
  sc("AAD.7.8", priv, "Alert on Global Administrator activation", "Administrator notifications cover every Global Administrator activation.",
    notify, pim("global")),
  sc("AAD.7.9", priv, "Alert on other privileged activations", "Notifications cover activations of the other " + (roles.length - 1) + " privileged roles.",
    notify, pim("other"), privilegedScope),
  sc("AAD.8.3", "Entra", "Restrict guest invitation domains", "Guest invitations are limited to approved partner domains.",
    "Reconcile collaboration restrictions with signed partner approvals and any cross-tenant overrides.",
    manual("Provide the Entra external collaboration domain restrictions and the approved partner list.")),
  sc("AAD.9.1", "Entra", "Block risky AI agent identities", "Where agent identities are deployed, access is blocked for risky agents.",
    "Confirm Agent ID coverage, risk policy enforcement and emergency controls.",
    graph(["agentAccess", "products"], "Agent Conditional Access (beta) and subscribed plans", d => {
      const policies = d.agentAccess!.filter(r => r.enabled && r.high && r.block);
      if (!hasPlan(d, "AAD_PREMIUM_P2")) return unknown("Verify Entra ID P2 and Agent 365 or Microsoft 365 E7 licensing.");
      const licensed = d.products!.some(p => p.capabilityStatus === "Enabled" && ["AGENT_365", "MICROSOFT_365_E7"].includes(p.skuPartNumber));
      if (!licensed && !d.agentAccess!.length) return outside("No enabled Agent 365 or Microsoft 365 E7 subscription and no agent policy returned.");
      if (!licensed || policies.length && !policies.some(r => r.broad)) return unknown("Confirm agent licensing, resource filters and agent policy exclusions.");
      return verdict(policies.some(r => r.broad), policies.length + " enabled high-risk agent block policies.");
    }, "Policy.Read.All · LicenseAssignment.Read.All or equivalent"),
    "Entra ID Protection and supported agent identities only."),
];
