import { adjustable, verdict } from "../axisCoreV1";
import { flag, graph, manual, outside, sc, unknown, type Rule } from "./rules";
import type { ScubaKey } from "./scuba";

export const idcrlRetirement = {
  title: "Microsoft · SharePoint IDCRL retirement", revision: "2026-03-03",
  url: "https://techcommunity.microsoft.com/blog/microsoftmissioncriticalblog/legacy-sharepoint-authentication-idcrl-is-retiring-%E2%80%94-what-to-do-before-may-1-202/4499131",
};

// Graph can still return true after the service stopped accepting IDCRL. Evaluate the snapshot, not today's date.
export function sharePointIdcrl(at: string, enabled: boolean | undefined) {
  const time = Date.parse(at);
  const result = !Number.isFinite(time) ? unknown("The collection date is missing or invalid.") :
    time >= Date.parse("2026-05-01T00:00:00Z")
      ? outside("Microsoft retired SharePoint and OneDrive IDCRL on 1 May 2026. The legacy flag no longer establishes exposure.")
      : flag(enabled, false, "Legacy client authentication setting");
  return { ...result, facts: { isLegacyAuthProtocolsEnabled: enabled ?? null } };
}

const share = (check: "sharing" | "domains" | "oneDrive" | "links" | "guests", request: string) =>
  graph(["shareSettings"], "SharePoint tenant sharing settings · " + request, d => {
    const settings = d.shareSettings![0];
    const state = settings.sharingCapability;
    if (!["disabled", "existingExternalUserSharingOnly", "externalUserSharingOnly", "externalUserAndGuestSharing"].includes(state ?? ""))
      return unknown("Sharing capability unavailable. " + request);
    const internal = state === "disabled", existing = state === "existingExternalUserSharingOnly";
    if (check === "sharing") return verdict(internal || existing, internal ? "Only people in the organisation." :
      existing ? "Only existing guests." : state === "externalUserSharingOnly" ? "New guests allowed." : "Anyone links allowed.");
    if (check === "oneDrive" && (internal || existing)) return verdict(true, "The SharePoint tenant sharing ceiling restricts OneDrive to existing guests or less.");
    if (check === "links" && state !== "externalUserAndGuestSharing") return outside("Anyone links disabled at tenant level.");
    if (internal && (check === "domains" || check === "guests")) return outside("External sharing disabled.");
    if (check === "domains" && settings.sharingDomainRestrictionMode === "allowList")
      return unknown("A domain allow list is present. " + request);
    return { outcome: "Manual evidence", observed: request };
  }, "SharePointTenantSettings.Read.All · SharePoint admin evidence where indicated");
const spo = "SharePoint tenant sharing defaults. Check site-specific restrictions separately.";
export const sharing: Rule[] = [
  sc("SHAREPOINT.1.1", "SharePoint", "Restrict external site sharing", "Permit existing guests only or internal access only.",
    "Inventory guest workflows before reducing the SharePoint sharing ceiling.", share("sharing", "SharingCapability"), spo),
  sc("SHAREPOINT.1.2", "OneDrive", "Restrict external OneDrive sharing", "Limit access to existing guests or internal users.",
    "Set OneDrive sharing to existing guests or a more restrictive level.",
    share("oneDrive", "Inspect Get-SPOTenant ODBSharingCapability or the OneDrive slider under Policies → Sharing."), spo),
  sc("SHAREPOINT.1.3", "SharePoint", "Limit external sharing partners", "Restrict external sharing to approved domains or approved security groups.",
    "Reconcile domain and group restrictions with current sharing agreements.",
    share("domains", "Compare allowed domains and permitted security groups in Policies → Sharing to approved partners."), spo),
  sc("SHAREPOINT.2.1", "SharePoint", "Default to named recipients", "The default sharing link targets specific people.",
    "Change the default file and folder link to Specific people.",
    manual("In SharePoint admin → Policies → Sharing, verify Specific people or Get-SPOTenant DefaultSharingLinkType = Direct."), spo),
  sc("SHAREPOINT.2.2", "SharePoint", "Default to view permission", "The default permission on shared links is view.",
    "Change the default link permission to View.",
    manual("Inspect the default link permission in Policies → Sharing or Get-SPOTenant DefaultLinkPermission = View."), spo),
  adjustable("Maximum link lifetime", 30, days => sc("SHAREPOINT.3.1", "SharePoint", "Expire anonymous links",
    "When anyone links are allowed they expire within 1–" + days + " days.",
    "Disable anonymous sharing where possible. Otherwise set an expiration no longer than " + days + " days.",
    share("links", "Check Get-SPOTenant RequireAnonymousLinksExpireInDays for a value from 1 through " + days + "."), spo)),
  sc("SHAREPOINT.3.2", "SharePoint", "Allow view-only anonymous links", "Anyone links are limited to viewing files and folders.",
    "Restrict both file and folder links to View.",
    share("links", "Check FileAnonymousLinkType and FolderAnonymousLinkType under Get-SPOTenant or the Anyone links permissions in Sharing."), spo),
  adjustable("Reauthentication interval", 30, days => sc("SHAREPOINT.3.3", "SharePoint", "Reauthenticate external recipients",
    "Verification-code recipients reauthenticate within " + days + " days.",
    "Enable periodic verification and set the interval to at most " + days + " days.",
    share("guests", "Check Get-SPOTenant EmailAttestationRequired and EmailAttestationReAuthDays for enforced verification within " + days + " days."), spo)),
];

