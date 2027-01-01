import { verdict, type Observation } from "../axisCoreV1";
import { flag, manual, population, read, sc, unknown, type Rule } from "./rules";
import type { ReportData, ReportSource } from "../tenantReports";
import { policyCheck } from "./protection";

const exchange = (sources: ReportSource[], evidence: string, evaluate: (d: ReportData) => Observation) =>
  read(sources, "Exchange Online · read configuration", evidence, evaluate);

function domains(d: ReportData, check: (r: NonNullable<ReportData["domainAuthentication"]>[number]) => boolean | undefined): Observation {
  const values = d.domainAuthentication!.map(r => ({ name: r.domain, ok: check(r) }));
  return { ...population(values, r => r.ok, "accepted domains"), confidence: "Medium",
    affected: values.filter(r => !r.ok).map(r => ({ name: r.name, status: r.ok === false ? "Different" : "Verify DNS and parent policy" })) };
}

// A selector lookup can be inconclusive (timeout, unsupported DNS or the collection limit).
export function dkimEvidence(data: ReportData, domain: string, selector?: boolean) {
  const matches = (data.dkim ?? []).filter(p => domain && (p.Domain || p.Name)?.trim().toLowerCase() === domain);
  const config = matches.length === 1 ? matches[0] : undefined;
  const invalid = config?.Status && !["Valid", "Unknown"].includes(config.Status);
  const ok = selector === false || config?.Enabled === false || invalid ? false :
    selector === true && config?.Enabled === true && config.Status === "Valid" ? true : undefined;
  return { matches, config, ok };
}

function dns(key: "spf" | "dmarc" | "reject" | "contacts") {
  return exchange(["domainAuthentication"], "Get-AcceptedDomain · local DNS TXT lookup (up to 50 domains)", d => {
    const result = domains(d, r => r[key]);
    if (key === "contacts" && result.outcome === "Passed") return unknown(result.observed + " Confirm that the organisation owns and monitors both contacts.");
    return result;
  });
}

