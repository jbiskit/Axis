//! Read-only evidence for one tenant. A failed source stays unavailable instead of reporting zero.
use crate::{GraphClient, exchange_admin::{invoke_get, ADMIN_API_BASE, COMPLIANCE_API_BASE}, licence_names::{csv_rows, licence_names}};
use futures::stream::{self, StreamExt};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::time::Duration;

pub async fn archive_usage(token: &str, tenant: &str, upn: &str) -> Result<Value, String> {
    if !upn.contains('@') || upn.contains(['*', '?']) || upn.chars().any(char::is_control) {
        return Err("An identifiable mailbox address is required.".into());
    }
    let identity = json!({ "Identity": upn });
    let boxes = invoke_get(ADMIN_API_BASE, token, tenant, "Get-Mailbox", identity)
        .await.map_err(|e| e.to_string())?;
    let [mailbox] = boxes.as_slice() else { return Err("Could not identify one mailbox.".into()) };
    if !mailbox["UserPrincipalName"].as_str().is_some_and(|name| name.eq_ignore_ascii_case(upn)) {
        return Err("Mailbox identity has changed. Refresh the report.".into());
    }
    let stats = invoke_get(ADMIN_API_BASE, token, tenant, "Get-MailboxStatistics",
        json!({ "Identity": upn, "Archive": true })).await.map_err(|e| e.to_string())?;
    let [archive] = stats.as_slice() else { return Err("Archive statistics unavailable.".into()) };
    Ok(json!({
        "Archive size": archive["TotalItemSize"], "Archive items": archive["ItemCount"],
        "Archive warning": mailbox["ArchiveWarningQuota"], "Archive quota": mailbox["ArchiveQuota"],
        "Auto-expanding (mailbox)": mailbox["AutoExpandingArchiveEnabled"],
    }))
}

fn exchange_bytes(value: &Value) -> Option<String> {
    if let Some(n) = value.as_u64() { return Some(n.to_string()); }
    if let Some(n) = value.get("Bytes").or_else(|| value.get("Value")) { return exchange_bytes(n); }
    let text = value.as_str()?.trim();
    // Exchange formats sizes as "1.5 GB (1,610,612,736 bytes)". Use the exact byte count.
    let raw = match text.rsplit_once('(') {
        Some((_, count)) => count.strip_suffix(" bytes)").or_else(|| count.strip_suffix(" byte)"))?,
        None => text,
    };
    raw.replace(',', "").parse::<u64>().ok().map(|n| n.to_string())
}

pub async fn exchange_mailboxes(token: &str, tenant: &str) -> Result<Vec<Value>, String> {
    let boxes = invoke_get(ADMIN_API_BASE, token, tenant, "Get-Mailbox", json!({ "ResultSize": "Unlimited" }))
        .await.map_err(|e| e.to_string())?;
    if boxes.is_empty() { return Err("Exchange returned no visible mailboxes.".into()); }
    // Concealed report rows cannot be joined to directory users. Read capacity from the same mailbox.
    let rows = stream::iter(boxes).map(|mailbox| async move {
        let upn = mailbox["UserPrincipalName"].as_str().unwrap_or_default();
        let address = mailbox["PrimarySmtpAddress"].as_str().filter(|s| !s.is_empty()).unwrap_or(upn);
        let name = mailbox["DisplayName"].as_str().filter(|s| !s.trim().is_empty()).unwrap_or(address);
        let stats = if address.contains('@') && !address.contains(['*', '?']) && !address.chars().any(char::is_control) {
            match invoke_get(ADMIN_API_BASE, token, tenant, "Get-MailboxStatistics", json!({ "Identity": address })).await {
                Ok(mut rows) if rows.len() == 1 => rows.pop().unwrap(),
                _ => Value::Null,
            }
        } else { Value::Null };
        let archive = match mailbox["ArchiveStatus"].as_str() {
            Some("Active") => "True",
            Some("None") => "False",
            _ => "",
        };
        json!({
            "Source": "Exchange Online",
            "Display Name": name, "User Principal Name": upn,
            "Storage Used (Byte)": exchange_bytes(&stats["TotalItemSize"]),
            "Deleted Item Size (Byte)": exchange_bytes(&stats["TotalDeletedItemSize"]),
            "Item Count": stats["ItemCount"].as_u64().map(|n| n.to_string()).or_else(|| stats["ItemCount"].as_str().map(str::to_owned)),
            "Prohibit Send/Receive Quota (Byte)": exchange_bytes(&mailbox["ProhibitSendReceiveQuota"]),
            "Prohibit Send Quota (Byte)": exchange_bytes(&mailbox["ProhibitSendQuota"]),
            "Issue Warning Quota (Byte)": exchange_bytes(&mailbox["IssueWarningQuota"]),
            "Has Archive": archive,
        })
    }).buffered(3).collect().await;
    Ok(rows)
}

