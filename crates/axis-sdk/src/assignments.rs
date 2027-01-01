use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::device_recovery::annotate_scope;
use crate::graph::{GraphClient, GraphCollection, GraphError};

const GROUP_SELECT: &str = "id,displayName,groupTypes,membershipRule,membershipRuleProcessingState,mail,securityEnabled,mailEnabled";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum AssignmentTargetKind {
    AllUsers,
    AllDevices,
    Group,
    ExclusionGroup,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum AssignmentFilterMode {
    Include,
    Exclude,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum AssignmentIntent {
    Available,
    Required,
    Uninstall,
}

/// How an Entra group is populated. Dynamic user vs device is inferred from
/// `membershipRule` (`user.` vs `device.`) because Graph has no separate
/// membership-type enum on `microsoft.graph.group`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum GroupMembershipKind {
    Assigned,
    DynamicUser,
    DynamicDevice,
    Dynamic,
}

/// Membership kinds that Graph can create for an Intune assignment group.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum CreateGroupMembership {
    Assigned,
    DynamicUser,
    DynamicDevice,
}

pub const DYNAMIC_USER_RULE_TEMPLATE: &str = r#"(user.department -eq "Finance")"#;
pub const DYNAMIC_DEVICE_RULE_TEMPLATE: &str = r#"(device.deviceOSType -eq "Windows")"#;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateDirectoryGroupInput {
    pub display_name: String,
    #[serde(default)]
    pub description: Option<String>,
    pub membership: CreateGroupMembership,
    #[serde(default)]
    pub membership_rule: Option<String>,
    /// `On` (default) or `Paused` for dynamic groups.
    #[serde(default)]
    pub membership_rule_processing_state: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DirectoryGroup {
    pub id: String,
    pub display_name: String,
    #[serde(default)]
    pub can_add_devices: bool,
    pub membership: GroupMembershipKind,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub membership_rule: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mail: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AssignmentFilter {
    pub id: String,
    pub display_name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub platform: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub assignment_filter_management_type: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rule: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum RemediationScheduleKind {
    Hourly,
    #[serde(alias = "weekly", alias = "monthly")]
    Daily,
    RunOnce,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemediationScheduleDraft {
    pub kind: RemediationScheduleKind,
    pub interval: i32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub time: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub use_utc: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub date: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AssignmentDraft {
    pub target_kind: AssignmentTargetKind,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub group_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub group_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub group_membership: Option<GroupMembershipKind>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub filter_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub filter_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub filter_mode: Option<AssignmentFilterMode>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub intent: Option<AssignmentIntent>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub app_settings: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub run_remediation_script: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub run_schedule: Option<RemediationScheduleDraft>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AssignmentCapabilities {
    pub writable: bool,
    pub supports_intent: bool,
    pub supports_filters: bool,
    pub supports_schedule: bool,
    /// When false, UI must not offer All devices (enrollment restrictions are user-scoped).
    #[serde(default = "default_true")]
    pub supports_all_devices: bool,
    /// When false, UI must not offer All users (device limit restrictions are group-only).
    #[serde(default = "default_true")]
    pub supports_all_users: bool,
}

fn default_true() -> bool {
    true
}

fn is_enrollment_limit_odata(object_odata_type: Option<&str>) -> bool {
    object_odata_type
        .map(|value| {
            value
                .to_ascii_lowercase()
                .contains("deviceenrollmentlimitconfiguration")
        })
        .unwrap_or(false)
}

fn is_enrollment_status_page_odata(object_odata_type: Option<&str>) -> bool {
    object_odata_type
        .map(|value| {
            value
                .to_ascii_lowercase()
                .contains("enrollmentcompletionpageconfiguration")
        })
        .unwrap_or(false)
}

pub fn default_remediation_schedule() -> RemediationScheduleDraft {
    RemediationScheduleDraft {
        kind: RemediationScheduleKind::Daily,
        interval: 1,
        time: Some("08:00".into()),
        use_utc: Some(false),
        date: None,
    }
}

fn schedule_kind_from_odata(odata: &str) -> Option<RemediationScheduleKind> {
    if odata.contains("HourlySchedule") {
        Some(RemediationScheduleKind::Hourly)
    } else if odata.contains("DailySchedule") {
        Some(RemediationScheduleKind::Daily)
    } else if odata.contains("RunOnceSchedule") {
        Some(RemediationScheduleKind::RunOnce)
    } else {
        None
    }
}

fn schedule_odata_type(kind: RemediationScheduleKind) -> &'static str {
    match kind {
        RemediationScheduleKind::Hourly => "#microsoft.graph.deviceHealthScriptHourlySchedule",
        RemediationScheduleKind::Daily => "#microsoft.graph.deviceHealthScriptDailySchedule",
        RemediationScheduleKind::RunOnce => "#microsoft.graph.deviceHealthScriptRunOnceSchedule",
    }
}

fn schedule_uses_time(kind: RemediationScheduleKind) -> bool {
    !matches!(kind, RemediationScheduleKind::Hourly)
}

fn normalize_time_for_ui(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_ascii() && trimmed.len() >= 5 && trimmed.as_bytes().get(2) == Some(&b':') {
        trimmed[..5].to_string()
    } else {
        trimmed.to_string()
    }
}

fn normalize_time_for_graph(raw: Option<&str>) -> String {
    let trimmed = raw.unwrap_or("08:00").trim();
    if trimmed.is_empty() {
        return "08:00:00".into();
    }
    if trimmed.matches(':').count() >= 2 {
        return trimmed.to_string();
    }
    format!("{trimmed}:00")
}

fn schedule_from_graph(value: &Value) -> Option<RemediationScheduleDraft> {
    let odata = value.get("@odata.type")?.as_str()?;
    let kind = schedule_kind_from_odata(odata)?;
    let interval = value.get("interval").and_then(Value::as_i64).unwrap_or(1) as i32;
    let time = value
        .get("time")
        .and_then(Value::as_str)
        .map(normalize_time_for_ui);
    let use_utc = value.get("useUtc").and_then(Value::as_bool);
    let date = value
        .get("date")
        .and_then(Value::as_str)
        .map(str::to_string);
    Some(RemediationScheduleDraft {
        kind,
        interval,
        time,
        use_utc,
        date,
    })
}

fn schedule_interval_max(kind: RemediationScheduleKind) -> i32 {
    if kind == RemediationScheduleKind::RunOnce {
        1
    } else {
        23
    }
}

fn schedule_to_graph(schedule: &RemediationScheduleDraft) -> Value {
    let interval = schedule
        .interval
        .clamp(1, schedule_interval_max(schedule.kind));
    let mut body = json!({
        "@odata.type": schedule_odata_type(schedule.kind),
        "interval": interval,
    });
    if schedule_uses_time(schedule.kind) {
        let object = body.as_object_mut().expect("object");
        object.insert(
            "time".into(),
            json!(normalize_time_for_graph(schedule.time.as_deref())),
        );
        object.insert(
            "useUtc".into(),
            json!(schedule.use_utc.unwrap_or(false)),
        );
    }
    if schedule.kind == RemediationScheduleKind::RunOnce {
        if let Some(date) = schedule
            .date
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
        {
            body.as_object_mut()
                .expect("object")
                .insert("date".into(), json!(date));
        }
    }
    body
}

#[derive(Deserialize)]
struct GraphGroup {
    id: String,
    #[serde(rename = "securityEnabled")]
    security_enabled: Option<bool>,
    #[serde(rename = "mailEnabled")]
    mail_enabled: Option<bool>,
    #[serde(rename = "displayName")]
    display_name: String,
    #[serde(default, rename = "groupTypes")]
    group_types: Vec<String>,
    #[serde(rename = "membershipRule")]
    membership_rule: Option<String>,
    #[serde(rename = "membershipRuleProcessingState")]
    membership_rule_processing_state: Option<String>,
    #[serde(default)]
    mail: Option<String>,
}

impl From<GraphGroup> for DirectoryGroup {
    fn from(group: GraphGroup) -> Self {
        let membership = classify_group_membership(
            &group.group_types,
            group.membership_rule.as_deref(),
            group.membership_rule_processing_state.as_deref(),
        );
        DirectoryGroup {
            id: group.id,
            display_name: group.display_name,
            can_add_devices: membership == GroupMembershipKind::Assigned
                && group.security_enabled == Some(true)
                && group.mail_enabled == Some(false),
            membership,
            membership_rule: group.membership_rule,
            mail: group.mail,
        }
    }
}

pub fn classify_group_membership(
    group_types: &[String],
    membership_rule: Option<&str>,
    processing_state: Option<&str>,
) -> GroupMembershipKind {
    let rule = membership_rule.unwrap_or("").trim();
    let dynamic = group_types
        .iter()
        .any(|value| value.eq_ignore_ascii_case("DynamicMembership"))
        || !rule.is_empty()
        || processing_state
            .is_some_and(|state| !state.eq_ignore_ascii_case("None") && !state.is_empty());
    if !dynamic {
        return GroupMembershipKind::Assigned;
    }

    let lower = rule.to_ascii_lowercase();
    let user_at = lower.find("user.");
    let device_at = lower.find("device.");
    match (user_at, device_at) {
        (Some(_), None) => GroupMembershipKind::DynamicUser,
        (None, Some(_)) => GroupMembershipKind::DynamicDevice,
        (Some(user), Some(device)) => {
            if device < user {
                GroupMembershipKind::DynamicDevice
            } else {
                GroupMembershipKind::DynamicUser
            }
        }
        (None, None) => GroupMembershipKind::Dynamic,
    }
}

pub fn assignment_capabilities(kind: &str) -> AssignmentCapabilities {
    assignment_capabilities_for(kind, None)
}

/// Refine assignment UI/write rules using Graph `@odata.type` when kinds share a bucket
/// (e.g. enrollment platform vs device-limit configurations).
pub fn assignment_capabilities_for(
    kind: &str,
    object_odata_type: Option<&str>,
) -> AssignmentCapabilities {
    let mut caps = match kind {
        "configurationPolicy"
        | "compliancePolicy"
        | "deviceConfiguration"
        | "groupPolicyConfiguration"
        | "windowsUpdate:rings"
        | "windowsUpdate:feature"
        | "windowsUpdate:quality"
        | "windowsUpdate:drivers"
        | "endpointSecurityIntent"
        | "script:platform-powershell"
        | "script:platform-shell"
        | "script:compliance" => AssignmentCapabilities {
            writable: true,
            supports_intent: false,
            supports_filters: true,
            supports_schedule: false,
            supports_all_devices: true,
            supports_all_users: true,
        },
        // Intune has no assignment-filter control on deployment profiles.
        // Sending filter fields on /assign fails the call.
        "autopilotProfile" => AssignmentCapabilities {
            writable: true,
            supports_intent: false,
            supports_filters: false,
            supports_schedule: false,
            supports_all_devices: true,
            supports_all_users: true,
        },
        // Learn: policy sets take included and excluded groups; no filters on the set itself.
        "policySet" => AssignmentCapabilities {
            writable: true,
            supports_intent: false,
            supports_filters: false,
            supports_schedule: false,
            supports_all_devices: false,
            supports_all_users: false,
        },
        "script:remediation" => AssignmentCapabilities {
            writable: true,
            supports_intent: false,
            supports_filters: true,
            supports_schedule: true,
            supports_all_devices: true,
            supports_all_users: true,
        },
        "mobileApp" => AssignmentCapabilities {
            writable: true,
            supports_intent: true,
            supports_filters: true,
            supports_schedule: false,
            supports_all_devices: true,
            supports_all_users: true,
        },
        // Platform enrolment restrictions: users/groups only — not All devices.
        "enrollmentConfiguration" => AssignmentCapabilities {
            writable: true,
            supports_intent: false,
            supports_filters: true,
            supports_schedule: false,
            supports_all_devices: false,
            supports_all_users: true,
        },
        _ => AssignmentCapabilities {
            writable: false,
            supports_intent: false,
            supports_filters: true,
            supports_schedule: false,
            supports_all_devices: true,
            supports_all_users: true,
        },
    };
    if kind == "enrollmentConfiguration" && is_enrollment_limit_odata(object_odata_type) {
        // Device limit restrictions: include/exclude groups only.
        caps.supports_all_users = false;
        caps.supports_all_devices = false;
    }
    caps
}

pub fn normalize_assignment_drafts(
    kind: &str,
    drafts: &mut Vec<AssignmentDraft>,
) {
    normalize_assignment_drafts_for(kind, None, drafts);
}

pub fn normalize_assignment_drafts_for(
    kind: &str,
    object_odata_type: Option<&str>,
    drafts: &mut Vec<AssignmentDraft>,
) {
    let caps = assignment_capabilities_for(kind, object_odata_type);
    let drop_excludes = is_enrollment_status_page_odata(object_odata_type);
    drafts.retain(|draft| {
        if drop_excludes && draft.target_kind == AssignmentTargetKind::ExclusionGroup {
            return false;
        }
        match draft.target_kind {
            AssignmentTargetKind::AllDevices => caps.supports_all_devices,
            AssignmentTargetKind::AllUsers => caps.supports_all_users,
            _ => true,
        }
    });
    if !caps.supports_filters {
        for draft in drafts.iter_mut() {
            draft.filter_id = None;
            draft.filter_name = None;
            draft.filter_mode = None;
        }
    }
}

pub fn drafts_from_graph_assignments(rows: &[Value], include_intent: bool) -> Vec<AssignmentDraft> {
    rows.iter()
        .filter_map(|row| draft_from_graph_assignment(row, include_intent))
        .collect()
}

fn schedule_is_representable(raw: &Value, draft: &RemediationScheduleDraft) -> bool {
    let written = schedule_to_graph(draft);
    if raw["interval"] != written["interval"]
        || raw["@odata.type"].as_str().map(odata_type_name)
            != Some(odata_type_name(schedule_odata_type(draft.kind)))
    {
        return false;
    }
    if schedule_uses_time(draft.kind) {
        let Some(time) = raw["time"].as_str() else { return false };
        let Some((hour, minute)) = time.get(..5).and_then(|s| s.split_once(':')) else { return false };
        let suffix = time.get(5..).unwrap_or_default();
        if !hour.parse::<u8>().is_ok_and(|v| v < 24)
            || !minute.parse::<u8>().is_ok_and(|v| v < 60)
            || !(matches!(suffix, "" | ":00") || suffix.strip_prefix(":00.").is_some_and(|s| !s.is_empty() && s.bytes().all(|b| b == b'0')))
            || raw["useUtc"] != written["useUtc"]
        {
            return false;
        }
    }
    draft.kind != RemediationScheduleKind::RunOnce
        || (written["date"].is_string() && raw["date"] == written["date"])
}

/// A replacement must preserve every target and filter. Display-only conversions may skip rows.
pub fn checked_assignment_drafts(
    kind: &str,
    odata_type: Option<&str>,
    rows: &[Value],
) -> Result<Vec<AssignmentDraft>, GraphError> {
    let mut drafts = checked_assignment_targets(kind, odata_type, rows)?;
    // Reject replacements that cannot round-trip the app's assignment settings.
    if kind == "mobileApp" {
        let spec = assign_spec(kind, "", odata_type)?;
        for (index, draft) in drafts.iter_mut().enumerate() {
            let Some(raw) = draft.app_settings.as_mut() else { continue };
            if draft.intent == Some(AssignmentIntent::Available) && spec.app_settings_kind.is_some() {
                normalize_available_times(raw);
            }
            let body = build_assignment_body(draft, &spec)?;
            let preserved = draft.app_settings.as_ref().and_then(Value::as_object).is_some_and(|settings| {
                settings.iter().all(|(key, value)| {
                    value.is_null() || key.starts_with("@odata.")
                        || body["settings"].get(key) == Some(value)
                })
            });
            if !preserved {
                return Err(input_error(format!(
                    "Assignment {} has app settings this editor cannot preserve. No assignments changed.", index + 1
                )));
            }
        }
    }
    Ok(drafts)
}

/// Undo preserves the original app settings verbatim instead of rebuilding them from a draft.
pub(crate) fn checked_assignment_targets(
    kind: &str,
    odata_type: Option<&str>,
    rows: &[Value],
) -> Result<Vec<AssignmentDraft>, GraphError> {
    let caps = assignment_capabilities_for(kind, odata_type);
    let mut drafts = Vec::with_capacity(rows.len());
    for (index, row) in rows.iter().enumerate() {
        let invalid = || input_error(format!("Assignment {} cannot be replaced without losing targeting, intent or schedule data.", index + 1));
        if assignment_from_policy_set(row) {
            return Err(input_error("An assignment is inherited. Edit it on the policy set instead."));
        }
        let draft = draft_from_graph_assignment(row, caps.supports_intent).ok_or_else(invalid)?;
        let target = &row["target"];
        let ty = target["@odata.type"].as_str().map(odata_type_name).unwrap_or("");
        let group = matches!(draft.target_kind, AssignmentTargetKind::Group | AssignmentTargetKind::ExclusionGroup);
        let has_group = draft.group_id.as_deref().is_some_and(|id| !id.trim().is_empty());
        let filter = &target["deviceAndAppManagementAssignmentFilterId"];
        let mode = &target["deviceAndAppManagementAssignmentFilterType"];
        if !matches!(ty, "" | "deviceAndAppManagementAssignmentTarget" | "allLicensedUsersAssignmentTarget"
            | "allDevicesAssignmentTarget" | "groupAssignmentTarget" | "exclusionGroupAssignmentTarget")
            || (!target["@odata.type"].is_null() && !target["@odata.type"].is_string())
            || group != has_group || (!group && !target["groupId"].is_null())
            || (caps.supports_intent && !matches!(row["intent"].as_str(), Some("available" | "required" | "uninstall")))
            || (!caps.supports_intent && (!row["intent"].is_null() || !row["settings"].is_null()))
            || (!row["source"].is_null() && !row["source"].as_str().is_some_and(|source| source.eq_ignore_ascii_case("direct")))
            || (draft.target_kind == AssignmentTargetKind::ExclusionGroup && draft.run_schedule.is_some())
            || (!filter.is_null() && !filter.is_string())
            || filter.as_str().is_some_and(is_real_assignment_filter_id) != draft.filter_id.is_some()
            || draft.filter_id.is_some() != draft.filter_mode.is_some()
            || (!mode.is_null() && !matches!(mode.as_str(), Some("" | "none" | "include" | "exclude")))
            || (matches!(mode.as_str(), Some("include" | "exclude")) && draft.filter_mode.is_none())
            || draft.run_schedule.as_ref().is_some_and(|schedule| !schedule_is_representable(&row["runSchedule"], schedule))
            || (!row["runSchedule"].is_null() && draft.run_schedule.is_none())
            || (!row["runRemediationScript"].is_null() && draft.run_remediation_script.is_none())
            || (caps.supports_schedule && draft.target_kind != AssignmentTargetKind::ExclusionGroup
                && (draft.run_schedule.is_none() || draft.run_remediation_script.is_none()))
            || (!caps.supports_schedule && (draft.run_schedule.is_some() || draft.run_remediation_script.is_some()))
        {
            return Err(invalid());
        }
        drafts.push(draft);
    }
    validate_draft_targets(kind, odata_type, &drafts)?;
    Ok(drafts)
}

fn validate_draft_targets(kind: &str, odata_type: Option<&str>, drafts: &[AssignmentDraft]) -> Result<(), GraphError> {
    let caps = assignment_capabilities_for(kind, odata_type);
    if drafts.iter().any(|draft| {
        let exclusion = draft.target_kind == AssignmentTargetKind::ExclusionGroup;
        (exclusion && is_enrollment_status_page_odata(odata_type))
            || (draft.target_kind == AssignmentTargetKind::AllDevices && !caps.supports_all_devices)
            || (draft.target_kind == AssignmentTargetKind::AllUsers && !caps.supports_all_users)
            || draft.filter_id.is_some() != draft.filter_mode.is_some()
            || draft.filter_id.as_deref().is_some_and(|id| exclusion || !caps.supports_filters || !is_real_assignment_filter_id(id))
    }) {
        return Err(input_error("This policy cannot represent every assignment or filter. No assignments changed."));
    }
    Ok(())
}

fn is_real_assignment_filter_id(value: &str) -> bool {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return false;
    }
    !trimmed
        .eq_ignore_ascii_case("00000000-0000-0000-0000-000000000000")
}

fn draft_from_graph_assignment(row: &Value, include_intent: bool) -> Option<AssignmentDraft> {
    let target = row.get("target")?;
    let odata = target
        .get("@odata.type")
        .and_then(Value::as_str)
        .unwrap_or("");
    let group_id = target
        .get("groupId")
        .and_then(Value::as_str)
        .map(str::to_string);
    let filter_id = target
        .get("deviceAndAppManagementAssignmentFilterId")
        .and_then(Value::as_str)
        .filter(|value| is_real_assignment_filter_id(value))
        .map(str::to_string);
    let filter_type = target
        .get("deviceAndAppManagementAssignmentFilterType")
        .and_then(Value::as_str)
        .unwrap_or("");
    let filter_mode = match filter_type {
        "include" if filter_id.is_some() => Some(AssignmentFilterMode::Include),
        "exclude" if filter_id.is_some() => Some(AssignmentFilterMode::Exclude),
        _ => None,
    };
    let intent = if include_intent {
        match row
            .get("intent")
            .and_then(Value::as_str)
            .unwrap_or("available")
        {
            "required" => Some(AssignmentIntent::Required),
            "uninstall" => Some(AssignmentIntent::Uninstall),
            _ => Some(AssignmentIntent::Available),
        }
    } else {
        None
    };

    let app_settings = row.get("settings").filter(|v| include_intent && !v.is_null()).cloned();
    let mut draft = if odata.contains("allLicensedUsersAssignmentTarget") {
        AssignmentDraft {
            target_kind: AssignmentTargetKind::AllUsers,
            group_id: None,
            group_name: None,
            group_membership: None,
            filter_id,
            filter_name: None,
            filter_mode,
            intent,
            app_settings,
            run_remediation_script: None,
            run_schedule: None,
        }
    } else if odata.contains("allDevicesAssignmentTarget") {
        AssignmentDraft {
            target_kind: AssignmentTargetKind::AllDevices,
            group_id: None,
            group_name: None,
            group_membership: None,
            filter_id,
            filter_name: None,
            filter_mode,
            intent,
            app_settings,
            run_remediation_script: None,
            run_schedule: None,
        }
    } else if odata.contains("exclusionGroupAssignmentTarget") {
        AssignmentDraft {
            target_kind: AssignmentTargetKind::ExclusionGroup,
            group_id,
            group_name: None,
            group_membership: None,
            filter_id: None,
            filter_name: None,
            filter_mode: None,
            intent,
            app_settings,
            run_remediation_script: None,
            run_schedule: None,
        }
    } else if odata.contains("groupAssignmentTarget")
        || group_id.as_ref().is_some_and(|id| !id.trim().is_empty())
    {
        // Autopilot assignments often come back as the abstract
        // deviceAndAppManagementAssignmentTarget with a groupId and filter.
        AssignmentDraft {
            target_kind: AssignmentTargetKind::Group,
            group_id,
            group_name: None,
            group_membership: None,
            filter_id,
            filter_name: None,
            filter_mode,
            intent,
            app_settings,
            run_remediation_script: None,
            run_schedule: None,
        }
    } else {
        return None;
    };

    if draft.target_kind == AssignmentTargetKind::ExclusionGroup {
        draft.filter_id = None;
        draft.filter_mode = None;
    }

    draft.run_remediation_script = row
        .get("runRemediationScript")
        .and_then(Value::as_bool);
    draft.run_schedule = row
        .get("runSchedule")
        .and_then(schedule_from_graph);

    Some(draft)
}

/// Groups whose name matches `query`. `mail_enabled_only` keeps mail-enabled groups with assigned
/// membership (Microsoft 365, distribution and mail-enabled security groups), which is what
/// Defender for Office rules can target.
pub async fn search_directory_groups(
    access_token: &str,
    query: &str,
    mail_enabled_only: bool,
) -> Result<Vec<DirectoryGroup>, GraphError> {
    const MAIL_ENABLED: &str = "mailEnabled eq true";
    let q = query.trim();
    if q.chars().count() < 2 {
        return Ok(Vec::new());
    }
    let client = GraphClient::new();
    let search_term = q.replace('"', "");
    let search = urlencoding::encode(&format!("\"displayName:{search_term}\"")).into_owned();
    let only = if mail_enabled_only { format!("&$filter={}", urlencoding::encode(MAIL_ENABLED)) } else { String::new() };
    let search_path =
        format!("/groups?$count=true&$search={search}{only}&$select={GROUP_SELECT}&$top=25");
    let groups = match client
        .fetch::<GraphCollection<GraphGroup>>(access_token, &search_path, "v1.0")
        .await
    {
        Ok(page) => page.value,
        Err(_) => {
            let escaped = q.replace('\'', "''");
            let and_mail = if mail_enabled_only { format!(" and {MAIL_ENABLED}") } else { String::new() };
            let filter =
                urlencoding::encode(&format!("startswith(displayName,'{escaped}'){and_mail}")).into_owned();
            let fallback = format!("/groups?$filter={filter}&$select={GROUP_SELECT}&$top=25");
            client
                .fetch_plain::<GraphCollection<GraphGroup>>(access_token, &fallback, "v1.0")
                .await?
                .value
        }
    };
    Ok(sort_groups(groups)
        .into_iter()
        .filter(|group| !mail_enabled_only || (group.membership == GroupMembershipKind::Assigned && group.mail.is_some()))
        .collect())
}

/// Enumerate every group in the tenant. Pages `/groups` with a `$select` so the
/// list view can show membership type without a second call per row.
pub async fn list_directory_groups(
    access_token: &str,
) -> Result<Vec<DirectoryGroup>, GraphError> {
    let rows = GraphClient::new()
        .fetch_all_pages::<Value>(
            access_token,
            &format!("/groups?$select={GROUP_SELECT}&$top=200"),
            "v1.0",
            200,
        )
        .await
        .map_err(|error| annotate_scope(error, "Group.Read.All"))?;
    let groups: Vec<GraphGroup> = rows
        .into_iter()
        .filter_map(|row| serde_json::from_value(row).ok())
        .collect();
    Ok(sort_groups(groups))
}

pub fn sanitize_mail_nickname(raw: &str) -> String {
    raw.chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .take(64)
        .collect()
}

pub fn mail_nickname_from_display_name(display_name: &str) -> String {
    let cleaned = sanitize_mail_nickname(display_name);
    if cleaned.is_empty() {
        "group".to_string()
    } else {
        cleaned
    }
}

pub fn membership_rule_template(membership: CreateGroupMembership) -> Option<&'static str> {
    match membership {
        CreateGroupMembership::Assigned => None,
        CreateGroupMembership::DynamicUser => Some(DYNAMIC_USER_RULE_TEMPLATE),
        CreateGroupMembership::DynamicDevice => Some(DYNAMIC_DEVICE_RULE_TEMPLATE),
    }
}

fn input_error(message: impl Into<String>) -> GraphError {
    GraphError::Request {
        status: 400,
        code: Some("BadRequest".into()),
        message: message.into(),
        permission_related: false,
    }
}

fn resolved_membership_rule(
    membership: CreateGroupMembership,
    membership_rule: Option<&str>,
) -> Result<Option<String>, GraphError> {
    match membership {
        CreateGroupMembership::Assigned => Ok(None),
        CreateGroupMembership::DynamicUser | CreateGroupMembership::DynamicDevice => {
            let rule = membership_rule
                .map(str::trim)
                .filter(|value| !value.is_empty())
                .map(str::to_string)
                .or_else(|| membership_rule_template(membership).map(str::to_string))
                .ok_or_else(|| input_error("A membership rule is required for dynamic groups."))?;
            let kind =
                classify_group_membership(&["DynamicMembership".into()], Some(&rule), Some("On"));
            match (membership, kind) {
                (CreateGroupMembership::DynamicUser, GroupMembershipKind::DynamicUser) => {
                    Ok(Some(rule))
                }
                (CreateGroupMembership::DynamicDevice, GroupMembershipKind::DynamicDevice) => {
                    Ok(Some(rule))
                }
                (CreateGroupMembership::DynamicUser, _) => Err(input_error(
                    "Dynamic user groups need a user.* membership rule (for example user.department).",
                )),
                (CreateGroupMembership::DynamicDevice, _) => Err(input_error(
                    "Dynamic device groups need a device.* membership rule (for example device.deviceOSType).",
                )),
                (CreateGroupMembership::Assigned, _) => Ok(None),
            }
        }
    }
}

pub fn directory_group_create_body(input: &CreateDirectoryGroupInput) -> Result<Value, GraphError> {
    let display_name = input.display_name.trim();
    if display_name.is_empty() {
        return Err(input_error("Group name is required."));
    }
    let mail_nickname = mail_nickname_from_display_name(display_name);
    let rule = resolved_membership_rule(input.membership, input.membership_rule.as_deref())?;

    let mut body = json!({
        "displayName": display_name,
        "mailEnabled": false,
        "mailNickname": mail_nickname,
        "securityEnabled": true,
    });
    if let Some(description) = input
        .description
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        body["description"] = json!(description);
    }
    if let Some(rule) = rule {
        body["groupTypes"] = json!(["DynamicMembership"]);
        body["membershipRule"] = json!(rule);
        let paused = input
            .membership_rule_processing_state
            .as_deref()
            .is_some_and(|state| state.eq_ignore_ascii_case("paused"));
        body["membershipRuleProcessingState"] = json!(if paused { "Paused" } else { "On" });
    }
    Ok(body)
}

/// Create a security group for Intune assignment (assigned or dynamic).
pub async fn create_directory_group(
    access_token: &str,
    input: CreateDirectoryGroupInput,
) -> Result<DirectoryGroup, GraphError> {
    let body = directory_group_create_body(&input)?;
    let created: GraphGroup = GraphClient::new()
        .post(access_token, "/groups", "v1.0", &body)
        .await?;
    if created.id.is_empty() || created.display_name.is_empty() {
        return Err(input_error(
            "Group was created but Graph returned an incomplete response.",
        ));
    }
    let mut group = DirectoryGroup::from(created);
    group.membership = match input.membership {
        CreateGroupMembership::Assigned => GroupMembershipKind::Assigned,
        CreateGroupMembership::DynamicUser => GroupMembershipKind::DynamicUser,
        CreateGroupMembership::DynamicDevice => GroupMembershipKind::DynamicDevice,
    };
    group.can_add_devices = group.membership == GroupMembershipKind::Assigned;
    if group.membership != GroupMembershipKind::Assigned {
        group.membership_rule = body
            .get("membershipRule")
            .and_then(Value::as_str)
            .map(str::to_string)
            .or(group.membership_rule);
    }
    Ok(group)
}

/// A member of an Entra group — a user, device, service principal or nested group.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DirectoryGroupMember {
    pub id: String,
    pub display_name: String,
    /// `user`, `device`, `group`, `servicePrincipal`, or `unknown`.
    pub kind: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub user_principal_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub account_enabled: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub operating_system: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub device_id: Option<String>,
}

