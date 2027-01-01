import { reportSources, type Category } from "./reportCatalog";
import type { Finding } from "./tenantReports";

export const severities = ["Critical", "High", "Medium", "Low", "Unrated"] as const;
export type Severity = typeof severities[number];
type Confidence = "High" | "Medium" | "Low";
export type ReportAction = {
  severity: Severity;
  confidence: Confidence;
  task: string;
  impact: string;
  remediation: string;
};

export const priorityGuide = "Axis ranks potential impact from P1 critical to P4 low. Within each severity, stronger evidence comes first. Unrated means more evidence is needed. The catalogue shows the highest priority per report.";

export function priority(action?: ReportAction) {
  if (!action) return "";
  return action.severity === "Unrated" ? "Unrated" : "P" + (severities.indexOf(action.severity) + 1);
}

const confidenceRank = { High: 0, Medium: 1, Low: 2 };
export function comparePriority(a: { action?: ReportAction }, b: { action?: ReportAction }) {
  if (!a.action || !b.action) return Number(!!b.action) - Number(!!a.action);
  return severities.indexOf(a.action.severity) - severities.indexOf(b.action.severity) ||
    confidenceRank[a.action.confidence] - confidenceRank[b.action.confidence];
}

export function actionFields(action?: ReportAction) {
  return {
    Priority: priority(action), Severity: action?.severity ?? "", Confidence: action?.confidence ?? "",
    Action: action?.task ?? "", "Business impact": action?.impact ?? "", "Recommended remediation": action?.remediation ?? "",
  };
}