async fn usage(token: &str, report: &str, allowed: bool) -> Result<Vec<Value>, String> {
    if !allowed {
        return Err("Reconnect with Mailbox and usage reports enabled (Reports.Read.All).".into());
    }
    let client = reqwest::Client::builder().timeout(Duration::from_secs(120))
        .redirect(reqwest::redirect::Policy::none()).build().map_err(|e| e.to_string())?;
    let root = if report == "getMicrosoft365CopilotUsageUserDetail" { "copilot/reports" } else { "reports" };
    let url = format!("https://graph.microsoft.com/v1.0/{root}/{report}(period='D90')");
    let mut response = client.get(&url).bearer_auth(token).send().await.map_err(|e| e.to_string())?;
    if response.status() == reqwest::StatusCode::FOUND {
        // This short-lived URL authorises the download itself. Never forward the Graph token or log the URL.
        let link = response.headers().get(reqwest::header::LOCATION).and_then(|h| h.to_str().ok())
            .and_then(|v| reqwest::Url::parse(v).ok()).filter(|v| v.scheme() == "https")
            .ok_or("Invalid report download location.")?;
        response = client.get(link).send().await.map_err(|e| e.without_url().to_string())?;
    }
    if !response.status().is_success() {
        return Err(format!("GET /{root}/{report} returned {}. Check the reporting role and consent.", response.status()));
    }
    let body = response.text().await.map_err(|e| e.without_url().to_string())?;
    let mut rows = csv_rows(body.trim_start_matches('\u{feff}'));
    let headers = rows.next().ok_or("Empty usage report.")?;
    let required: &[&str] = match report {
        "getMailboxUsageDetail" => &["User Principal Name", "Storage Used (Byte)"],
        "getM365AppUserDetail" => &["User Principal Name", "Windows"],
        "getOffice365ActiveUserDetail" => &["User Principal Name", "Exchange Last Activity Date"],
        "getTeamsTeamActivityDetail" => &["Team Id", "Team Name", "Last Activity Date"],
        "getSharePointSiteUsageDetail" | "getOneDriveUsageAccountDetail" => &["Site URL", "Storage Used (Byte)"],
        "getSharePointActivityUserDetail" | "getOneDriveActivityUserDetail" => &["User Principal Name", "Shared Externally File Count"],
        "getMicrosoft365CopilotUsageUserDetail" => &["User Principal Name", "Last Activity Date"],
        _ => return Err("Unknown usage report.".into()),
    };
    if !required.iter().all(|field| headers.iter().any(|h| h.as_str() == *field))
        || !headers.iter().any(|h| h == "Report Refresh Date")
    {
        return Err(format!("Unexpected columns in {report}."));
    }
    let mut result = Vec::new();
    for fields in rows {
        if fields.iter().all(String::is_empty) { continue; }
        if fields.len() != headers.len() { return Err("Incomplete usage report row.".into()); }
        let mut record = Value::Object(headers.iter().cloned().zip(fields.into_iter().map(Value::String)).collect());
        if record["Is Deleted"].as_str().is_some_and(|s| s.eq_ignore_ascii_case("true")) { continue; }
        // Active user detail omits Report Period on some exports. The request above always asks for D90.
        if record.get("Report Period").is_none() { record["Report Period"] = json!("90"); }
        result.push(record);
    }
    Ok(result)
}

#[derive(Clone, Copy, serde::Deserialize, serde::Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum ReportSource {
    Users, Products, Roles, Instances, Mailboxes, Activity, Apps,
    Subscriptions, Copilot, Sites, Drives, SiteSharing, DriveSharing, Teams, ShareSettings,
    SignIns, Registrations, Credentials, AccessPolicies, RiskyUsers, DirectoryEvents,
    ManagedDevices, DeviceHardware, Configuration, Deployments, Updates, Installations, AppAssignments, Connectors, IntuneEvents,
    ScoreControls, Endpoints, Incidents, Forwarding, Dkim, Dlp, LabelPolicies, Retention,
    CloudPcs, ServiceIssues, SignInEvents, DirectoryDevices, ComplianceDeployments,
    AntiPhish, SafeLinks, SafeAttachments, Labels, CloudSettings, CloudProvisioning, AuditSearches,
    AuthorizationPolicy, ConsentRequests, SecurityDefaults, AccessBlocks, ComplianceSettings,
    CoreMethods, AppRestrictions, DomainPolicy, EligibleRoles, RoleRules, RoleIdentities, AgentAccess,
    EnrollmentPolicies, ApprovalPolicies, BaselineSettings,
    OrgSecurity, TransportSecurity, RemoteForwarding, MailSharing, ExternalSender, MailWarnings,
    AuditIngestion, ConnectionFiltering, MailThreats, TeamsThreats, InboundSpam, MalwareFiltering,
    MailPresets, CoreDlp, ProtectionAlerts, DomainAuthentication,
}

impl ReportSource {
    pub fn admin_kind(&self) -> Option<&'static str> {
        match self {
            Self::Forwarding => Some("mdo:outboundSpam"),
            Self::AntiPhish => Some("mdo:antiPhish"),
            Self::SafeLinks => Some("mdo:safeLinks"),
            Self::SafeAttachments => Some("mdo:safeAttachments"),
            Self::Labels => Some("purview:label"),
            Self::Dkim => Some("mdo:dkim"),
            Self::Dlp => Some("purview:dlp"),
            Self::LabelPolicies => Some("purview:labelPolicy"),
            Self::CoreDlp | Self::ProtectionAlerts => Some("purview:assessment"),
            Self::OrgSecurity | Self::TransportSecurity | Self::RemoteForwarding | Self::MailSharing |
            Self::ExternalSender | Self::MailWarnings | Self::AuditIngestion | Self::ConnectionFiltering |
            Self::MailThreats | Self::TeamsThreats | Self::InboundSpam | Self::MalwareFiltering |
            Self::MailPresets | Self::DomainAuthentication => Some("mdo:assessment"),
            _ => None,
        }
    }
}