fn member_kind(odata_type: Option<&str>) -> &'static str {
    let value = odata_type.unwrap_or("").to_ascii_lowercase();
    if value.contains("user") {
        "user"
    } else if value.contains("device") {
        "device"
    } else if value.contains("serviceprincipal") {
        "servicePrincipal"
    } else if value.contains("group") {
        "group"
    } else {
        "unknown"
    }
}

fn map_group_member(raw: &Value) -> Option<DirectoryGroupMember> {
    let id = raw.get("id").and_then(Value::as_str)?.to_string();
    let display_name = raw
        .get("displayName")
        .and_then(Value::as_str)
        .unwrap_or("Untitled")
        .to_string();
    Some(DirectoryGroupMember {
        id,
        display_name,
        kind: member_kind(raw.get("@odata.type").and_then(Value::as_str)).to_string(),
        user_principal_name: raw
            .get("userPrincipalName")
            .and_then(Value::as_str)
            .map(str::to_string),
        account_enabled: raw.get("accountEnabled").and_then(Value::as_bool),
        operating_system: raw
            .get("operatingSystem")
            .and_then(Value::as_str)
            .map(str::to_string),
        device_id: raw.get("deviceId").and_then(Value::as_str).map(str::to_string),
    })
}

pub async fn search_directory_devices(
    access_token: &str,
    query: &str,
) -> Result<Vec<DirectoryGroupMember>, GraphError> {
    let query = query.trim();
    if query.chars().count() < 2 {
        return Ok(Vec::new());
    }
    let escaped = query.replace('\'', "''");
    let filter = format!("startswith(displayName,'{escaped}')");
    let path = format!(
        "/devices?$filter={}&$select=id,displayName,operatingSystem,deviceId&$top=25",
        urlencoding::encode(&filter)
    );
    let page = GraphClient::new()
        .fetch_plain::<GraphCollection<Value>>(access_token, &path, "v1.0")
        .await
        .map_err(|error| annotate_scope(error, "Device.Read.All"))?;
    Ok(page.value.iter().filter_map(map_group_member).map(|mut device| {
        device.kind = "device".into();
        device
    }).collect())
}