// Only confirmed signals use these defaults. Confidence describes evidence for the action, not likelihood of harm.
type Rule = [Exclude<Severity, "Unrated">, Confidence, string, string, string?];
const rules: Record<Category, Rule> = {
  "Blocked & licensed": ["Medium", "High", "Check reclaimable seats", "Blocked accounts can tie up paid seats needed by active staff.",
    "Check holds, mailbox access and group licensing. Reassign only seats the account no longer needs."],
  "Inactive licences": ["Medium", "Medium", "Validate unused licences", "Paid services may be going unused.",
    "Confirm leave, service use and assignment dates with the owner. Reassign unused seats or reduce the next renewal."],
  "Overlapping licences": ["Medium", "Medium", "Validate duplicate coverage", "Overlapping plans could increase renewal costs.",
    "Verify add-on rights, quotas and service dependencies. Pilot removal of the redundant plan before adjusting renewal."],
  "Licence optimisation": ["Medium", "Medium", "Validate the cheaper plan", "The model found a lower monthly price for the selected features.",
    "Verify contracted rates, omitted features and prerequisites. Test the alternative with a pilot account before switching."],
  "Subscription capacity": ["Medium", "High", "Reconcile seat capacity", "New assignments or continued service could be affected.",
    "Reconcile assigned units and subscription state with billing. Reclaim unused seats before increasing capacity."],
  "Subscription lifecycle": ["Medium", "High", "Plan the subscription transition", "A transition can interrupt service or commit spend for another term."],
  "Licence assignment errors": ["Medium", "High", "Repair failed assignments", "Users may lack services they were assigned."],
  "Copilot adoption": ["Medium", "Medium", "Check unused Copilot seats", "Inactive seats may add avoidable renewal cost.",
    "Check assignment age and adoption barriers with the owner. Offer training or reallocate genuinely unused seats."],
  "Mailbox capacity": ["Medium", "High", "Free mailbox capacity", "Users approaching a quota may lose the ability to send or receive email.",
    "Confirm enforced quotas and holds. Work with the owner to archive eligible mail or expand capacity."],
  "External forwarding": ["High", "Medium", "Check forwarding scope", "Automatic forwarding could send business email outside the organisation.",
    "Trace recipient rules and forwarding destinations. Restrict broad allowances to approved recipients and test mail flow."],
  "DKIM signing": ["Medium", "Medium", "Validate outbound signing", "Unsigned outgoing mail can weaken domain authentication and delivery.",
    "Identify active sending domains. Check selector DNS records, correct signing configuration and validate a delivered message."],
  "SharePoint storage": ["Medium", "High", "Resolve site quota pressure", "The site may run out of space for uploads and edits."],
  "OneDrive storage": ["Medium", "High", "Resolve drive quota pressure", "Users may lose the ability to sync new files."],
  "SharePoint external sharing": ["Low", "Medium", "Check external site access", "Historical sharing may leave business documents accessible to former collaborators."],
  "OneDrive external sharing": ["Low", "Medium", "Check shared file access", "Historical sharing may leave files accessible beyond their intended audience."],
  "Sharing defaults": ["Medium", "Medium", "Validate sharing restrictions", "Permissive defaults may allow unintended access to shared content."],
  "Teams activity": ["Low", "Medium", "Confirm team ownership", "Dormant teams can retain unnecessary guest access and stored data."],
  "Service health": ["Medium", "High", "Check affected services", "An open service issue may disrupt users or scheduled work."],
  "MFA capability": ["Medium", "High", "Enable a permitted MFA method", "Users may be unable to satisfy MFA prompts or lack a usable second factor.",
    "Check method policy, register an allowed method and verify sign-in and Conditional Access coverage."],
  "Inactive accounts": ["Medium", "Medium", "Validate dormant access", "Unused identities can retain access to business systems.",
    "Confirm the owner, leave and workload dependencies. Follow offboarding procedures for accounts no longer needed."],
  "Guest access": ["Medium", "Medium", "Confirm guest sponsorship", "Former partners may retain access to internal resources.",
    "Ask the sponsor to confirm current access needs. Expire obsolete invitations or remove unnecessary grants."],
  "Synced privileged users": ["High", "High", "Separate admin identities", "A compromise of the source directory could extend to cloud administration.",
    "Confirm role scope, protect emergency access and plan a tested transition to dedicated cloud admin identities."],
  "Standing privileged roles": ["High", "High", "Limit permanent privilege", "A compromised identity could use its admin rights immediately.",
    "Verify role and scope with the owner. Preserve emergency access and use time-bound or eligible access where supported."],
  "Credential expiry": ["Medium", "High", "Schedule credential rotation", "Applications using this credential may stop authenticating at expiry.",
    "Identify dependent services. Deploy a replacement, test authentication and retire the old credential after cutover."],
  "Conditional Access posture": ["Medium", "Medium", "Check exclusion coverage", "Excluded targets can fall outside this policy’s controls. Other policies may still apply.",
    "Check effective sign-ins, group membership and compensating policies. Preserve tested emergency access and narrow only unintended gaps."],
  "Identity risk": ["High", "Medium", "Investigate identity risk", "A compromised account could expose business data and connected services.",
    "Examine Entra risk detections and sign-ins. Follow the incident response process for confirmed compromise and verify recovery."],
  "Directory device activity": ["Low", "Medium", "Validate stale devices", "Retired devices may retain trust or confuse access and inventory decisions."],
  "Sign-in events": ["Low", "High", "Trace the sign-in result", "Repeated interruptions can prevent access. Individual challenges or blocks may be expected."],
  "Directory changes": ["Medium", "High", "Trace failed directory changes", "Access or identity changes may be incomplete.",
    "Match actor, target and correlation ID to the approved change. Verify current state and resolve the failure before retrying."],
  "Device posture": ["Medium", "High", "Resolve device compliance", "Devices may miss required controls or lose access to business apps.",
    "Check the last sync and failing settings. Correct the reported causes and confirm compliance at the next check-in."],
  "Unassigned configuration": ["Low", "High", "Verify configuration scope", "An unassigned profile cannot deliver intended settings through its own assignments."],
  "Policy deployment": ["Medium", "High", "Resolve deployment errors", "Targeted devices may run without the intended settings.",
    "Inspect failed devices and conflicting settings. Correct targeting or configuration and confirm the next deployment result."],
  "Compliance deployment": ["Medium", "High", "Trace compliance failures", "Devices may fail access checks or report unreliable compliance.",
    "Identify the failing settings and affected devices. Correct the underlying issue and verify the next evaluation."],
  "App deployment": ["Medium", "High", "Repair failed installations", "Users may be missing required software or updates.",
    "Inspect failed device codes, prerequisites, version and detection rules. Validate a corrected installation on a pilot device."],
  "Windows updates": ["Medium", "High", "Resolve update errors", "Devices may miss scheduled fixes and remain exposed longer than intended.",
    "Check deployment errors and ring schedules. Correct blockers, retry on a pilot and verify installed versions."],
  "Enrollment and connectors": ["Medium", "High", "Restore connector health", "Enrollment or management data may be delayed or interrupted."],
  "Intune changes": ["Medium", "High", "Trace failed Intune changes", "Devices may retain an outdated configuration after a failed change.",
    "Match the event to Write activity and check the current object. Resolve the failure before retrying an approved change."],
  "Secure Score actions": ["Low", "Medium", "Validate the suggested control", "An improvement may reduce exposure where equivalent protection is absent."],
  "Endpoint health": ["High", "Medium", "Verify endpoint protection", "A device may be exposed or missing security telemetry.",
    "Verify the device is in service. Check sensor health, onboarding and exposure recommendations, then confirm fresh telemetry."],
  "Incident review": ["Medium", "High", "Triage the open incident", "Unresolved alerts may represent ongoing disruption or unauthorised access.",
    "Assign an incident owner, inspect related alerts and affected assets, and follow the response plan for verified threats."],
  "Anti-phishing": ["Medium", "Medium", "Verify anti-phishing coverage", "Some recipients may lack the intended impersonation protection."],
  "Safe Links": ["Medium", "Medium", "Verify link protection", "Recipients may follow unsafe links without the intended checks."],
  "Safe Attachments": ["Medium", "Medium", "Verify attachment protection", "Malicious attachments may reach users without intended scanning or blocking."],
  "DLP enforcement": ["Medium", "Medium", "Validate DLP enforcement", "Sensitive content may leave the organisation without intended restrictions."],
  "Label publishing": ["Medium", "Medium", "Check label distribution", "Users may be unable to classify or protect content as intended."],
  "Sensitivity label coverage": ["Low", "Medium", "Check unpublished labels", "Intended users might not have access to a classification label."],
  "Purview audit searches": ["Medium", "High", "Recover missing audit evidence", "Incomplete results can hide relevant events during an investigation.",
    "Check the search status and filters. Use narrower time windows for truncated results and validate coverage against the original request."],
  "Retention actions": ["Medium", "Medium", "Validate end-of-retention actions", "Scheduled disposal can affect records needed for business or legal purposes."],
  "Cloud PC lifecycle": ["Medium", "High", "Resolve Cloud PC state", "Assigned users may lose access to their cloud desktops."],
  "Cloud PC provisioning": ["Low", "High", "Check provisioning scope", "An unassigned policy may leave intended users without a Cloud PC."],
  "Cloud PC local admins": ["Medium", "Medium", "Validate local admin grants", "Assigned users could gain elevated rights inside their Cloud PCs."],
};