// Never send key material, credential hints, rule contents or unfiltered audit values to a report.
fn columns(mut rows: Vec<Value>, keys: &[&str]) -> Vec<Value> {
    for row in &mut rows {
        if let Some(fields) = row.as_object_mut() {
            fields.retain(|key, _| keys.contains(&key.as_str()));
        }
    }
    rows
}

// Purview list responses can still say Pending after distribution has succeeded.
pub(crate) async fn distribution_details(source: ReportSource, rows: &mut [Value], token: &str, tenant: &str) {
    let dlp = source == ReportSource::Dlp;
    let cmd = if dlp { "Get-DlpCompliancePolicy" } else { "Get-LabelPolicy" };
    let mut pending = Vec::new();
    for (i, row) in rows.iter_mut().enumerate() {
        let status = row["DistributionStatus"].as_str().unwrap_or_default();
        if (!status.is_empty() && !status.eq_ignore_ascii_case("Pending") && !status.eq_ignore_ascii_case("Unknown"))
            || row["Enabled"] == false || (dlp && row["Mode"] != "Enable") { continue; }
        let guid = row["Guid"].as_str().or_else(|| row["id"].as_str());
        if let Some(id) = guid.filter(|id| uuid::Uuid::parse_str(id).is_ok()) {
            pending.push((i, id.to_owned()));
        } else {
            row["evidenceIssue"] = json!("Policy GUID unavailable");
        }
    }
    for batch in pending.chunks(3) {
        let reads = batch.iter().map(|(_, id)| {
            let mut params = json!({ "Identity": id });
            if dlp { params["DistributionDetail"] = json!(true); }
            invoke_get(COMPLIANCE_API_BASE, token, tenant, cmd, params)
        });
        for ((i, id), result) in batch.iter().zip(futures::future::join_all(reads).await) {
            let row = &mut rows[*i];
            let Ok(matches) = result else {
                row["evidenceIssue"] = json!("Policy detail read failed");
                continue;
            };
            if let [detail] = matches.as_slice() {
                let guid = detail["Guid"].as_str().or_else(|| detail["ExchangeObjectId"].as_str());
                if guid.is_some_and(|v| v.eq_ignore_ascii_case(id)) {
                    if let Some(status) = detail["DistributionStatus"].as_str().filter(|s| !s.is_empty()) {
                        row["listDistribution"] = row["DistributionStatus"].clone();
                        row["DistributionStatus"] = json!(status);
                        row["evidenceSource"] = json!("Policy detail");
                        continue;
                    }
                }
            }
            row["evidenceIssue"] = json!("No unique policy detail with distribution status");
        }
    }
}

async fn built_in_protection(rows: &mut [Value], token: &str, tenant: &str, link: &str) {
    let unlinked = |p: &Value| p["IsBuiltInProtection"] == true && p["rule"].is_null();
    if !rows.iter().any(unlinked) { return; }
    let result = invoke_get(ADMIN_API_BASE, token, tenant, "Get-ATPBuiltInProtectionRule", json!({})).await;
    for policy in rows.iter_mut().filter(|p| unlinked(p)) {
        let Ok(rules) = &result else {
            policy["evidenceIssue"] = json!("Built-in rule read failed");
            continue;
        };
        let name = policy["Name"].as_str().unwrap_or_default();
        let mut matched = rules.iter().filter(|r| !name.is_empty() &&
            r[link].as_str().is_some_and(|v| v.eq_ignore_ascii_case(name)));
        if let (Some(rule), None) = (matched.next(), matched.next()) {
            policy["rule"] = rule.clone();
            policy["evidenceSource"] = json!("Built-in protection rule");
        } else {
            policy["evidenceIssue"] = json!("No unique built-in rule linked to policy");
        }
    }
}

