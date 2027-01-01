use chrono::{DateTime, Duration, Utc};

use std::collections::HashMap;

use crate::graph::{format_graph_error, GraphClient, GraphCollection, GraphError};
use crate::policy_health::{fetch_configuration_policy_health, PolicyHealth};
use crate::types::*;

#[derive(Debug, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct Organization {
    #[serde(default)]
    display_name: Option<String>,
}

#[derive(Debug, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct ConflictSummary {
    id: Option<String>,
    #[serde(default)]
    contributing_settings: Vec<String>,
    #[serde(default)]
    conflicting_device_configurations: Vec<GlanceConflictPolicy>,
    #[serde(default)]
    device_checkins_impacted: Option<u32>,
}

#[derive(Debug, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct IntuneAuditActor {
    #[serde(default)]
    user_principal_name: Option<String>,
    #[serde(default)]
    application_display_name: Option<String>,
    #[serde(default)]
    service_principal_name: Option<String>,
}

#[derive(Debug, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct IntuneAuditProperty {
    #[serde(default)]
    display_name: Option<String>,
    #[serde(default)]
    old_value: Option<String>,
    #[serde(default)]
    new_value: Option<String>,
}

#[derive(Debug, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct IntuneAuditResource {
    #[serde(default)]
    display_name: Option<String>,
    #[serde(default)]
    modified_properties: Vec<IntuneAuditProperty>,
}

#[derive(Debug, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct IntuneAuditRow {
    id: Option<String>,
    #[serde(default)]
    display_name: Option<String>,
    #[serde(default)]
    activity: Option<String>,
    #[serde(default)]
    activity_date_time: Option<String>,
    #[serde(default)]
    activity_type: Option<String>,
    #[serde(default)]
    activity_operation_type: Option<String>,
    #[serde(default)]
    activity_result: Option<String>,
    #[serde(default)]
    category: Option<String>,
    #[serde(default)]
    actor: Option<IntuneAuditActor>,
    #[serde(default)]
    resources: Vec<IntuneAuditResource>,
}

struct QueryWarning {
    message: String,
    permission_related: bool,
}

struct ConflictResult {
    summaries: Vec<ConflictSummary>,
    warning: Option<String>,
}

struct ActivityResult {
    events: Vec<DirectoryAuditEvent>,
    warning: Option<String>,
    permission_related: bool,
}

pub async fn fetch_tenant_glance(
    access_token: &str,
    token_scopes: &[String],
) -> Result<TenantGlance, GraphError> {
    Ok(fetch_glance_and_policy_health(access_token, token_scopes, true).await.0)
}

#[derive(serde::Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum InventoryCheck { Encryption, Compliance, Sync, Policies, Conflicts }

pub async fn fetch_assessment_inventory(token: &str, checks: &[InventoryCheck]) -> serde_json::Value {
    fetch_assessment_inventory_with_progress(token, checks, |_| {}).await
}

pub async fn fetch_assessment_inventory_with_progress(
    token: &str, checks: &[InventoryCheck], mut on_count: impl FnMut(usize),
) -> serde_json::Value {
    use InventoryCheck::*;
    use serde_json::json;
    let client = GraphClient::new();
    let mut data = json!({ "warnings": [] });
    let mut fields = Vec::new();
    if checks.contains(&Sync) { fields.push("lastSyncDateTime"); }
    if checks.contains(&Encryption) { fields.push("isEncrypted"); }
    if checks.contains(&Compliance) { fields.push("complianceState"); }
    let mut done = fields.len();
    if !fields.is_empty() {
        let result = fetch_managed_devices(&client, token, &fields, true).await;
        if let Some(issue) = result.warning { data["warnings"] = json!([issue.message]); }
        if checks.contains(&Compliance) {
            data["compliance"] = json!(summarize_compliance(&result.devices.by_compliance, result.devices.total));
        }
        data["devices"] = json!(result.devices);
        on_count(done);
    }
    if checks.contains(&Policies) {
        let reads = GLANCE_OBJECT_TYPES.iter()
            .filter(|kind| matches!(kind.id, "CompliancePolicies" | "CompliancePoliciesV2"))
            .map(|kind| count_family(&client, token, kind)).collect();
        data["inventory"] = json!(crate::graph::read_in_order(reads).await);
        done += 1;
        on_count(done);
    }
    if checks.contains(&Conflicts) {
        let (result, _) = fetch_conflicts(&client, token).await;
        data["conflicts"] = json!(summarize_conflicts(result));
        on_count(done + 1);
    }
    data["at"] = json!(Utc::now().to_rfc3339());
    data
}