/// List a group's direct members. Dynamic groups resolve their own membership,
/// so this returns whatever Entra currently reports.
pub async fn list_directory_group_members(
    access_token: &str,
    group_id: &str,
) -> Result<Vec<DirectoryGroupMember>, GraphError> {
    let id = group_id.trim();
    if id.is_empty() {
        return Err(input_error("A group id is required."));
    }
    let enc = urlencoding::encode(id);
    let rows = GraphClient::new()
        .fetch_all_pages::<Value>(
            access_token,
            &format!(
                "/groups/{enc}/members?$select=id,displayName,userPrincipalName,accountEnabled,operatingSystem,deviceId&$top=200"
            ),
            "v1.0",
            200,
        )
        .await
        .map_err(|error| annotate_scope(error, "GroupMember.Read.All"))?;
    Ok(rows.iter().filter_map(map_group_member).collect())
}

/// Add a directory object to a group. Graph returns 400 when the object is
/// already a member, which callers treat as success.
pub async fn add_directory_group_member(
    access_token: &str,
    group_id: &str,
    member_id: &str,
) -> Result<(), GraphError> {
    let group = group_id.trim();
    let member = member_id.trim();
    if group.is_empty() || member.is_empty() {
        return Err(input_error("A group id and member id are required."));
    }
    let body = json!({ "@odata.id": format!("https://graph.microsoft.com/v1.0/directoryObjects/{member}") });
    GraphClient::new()
        .post_no_content(
            access_token,
            &format!("/groups/{}/members/$ref", urlencoding::encode(group)),
            "v1.0",
            &body,
        )
        .await
        .map_err(|error| annotate_scope(error, "GroupMember.ReadWrite.All"))
}