async fn admin_rows(source: ReportSource, admin: &crate::AdminTokens) -> Result<Vec<Value>, String> {
    let kind = source.admin_kind().ok_or("Unknown administrative report.")?;
    let (token, tenant) = admin.for_kind(kind).ok_or_else(|| {
        let service = if crate::is_compliance_review_kind(kind) { "Purview" } else { "Exchange Online" };
        format!("{service} needs a matching app registration and admin service access. Discovery is Graph only.")
    })?;
    let mut rows = crate::exchange_admin::fetch_exchange_rows(token, tenant, kind).await.map_err(|e| e.to_string())?;
    if !rows.iter().all(Value::is_object) { return Err(format!("Invalid {kind} report row.")); }
    match source {
        ReportSource::Dlp | ReportSource::LabelPolicies => distribution_details(source, &mut rows, token, tenant).await,
        ReportSource::SafeAttachments => built_in_protection(&mut rows, token, tenant, "SafeAttachmentPolicy").await,
        ReportSource::SafeLinks => built_in_protection(&mut rows, token, tenant, "SafeLinksPolicy").await,
        _ => {}
    }
    for row in &mut rows {
        if let Some(rules) = row["rules"].as_array() {
            let count = rules.len();
            row["ruleCount"] = json!(count);
        }
        row["ruleState"] = row["rule"]["State"].clone();
        row["priority"] = row["rule"]["Priority"].clone();
        if row["rule"].is_object() && matches!(source, ReportSource::Forwarding | ReportSource::SafeAttachments) {
            // Retain counts of rule entries without exporting recipient or sender identities.
            let [users, groups, domains] = if source == ReportSource::Forwarding {
                ["From", "FromMemberOf", "SenderDomainIs"]
            } else {
                ["SentTo", "SentToMemberOf", "RecipientDomainIs"]
            };
            let scope = |prefix: &str| {
                let count = |key: &str| row["rule"][format!("{prefix}{key}")].as_array().map(Vec::len);
                json!({ "users": count(users), "groups": count(groups), "domains": count(domains) })
            };
            row["ruleScope"] = json!({ "included": scope(""), "excluded": scope("ExceptIf") });
        }
    }
    crate::core_evidence::project_protection(source, &mut rows);
    Ok(columns(rows, &["id", "Name", "DisplayName", "Mode", "Enabled", "DistributionStatus", "WhenChangedUTC", "protection",
        "Labels", "ruleCount", "IsDefault", "AutoForwardingMode", "Domain", "Status", "ruleState", "priority",
        "EnableSpoofIntelligence", "HonorDmarcPolicy", "EnableSafeLinksForEmail", "EnableSafeLinksForTeams",
        "EnableSafeLinksForOffice", "AllowClickThrough", "ScanUrls", "Enable", "Action", "IsLabelGroup",
        "evidenceSource", "evidenceIssue", "listDistribution", "IsBuiltInProtection", "ruleScope",
        "ImmutableId", "Guid", "ParentName", "ContentType"]))
}

fn directory_event(event: Value) -> Value {
    let actor = &event["initiatedBy"];
    let mut targets = Vec::new();
    let mut changes = Vec::new();
    for target in event["targetResources"].as_array().into_iter().flatten() {
        if let Some(name) = target["displayName"].as_str().or_else(|| target["userPrincipalName"].as_str())
            .or_else(|| target["id"].as_str())
        {
            targets.push(name);
        }
        for property in target["modifiedProperties"].as_array().into_iter().flatten() {
            if let Some(label) = property["displayName"].as_str() {
                changes.push(label);
            }
        }
    }
    json!({
        "id": event["id"], "at": event["activityDateTime"], "activity": event["activityDisplayName"],
        "result": event["result"], "category": event["category"], "correlationId": event["correlationId"],
        "actor": actor["user"]["userPrincipalName"].as_str().or_else(|| actor["app"]["displayName"].as_str())
            .or_else(|| actor["user"]["displayName"].as_str()).or_else(|| actor["app"]["servicePrincipalId"].as_str()),
        "targets": targets, "properties": changes,
    })
}

async fn access_policy_rows(policies: Vec<Value>, token: &str) -> Vec<Value> {
    use crate::review::{resolve_review_names, ReviewReferences};
    let mut refs = ReviewReferences::default();
    let mut rows = Vec::with_capacity(policies.len());
    for policy in policies {
        let conditions = &policy["conditions"];
        let users = &conditions["users"];
        let mut targets = Vec::new();
        for (kind, values, names) in [
            ("User", &users["excludeUsers"], Some(&mut refs.users)),
            ("Group", &users["excludeGroups"], Some(&mut refs.groups)),
            ("Role", &users["excludeRoles"], Some(&mut refs.roles)),
            ("Application", &conditions["applications"]["excludeApplications"], Some(&mut refs.apps)),
            ("Location", &conditions["locations"]["excludeLocations"], Some(&mut refs.locations)),
            ("Platform", &conditions["platforms"]["excludePlatforms"], None),
            ("Service principal", &conditions["clientApplications"]["excludeServicePrincipals"], None),
        ] {
            let Some(ids) = values.as_array() else { continue };
            let ids = ids.iter().filter_map(Value::as_str).filter(|id| !id.is_empty());
            if let Some(names) = names {
                names.extend(ids.clone().map(str::to_owned));
            }
            targets.extend(ids.map(|id| json!({ "kind": kind, "id": id })));
        }
        let guests = &users["excludeGuestsOrExternalUsers"];
        if let Some(types) = guests["guestOrExternalUserTypes"].as_str().filter(|s| !s.is_empty() && *s != "none") {
            targets.push(json!({ "kind": "Guest types", "id": "external", "label": types }));
        }
        for (kind, filter) in [
            ("Device filter", &conditions["devices"]["deviceFilter"]),
            ("Application filter", &conditions["applications"]["applicationFilter"]),
            ("Service principal filter", &conditions["clientApplications"]["servicePrincipalFilter"]),
        ] {
            if filter["mode"] == "exclude" && filter["rule"].as_str().is_some_and(|s| !s.is_empty()) {
                targets.push(json!({ "kind": kind, "id": "filter", "label": filter["rule"] }));
            }
        }
        // A local explanation belongs to this exact policy version, never a later change to its scope.
        let revision = format!("{:x}", Sha256::digest(policy.to_string().as_bytes()));
        rows.push(json!({
            "id": policy["id"], "name": policy["displayName"], "state": policy["state"],
            "modified": policy["modifiedDateTime"], "revision": revision, "targets": targets,
            "excludedUsers": users["excludeUsers"].as_array().map(Vec::len),
            "excludedGroups": users["excludeGroups"].as_array().map(Vec::len),
            "excludedRoles": users["excludeRoles"].as_array().map(Vec::len),
            "grants": policy["grantControls"]["builtInControls"],
        }));
    }
    // Bound optional display-name requests. Every target remains visible by ID.
    for names in [&mut refs.users, &mut refs.groups, &mut refs.roles, &mut refs.locations, &mut refs.apps] {
        names.sort_unstable();
        names.dedup();
        names.truncate(100);
    }
    let names = resolve_review_names(token, refs).await;
    for row in &mut rows {
        for target in row["targets"].as_array_mut().into_iter().flatten() {
            if let Some(name) = target["id"].as_str().and_then(|id| names.get(id)) {
                target["label"] = json!(name);
            }
        }
    }
    rows
}