function teamsPolicy(key: ScubaKey, title: string, expected: string, remediation: string, setting: string, area = "Get-CsTeamsMeetingPolicy") {
  return sc(key, "Teams", title, expected, remediation,
    manual("Inspect " + area + " · " + setting + ". Record the global value and any assigned exceptions."),
    "Teams tenant policy and effective assignments. Usage records do not establish policy values.");
}

const federation = "Get-CsTenantFederationConfiguration and assigned external access policies";
export const teams: Rule[] = [
  teamsPolicy("TEAMS.1.1", "Prevent remote control by guests", "External participants cannot request or take control.",
    "Disable external participant control across meeting policies.", "AllowExternalParticipantGiveRequestControl = false"),
  teamsPolicy("TEAMS.1.2", "Prevent anonymous meeting starts", "Anonymous participants cannot start meetings.",
    "Require an authorised participant to start meetings.", "AllowAnonymousUsersToStartMeeting = false"),
  teamsPolicy("TEAMS.1.3", "Hold unknown callers in the lobby", "Anonymous and phone participants wait for admission.",
    "Limit automatic admission and disable phone bypass.", "AutoAdmittedUsers excludes Everyone and AllowPSTNUsersToBypassLobby = false"),
  teamsPolicy("TEAMS.1.4", "Admit internal meeting attendees", "The global lobby policy admits authenticated internal participants automatically.",
    "Select a lobby option that includes internal users and excludes anonymous participants.", "AutoAdmittedUsers for Global includes the organisation"),
  teamsPolicy("TEAMS.1.5", "Prevent dial-in lobby bypass", "Phone callers wait in the lobby.",
    "Turn off automatic admission for dial-in callers.", "AllowPSTNUsersToBypassLobby = false"),
  teamsPolicy("TEAMS.1.6", "Restrict meeting recording", "Disable cloud recording by default.",
    "Restrict recording to approved meeting policies and audiences.", "AllowCloudRecording = false for Global"),
  teamsPolicy("TEAMS.1.7", "Avoid automatic event recording", "Events are not always recorded.",
    "Select organiser-controlled or disabled recording.", "BroadcastRecordingMode is not AlwaysEnabled", "Get-CsTeamsMeetingBroadcastPolicy"),
  teamsPolicy("TEAMS.2.1", "Restrict Teams federation", "Federation is disabled or limited to individual approved domains.",
    "Review federated domains and replace unrestricted access with an allow list.", "AllowFederatedUsers and AllowedDomains", federation),
  teamsPolicy("TEAMS.2.2", "Block unsolicited consumer chats", "Unmanaged accounts cannot initiate conversations.",
    "Disable incoming contact from unmanaged Teams users.", "AllowTeamsConsumer or AllowTeamsConsumerInbound is false", federation),
  teamsPolicy("TEAMS.2.3", "Limit outgoing consumer chats", "Internal users cannot start chats with unmanaged Teams accounts.",
    "Disable external access to unmanaged consumer accounts.", "AllowTeamsConsumer = false", federation),
  teamsPolicy("TEAMS.4.1", "Disable email to channels", "Channel email integration is disabled.",
    "Disable email integration under Teams settings.", "AllowEmailIntoChannel = false", "Get-CsTeamsClientConfiguration"),
  ...(["Microsoft", "third-party", "custom"] as const).map((kind, i) =>
    teamsPolicy((["TEAMS.5.1", "TEAMS.5.2", "TEAMS.5.3"] as const)[i], "Approve " + kind + " Teams apps",
      "Only approved " + kind + " apps may be installed.", "Restrict app availability to approved apps and users.",
      "Check default availability, existing grants and the " + kind + " app list against approvals",
      "Teams admin → Teams apps → Manage apps and legacy permission policies where still used")),
];