/// The environment report uses the same policy rows that drive the conflict
/// card. Return them with the summary so a report only pages that endpoint once.
pub(crate) async fn fetch_glance_and_policy_health(
    access_token: &str,
    token_scopes: &[String],
    retain_devices: bool,
) -> (TenantGlance, Result<Vec<PolicyHealth>, GraphError>) {
    let client = GraphClient::new();
    let (org_result, devices_result, inventory, (conflict_result, health), activity_result, score) =
        tokio::join!(
            fetch_organization(&client, access_token),
            fetch_managed_devices(&client, access_token, DEVICE_SUMMARY_FIELDS, retain_devices),
            fetch_inventory(&client, access_token),
            fetch_conflicts(&client, access_token),
            fetch_recent_audits(access_token),
            fetch_secure_score(&client, access_token),
        );

    let devices = devices_result.devices;
    let compliance = summarize_compliance(&devices.by_compliance, devices.total);

    let policies = PolicyCounts {
        compliance_policies: pick_count(&inventory, "CompliancePolicies")
            + pick_count(&inventory, "CompliancePoliciesV2"),
        configuration_profiles: pick_count(&inventory, "SettingsCatalog"),
        device_configurations: pick_count(&inventory, "DeviceConfiguration"),
        group_policy_configurations: pick_count(&inventory, "AdministrativeTemplates"),
        endpoint_security: pick_count(&inventory, "EndpointSecurity"),
    };

    let conflicts = summarize_conflicts(conflict_result);
    let conflict_warning = conflicts.warning.clone();

    let failures = GlanceFailures {
        app_failed_device_count: None,
        compliance_error_devices: pick_compliance_bucket(&devices.by_compliance, &["error", "failed"]),
        warning: Some("App installation failure totals are not collected.".into()),
    };

    let failed_inventory: Vec<_> = inventory
        .iter()
        .filter(|item| item.error.is_some())
        .collect();
    let mut permission_warnings = Vec::new();
    let mut other_warnings = Vec::new();

    if let Some(warning) = org_result.warning {
        if warning.permission_related {
            permission_warnings.push(warning.message);
        } else {
            other_warnings.push(warning.message);
        }
    }
    if let Some(warning) = devices_result.warning {
        if warning.permission_related {
            permission_warnings.push(warning.message);
        } else {
            other_warnings.push(warning.message);
        }
    }
    if let Some(warning) = activity_result.warning.clone() {
        if activity_result.permission_related {
            permission_warnings.push(warning);
        } else {
            other_warnings.push(warning);
        }
    }
    if let Some(warning) = conflict_warning {
        other_warnings.push(warning);
    }

    for item in failed_inventory {
        let message = format_inventory_warning(item);
        if item.permission_related.unwrap_or(false) {
            permission_warnings.push(message);
        } else {
            other_warnings.push(message);
        }
    }

    let warnings = permission_warnings
        .iter()
        .chain(other_warnings.iter())
        .cloned()
        .collect::<Vec<_>>();

    let glance = TenantGlance {
        organization_name: org_result.organization_name,
        secure_score: score.0,
        secure_score_warning: score.1,
        devices,
        policies,
        inventory,
        conflicts,
        failures,
        compliance,
        recent_activity: activity_result.events,
        recent_activity_warning: activity_result.warning,
        recent_activity_permission_related: if activity_result.permission_related {
            Some(true)
        } else {
            None
        },
        drift: None,
        warnings,
        permission_warnings,
        other_warnings,
        token_scopes: token_scopes.to_vec(),
        fetched_at: Utc::now().to_rfc3339(),
    };
    (glance, health)
}