const domainScope = "Exchange accepted domains excluding coexistence addresses. DNS timeouts and unresolved parent policies remain unverified.";
export const mail: Rule[] = [
  sc("EXO.1.1", "Exchange", "External forwarding at both layers",
    "Block automatic external forwarding in outbound spam policies and remote domains.",
    "Disable automatic forwarding in the default policies and verify each named exception against its approval.",
    exchange(["forwarding", "remoteForwarding"], "Get-HostedOutboundSpamFilterPolicy · Get-RemoteDomain", d => {
      const policies = d.forwarding!, domains = d.remoteForwarding!;
      const active = policies.filter(r => r.AutoForwardingMode === "On").length;
      const permitted = domains.filter(r => r.forward).length;
      const summary = active + " outbound policies set to On · " + permitted + " remote domains allow automatic forwarding.";
      if (active || domains.some(r => r.wildcard && r.forward)) return verdict(false, summary);
      if (permitted || domains.filter(r => r.wildcard).length !== 1 || policies.filter(r => r.IsDefault).length !== 1 ||
          domains.some(r => r.forward !== false) || policies.some(r => !["Off", "Automatic"].includes(r.AutoForwardingMode ?? "")))
        return unknown(summary + " Confirm default policies and approved domain exceptions.");
      return verdict(true, summary + " Automatic follows the service block.");
    })),
  sc("EXO.2.2", "Exchange", "SPF sender restrictions", "Publish a single SPF policy ending in -all or ~all, directly or through a valid redirect.",
    "Check authorised senders, redirect targets and the final qualifier. Consolidate multiple SPF records.", dns("spf"), domainScope),
  sc("EXO.3.1", "Exchange", "DKIM signing and DNS", "Enable DKIM and publish an active signing key for each domain.",
    "Check both Microsoft selectors and the signing configuration. Validate a signed message for each sender domain.",
    exchange(["domainAuthentication", "dkim"], "Get-DkimSigningConfig · selector1 / selector2 DNS", d =>
      domains(d, r => dkimEvidence(d, r.domain, r.dkim).ok)), domainScope),
  sc("EXO.4.1", "Exchange", "DMARC publication", "Publish one DMARC policy for each organisational domain.",
    "Verify the organisational domain and publish a valid _dmarc TXT policy. Check any inherited subdomain policies.", dns("dmarc"), domainScope),
  sc("EXO.4.2", "Exchange", "DMARC rejection", "Reject unauthenticated messages with p=reject at full enforcement.",
    "Resolve SPF and DKIM alignment for legitimate mail before moving DMARC to full rejection.", dns("reject"), domainScope),
  sc("EXO.4.3", "Exchange", "Federal DMARC reporting obligation", "Where mandated, include the designated US federal aggregate-report recipient.",
    "Confirm whether the federal directive applies and verify the approved aggregate recipient with the agency owner.",
    manual("Confirm US federal applicability with the owner. Only where mandated, compare the approved recipient to the DMARC rua tag. Do not send test reports."),
    "US federal reporting obligations only. Outside this scope no external recipient is required."),
  sc("EXO.4.4", "Exchange", "DMARC report ownership", "Publish organisational aggregate and failure reporting contacts.",
    "Confirm privacy requirements, ownership and monitoring for the approved rua and ruf addresses.", dns("contacts"), domainScope),
  sc("EXO.5.1", "Exchange", "Organisation SMTP AUTH default", "Disable authenticated SMTP at organisation level.",
    "Inventory dependent clients, migrate them to modern mail submission and disable SMTP AUTH. Check mailbox overrides separately.",
    exchange(["transportSecurity"], "Get-TransportConfig · SmtpClientAuthenticationDisabled", d =>
      flag(d.transportSecurity![0].smtpDisabled, true, "Organisation SMTP AUTH block")),
    "Organisation transport setting. Individual mailbox overrides require a separate check."),
  ...(["contacts", "calendar"] as const).map((kind, i) => sc(i ? "EXO.6.2" : "EXO.6.1", "Exchange",
    i ? "Wildcard calendar sharing" : "Wildcard contact sharing", "No policy permits sharing " + kind + " with every domain.",
    "Replace the wildcard permission with approved partner domains in Exchange sharing policies.",
    exchange(["mailSharing"], "Get-SharingPolicy · Domains", d =>
      population(d.mailSharing, r => typeof r[kind] === "boolean" ? !r[kind] : undefined, "sharing policies")))),
  sc("EXO.7.1", "Exchange", "Warn about external senders", "Identify incoming external messages for recipients.",
    "Check the external sender indicator, client support and mail-flow exceptions. Use a scoped warning where necessary.",
    exchange(["externalSender", "mailWarnings"], "Get-ExternalInOutlook · Get-TransportRule", d => {
      const tagging = d.externalSender![0];
      const rules = d.mailWarnings!.filter(r => r.active && r.prefix && r.scope === "NotInOrganization").length;
      if (rules) return verdict(true, rules + " enforced subject warnings for external senders.");
      if (tagging.enabled && tagging.exceptions === 0) return verdict(true, "Outlook external sender indicator enabled without allow-list entries.");
      return verdict(tagging.enabled === false ? false : undefined, "No enforced subject warning. " +
        (tagging.enabled ? "Verify Outlook allow-list exceptions." : "No confirmed Outlook indicator."));
    }), "Enforced external subject warnings or native Outlook tagging. Confirm coverage for other clients."),
  sc("EXO.13.1", "Exchange", "Mailbox audit default", "Enable mailbox auditing by default.",
    "Enable organisation-wide auditing and inspect mailbox bypass assignments.",
    exchange(["orgSecurity"], "Get-OrganizationConfig · AuditDisabled", d => flag(d.orgSecurity![0].auditDisabled, false, "Audit suppression"))),
];