function ruleFor(name: Category, { status, fields, extra }: Finding): Rule {
  const base = rules[name];
  switch (name) {
    case "MFA capability":
      if (fields.Admin === "Yes") return ["High", "High", "Restore admin MFA capability",
        "An administrator lacks a usable MFA method. Privileged access or recovery may be affected.",
        "Verify separate emergency access first. Check permitted methods, enrol the administrator and test sign-in."];
      break;
    case "Conditional Access posture":
      if (status === "Report only") return ["Low", "High", "Validate the simulation",
        "This policy records potential results without enforcing them. Other controls may cover the same scope.",
        "Compare report-only sign-ins with the rollout plan. Test affected users and emergency access before any staged rollout."];
      if (status === "Disabled") return ["Low", "High", "Check policy ownership",
        "This policy is inactive. An equivalent policy may already cover the intended users.",
        "Check the retirement or rollout plan and replacement coverage. Test any proposed change in report-only mode first."];
      break;
    case "Credential expiry":
      if (status === "Expired") return ["Medium", "Medium", "Check expired dependencies",
        "Any integration still relying on this credential may already be failing.",
        "Inspect sign-in failures and replacement credentials with the owner. Restore active dependencies and remove obsolete credentials after validation."];
      if (Number(fields["Days left"]) <= 7) return ["High", "Medium", "Check imminent expiry", base[3], base[4]];
      break;
    case "Identity risk":
      if (status === "confirmedCompromised") return ["Critical", "High", "Start identity incident response",
        "Entra reports a confirmed compromise. Data and connected services may be at risk.",
        "Escalate to incident response, preserve evidence, contain the account and verify credential and session recovery."];
      break;
    case "Incident review":
      if (fields.Severity.toLowerCase() === "high") return ["High", "High", "Escalate the incident", base[3], base[4]];
      if (/^(low|informational)$/i.test(fields.Severity)) return ["Low", "High", base[2], base[3], base[4]];
      break;
    case "Device posture":
      if (status.includes("Unencrypted")) return ["High", status.includes("Stale") ? "Medium" : "High", "Verify device encryption",
        "Loss or theft could expose locally stored business data.",
        "Check current encryption and recovery key escrow. Resolve encryption blockers and verify a fresh device report."];
      if (status === "Stale") return ["Medium", "High", "Restore device check-in",
        "Inventory and policy status may be out of date.", "Confirm the device is in service. Restore management connectivity and check for a fresh sync."];
      break;
    case "Sign-in events":
      if (status === "Legacy client") return ["Medium", "Medium", "Validate legacy sign-in",
        "A legacy client may rely on weaker authentication.", "Confirm the authentication protocol and dependency. Test modern authentication before retiring legacy access."];
      break;
    case "Enrollment and connectors":
      if (status === "error" && /\bexpired\b/i.test(extra.Detail)) return ["High", "High", "Renew expired connector credentials",
        "Devices relying on this integration may miss enrolment, management commands or app updates.",
        "Confirm the integration is in use and identify its original owner. Renew the existing certificate or token, then verify sync and device operations."];
      if (status === "error") return ["High", "High", "Restore the connector", base[3],
        "Check the reported service state and last successful sync. Repair the connection and confirm a fresh sync before retrying enrolment."];
      break;
    case "SharePoint storage":
    case "OneDrive storage":
      if (status === "Inactive with data") return ["Low", "Medium", "Check inactive storage",
        "Dormant content may consume capacity and retain unnecessary access."];
      break;
    case "Mailbox capacity":
      if (status === "At limit" || status === "Send limit") return ["High", "High", "Address the mailbox limit", base[3], base[4]];
      break;
    case "Subscription lifecycle":
      if (["Suspended", "LockedOut"].includes(status)) return ["High", "High", "Check suspended services", base[3]];
      break;
    case "DLP enforcement":
      if (status === "Coverage gaps") return ["Medium", "Medium", "Review DLP rule coverage",
        "A distributed policy can still leave sensitive data outside the intended protections.",
        "Open Tenant DLP rule coverage. Check the unmet requirements for data types, locations, blocking and user notifications. Confirm local requirements before changing rules."];
      if (status === "Simulation") return ["Low", "High", "Evaluate the DLP simulation",
        "The simulated rules report matches without enforcing the intended restrictions."];
      break;
  }
  return base;
}