async fn fetch_secure_score(
    client: &GraphClient,
    token: &str,
) -> (Option<SecureScoreSnapshot>, Option<String>) {
    // Microsoft reports the score independently of Intune's device inventory.
    match client
        .fetch_plain::<GraphCollection<SecureScoreSnapshot>>(token, "/security/secureScores?$top=1", "v1.0")
        .await
    {
        Ok(rows) => match rows.value.into_iter().next() {
            Some(score) if score.max_score > 0.0 && score.current_score >= 0.0 => (Some(score), None),
            _ => (None, Some("Microsoft has no usable Secure Score snapshot for this tenant.".into())),
        },
        Err(error) => {
            let (message, permission_related) = format_graph_error("Secure Score", &error);
            let detail = if permission_related {
                format!("{message} Check SecurityEvents.Read.All and the account's access in Defender.")
            } else {
                message
            };
            (None, Some(detail))
        }
    }
}

struct OrganizationResult {
    organization_name: Option<String>,
    warning: Option<QueryWarning>,
}

struct DevicesResult {
    devices: DeviceSummary,
    warning: Option<QueryWarning>,
}

async fn fetch_organization(client: &GraphClient, access_token: &str) -> OrganizationResult {
    match client
        .fetch::<GraphCollection<Organization>>(
            access_token,
            "/organization?$select=displayName",
            "beta",
        )
        .await
    {
        Ok(org) => OrganizationResult {
            organization_name: org.value.first().and_then(|row| row.display_name.clone()),
            warning: None,
        },
        Err(error) => {
            let (message, permission_related) = format_graph_error("Organization", &error);
            OrganizationResult {
                organization_name: None,
                warning: Some(QueryWarning {
                    message,
                    permission_related,
                }),
            }
        }
    }
}

const DEVICE_SUMMARY_FIELDS: &[&str] = &[
    "osVersion", "complianceState", "lastSyncDateTime", "isEncrypted", "managedDeviceOwnerType", "enrolledDateTime",
];

async fn fetch_managed_devices(client: &GraphClient, access_token: &str, fields: &[&str], retain: bool) -> DevicesResult {
    let identity = if retain { "id,deviceName,userPrincipalName," } else { "" };
    let path = format!("/deviceManagement/managedDevices?$select={identity}operatingSystem,{}&$top=999", fields.join(","));
    let check_sync = fields.contains(&"lastSyncDateTime");
    let mut devices = DeviceSummary {
        enrolled_last_30_days: vec![0; 30],
        ..Default::default()
    };
    let mut releases = HashMap::new();
    let now = Utc::now();
    let threshold = now - Duration::days(STALE_DEVICE_DAYS);
    let today = now.date_naive();
    let result = client.for_each_page(access_token, &path, "beta", |page: Vec<ManagedDeviceSummary>| {
        for mut device in page {
            devices.total += 1;
            if device.operating_system.as_deref().is_some_and(|os| os.eq_ignore_ascii_case("windows")) {
                *releases.entry(windows_release(device.os_version.as_deref())).or_insert(0u32) += 1;
            }
            increment(&mut devices.by_os, device.operating_system.as_deref());
            increment(&mut devices.by_compliance, device.compliance_state.as_deref());
            increment(&mut devices.by_ownership, device.managed_device_owner_type.as_deref());
            if let Some(encrypted) = device.is_encrypted {
                devices.encryption_reported += 1;
                if encrypted { devices.encrypted += 1; }
            }
            let active = device.last_sync_date_time.as_deref()
                .and_then(|value| DateTime::parse_from_rfc3339(value).ok())
                .is_some_and(|time| time.with_timezone(&Utc) >= threshold);
            if check_sync {
                if active { devices.active += 1; } else { devices.stale += 1; }
            }
            if let Some(enrolled) = device.enrolled_date_time.as_deref()
                .and_then(|value| DateTime::parse_from_rfc3339(value).ok())
            {
                let age = (today - enrolled.with_timezone(&Utc).date_naive()).num_days();
                if (0..30).contains(&age) {
                    devices.enrolled_last_30_days[(29 - age) as usize] += 1;
                }
            }
            if retain {
                if device.device_name.trim().is_empty() { device.device_name = device.id.clone(); }
                devices.records.push(ObservedDevice { device, stale_at_collection: check_sync.then_some(!active) });
            }
        }
    }).await;
    if let Err(error) = result {
        let (message, permission_related) = format_graph_error("Devices", &error);
        return DevicesResult {
            devices: DeviceSummary::default(),
            warning: Some(QueryWarning { message, permission_related }),
        };
    }
    devices.complete = true;
    devices.windows_releases = releases.into_iter().map(|(label, count)| NamedCount { label, count }).collect();
    devices.windows_releases.sort_by(|a, b| b.count.cmp(&a.count).then_with(|| a.label.cmp(&b.label)));
    DevicesResult { devices, warning: None }
}