// Axis Core only needs scope and enforcement, never the identities in a policy.
fn access_block(policy: Value) -> Value {
    let conditions = &policy["conditions"];
    let users = &conditions["users"];
    let apps = &conditions["applications"];
    let empty = |v: &Value| v.as_array().is_some_and(Vec::is_empty);
    let unrestricted = |v: &Value, allowed: &[&str]| v.as_object().is_some_and(|fields| {
        fields.iter().all(|(k, v)| allowed.contains(&k.as_str()) || k.starts_with("@odata.") || v.is_null() || empty(v))
    });
    // Unknown conditions, filters and missing exclusion lists cannot prove universal coverage.
    let no_exclusions = ["excludeUsers", "excludeGroups", "excludeRoles"].iter().all(|k| empty(&users[*k]));
    let everyone = users["includeUsers"] == json!(["All"]) && no_exclusions && unrestricted(users, &["includeUsers"]);
    let roles = if no_exclusions && unrestricted(users, &["includeRoles"]) { users["includeRoles"].as_array() } else { None };
    let all_apps = apps["includeApplications"] == json!(["All"]) && empty(&apps["excludeApplications"])
        && unrestricted(apps, &["includeApplications"]);
    let conditions_only = unrestricted(conditions, &["users", "applications", "clientAppTypes",
        "signInRiskLevels", "userRiskLevels", "authenticationFlows"]);
    let universal = everyone && all_apps && unrestricted(conditions, &["users", "applications", "clientAppTypes"]);
    let includes = |id: &str| apps["includeApplications"].as_array().is_some_and(|a| a.iter().any(|v| v.as_str().is_some_and(|s|s.eq_ignore_ascii_case(id))))
        && empty(&apps["excludeApplications"]) && unrestricted(apps, &["includeApplications"]);
    let grant = &policy["grantControls"];
    json!({
        "state": policy["state"], "clients": conditions["clientAppTypes"],
        "grants": grant["builtInControls"], "universal": universal,
        "operator": grant["operator"], "strength": grant["authenticationStrength"]["id"],
        "alternative": (["customAuthenticationFactors", "termsOfUse"].iter().any(|k| grant[*k].as_array().is_some_and(|v| !v.is_empty()))),
        "everyone": everyone, "roles": roles, "allApps": all_apps, "simple": conditions_only,
        "userRisk":conditions["userRiskLevels"], "signInRisk": conditions["signInRiskLevels"],
        "flow": conditions["authenticationFlows"]["transferMethods"],
        "register": apps["includeUserActions"].as_array().is_some_and(|a| a.iter().any(|v| v=="urn:user:registersecurityinfo"))
            && empty(&apps["excludeApplications"]) && unrestricted(apps, &["includeUserActions"]),
        "portals": includes("MicrosoftAdminPortals"), "intune": includes("0000000a-0000-0000-c000-000000000000"),
        "enroll": includes("d4ebce55-015a-49b5-a083-c84d1797ae8c"),
    })
}