const purview = "Purview · read DLP and alert policies";
const locations = { ExchangeLocation: "Exchange", OneDriveLocation: "OneDrive", SharePointLocation: "SharePoint", TeamsLocation: "Teams", EndpointDlpLocation: "Devices" };
function dlp(check: "types" | "locations" | "block" | "notify") {
  return read(["coreDlp"], purview, "Get-DlpCompliancePolicy and Get-DlpComplianceRule · distribution, locations, enabled rules and actions", d => {
    const active = d.coreDlp!.filter(p => p.enabled && p.mode === "Enable" && p.distribution === "Success");
    let incomplete = d.coreDlp!.some(p => p.enabled == null || p.enabled && (!p.mode || p.mode === "Enable" && p.distribution !== "Success"));
    const covered = new Set<string>();
    const types = new Set<number>();
    let relevant = 0, matched = 0, failed = 0;
    for (const policy of active) {
      if (!policy.rules) { incomplete = true; continue; }
      const protectedTypes = new Set<number>();
      for (const rule of policy.rules) {
        if (rule.disabled) continue;
        if (rule.disabled == null || rule.advanced || !rule.requiredTypes ||
            (rule.sensitiveTypes && !rule.requiredTypes.length)) { incomplete = true; continue; }
        if (!rule.requiredTypes.length) continue;
        relevant++;
        if (rule.block) for (const id of rule.requiredTypes) { types.add(id); protectedTypes.add(id); }
        if (rule.block == null || check === "block" && rule.block && !rule.scope || check === "notify" && rule.notifications == null) {
          incomplete = true;
        } else if (check === "notify" ? rule.notifications! > 0 : rule.block && rule.scope === "All") matched++;
        else failed++;
      }
      if (protectedTypes.size === 3) for (const name of policy.all) covered.add(name);
    }
    const summary = active.length + (active.length === 1 ? " enforcing policy" : " enforcing policies") +
      " · " + relevant + (relevant === 1 ? " rule" : " rules") + " for the minimum data types. ";
    if (check === "types" || check === "locations") {
      const gaps = check === "types" ? ["payment cards", "US ITIN", "US SSN"].filter((_, i) => !types.has(i)) :
        Object.entries(locations).filter(([key]) => !covered.has(key)).map(([, label]) => label);
      const observed = gaps.length ? "Unconfirmed protection for " + gaps.join(", ") + "." : "All minimum targets covered.";
      return verdict(gaps.length ? incomplete ? undefined : false : true, summary + observed +
        (incomplete ? " Inspect advanced rules or incomplete distribution details." : ""));
    }
    return verdict(failed ? false : incomplete || !relevant ? undefined : true,
      summary + matched + " matching · " + failed + " different. " + (incomplete ? "Inspect advanced or incomplete rules." :
        !relevant ? "Confirm coverage of sensitive data first." : ""));
  });
}