async fn fetch_inventory(client: &GraphClient, access_token: &str) -> Vec<InventoryCount> {
    let reads = GLANCE_OBJECT_TYPES.iter()
        .map(|object_type| count_family(client, access_token, object_type))
        .collect();
    crate::graph::read_in_order(reads).await
}

async fn count_family(
    client: &GraphClient,
    access_token: &str,
    object_type: &IntuneObjectType,
) -> InventoryCount {
    match client.count(access_token, object_type.api, "beta").await {
        Ok(count) => InventoryCount {
            id: object_type.id.into(),
            title: object_type.title.into(),
            category: object_type.category.into(),
            count,
            api: object_type.api.into(),
            error: None,
            permission_related: None,
            status: None,
            code: None,
        },
        Err(GraphError::Request {
            status,
            code,
            message,
            permission_related,
        }) => InventoryCount {
            id: object_type.id.into(),
            title: object_type.title.into(),
            category: object_type.category.into(),
            count: 0,
            api: object_type.api.into(),
            error: Some(message),
            permission_related: Some(permission_related),
            status: Some(status),
            code,
        },
        Err(error) => {
            let (message, permission_related) = format_graph_error(&object_type.title, &error);
            InventoryCount {
                id: object_type.id.into(),
                title: object_type.title.into(),
                category: object_type.category.into(),
                count: 0,
                api: object_type.api.into(),
                error: Some(message),
                permission_related: Some(permission_related),
                status: None,
                code: None,
            }
        }
    }
}

fn summarize_conflicts(conflict_result: ConflictResult) -> GlanceConflicts {
    let conflicts_to_show = conflict_result.summaries.iter().filter(|item| {
        item.device_checkins_impacted.unwrap_or(0) > 0
            || item.conflicting_device_configurations.len() >= 2
            || !item.contributing_settings.is_empty()
    });
    let conflict_items: Vec<GlanceConflictItem> = conflicts_to_show
        .enumerate()
        .map(|(index, item)| {
            let names: Vec<&str> = item
                .conflicting_device_configurations
                .iter()
                .filter_map(|policy| {
                    policy
                        .display_name
                        .as_deref()
                        .filter(|name| !name.is_empty())
                        .or(policy.id.as_deref().filter(|id| !id.is_empty()))
                })
                .collect();
            GlanceConflictItem {
                id: item
                    .id
                    .clone()
                    .unwrap_or_else(|| format!("conflict-{index}")),
                label: if names.is_empty() {
                    item.contributing_settings
                        .first()
                        .cloned()
                        .unwrap_or_else(|| "Conflict set".into())
                } else {
                    names.into_iter().take(2).collect::<Vec<_>>().join(" ↔ ")
                },
                setting_count: item.contributing_settings.len() as u32,
                contributing_settings: item.contributing_settings.clone(),
                policies: item.conflicting_device_configurations.clone(),
                policy_count: item.conflicting_device_configurations.len().max(1) as u32,
                device_checkins_impacted: item.device_checkins_impacted,
            }
        })
        .collect();

    let devices_impacted = conflict_result
        .summaries
        .iter()
        .filter_map(|item| item.device_checkins_impacted)
        .filter(|value| *value > 0)
        .sum();

    GlanceConflicts {
        summary_count: conflict_items.len() as u32,
        devices_impacted,
        items: conflict_items,
        warning: conflict_result.warning,
    }
}