/// Remove a directory object from a group.
pub async fn remove_directory_group_member(
    access_token: &str,
    group_id: &str,
    member_id: &str,
) -> Result<(), GraphError> {
    let group = group_id.trim();
    let member = member_id.trim();
    if group.is_empty() || member.is_empty() {
        return Err(input_error("A group id and member id are required."));
    }
    GraphClient::new()
        .delete(
            access_token,
            &format!(
                "/groups/{}/members/{}/$ref",
                urlencoding::encode(group),
                urlencoding::encode(member)
            ),
            "v1.0",
        )
        .await
        .map_err(|error| annotate_scope(error, "GroupMember.ReadWrite.All"))
}

pub async fn resolve_directory_groups(
    access_token: &str,
    group_ids: &[String],
) -> Result<Vec<DirectoryGroup>, GraphError> {
    let client = GraphClient::new();
    let mut unique = Vec::new();
    for id in group_ids {
        let id = id.trim();
        if id.is_empty() {
            continue;
        }
        if !unique.iter().any(|existing: &String| existing == id) {
            unique.push(id.to_string());
        }
    }
    let mut groups = Vec::new();
    for id in unique {
        let path = format!(
            "/groups/{}?$select={GROUP_SELECT}",
            urlencoding::encode(&id)
        );
        match client
            .fetch_plain::<GraphGroup>(access_token, &path, "v1.0")
            .await
        {
            Ok(group) => groups.push(DirectoryGroup::from(group)),
            Err(_) => continue,
        }
    }
    Ok(groups)
}