async fn read_source(
    source: ReportSource, token: &str, reports: bool, admin: &crate::AdminTokens, client: &GraphClient,
) -> Result<Vec<Value>, String> {
    use ReportSource::*;
    let (path, version) = match source {
        Users => ("/users?$select=id,displayName,userPrincipalName,accountEnabled,onPremisesSyncEnabled,department,createdDateTime,assignedLicenses,licenseAssignmentStates&$top=999", "v1.0"),
        Products => ("/subscribedSkus?$select=skuId,skuPartNumber,capabilityStatus,prepaidUnits,consumedUnits,appliesTo,servicePlans", "v1.0"),
        Roles => ("/roleManagement/directory/roleDefinitions?$select=id,displayName,isPrivileged,isBuiltIn", "beta"),
        Instances => ("/roleManagement/directory/roleAssignmentScheduleInstances", "v1.0"),
        Mailboxes => return usage(token, "getMailboxUsageDetail", reports).await,
        Activity => return usage(token, "getOffice365ActiveUserDetail", reports).await,
        Apps => return usage(token, "getM365AppUserDetail", reports).await,
        Copilot => return usage(token, "getMicrosoft365CopilotUsageUserDetail", reports).await,
        Sites => return usage(token, "getSharePointSiteUsageDetail", reports).await,
        Drives => return usage(token, "getOneDriveUsageAccountDetail", reports).await,
        SiteSharing => return usage(token, "getSharePointActivityUserDetail", reports).await,
        DriveSharing => return usage(token, "getOneDriveActivityUserDetail", reports).await,
        Teams => return usage(token, "getTeamsTeamActivityDetail", reports).await,
        Subscriptions => ("/directory/subscriptions?$select=id,skuId,skuPartNumber,status,isTrial,totalLicenses,nextLifecycleDateTime", "v1.0"),
        SignIns => ("/users?$select=id,displayName,userPrincipalName,accountEnabled,userType,createdDateTime,externalUserState,signInActivity&$top=500", "v1.0"),
        Registrations => ("/reports/authenticationMethods/userRegistrationDetails", "v1.0"),
        RiskyUsers => ("/identityProtection/riskyUsers?$select=id,userPrincipalName,userDisplayName,isDeleted,riskLevel,riskState,riskLastUpdatedDateTime", "v1.0"),
        AppAssignments => (crate::graph::APP_ASSIGNMENTS_PATH, "beta"),
        ManagedDevices => ("/deviceManagement/managedDevices?$select=id,deviceName,operatingSystem,osVersion,userPrincipalName,complianceState,isEncrypted,lastSyncDateTime,managedDeviceOwnerType", "v1.0"),
        Configuration => ("/deviceManagement/configurationPolicies?$select=id,name,platforms,technologies,isAssigned,lastModifiedDateTime,templateReference", "beta"),
        Incidents => ("/security/incidents", "v1.0"),
        Retention => ("/security/labels/retentionLabels", "v1.0"),
        CloudPcs => ("/deviceManagement/virtualEndpoint/cloudPCs?$select=id,displayName,managedDeviceName,userPrincipalName,status,servicePlanName,gracePeriodEndDateTime,lastModifiedDateTime,lastLoginResult", "beta"),
        ServiceIssues => ("/admin/serviceAnnouncement/issues?$select=id,title,service,classification,status,isResolved,startDateTime,lastModifiedDateTime", "v1.0"),
        AuthorizationPolicy => {
            let policy: Value = client.fetch_plain(token, "/policies/authorizationPolicy", "v1.0").await.map_err(|e| e.to_string())?;
            return Ok(vec![json!({
                "allowedToCreateApps": policy["defaultUserRolePermissions"]["allowedToCreateApps"],
                "grantPolicies": policy["defaultUserRolePermissions"]["permissionGrantPoliciesAssigned"],
                "allowInvitesFrom": policy["allowInvitesFrom"], "guestUserRoleId": policy["guestUserRoleId"],
            })]);
        }
        ConsentRequests => {
            let policy: Value = client.fetch_plain(token, "/policies/adminConsentRequestPolicy", "v1.0").await.map_err(|e| e.to_string())?;
            return Ok(vec![json!({
                "isEnabled": policy["isEnabled"],
                "reviewers": policy["reviewers"].as_array().map(|rows| rows.iter()
                    .filter(|r| r["query"].as_str().is_some_and(|q| !q.trim().is_empty())).count()),
            })]);
        }
        SecurityDefaults => {
            let policy: Value = client.fetch_plain(token, "/policies/identitySecurityDefaultsEnforcementPolicy", "v1.0").await.map_err(|e| e.to_string())?;
            return Ok(columns(vec![policy], &["isEnabled"]));
        }
        ComplianceSettings => {
            // The deviceManagement projection can omit settings even when the direct read succeeds.
            let settings: Value = client.fetch_plain(token, "/deviceManagement/settings", "v1.0").await.map_err(|e| e.to_string())?;
            return Ok(columns(vec![settings], &["secureByDefault"]));
        }
        AccessBlocks => ("/identity/conditionalAccess/policies?$select=state,conditions,grantControls", "v1.0"),
        ShareSettings => {
            let settings: Value = client.fetch_plain(token, "/admin/sharepoint/settings", "v1.0").await.map_err(|e| e.to_string())?;
            return Ok(columns(vec![settings], &["sharingCapability", "isLegacyAuthProtocolsEnabled", "isResharingByExternalUsersEnabled",
                "isRequireAcceptingUserToMatchInvitedUserEnabled", "sharingDomainRestrictionMode"]));
        }
        Credentials => {
            let rows = crate::review::app_credentials(token, usize::MAX).await.map_err(|e| e.to_string())?;
            return Ok(columns(rows, &["id", "objectId", "appId", "appName", "source", "credentialType", "displayName", "startDateTime", "endDateTime"]));
        }
        Forwarding | Dkim | Dlp | LabelPolicies | Labels | AntiPhish | SafeLinks | SafeAttachments =>
            return admin_rows(source, admin).await,
        AuditSearches => ("/security/auditLog/queries", "v1.0"),
        DirectoryDevices => ("/devices?$select=id,deviceId,displayName,accountEnabled,operatingSystem,approximateLastSignInDateTime,registrationDateTime,trustType,isManaged,isCompliant", "v1.0"),
        CloudSettings => ("/deviceManagement/virtualEndpoint/userSettings?$expand=assignments", "v1.0"),
        CloudProvisioning => ("/deviceManagement/virtualEndpoint/provisioningPolicies?$expand=assignments", "v1.0"),
        SignInEvents => {
            let now = chrono::Utc::now();
            let since = (now - chrono::Duration::days(1)).format("%Y-%m-%dT%H:%M:%SZ");
            let until = now.format("%Y-%m-%dT%H:%M:%SZ");
            let path = format!("/auditLogs/signIns?$filter=createdDateTime%20ge%20{since}%20and%20createdDateTime%20le%20{until}&$top=250");
            let rows = client.fetch_all_pages::<Value>(token, &path, "v1.0", 1001).await.map_err(|e| e.to_string())?;
            return Ok(rows.into_iter().map(|r| json!({
                "id": r["id"], "time": r["createdDateTime"], "user": r["userPrincipalName"],
                "app": r["appDisplayName"], "resource": r["resourceDisplayName"], "client": r["clientAppUsed"],
                "interactive": r["isInteractive"], "conditionalAccess": r["conditionalAccessStatus"],
                "errorCode": r["status"]["errorCode"], "reason": r["status"]["failureReason"],
                "correlationId": r["correlationId"],
            })).collect());
        }
        DirectoryEvents => {
            let since = (chrono::Utc::now() - chrono::Duration::days(7)).format("%Y-%m-%dT%H:%M:%SZ").to_string();
            let path = format!("/auditLogs/directoryAudits?$filter=activityDateTime%20ge%20{since}&$orderby=activityDateTime%20desc&$top=100");
            let rows = client.fetch_all_pages::<Value>(token, &path, "v1.0", 501).await.map_err(|e| e.to_string())?;
            return Ok(rows.into_iter().map(directory_event).collect());
        }
        IntuneEvents => {
            let rows = crate::list_intune_audit_events(token, 250).await.map_err(|e| e.to_string())?;
            return Ok(rows.into_iter().map(|event| json!({
                "id": event.id, "at": event.activity_date_time, "activity": event.activity_display_name,
                "actor": event.actor.user_principal_name.or(event.actor.app_display_name).or(event.actor.display_name),
                "category": event.category, "result": event.result, "targets": event.target_resources,
                "properties": event.changes.into_iter().map(|c| c.display_name).collect::<Vec<_>>(),
            })).collect());
        }
        Installations => return crate::fetch_app_install_health(token).await
            .map(|rows| rows.into_iter().map(|r| json!(r)).collect()).map_err(|e| e.to_string()),
        Connectors => return Ok(crate::fetch_tenant_health(token).await.items.into_iter().map(|item| json!(item)).collect()),
        Deployments | ComplianceDeployments => {
            let rows = if source == ComplianceDeployments {
                crate::fetch_compliance_policy_health(token).await
            } else {
                crate::fetch_configuration_policy_health(token).await
            }.map_err(|e| e.to_string())?;
            return Ok(rows.into_iter().map(|row| json!(row)).collect());
        }
        Updates => return crate::review::update_alerts(token).await.map_err(|e| e.to_string()),
        ScoreControls => {
            let rows = crate::review::secure_score_controls(token).await.map_err(|e| e.to_string())?;
            return Ok(rows.into_iter().map(|r| json!({
                "id": r["id"], "title": r["title"], "service": r["service"], "category": r["controlCategory"],
                "score": r["current"]["score"], "maximum": r["maxScore"], "at": r["secureScore"]["createdDateTime"],
                "deprecated": r["deprecated"], "cost": r["implementationCost"], "impact": r["userImpact"],
            })).collect());
        }
        Endpoints => {
            let rows = crate::review::defender_devices(token).await.map_err(|e| e.to_string())?;
            return Ok(columns(rows, &["id", "DeviceName", "OSPlatform", "OnboardingStatus", "SensorHealthState", "ExposureLevel", "LastSeen"]));
        }
        AccessPolicies => {
            let policies = client.fetch_all_pages::<Value>(token, "/identity/conditionalAccess/policies", "v1.0", usize::MAX)
                .await.map_err(|e| e.to_string())?;
            return Ok(access_policy_rows(policies, token).await);
        }
        other => return crate::core_evidence::read(other, token, client, admin).await,
    };
    let rows = client.fetch_all_pages::<Value>(token, path, version, usize::MAX).await.map_err(|e| e.to_string())?;
    Ok(match source {
        AccessBlocks => rows.into_iter().map(access_block).collect(),
        AppAssignments => rows.into_iter().map(|r| json!({
            "id": r["id"], "isAssigned": r["isAssigned"],
            "truncated": !r["assignments@odata.nextLink"].is_null() ||
                r["assignments@odata.count"].as_u64().is_some_and(|n| Some(n as usize) != r["assignments"].as_array().map(Vec::len)),
            "assignments": r["assignments"].as_array().map(|items| items.iter().map(|a| json!({
                "intent": a["intent"], "target": a["target"]["@odata.type"],
            })).collect::<Vec<_>>()),
        })).collect(),
        CloudSettings | CloudProvisioning => rows.into_iter().map(|r| json!({
            "id": r["id"], "displayName": r["displayName"],
            "assignments": r["assignments"].as_array().map(Vec::len),
            "localAdminEnabled": r["localAdminEnabled"], "resetEnabled": r["resetEnabled"],
            "image": r["imageDisplayName"], "type": r["provisioningType"], "sso": r["enableSingleSignOn"],
        })).collect(),
        AuditSearches => columns(rows, &["id", "displayName", "status", "filterStartDateTime", "filterEndDateTime",
            "approximateReturnedRecordCount", "isRecordCountLimitExceeded", "serviceFilters", "operationFilters"]),
        Incidents => columns(rows, &["id", "displayName", "status", "severity", "assignedTo", "createdDateTime",
            "lastUpdateDateTime", "classification"]),
        Registrations => columns(rows, &["id", "userPrincipalName", "userDisplayName", "isAdmin", "isMfaCapable",
            "isMfaRegistered", "isPasswordlessCapable", "lastUpdatedDateTime"]),
        Retention => columns(rows, &["id", "displayName", "behaviorDuringRetentionPeriod", "actionAfterRetentionPeriod",
            "retentionTrigger", "retentionDuration", "lastModifiedDateTime"]),
        _ => rows,
    })
}