type Value = string | boolean | number | undefined | null;
function all(values: Value[], accepts: (v: Value) => boolean = v => v === true) {
  if (values.some(v => v != null && !accepts(v))) return false;
  return values.some(v => v == null) ? undefined : true;
}
const mdoScope = "Default or built-in protection and active policies. Resolve conflicting settings, priority and exclusions for affected recipients.";
const dlpScope = "Enforced and successfully distributed Purview policies. Confirm local data classifications and inspect advanced conditions separately.";
export const securitySuite: Rule[] = [
  sc("SECURITYSUITE.1.1", "Defender", "Block executable attachments", "Reject or quarantine EXE, CMD and VBE attachments at minimum.",
    "Include all three extensions in the common attachment filter on each applicable policy.",
    policyCheck("malwareFiltering", "Malware filter · file types and action", (get, p) =>
      all([get("EnableFileFilter"), p.fileTypes, get("FileTypeAction") == null ? null : ["Reject", "Quarantine"].includes(String(get("FileTypeAction")))])), mdoScope),
  sc("SECURITYSUITE.1.2", "Defender", "Remove malware after delivery", "Keep zero-hour auto purge enabled for malware.",
    "Enable malware ZAP across recipients and confirm any approved exceptions.",
    policyCheck("malwareFiltering", "Malware filter · ZapEnabled", get => all([get("ZapEnabled")])), mdoScope),
  sc("SECURITYSUITE.1.3", "Defender", "Stop malicious attachments", "Enable Safe Attachments with Block or Dynamic Delivery.",
    "Use an enforcing response for unknown malware and verify recipient coverage.",
    policyCheck("safeAttachments", "Safe Attachments · Enable and Action", get => all([get("Enable"),
      get("Action") == null ? null : ["Block", "DynamicDelivery"].includes(String(get("Action")))])), mdoScope),
  sc("SECURITYSUITE.1.4", "Defender", "Scan collaboration files", "Enable malware scanning for files in SharePoint, OneDrive and Teams.",
    "Enable Safe Attachments for the collaboration services where licensed.",
    policyCheck("mailThreats", "Get-AtpPolicyForO365 · EnableATPForSPOTeamsODB", get => all([get("EnableATPForSPOTeamsODB")]))),
  sc("SECURITYSUITE.2.1", "Defender", "Protect sensitive users from impersonation", "Protect all approved high-risk identities against impersonation.",
    "Reconcile protected user entries with the current executive, financial and administrative account list.",
    policyCheck("antiPhish", "Anti-phishing · user protection and target counts", get => all([get("EnableTargetedUserProtection"),
      get("TargetedUsersToProtect") == null ? null : Number(get("TargetedUsersToProtect")) > 0]), "Reconcile targets with approved users."), mdoScope),
  sc("SECURITYSUITE.2.2", "Defender", "Protect owned domains", "Enable impersonation protection for organisation domains.",
    "Enable organisation-domain protection in anti-phishing policies for all relevant users.",
    policyCheck("antiPhish", "Anti-phishing · EnableOrganizationDomainsProtection", get => all([get("EnableOrganizationDomainsProtection")])), mdoScope),
  sc("SECURITYSUITE.2.3", "Defender", "Protect partner domains", "Include critical suppliers and partners in impersonation protection.",
    "Reconcile protected domains with the maintained partner register and confirm actions on detections.",
    policyCheck("antiPhish", "Anti-phishing · targeted domain protection and target counts", get => all([get("EnableTargetedDomainsProtection"),
      get("TargetedDomainsToProtect") == null ? null : Number(get("TargetedDomainsToProtect")) > 0]), "Compare entries to the partner register."), mdoScope),
  sc("SECURITYSUITE.2.4", "Defender", "Show impersonation warnings", "Show safety tips for similar users, similar domains and unusual characters.",
    "Enable all three safety tips in the anti-phishing policies that reach users.",
    policyCheck("antiPhish", "Anti-phishing · safety tip flags", get => all(["EnableSimilarUsersSafetyTips", "EnableSimilarDomainsSafetyTips",
      "EnableUnusualCharactersSafetyTips"].map(get))), mdoScope),
  sc("SECURITYSUITE.3.1", "Purview", "Block sensitive information loss", "Block exposure of credit card, US ITIN and US SSN values at minimum.",
    "Map local regulated data to Purview sensitive information types. Validate DLP in simulation before enforcing.", dlp("types"), dlpScope),
  sc("SECURITYSUITE.3.2", "Purview", "Cover all five DLP locations", "Cover Exchange, OneDrive, SharePoint, Teams chat and devices for the three minimum types.",
    "Check location scope and exclusions for each data class. Confirm endpoint onboarding and licensing.", dlp("locations"), dlpScope),
  sc("SECURITYSUITE.3.3", "Purview", "Block sensitive sharing with everyone", "Enforced DLP rules block access for all recipients.",
    "Check BlockAccess and BlockAccessScope on sensitive data rules including internal sharing.", dlp("block"), dlpScope),
  sc("SECURITYSUITE.3.4", "Purview", "Notify users about DLP", "Give users notifications when sensitive data rules trigger.",
    "Enable policy tips and notifications for affected users and check their guidance.", dlp("notify"), dlpScope),
  sc("SECURITYSUITE.3.5", "Purview", "Restrict endpoint data transfers", "Block sensitive file access by restricted apps and unwanted Bluetooth transfers.",
    "Review restricted application groups and Bluetooth device exceptions before applying endpoint restrictions.",
    manual("Inspect Purview Endpoint DLP settings and the enforced device rules for restricted apps and unallowed Bluetooth transfers. Verify device onboarding.")),
  sc("SECURITYSUITE.4.1", "Purview", "Enable minimum security alerts", "Keep the required mail alerts and licensed malicious URL click alert enabled.",
    "Restore disabled or missing alerts and verify Defender licensing for URL click notifications.",
    read(["protectionAlerts"], purview, "Get-ProtectionAlert · required mail and conditional URL alerts", d => {
      const rules = d.protectionAlerts!.filter(r => r.required);
      if (rules.length < 6) return unknown("Incomplete alert policy inventory.");
      const result = population(rules, r => !r.present ? false : r.disabled == null ? undefined : !r.disabled, "required alerts");
      const gaps = rules.filter(r => !r.present || r.disabled).map(r => r.name);
      if (gaps.length) return { ...result, observed: result.observed + " " + gaps.join(" · ") };
      if (rules.length === 6) return unknown(result.observed + " Confirm whether the URL click alert is licensed.");
      return result;
    })),
  sc("SECURITYSUITE.4.2", "Purview", "Route alerts to a monitored destination", "Alert notifications reach a monitored mailbox or SIEM.",
    "Assign alert ownership and confirm a recent end-to-end receipt and escalation.",
    manual("Compare alert destinations and SIEM connectors with the on-call register. Record the time and ticket of a recent confirmed alert.")),
  sc("SECURITYSUITE.5.1", "Purview", "Ingest unified audit events", "Enable unified audit log ingestion.",
    "Enable ingestion and verify that a recent authorised event can be found in Audit.",
    exchange(["auditIngestion"], "Get-AdminAuditLogConfig · UnifiedAuditLogIngestionEnabled", d => flag(d.auditIngestion![0].enabled, true, "Audit ingestion"))),
  sc("SECURITYSUITE.5.2", "Purview", "Preserve searchable audit history", "Make three months searchable and twelve months retrievable.",
    "Confirm retention, licence entitlements and archive recovery with the audit owner.",
    manual("In Purview Audit and any archive, verify a three-month search and a twelve-month retrieval. Record the oldest accessible dates and retention policy.")),
  sc("SECURITYSUITE.6.1", "Defender", "Keep spam and phishing out of inboxes", "Divert spam, phishing and both high-confidence categories away from the inbox.",
    "Review all four actions. Use quarantine where supported and confirm the release policy.",
    policyCheck("inboundSpam", "Inbound anti-spam · message actions", get =>
      all(["SpamAction", "HighConfidenceSpamAction", "PhishSpamAction", "HighConfidencePhishAction"].map(get),
        value => ["MoveToJmf", "Quarantine", "Redirect", "Delete"].includes(String(value)))), mdoScope),
  sc("SECURITYSUITE.6.2", "Defender", "Remove inbound domain bypasses", "Keep the inbound anti-spam allowed domain list empty.",
    "Replace blanket allowed domains with narrowly justified authentication-based exceptions.",
    policyCheck("inboundSpam", "Inbound anti-spam · allowed domain count", get => all([get("AllowedSenderDomains")], v => v === 0)), mdoScope),
  sc("SECURITYSUITE.7.1", "Defender", "Inspect links across applications", "Protect URLs in email, Teams and Office documents.",
    "Enable Safe Links for all three channels and review exclusions.",
    policyCheck("safeLinks", "Safe Links · channel settings", get =>
      all(["EnableSafeLinksForEmail", "EnableSafeLinksForTeams", "EnableSafeLinksForOffice"].map(get))), mdoScope),
  sc("SECURITYSUITE.7.2", "Defender", "Scan linked downloads", "Scan URLs pointing directly to downloadable files.",
    "Enable real-time URL and linked-file scanning in Safe Links.",
    policyCheck("safeLinks", "Safe Links · ScanUrls", get => all([get("ScanUrls")])), mdoScope),
  sc("SECURITYSUITE.7.3", "Defender", "Track malicious link clicks", "Track user clicks in Safe Links.",
    "Confirm privacy requirements and enable click tracking for incident response.",
    policyCheck("safeLinks", "Safe Links · TrackClicks", get => all([get("TrackClicks")])), mdoScope),
  sc("SECURITYSUITE.8.1", "Defender", "Avoid IP allow lists", "Keep the connection filter IP allow list empty.",
    "Remove broad IP bypasses after verifying mail routing.",
    exchange(["connectionFiltering"], "Get-HostedConnectionFilterPolicy · IPAllowList", d =>
      population(d.connectionFiltering, r => r.allowed == null ? undefined : r.allowed === 0, "connection filters"))),
  sc("SECURITYSUITE.8.2", "Defender", "Disable the dynamic safe list", "Keep the connection filter safe list disabled.",
    "Disable safe-list bypasses and check that legitimate mail still passes authentication.",
    exchange(["connectionFiltering"], "Get-HostedConnectionFilterPolicy · EnableSafeList", d =>
      population(d.connectionFiltering, r => r.safe == null ? undefined : !r.safe, "connection filters"))),
];