pub fn apply_group_metadata(drafts: &mut [AssignmentDraft], groups: &[DirectoryGroup]) {
    for draft in drafts {
        let Some(id) = draft.group_id.as_deref() else {
            continue;
        };
        if let Some(group) = groups.iter().find(|group| group.id == id) {
            draft.group_name = Some(group.display_name.clone());
            draft.group_membership = Some(group.membership);
        }
    }
}

pub fn apply_filter_names(drafts: &mut [AssignmentDraft], filters: &[AssignmentFilter]) {
    for draft in drafts {
        let Some(id) = draft.filter_id.as_deref() else {
            continue;
        };
        if let Some(filter) = filters.iter().find(|filter| filter.id == id) {
            draft.filter_name = Some(filter.display_name.clone());
        }
    }
}

pub async fn list_assignment_filters(
    access_token: &str,
) -> Result<Vec<AssignmentFilter>, GraphError> {
    let rows = GraphClient::new()
        .fetch_all_pages::<Value>(
            access_token,
            "/deviceManagement/assignmentFilters?$select=id,displayName,platform,assignmentFilterManagementType,rule&$top=100",
            "beta",
            500,
        )
        .await?;
    let mut filters: Vec<AssignmentFilter> = rows
        .into_iter()
        .filter_map(|row| {
            let id = row.get("id")?.as_str()?.to_string();
            let display_name = row.get("displayName")?.as_str()?.to_string();
            Some(AssignmentFilter {
                id,
                display_name,
                platform: row
                    .get("platform")
                    .and_then(Value::as_str)
                    .map(str::to_string),
                assignment_filter_management_type: row
                    .get("assignmentFilterManagementType")
                    .and_then(Value::as_str)
                    .map(str::to_string),
                rule: row.get("rule").and_then(Value::as_str).map(str::to_string),
            })
        })
        .collect();
    filters.sort_by(|a, b| {
        a.display_name
            .to_lowercase()
            .cmp(&b.display_name.to_lowercase())
    });
    Ok(filters)
}

pub async fn assign_object_assignments(
    access_token: &str,
    kind: &str,
    id: &str,
    drafts: &[AssignmentDraft],
    object_odata_type: Option<&str>,
) -> Result<(), GraphError> {
    let caps = assignment_capabilities_for(kind, object_odata_type);
    if !caps.supports_all_devices
        && drafts
            .iter()
            .any(|draft| draft.target_kind == AssignmentTargetKind::AllDevices)
    {
        return Err(GraphError::Request {
            status: 400,
            code: None,
            message: "This enrollment configuration cannot be assigned to All devices.".into(),
            permission_related: false,
        });
    }
    if !caps.supports_all_users
        && drafts
            .iter()
            .any(|draft| draft.target_kind == AssignmentTargetKind::AllUsers)
    {
        return Err(GraphError::Request {
            status: 400,
            code: None,
            message: "Device limit restrictions can only be assigned to groups.".into(),
            permission_related: false,
        });
    }
    validate_draft_targets(kind, object_odata_type, drafts)?;
    // Deployment profiles have no /assign collection replace. Intune posts each
    // target to the assignments navigation: { "target": { "@odata.type", "groupId" } }.
    if kind == "autopilotProfile" {
        return assign_autopilot_profile_assignments(access_token, id, drafts).await;
    }
    let spec = assign_spec(kind, id, object_odata_type)?;
    let assignments: Vec<Value> = drafts
        .iter()
        .map(|draft| build_assignment_body(draft, &spec))
        .collect::<Result<_, _>>()?;
    let mut body = json!({ spec.collection_name: assignments });
    if kind == "policySet" {
        // The set's `update` action takes items and assignments together; no item changes here.
        body["addedPolicySetItems"] = json!([]);
        body["updatedPolicySetItems"] = json!([]);
        body["deletedPolicySetItems"] = json!([]);
    }
    GraphClient::new()
        .post_no_content(access_token, &spec.path, "beta", &body)
        .await
        .map_err(|mut error| {
            if kind == "mobileApp" {
                if let GraphError::Request { message, .. } = &mut error {
                    let app = object_odata_type.unwrap_or("unknown app type");
                    let settings = body["mobileAppAssignments"][0]["settings"]["@odata.type"]
                        .as_str().unwrap_or("no assignment settings");
                    *message = format!("POST /beta/{} ({app}, {settings}) · {message}", spec.path.trim_start_matches('/'));
                }
            }
            error
        })
}

/// Replace direct assignments on a deployment profile the way Intune does:
/// delete removed rows, then POST each new target to `/assignments`.
async fn assign_autopilot_profile_assignments(
    access_token: &str,
    profile_id: &str,
    drafts: &[AssignmentDraft],
) -> Result<(), GraphError> {
    let client = GraphClient::new();
    let enc = urlencoding::encode(profile_id);
    let collection =
        format!("/deviceManagement/windowsAutopilotDeploymentProfiles/{enc}/assignments");
    let existing: Vec<Value> = client
        .fetch_all_pages(access_token, &collection, "beta", usize::MAX)
        .await?;
    let desired: Vec<Value> = drafts
        .iter()
        .map(|draft| target_from_draft(draft, false))
        .collect::<Result<_, _>>()?;

    let direct: Vec<_> = existing.into_iter().filter(|row| !assignment_from_policy_set(row)).collect();
    checked_assignment_drafts("autopilotProfile", None, &direct)?;
    let mut removals = Vec::new();
    for row in &direct {
        if desired.iter().any(|target| assignment_targets_match(target, &row["target"])) {
            continue;
        }
        let assignment_id = row["id"].as_str().filter(|id| !id.trim().is_empty())
            .ok_or_else(|| input_error("An existing assignment is missing its ID. No assignments changed."))?;
        removals.push(assignment_id);
    }
    for assignment_id in removals {
        let enc_id = urlencoding::encode(assignment_id);
        client
            .delete(access_token, &format!("{collection}/{enc_id}"), "beta")
            .await?;
    }

    for target in &desired {
        let already = direct.iter().any(|row| assignment_targets_match(target, &row["target"]));
        if already {
            continue;
        }
        client
            .post_no_content(
                access_token,
                &collection,
                "beta",
                &json!({ "target": target }),
            )
            .await?;
    }
    Ok(())
}

pub(crate) fn assignment_from_policy_set(row: &Value) -> bool {
    row.get("source")
        .and_then(Value::as_str)
        .unwrap_or("")
        .eq_ignore_ascii_case("policySets")
}

fn assignment_targets_match(desired: &Value, current: &Value) -> bool {
    let desired_type = desired
        .get("@odata.type")
        .and_then(Value::as_str)
        .unwrap_or("");
    let current_type = current
        .get("@odata.type")
        .and_then(Value::as_str)
        .unwrap_or("");
    if !odata_type_name(desired_type).eq_ignore_ascii_case(odata_type_name(current_type)) {
        return false;
    }
    let desired_group = desired.get("groupId").and_then(Value::as_str).unwrap_or("");
    let current_group = current.get("groupId").and_then(Value::as_str).unwrap_or("");
    desired_group.eq_ignore_ascii_case(current_group)
}

fn odata_type_name(value: &str) -> &str {
    value
        .rsplit('.')
        .next()
        .unwrap_or(value)
        .trim_start_matches('#')
}

struct AssignSpec {
    path: String,
    collection_name: &'static str,
    assignment_odata: &'static str,
    include_intent: bool,
    include_filters: bool,
    remediation: bool,
    app_settings_kind: Option<&'static str>,
}