async fn fetch_conflicts(
    client: &GraphClient,
    access_token: &str,
) -> (ConflictResult, Result<Vec<PolicyHealth>, GraphError>) {
    let health = fetch_configuration_policy_health(access_token).await;
    let conflicts = match &health {
        Ok(rows) => {
            let summaries = rows
                .iter()
                .filter(|row| row.has_conflict())
                .map(|row| ConflictSummary {
                    id: Some(row.policy_id.clone()),
                    contributing_settings: vec![],
                    conflicting_device_configurations: vec![GlanceConflictPolicy {
                        id: None,
                        display_name: Some(row.policy_name.clone()),
                    }],
                    device_checkins_impacted: Some(row.conflict),
                })
                .collect();
            ConflictResult {
                summaries,
                warning: None,
            }
        }
        Err(error) => {
            match client
                .fetch_all_pages::<ConflictSummary>(
                    access_token,
                    "/deviceManagement/deviceConfigurationConflictSummary?$top=20",
                    "beta", usize::MAX,
                )
                .await
            {
                Ok(response) => ConflictResult {
                    summaries: response,
                    warning: Some(format!(
                        "Settings Catalog conflict report unavailable ({error}); fell back to classic conflict summary."
                    )),
                },
                Err(fallback) => {
                    let (message, _) = format_graph_error("Conflicts", &fallback);
                    ConflictResult {
                        summaries: vec![],
                        warning: Some(format!("{error} · {message}")),
                    }
                }
            }
        }
    };
    (conflicts, health)
}

async fn fetch_recent_audits(access_token: &str) -> ActivityResult {
    match list_intune_audit_events(access_token, 20).await {
        Ok(events) => ActivityResult {
            events,
            warning: None,
            permission_related: false,
        },
        Err(error) => {
            let (message, permission_related) = format_graph_error("Intune audit", &error);
            ActivityResult {
                events: vec![],
                warning: Some(message),
                permission_related,
            }
        }
    }
}

pub async fn list_intune_audit_events(
    access_token: &str,
    max_items: usize,
) -> Result<Vec<DirectoryAuditEvent>, GraphError> {
    let client = GraphClient::new();
    let max_items = max_items.clamp(1, 500);
    let since = (Utc::now() - Duration::days(30)).format("%Y-%m-%dT00:00:00Z");
    let filter_raw = format!("activityDateTime ge {since}");
    let filter = urlencoding::encode(&filter_raw);
    let candidates = [
        format!(
            "/deviceManagement/auditEvents?$orderby=activityDateTime desc&$filter={filter}&$top=50"
        ),
        "/deviceManagement/auditEvents?$orderby=activityDateTime desc&$top=50".into(),
        "/deviceManagement/auditEvents?$top=50".into(),
    ];
    let mut last_error = None;
    for path in candidates {
        match client
            .fetch_all_pages::<IntuneAuditRow>(access_token, &path, "beta", max_items)
            .await
        {
            Ok(rows) => {
                let mut events: Vec<DirectoryAuditEvent> = rows
                    .into_iter()
                    .enumerate()
                    .map(|(index, row)| map_intune_audit_event(index, row))
                    .collect();
                events.sort_by(|left, right| right.activity_date_time.cmp(&left.activity_date_time));
                events.truncate(max_items);
                return Ok(events);
            }
            Err(error) if error.can_try_alternate_query() => last_error = Some(error),
            Err(error) => return Err(error),
        }
    }
    Err(last_error.expect("audit query attempted"))
}