/// Read a completed search on demand. Listing searches must not download their audit payloads.
pub async fn audit_search_records(token: &str, tenant: &str, id: &str) -> Result<Value, String> {
    let id = uuid::Uuid::parse_str(id).map_err(|_| "Invalid audit search ID.")?;
    let client = GraphClient::new();
    let path = format!("/security/auditLog/queries/{id}");
    let search: Value = client.fetch_plain(token, &path, "v1.0").await.map_err(|e| e.to_string())?;
    if search["status"] != "succeeded" || !search["id"].as_str().is_some_and(|s| s.eq_ignore_ascii_case(&id.to_string())) {
        return Err("Refresh the audit searches and select a completed search.".into());
    }
    let mut rows = client.fetch_all_pages::<Value>(token, &format!("{path}/records"), "v1.0", 1001)
        .await.map_err(|e| e.to_string())?;
    let limited = rows.len() > 1000 || search["isRecordCountLimitExceeded"] == true;
    rows.truncate(1000);
    for row in &mut rows {
        if !row["organizationId"].as_str().is_some_and(|org| org.eq_ignore_ascii_case(tenant)) {
            return Err("Could not verify the audit record's tenant. No records returned.".into());
        }
        // A SharePoint or OneDrive object can contain a signed link.
        if let Some(target) = row["objectId"].as_str().and_then(|v| v.split_once(['?', '#'])) {
            row["objectId"] = json!(target.0);
        }
    }
    let records = columns(rows, &["id", "createdDateTime", "operation", "service", "userPrincipalName",
        "userType", "objectId", "auditLogRecordType"]);
    Ok(json!({ "at": chrono::Utc::now().to_rfc3339(), "limited": limited, "records": records }))
}