fn assign_spec(
    kind: &str,
    id: &str,
    object_odata_type: Option<&str>,
) -> Result<AssignSpec, GraphError> {
    let enc = urlencoding::encode(id).into_owned();
    Ok(match kind {
        // Graph beta: POST policySets/{id}/update replaces the set's assignments.
        "policySet" => AssignSpec {
            path: format!("/deviceAppManagement/policySets/{enc}/update"),
            collection_name: "assignments",
            assignment_odata: "#microsoft.graph.policySetAssignment",
            include_intent: false,
            include_filters: false,
            remediation: false,
            app_settings_kind: None,
        },
        "configurationPolicy" => AssignSpec {
            path: format!("/deviceManagement/configurationPolicies/{enc}/assign"),
            collection_name: "assignments",
            assignment_odata: "#microsoft.graph.deviceManagementConfigurationPolicyAssignment",
            include_intent: false,
            include_filters: true,
            remediation: false,
            app_settings_kind: None,
        },
        "compliancePolicy" => AssignSpec {
            path: format!("/deviceManagement/deviceCompliancePolicies/{enc}/assign"),
            collection_name: "assignments",
            assignment_odata: "#microsoft.graph.deviceCompliancePolicyAssignment",
            include_intent: false,
            include_filters: true,
            remediation: false,
            app_settings_kind: None,
        },
        "deviceConfiguration" | "windowsUpdate:rings" => AssignSpec {
            path: format!("/deviceManagement/deviceConfigurations/{enc}/assign"),
            collection_name: "assignments",
            assignment_odata: "#microsoft.graph.deviceConfigurationAssignment",
            include_intent: false,
            include_filters: true,
            remediation: false,
            app_settings_kind: None,
        },
        "groupPolicyConfiguration" => AssignSpec {
            path: format!("/deviceManagement/groupPolicyConfigurations/{enc}/assign"),
            collection_name: "assignments",
            assignment_odata: "#microsoft.graph.groupPolicyConfigurationAssignment",
            include_intent: false,
            include_filters: true,
            remediation: false,
            app_settings_kind: None,
        },
        "mobileApp" => AssignSpec {
            path: format!("/deviceAppManagement/mobileApps/{enc}/assign"),
            collection_name: "mobileAppAssignments",
            assignment_odata: "#microsoft.graph.mobileAppAssignment",
            include_intent: true,
            include_filters: true,
            remediation: false,
            // Each Windows app type has its own settings type (Graph beta $metadata); other apps take none.
            app_settings_kind: match object_odata_type
                .map(|value| value.trim_start_matches('#').trim_start_matches("microsoft.graph.").to_ascii_lowercase())
                .as_deref()
            {
                Some("wingetapp") => Some("winget"),
                Some("win32lobapp") => Some("win32"),
                Some("win32catalogapp") => Some("win32Catalog"),
                Some("windowsautoupdatecatalogapp") => Some("autoUpdateCatalog"),
                _ => None,
            },
        },
        "script:platform-powershell" | "script:platform-shell" => AssignSpec {
            path: format!(
                "/deviceManagement/{}{enc}/assign",
                if kind.ends_with("shell") {
                    "deviceShellScripts/"
                } else {
                    "deviceManagementScripts/"
                }
            ),
            collection_name: "deviceManagementScriptAssignments",
            assignment_odata: "#microsoft.graph.deviceManagementScriptAssignment",
            include_intent: false,
            include_filters: true,
            remediation: false,
            app_settings_kind: None,
        },
        "script:remediation" => AssignSpec {
            path: format!("/deviceManagement/deviceHealthScripts/{enc}/assign"),
            collection_name: "deviceHealthScriptAssignments",
            assignment_odata: "#microsoft.graph.deviceHealthScriptAssignment",
            include_intent: false,
            include_filters: true,
            remediation: true,
            app_settings_kind: None,
        },
        "enrollmentConfiguration" => AssignSpec {
            path: format!("/deviceManagement/deviceEnrollmentConfigurations/{enc}/assign"),
            collection_name: "enrollmentConfigurationAssignments",
            assignment_odata: "#microsoft.graph.enrollmentConfigurationAssignment",
            include_intent: false,
            include_filters: true,
            remediation: false,
            app_settings_kind: None,
        },
        "autopilotProfile" => AssignSpec {
            path: format!("/deviceManagement/windowsAutopilotDeploymentProfiles/{enc}/assign"),
            collection_name: "assignments",
            assignment_odata: "#microsoft.graph.windowsAutopilotDeploymentProfileAssignment",
            include_intent: false,
            include_filters: false,
            remediation: false,
            app_settings_kind: None,
        },
        "windowsUpdate:feature" => AssignSpec {
            path: format!("/deviceManagement/windowsFeatureUpdateProfiles/{enc}/assign"),
            collection_name: "assignments",
            assignment_odata: "#microsoft.graph.windowsFeatureUpdateProfileAssignment",
            include_intent: false,
            include_filters: true,
            remediation: false,
            app_settings_kind: None,
        },
        "windowsUpdate:quality" => AssignSpec {
            path: format!("/deviceManagement/windowsQualityUpdateProfiles/{enc}/assign"),
            collection_name: "assignments",
            assignment_odata: "#microsoft.graph.windowsQualityUpdateProfileAssignment",
            include_intent: false,
            include_filters: true,
            remediation: false,
            app_settings_kind: None,
        },
        "windowsUpdate:drivers" => AssignSpec {
            path: format!("/deviceManagement/windowsDriverUpdateProfiles/{enc}/assign"),
            collection_name: "assignments",
            assignment_odata: "#microsoft.graph.windowsDriverUpdateProfileAssignment",
            include_intent: false,
            include_filters: true,
            remediation: false,
            app_settings_kind: None,
        },
        "endpointSecurityIntent" => AssignSpec {
            path: format!("/deviceManagement/intents/{enc}/assign"),
            collection_name: "assignments",
            assignment_odata: "#microsoft.graph.deviceManagementIntentAssignment",
            include_intent: false,
            include_filters: true,
            remediation: false,
            app_settings_kind: None,
        },
        "script:compliance" => AssignSpec {
            path: format!("/deviceManagement/deviceComplianceScripts/{enc}/assign"),
            collection_name: "deviceComplianceScriptAssignments",
            assignment_odata: "#microsoft.graph.deviceComplianceScriptAssignment",
            include_intent: false,
            include_filters: true,
            remediation: false,
            app_settings_kind: None,
        },
        other => {
            return Err(GraphError::Request {
                status: 400,
                code: None,
                message: format!("Assignment writes are not wired for kind: {other}"),
                permission_related: false,
            });
        }
    })
}

// Graph can return these fields on read but rejects them on Available writes.
pub(crate) fn normalize_available_times(settings: &mut Value) {
    let Some(fields) = settings.as_object_mut() else { return };
    if let Some(time) = fields.get_mut("installTimeSettings") {
        if let Some(values) = time.as_object_mut() {
            values.remove("useLocalTime");
            values.remove("deadlineDateTime");
            if values.iter().any(|(key, value)| !key.starts_with("@odata.") && !value.is_null()) {
                return;
            }
        } else if !time.is_null() {
            return;
        }
        fields.remove("installTimeSettings");
    }
}

fn validate_app_settings(settings: &Value) -> Result<(), GraphError> {
    let time = &settings["installTimeSettings"];
    if !time.is_null() {
        if !time.is_object() || (!time["useLocalTime"].is_null() && !time["useLocalTime"].is_boolean()) {
            return Err(input_error("Invalid app installation time settings."));
        }
        let parse = |key: &str| {
            if time[key].is_null() {
                return Ok(None);
            }
            time[key].as_str().and_then(|s| chrono::DateTime::parse_from_rfc3339(s).ok())
                .map(Some).ok_or_else(|| input_error("Invalid app assignment date."))
        };
        if let (Some(start), Some(end)) = (parse("startDateTime")?, parse("deadlineDateTime")?) {
            if start > end {
                return Err(input_error("The deadline cannot be earlier than availability."));
            }
        }
    }
    let restart = &settings["restartSettings"];
    if !restart.is_null() {
        let grace = restart["gracePeriodInMinutes"].as_u64().unwrap_or(0);
        if !(1..=20160).contains(&grace) {
            return Err(input_error("Restart grace must be 1 to 20,160 minutes."));
        }
        for key in ["countdownDisplayBeforeRestartInMinutes", "restartNotificationSnoozeDurationInMinutes"] {
            if !restart[key].is_null() && !restart[key].as_u64().is_some_and(|n| n <= grace) {
                return Err(input_error("Restart countdown and snooze must fit within the grace period."));
            }
        }
    }
    Ok(())
}