fn map_intune_audit_event(index: usize, row: IntuneAuditRow) -> DirectoryAuditEvent {
    let actor = row.actor.unwrap_or(IntuneAuditActor {
        user_principal_name: None,
        application_display_name: None,
        service_principal_name: None,
    });
    DirectoryAuditEvent {
        id: row.id.unwrap_or_else(|| format!("audit-{index}")),
        activity_date_time: row.activity_date_time.unwrap_or_default(),
        activity_display_name: audit_activity_label(
            row.activity.as_deref(),
            row.display_name.as_deref(),
            row.activity_type.as_deref(),
            row.activity_operation_type.as_deref(),
        ),
        category: nonempty(row.category),
        result: nonempty(row.activity_result).map(title_case_result),
        operation_type: nonempty(row.activity_operation_type),
        actor: DirectoryAuditActor {
            display_name: None,
            user_principal_name: nonempty(actor.user_principal_name),
            app_display_name: nonempty(actor.application_display_name)
                .or_else(|| nonempty(actor.service_principal_name)),
        },
        target_resources: row
            .resources
            .iter()
            .filter_map(|resource| usable_audit_name(resource.display_name.as_deref()))
            .collect(),
        changes: row
            .resources
            .into_iter()
            .flat_map(|resource| resource.modified_properties)
            .filter_map(map_audit_change)
            .take(40)
            .collect(),
    }
}

fn map_audit_change(property: IntuneAuditProperty) -> Option<AuditPropertyChange> {
    let display_name = usable_audit_name(property.display_name.as_deref())?;
    let old_value = clip_audit_value(property.old_value);
    let new_value = clip_audit_value(property.new_value);
    if old_value.is_none() && new_value.is_none() {
        return None;
    }
    if old_value == new_value {
        return None;
    }
    Some(AuditPropertyChange {
        display_name,
        old_value,
        new_value,
    })
}

fn clip_audit_value(value: Option<String>) -> Option<String> {
    let trimmed = nonempty(value)?;
    if trimmed.eq_ignore_ascii_case("null") || trimmed == "[]" || trimmed == "{}" {
        return None;
    }
    if trimmed.len() > 400 {
        let mut clipped = trimmed.chars().take(400).collect::<String>();
        clipped.push('…');
        return Some(clipped);
    }
    Some(trimmed)
}

fn nonempty(value: Option<String>) -> Option<String> {
    value.and_then(|text| {
        let trimmed = text.trim();
        if trimmed.is_empty() {
            None
        } else {
            Some(trimmed.to_string())
        }
    })
}

fn usable_audit_name(value: Option<&str>) -> Option<String> {
    let trimmed = value?.trim();
    if trimmed.is_empty() {
        return None;
    }
    let lower = trimmed.to_ascii_lowercase();
    if lower == "unknown" || lower == "none" || lower == "null" {
        return None;
    }
    if looks_like_guid(trimmed) {
        return None;
    }
    Some(trimmed.to_string())
}

fn looks_like_guid(value: &str) -> bool {
    let bytes = value.as_bytes();
    bytes.len() == 36
        && bytes[8] == b'-'
        && bytes[13] == b'-'
        && bytes[18] == b'-'
        && bytes[23] == b'-'
        && bytes.iter().all(|byte| byte.is_ascii_hexdigit() || *byte == b'-')
}

fn audit_activity_label(
    activity: Option<&str>,
    display_name: Option<&str>,
    activity_type: Option<&str>,
    operation: Option<&str>,
) -> String {
    for candidate in [activity, display_name, activity_type] {
        if let Some(label) = usable_audit_name(candidate) {
            return label;
        }
    }
    usable_audit_name(operation).unwrap_or_else(|| "Intune change".into())
}

fn title_case_result(value: String) -> String {
    match value.to_ascii_lowercase().as_str() {
        "success" => "Success".into(),
        "failure" | "fail" | "failed" => "Failed".into(),
        "timeout" => "Timed out".into(),
        other if other.starts_with("unknown") => "Unknown".into(),
        _ => value,
    }
}