export function evidenceGap(task: string, impact: string, remediation: string): ReportAction {
  return { severity: "Unrated", confidence: "Low", task, impact, remediation };
}

export function reportGap(name: Category, status?: string, gap?: string): ReportAction {
  const { guidance } = reportSources[name];
  if (status === "Verify report date") return evidenceGap("Get current usage data",
    "Old or undated usage cannot support a current decision.", "Check the source refresh date and rerun after the next data refresh.");
  switch (name) {
    case "Licence optimisation":
      if (status === "Select plans") return evidenceGap("Select required plans", "A cheaper option may omit necessary features.", guidance);
      if (status === "Price needed") return evidenceGap("Enter contracted seat prices", "Potential savings cannot be priced.", guidance);
      break;
    case "Sign-in events": return evidenceGap("Verify the sign-in window",
      "The available events cannot establish sign-in outcomes for this period.",
      "Check the time window, retention and visibility in Entra sign-in logs. Compare with known activity before drawing conclusions.");
    case "External forwarding": return evidenceGap("Trace the effective forwarding policy",
      "Policy mode alone cannot show whether email can leave the organisation.", guidance);
    case "Inactive accounts":
      if (gap) return evidenceGap("Verify successful access",
        "An attempt can fail. A missing success date cannot establish inactivity.",
        "Check retained Entra logs for successful interactive and non-interactive sign-ins. Confirm the account’s purpose with its owner before disabling access.");
      return evidenceGap("Check sign-in history", "Account scope or sign-in history is incomplete.", guidance);
    case "Guest access": return evidenceGap("Check sign-in history",
      "The last successful sign-in is missing or the account scope is unclear. Inactivity is unproven.", guidance);
    case "Subscription lifecycle": return evidenceGap("Confirm the next transition",
      "The subscription state alone cannot establish when service or charges may change.",
      "Check the product term in billing or the provider agreement. Confirm whether a renewal applies and record any cancellation deadline separately.");
    case "SharePoint storage":
    case "OneDrive storage":
      if (gap) return evidenceGap("Confirm storage activity",
        "Usage is below 85% of quota. An undated record cannot establish 90 days of inactivity.",
        "Check file activity and ownership. Confirm retention and holds before estimating reclaimable space.");
      return evidenceGap("Check storage evidence", "Usage or quota evidence is incomplete.", guidance);
    case "Teams activity": return evidenceGap("Check activity history",
      "Incomplete usage data cannot establish inactivity or support cleanup.", guidance);
    case "Inactive licences":
      if (gap) return evidenceGap("Use aggregate usage",
        "Masked Microsoft 365 identities prevent account-level attribution. Entra sign-ins alone cannot establish unused seats.",
        "Use the tenant usage totals for planning. Confirm service use with owners before reclaiming seats. Keep masked identities private.");
      return evidenceGap("Match usage to licences",
      "The available activity cannot establish whether these seats are unused.",
      "Check the reporting period and identity match. Validate actual service use with the owner before reclaiming any seat.");
    case "App deployment":
      if (gap) return evidenceGap("Reconcile device coverage",
        "Required assignments exist, but Intune returned no device outcomes. Installation success and failure are both unconfirmed.",
        "Compare Intune enrolment and device check-ins with the targeted groups and assignment filters. Entra management flags alone do not prove current enrolment.");
      return evidenceGap("Check assignment coverage",
      "Installation success is unknown for these apps.", guidance);
    case "Conditional Access posture": return evidenceGap("Verify policy targeting",
      "Available data cannot establish policy coverage.", "Check policy visibility, security defaults and effective sign-in results in Entra.");
    case "DKIM signing": return evidenceGap("Verify signing and DNS",
      "The available configuration and selector records cannot confirm signing for every domain.", guidance);
    case "DLP enforcement":
    case "Label publishing":
      if (name === "DLP enforcement" && (status === "Verify coverage" || !status)) return evidenceGap("Verify DLP rule coverage",
        "Policy distribution alone cannot establish which sensitive content is protected.", guidance);
      return evidenceGap("Verify distribution", "Delivery to the intended audience is unconfirmed.", guidance);
  }
  return evidenceGap(status && /^Verify (assignment|assignments|coverage|outcome|protection|publishing|settings|sign-in|signing|state|usage)$/.test(status) ? status : "Check source coverage",
    "Incomplete evidence limits conclusions about " + name.toLowerCase() + ".", guidance);
}

export function findingAction(name: Category, row: Finding): ReportAction | undefined {
  if (row.verify) return reportGap(name, row.status, row.gap);
  if (!row.attention) return undefined;
  const [severity, confidence, task, impact, remediation = reportSources[name].guidance] = ruleFor(name, row);
  return { severity, confidence, task, impact, remediation };
}