fn build_assignment_body(draft: &AssignmentDraft, spec: &AssignSpec) -> Result<Value, GraphError> {
    let mut body = json!({
        "@odata.type": spec.assignment_odata,
        "target": target_from_draft(draft, spec.include_filters)?,
    });
    if spec.include_intent {
        let intent = draft.intent.unwrap_or(AssignmentIntent::Available);
        let intent = match intent {
            AssignmentIntent::Required => "required",
            AssignmentIntent::Uninstall => "uninstall",
            AssignmentIntent::Available => "available",
        };
        body.as_object_mut()
            .expect("object")
            .insert("intent".into(), json!(intent));
        let mut settings = match spec.app_settings_kind {
            Some("winget") => json!({
                "@odata.type": "#microsoft.graph.winGetAppAssignmentSettings",
                "notifications": "showAll",
            }),
            Some("win32") => json!({
                "@odata.type": "#microsoft.graph.win32LobAppAssignmentSettings",
                "notifications": "showAll",
                "deliveryOptimizationPriority": "notConfigured",
            }),
            Some("win32Catalog") => json!({
                "@odata.type": "#microsoft.graph.win32CatalogAppAssignmentSettings",
                "notifications": "showAll",
                "deliveryOptimizationPriority": "notConfigured",
            }),
            Some("autoUpdateCatalog") => json!({
                "@odata.type": "#microsoft.graph.windowsAutoUpdateCatalogAppAssignmentSettings",
                "notificationType": "showAll",
                "deliveryOptimizationPriority": "notConfigured",
            }),
            _ => Value::Null,
        };
        if let Some(raw) = &draft.app_settings {
            let fields = raw.as_object().ok_or_else(|| input_error("Invalid app assignment settings."))?;
            if let Some(defaults) = settings.as_object_mut() {
                if let Some(ty) = fields.get("@odata.type") {
                    if ty.as_str().map(odata_type_name) != defaults["@odata.type"].as_str().map(odata_type_name) {
                        return Err(input_error("Assignment settings do not match the app type."));
                    }
                }
                for (key, value) in fields {
                    if !key.starts_with("@odata.") {
                        defaults.insert(key.clone(), value.clone());
                    }
                }
            } else if fields.values().any(|value| !value.is_null()) {
                return Err(input_error("Unsupported app assignment settings."));
            }
        }
        if !settings.is_null() {
            if intent == "available" {
                normalize_available_times(&mut settings);
            }
            validate_app_settings(&settings)?;
            body.as_object_mut()
                .expect("object")
                .insert("settings".into(), settings);
        }
    }
    if spec.remediation && draft.target_kind != AssignmentTargetKind::ExclusionGroup {
        let object = body.as_object_mut().expect("object");
        object.insert(
            "runRemediationScript".into(),
            json!(draft.run_remediation_script.unwrap_or(true)),
        );
        let schedule = draft
            .run_schedule
            .as_ref()
            .cloned()
            .unwrap_or_else(default_remediation_schedule);
        object.insert("runSchedule".into(), schedule_to_graph(&schedule));
    }
    Ok(body)
}

fn target_from_draft(draft: &AssignmentDraft, include_filters: bool) -> Result<Value, GraphError> {
    let mut target = match draft.target_kind {
        AssignmentTargetKind::AllUsers => json!({
            "@odata.type": "#microsoft.graph.allLicensedUsersAssignmentTarget",
        }),
        AssignmentTargetKind::AllDevices => json!({
            "@odata.type": "#microsoft.graph.allDevicesAssignmentTarget",
        }),
        AssignmentTargetKind::ExclusionGroup => {
            let group_id = draft
                .group_id
                .as_deref()
                .filter(|value| !value.is_empty())
                .ok_or_else(|| GraphError::Request {
                    status: 400,
                    code: None,
                    message: "Exclusion group requires a group id.".into(),
                    permission_related: false,
                })?;
            json!({
                "@odata.type": "#microsoft.graph.exclusionGroupAssignmentTarget",
                "groupId": group_id,
            })
        }
        AssignmentTargetKind::Group => {
            let group_id = draft
                .group_id
                .as_deref()
                .filter(|value| !value.is_empty())
                .ok_or_else(|| GraphError::Request {
                    status: 400,
                    code: None,
                    message: "Group assignment requires a group id.".into(),
                    permission_related: false,
                })?;
            json!({
                "@odata.type": "#microsoft.graph.groupAssignmentTarget",
                "groupId": group_id,
            })
        }
    };
    if include_filters {
        let object = target.as_object_mut().expect("object");
        let (filter_id, filter_type) = if draft.target_kind == AssignmentTargetKind::ExclusionGroup
        {
            (Value::Null, "none")
        } else {
            filter_fields(draft)
        };
        object.insert("deviceAndAppManagementAssignmentFilterId".into(), filter_id);
        object.insert(
            "deviceAndAppManagementAssignmentFilterType".into(),
            json!(filter_type),
        );
    }
    Ok(target)
}

fn filter_fields(draft: &AssignmentDraft) -> (Value, &'static str) {
    if draft.target_kind == AssignmentTargetKind::ExclusionGroup || draft.filter_id.is_none() {
        return (Value::Null, "none");
    }
    let mode = match draft.filter_mode.unwrap_or(AssignmentFilterMode::Include) {
        AssignmentFilterMode::Exclude => "exclude",
        AssignmentFilterMode::Include => "include",
    };
    (json!(draft.filter_id.clone()), mode)
}