pub async fn tenant_reports(
    token: &str, scopes: &[String], sources: Option<&[ReportSource]>, admin: &crate::AdminTokens,
) -> Value {
    tenant_reports_with_progress(token, scopes, sources, admin, |_| {}).await
}

pub async fn tenant_reports_with_progress(
    token: &str, scopes: &[String], sources: Option<&[ReportSource]>, admin: &crate::AdminTokens,
    mut on_source: impl FnMut(ReportSource),
) -> Value {
    use ReportSource::*;
    // Older callers without a source list only requested the original account reports.
    let mut requested = Vec::new();
    for source in sources.unwrap_or(&[Users, Products, Roles, Instances, Mailboxes, Activity, Apps]) {
        if !requested.contains(source) { requested.push(*source); }
    }
    let allowed = scopes.iter().any(|s| s.eq_ignore_ascii_case("Reports.Read.All"));
    let client = GraphClient::new();
    let names = async { if requested.contains(&Products) { licence_names().await } else { None } };
    let reads = stream::iter(requested.iter().copied()).map(|source| {
        let client = &client;
        async move { (source, read_source(source, token, allowed, admin, client).await) }
    }).buffer_unordered(3)
        .inspect(|(source, _)| on_source(*source))
        .collect::<Vec<_>>();
    let (results, names) = tokio::join!(reads, names);
    let mut data = json!({ "at": chrono::Utc::now().to_rfc3339(), "errors": {}, "warnings": {} });
    for (source, result) in results {
        let key = json!(source);
        let key = key.as_str().expect("report sources serialize as names");
        match result {
            Ok(mut rows) => {
                if source == SignInEvents && rows.len() > 1000 {
                    rows.truncate(1000);
                    data["warnings"][key] = json!("Only the latest 1,000 sign-ins are included.");
                }
                if source == DirectoryEvents && rows.len() > 500 {
                    rows.truncate(500);
                    data["warnings"][key] = json!("Only the latest 500 directory events are included.");
                }
                if source == IntuneEvents && rows.len() == 250 {
                    data["warnings"][key] = json!("Reached the 250 event limit. Older Intune events may be missing.");
                }
                if source == Endpoints && rows.len() > crate::inventory::INVENTORY_LIST_MAX {
                    rows.truncate(crate::inventory::INVENTORY_LIST_MAX);
                    data["warnings"][key] = json!("Only the first 500 Defender endpoints are included.");
                }
                data[key] = Value::Array(rows);
            }
            Err(reason) => data["errors"][key] = json!(reason),
        }
    }
    if let (Some(names), Some(products)) = (names, data.get_mut("products").and_then(Value::as_array_mut)) {
        for product in products {
            if let Some(name) = product["skuId"].as_str().and_then(|id| names.products.get(&id.to_ascii_lowercase())) {
                product["name"] = json!(name);
            }
            for plan in product["servicePlans"].as_array_mut().into_iter().flatten() {
                if let Some(name) = plan["servicePlanId"].as_str().and_then(|id| names.plans.get(&id.to_ascii_lowercase())) {
                    plan["name"] = json!(name);
                }
            }
        }
    }
    data
}