/// Windows releases by OS build. Graph reports only the build (`10.0.26100.x`),
/// so the release name comes from Microsoft's published build numbers. An
/// unlisted build is shown by number rather than guessed.
const WINDOWS_RELEASES: &[(u32, &str)] = &[
    (26200, "Windows 11 25H2"),
    (26100, "Windows 11 24H2"),
    (22631, "Windows 11 23H2"),
    (22621, "Windows 11 22H2"),
    (22000, "Windows 11 21H2"),
    (19045, "Windows 10 22H2"),
    (19044, "Windows 10 21H2"),
    (19043, "Windows 10 21H1"),
];

fn windows_release(version: Option<&str>) -> String {
    let build = version.and_then(|version| version.split('.').nth(2))
        .and_then(|build| build.parse::<u32>().ok());
    match build {
        Some(build) => WINDOWS_RELEASES.iter()
            .find(|(known, _)| *known == build)
            .map(|(_, label)| (*label).to_string())
            .unwrap_or_else(|| format!("Windows build {build}")),
        None => "Unknown build".into(),
    }
}

fn increment(counts: &mut HashMap<String, u32>, value: Option<&str>) {
    let label = value.map(str::trim).filter(|v| !v.is_empty()).unwrap_or("Unknown");
    *counts.entry(label.to_owned()).or_default() += 1;
}

fn summarize_compliance(by_compliance: &HashMap<String, u32>, total: u32) -> GlanceCompliance {
    let compliant = pick_compliance_bucket(by_compliance, &["compliant"]);
    let noncompliant = pick_compliance_bucket(by_compliance, &["noncompliant"]);
    let in_grace_period =
        pick_compliance_bucket(by_compliance, &["ingraceperiod", "inGracePeriod"]);
    let unknown = pick_compliance_bucket(by_compliance, &["unknown"]);
    let rate_percent = if total == 0 {
        None
    } else {
        Some(((compliant as f64 / total as f64) * 100.0).round() as u32)
    };
    GlanceCompliance {
        compliant,
        noncompliant,
        in_grace_period,
        unknown,
        rate_percent,
    }
}

fn pick_count(inventory: &[InventoryCount], id: &str) -> u32 {
    inventory
        .iter()
        .find(|item| item.id == id)
        .map(|item| item.count)
        .unwrap_or(0)
}

fn pick_compliance_bucket(by_compliance: &HashMap<String, u32>, keys: &[&str]) -> u32 {
    let normalized: Vec<String> = keys
        .iter()
        .map(|key| key.to_lowercase().replace(['_', ' '], ""))
        .collect();
    by_compliance
        .iter()
        .filter(|(key, _)| {
            let normalized_key = key.to_lowercase().replace(['_', ' '], "");
            normalized
                .iter()
                .any(|candidate| candidate == &normalized_key)
        })
        .map(|(_, count)| *count)
        .sum()
}

fn format_inventory_warning(item: &InventoryCount) -> String {
    let prefix = if item.permission_related.unwrap_or(false) {
        "Permission denied"
    } else {
        "Query failed"
    };
    format!(
        "{prefix} — {title}{status}{error}",
        title = item.title,
        status = item
            .status
            .map(|status| format!(" · HTTP {status}"))
            .unwrap_or_default(),
        error = item
            .error
            .as_ref()
            .map(|error| format!(" — {error}"))
            .unwrap_or_default()
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn drops_guid_audit_targets() {
        assert_eq!(
            usable_audit_name(Some("BitLocker")),
            Some("BitLocker".into())
        );
        assert_eq!(
            usable_audit_name(Some("59653ce8-3ce8-5965-e83c-6559e83c6559")),
            None
        );
        assert_eq!(usable_audit_name(Some("unknown")), None);
    }

    #[test]
    fn prefers_friendly_activity_label() {
        assert_eq!(
            audit_activity_label(
                Some("Create policy"),
                Some("deviceManagementConfigurationPolicy"),
                Some("Create"),
                Some("POST"),
            ),
            "Create policy"
        );
        assert_eq!(
            audit_activity_label(None, None, None, Some("Patch")),
            "Patch"
        );
    }
}