fn sort_groups(groups: Vec<GraphGroup>) -> Vec<DirectoryGroup> {
    let mut mapped: Vec<DirectoryGroup> = groups
        .into_iter()
        .filter(|group| !group.id.is_empty() && !group.display_name.is_empty())
        .map(DirectoryGroup::from)
        .collect();
    mapped.sort_by(|a, b| {
        a.display_name
            .to_lowercase()
            .cmp(&b.display_name.to_lowercase())
    });
    mapped
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn assigned_when_no_dynamic_markers() {
        assert_eq!(
            classify_group_membership(&["Unified".into()], None, None),
            GroupMembershipKind::Assigned
        );
    }

    #[test]
    fn dynamic_user_from_rule() {
        assert_eq!(
            classify_group_membership(
                &["DynamicMembership".into()],
                Some(r#"(user.department -eq "Finance")"#),
                Some("On"),
            ),
            GroupMembershipKind::DynamicUser
        );
    }

    #[test]
    fn dynamic_device_from_rule() {
        assert_eq!(
            classify_group_membership(
                &["DynamicMembership".into()],
                Some(r#"(device.deviceOSType -eq "Windows")"#),
                Some("On"),
            ),
            GroupMembershipKind::DynamicDevice
        );
    }

    #[test]
    fn dynamic_unknown_without_user_or_device_token() {
        assert_eq!(
            classify_group_membership(
                &["DynamicMembership".into()],
                Some("(true -eq true)"),
                Some("On"),
            ),
            GroupMembershipKind::Dynamic
        );
    }

    #[test]
    fn parse_ignores_null_assignment_filter_guid() {
        let rows = vec![json!({
            "target": {
                "@odata.type": "#microsoft.graph.groupAssignmentTarget",
                "groupId": "g1",
                "deviceAndAppManagementAssignmentFilterId": "00000000-0000-0000-0000-000000000000",
                "deviceAndAppManagementAssignmentFilterType": "include"
            }
        })];
        let drafts = drafts_from_graph_assignments(&rows, false);
        assert_eq!(drafts.len(), 1);
        assert!(drafts[0].filter_id.is_none());
        assert!(drafts[0].filter_mode.is_none());
    }

    #[test]
    fn parse_include_group_and_all_users() {
        let rows = vec![
            json!({
                "target": {
                    "@odata.type": "#microsoft.graph.allLicensedUsersAssignmentTarget",
                    "deviceAndAppManagementAssignmentFilterId": "filter-1",
                    "deviceAndAppManagementAssignmentFilterType": "include"
                }
            }),
            json!({
                "target": {
                    "@odata.type": "#microsoft.graph.groupAssignmentTarget",
                    "groupId": "g1"
                }
            }),
            json!({
                "target": {
                    "@odata.type": "#microsoft.graph.exclusionGroupAssignmentTarget",
                    "groupId": "g2",
                    "deviceAndAppManagementAssignmentFilterId": "should-ignore"
                }
            }),
        ];
        let drafts = drafts_from_graph_assignments(&rows, false);
        assert_eq!(drafts.len(), 3);
        assert_eq!(drafts[0].target_kind, AssignmentTargetKind::AllUsers);
        assert_eq!(drafts[0].filter_id.as_deref(), Some("filter-1"));
        assert_eq!(drafts[1].target_kind, AssignmentTargetKind::Group);
        assert_eq!(drafts[1].group_id.as_deref(), Some("g1"));
        assert_eq!(drafts[2].target_kind, AssignmentTargetKind::ExclusionGroup);
        assert!(drafts[2].filter_id.is_none());
    }

    #[test]
    fn configuration_policy_is_writable() {
        let caps = assignment_capabilities("configurationPolicy");
        assert!(caps.writable);
        assert!(!caps.supports_intent);
        assert!(caps.supports_all_devices);
    }

    #[test]
    fn enrollment_configuration_assignments_are_user_scoped() {
        let caps = assignment_capabilities("enrollmentConfiguration");
        assert!(caps.writable);
        assert!(!caps.supports_all_devices);
        assert!(caps.supports_all_users);
        let spec = assign_spec("enrollmentConfiguration", "x_SinglePlatformRestriction", None)
            .unwrap();
        assert_eq!(spec.collection_name, "enrollmentConfigurationAssignments");
        assert!(spec.path.contains("/deviceEnrollmentConfigurations/"));
        let body = build_assignment_body(
            &AssignmentDraft {
                target_kind: AssignmentTargetKind::AllUsers,
                group_id: None,
                group_name: None,
                group_membership: None,
                filter_id: None,
                filter_name: None,
                filter_mode: None,
                intent: None,
                app_settings: None,
                run_remediation_script: None,
                run_schedule: None,
            },
            &spec,
        )
        .unwrap();
        assert_eq!(
            body["@odata.type"],
            "#microsoft.graph.enrollmentConfigurationAssignment"
        );
        assert_eq!(
            body["target"]["@odata.type"],
            "#microsoft.graph.allLicensedUsersAssignmentTarget"
        );
    }

    #[test]
    fn enrollment_limit_assignments_are_group_only() {
        let caps = assignment_capabilities_for(
            "enrollmentConfiguration",
            Some("#microsoft.graph.deviceEnrollmentLimitConfiguration"),
        );
        assert!(caps.writable);
        assert!(!caps.supports_all_devices);
        assert!(!caps.supports_all_users);

        let mut drafts = vec![
            AssignmentDraft {
                target_kind: AssignmentTargetKind::AllUsers,
                group_id: None,
                group_name: None,
                group_membership: None,
                filter_id: None,
                filter_name: None,
                filter_mode: None,
                intent: None,
                app_settings: None,
                run_remediation_script: None,
                run_schedule: None,
            },
            AssignmentDraft {
                target_kind: AssignmentTargetKind::AllDevices,
                group_id: None,
                group_name: None,
                group_membership: None,
                filter_id: None,
                filter_name: None,
                filter_mode: None,
                intent: None,
                app_settings: None,
                run_remediation_script: None,
                run_schedule: None,
            },
            AssignmentDraft {
                target_kind: AssignmentTargetKind::Group,
                group_id: Some("g1".into()),
                group_name: Some("Pilots".into()),
                group_membership: None,
                filter_id: None,
                filter_name: None,
                filter_mode: None,
                intent: None,
                app_settings: None,
                run_remediation_script: None,
                run_schedule: None,
            },
        ];
        normalize_assignment_drafts_for(
            "enrollmentConfiguration",
            Some("#microsoft.graph.deviceEnrollmentLimitConfiguration"),
            &mut drafts,
        );
        assert_eq!(drafts.len(), 1);
        assert_eq!(drafts[0].target_kind, AssignmentTargetKind::Group);
    }

    #[test]
    fn normalize_assignment_drafts_strips_all_devices_for_enrollment() {
        let mut drafts = vec![
            AssignmentDraft {
                target_kind: AssignmentTargetKind::AllDevices,
                group_id: None,
                group_name: None,
                group_membership: None,
                filter_id: None,
                filter_name: None,
                filter_mode: None,
                intent: None,
                app_settings: None,
                run_remediation_script: None,
                run_schedule: None,
            },
            AssignmentDraft {
                target_kind: AssignmentTargetKind::AllUsers,
                group_id: None,
                group_name: None,
                group_membership: None,
                filter_id: None,
                filter_name: None,
                filter_mode: None,
                intent: None,
                app_settings: None,
                run_remediation_script: None,
                run_schedule: None,
            },
        ];
        normalize_assignment_drafts("enrollmentConfiguration", &mut drafts);
        assert_eq!(drafts.len(), 1);
        assert_eq!(drafts[0].target_kind, AssignmentTargetKind::AllUsers);
    }

    #[test]
    fn assigned_create_body_is_security_group() {
        let body = directory_group_create_body(&CreateDirectoryGroupInput {
            display_name: "  Contoso pilots  ".into(),
            description: Some("Pilot ring".into()),
            membership: CreateGroupMembership::Assigned,
            membership_rule: Some("ignored".into()),
            membership_rule_processing_state: None,
        })
        .unwrap();
        assert_eq!(body["displayName"], "Contoso pilots");
        assert_eq!(body["mailNickname"], "Contosopilots");
        assert_eq!(body["mailEnabled"], false);
        assert_eq!(body["securityEnabled"], true);
        assert_eq!(body["description"], "Pilot ring");
        assert!(body.get("groupTypes").is_none());
        assert!(body.get("membershipRule").is_none());
    }

    #[test]
    fn create_body_derives_mail_nickname_fallback() {
        let body = directory_group_create_body(&CreateDirectoryGroupInput {
            display_name: " — ".into(),
            description: None,
            membership: CreateGroupMembership::Assigned,
            membership_rule: None,
            membership_rule_processing_state: None,
        })
        .unwrap();
        assert_eq!(body["mailNickname"], "group");
    }

    #[test]
    fn dynamic_user_create_uses_user_template() {
        let body = directory_group_create_body(&CreateDirectoryGroupInput {
            display_name: "Finance users".into(),
            description: None,
            membership: CreateGroupMembership::DynamicUser,
            membership_rule: None,
            membership_rule_processing_state: None,
        })
        .unwrap();
        assert_eq!(body["groupTypes"], json!(["DynamicMembership"]));
        assert_eq!(body["membershipRule"], DYNAMIC_USER_RULE_TEMPLATE);
        assert_eq!(body["membershipRuleProcessingState"], "On");
    }

    #[test]
    fn remediation_capabilities_support_schedule() {
        let caps = assignment_capabilities("script:remediation");
        assert!(caps.supports_schedule);
        assert!(
            !assignment_capabilities("script:platform-powershell").supports_schedule
        );
    }

    #[test]
    fn parse_remediation_schedule_from_assignment() {
        let rows = vec![json!({
            "target": {
                "@odata.type": "#microsoft.graph.groupAssignmentTarget",
                "groupId": "g1"
            },
            "runRemediationScript": false,
            "runSchedule": {
                "@odata.type": "#microsoft.graph.deviceHealthScriptDailySchedule",
                "interval": 7,
                "useUtc": true,
                "time": "14:30:00.0000000"
            }
        })];
        let drafts = drafts_from_graph_assignments(&rows, false);
        assert_eq!(drafts.len(), 1);
        assert_eq!(drafts[0].run_remediation_script, Some(false));
        let schedule = drafts[0].run_schedule.as_ref().unwrap();
        assert_eq!(schedule.kind, RemediationScheduleKind::Daily);
        assert_eq!(schedule.interval, 7);
        assert_eq!(schedule.time.as_deref(), Some("14:30"));
        assert_eq!(schedule.use_utc, Some(true));
    }

    #[test]
    fn parse_hourly_and_run_once_schedules() {
        let hourly = drafts_from_graph_assignments(
            &[json!({
                "target": {
                    "@odata.type": "#microsoft.graph.allDevicesAssignmentTarget"
                },
                "runSchedule": {
                    "@odata.type": "#microsoft.graph.deviceHealthScriptHourlySchedule",
                    "interval": 4
                }
            })],
            false,
        );
        assert_eq!(
            hourly[0].run_schedule.as_ref().unwrap().kind,
            RemediationScheduleKind::Hourly
        );

        let once = drafts_from_graph_assignments(
            &[json!({
                "target": {
                    "@odata.type": "#microsoft.graph.allDevicesAssignmentTarget"
                },
                "runSchedule": {
                    "@odata.type": "#microsoft.graph.deviceHealthScriptRunOnceSchedule",
                    "interval": 1,
                    "useUtc": false,
                    "time": "09:15:00",
                    "date": "2026-08-28"
                }
            })],
            false,
        );
        let schedule = once[0].run_schedule.as_ref().unwrap();
        assert_eq!(schedule.kind, RemediationScheduleKind::RunOnce);
        assert_eq!(schedule.date.as_deref(), Some("2026-08-28"));
    }
}

/// Every group as raw Graph JSON, for bulk export (dynamic rules and processing state included).
pub async fn export_directory_groups(access_token: &str) -> Result<Vec<Value>, GraphError> {
    GraphClient::new()
        .fetch_all_pages(
            access_token,
            "/groups?$select=id,displayName,description,mailNickname,groupTypes,securityEnabled,mailEnabled,membershipRule,membershipRuleProcessingState,createdDateTime&$top=999",
            "beta",
            20000,
        )
        .await
        .map_err(|error| annotate_scope(error, "Group.Read.All"))
}
