use chrono::Utc;
use serde::{de::DeserializeOwned, Deserialize, Deserializer, Serialize};

use crate::graph::{GraphClient, GraphError};

pub const INVENTORY_LIST_MAX: usize = 500;

/// Scripts expose `version` as a string; enrollment configs use a numeric `version`.
fn deserialize_optional_stringish<'de, D>(deserializer: D) -> Result<Option<String>, D::Error>
where
    D: Deserializer<'de>,
{
    let value = Option::<serde_json::Value>::deserialize(deserializer)?;
    Ok(match value {
        None | Some(serde_json::Value::Null) => None,
        Some(serde_json::Value::String(s)) => Some(s),
        Some(serde_json::Value::Number(n)) => Some(n.to_string()),
        Some(serde_json::Value::Bool(b)) => Some(b.to_string()),
        Some(other) => Some(other.to_string()),
    })
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RoleCoverage {
    pub schedules: bool,
    pub eligibility: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InventoryList<T> {
    pub items: Vec<T>,
    pub truncated: bool,
    pub fetched_at: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub warning: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub role_coverage: Option<RoleCoverage>,
}

impl<T> InventoryList<T> {
    pub fn from_items(mut items: Vec<T>) -> Self {
        let truncated = items.len() > INVENTORY_LIST_MAX;
        if truncated {
            items.truncate(INVENTORY_LIST_MAX);
        }
        Self {
            items,
            truncated,
            fetched_at: Utc::now().to_rfc3339(),
            warning: None,
            role_coverage: None,
        }
    }

    pub fn empty_now() -> Self {
        Self {
            items: vec![],
            truncated: false,
            fetched_at: Utc::now().to_rfc3339(),
            warning: None,
            role_coverage: None,
        }
    }

    /// Keep usable families visible, but do not cache a partial response as a successful read.
    fn combined(items: Vec<T>, failures: Vec<(&str, GraphError)>) -> Result<Self, GraphError> {
        let mut list = Self::from_items(items);
        if list.items.is_empty() {
            if let Some((_, error)) = failures.into_iter().next() {
                return Err(error);
            }
        } else if !failures.is_empty() {
            list.warning = Some(failures.into_iter()
                .map(|(kind, error)| format!("{kind}: {error}"))
                .collect::<Vec<_>>()
                .join(" "));
        }
        Ok(list)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MobileAppSummary {
    pub id: String,
    pub display_name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub publisher: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub display_version: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub file_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub publishing_state: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub is_assigned: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub odata_type: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub package_identifier: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_modified_date_time: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub kind: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub platform: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub app_kind: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub app_type_label: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogPolicySummary {
    pub id: String,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub platforms: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub technologies: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub setting_count: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub created_date_time: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_modified_date_time: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub is_assigned: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub template_family: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub template_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub template_display_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub odata_type: Option<String>,
    /// Enrollment configs: Graph `priority` (lower applies first).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub priority: Option<i32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TenantScriptSummary {
    pub id: String,
    pub kind: String,
    pub display_name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub file_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub run_as_account: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub publisher: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub version: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub is_global_script: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub created_date_time: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_modified_date_time: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub assignment_count: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutopilotDevice {
    pub id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub serial_number: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub group_tag: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub manufacturer: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub model: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub enrollment_state: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_contacted_date_time: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub user_principal_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub display_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub azure_active_directory_device_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub managed_device_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub deployment_profile_assignment_status: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutopilotProfile {
    pub id: String,
    pub display_name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub created_date_time: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_modified_date_time: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub device_join_type: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub odata_type: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub device_name_template: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppProtectionPolicy {
    pub id: String,
    pub display_name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub odata_type: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_modified_date_time: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PolicySetSummary {
    pub id: String,
    pub display_name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub status: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error_code: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub created_date_time: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_modified_date_time: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowsUpdatePolicy {
    pub id: String,
    pub family: String,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub created_date_time: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_modified_date_time: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub odata_type: Option<String>,
    /// Pause and uninstall state, for rings only.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ring_state: Option<crate::windows_update::RingUpdateState>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct GraphNamed {
    id: Option<String>,
    // Windows Update ring pause and uninstall state; absent on other objects.
    #[serde(default)]
    quality_updates_paused: Option<bool>,
    #[serde(default)]
    feature_updates_paused: Option<bool>,
    #[serde(default)]
    quality_updates_pause_expiry_date_time: Option<String>,
    #[serde(default)]
    feature_updates_pause_expiry_date_time: Option<String>,
    #[serde(default)]
    quality_updates_will_be_rolled_back: Option<bool>,
    #[serde(default)]
    feature_updates_will_be_rolled_back: Option<bool>,
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    display_name: Option<String>,
    #[serde(default)]
    description: Option<String>,
    #[serde(default)]
    platforms: Option<String>,
    #[serde(default)]
    technologies: Option<String>,
    #[serde(default)]
    setting_count: Option<u32>,
    #[serde(default)]
    created_date_time: Option<String>,
    #[serde(default)]
    last_modified_date_time: Option<String>,
    #[serde(default)]
    is_assigned: Option<bool>,
    #[serde(default)]
    publisher: Option<String>,
    #[serde(default)]
    display_version: Option<String>,
    #[serde(default)]
    file_name: Option<String>,
    #[serde(default)]
    publishing_state: Option<String>,
    #[serde(default)]
    package_identifier: Option<String>,
    #[serde(default)]
    run_as_account: Option<String>,
    #[serde(default, deserialize_with = "deserialize_optional_stringish")]
    version: Option<String>,
    #[serde(default)]
    is_global_script: Option<bool>,
    #[serde(default)]
    serial_number: Option<String>,
    #[serde(default)]
    group_tag: Option<String>,
    #[serde(default)]
    manufacturer: Option<String>,
    #[serde(default)]
    model: Option<String>,
    #[serde(default)]
    enrollment_state: Option<String>,
    #[serde(default)]
    last_contacted_date_time: Option<String>,
    #[serde(default)]
    user_principal_name: Option<String>,
    #[serde(default)]
    azure_active_directory_device_id: Option<String>,
    #[serde(default)]
    managed_device_id: Option<String>,
    #[serde(default)]
    deployment_profile_assignment_status: Option<String>,
    #[serde(default)]
    device_name_template: Option<String>,
    #[serde(default, rename = "@odata.type")]
    odata_type: Option<String>,
    #[serde(default)]
    template_reference: Option<TemplateReference>,
    #[serde(default)]
    template_id: Option<String>,
    #[serde(default)]
    assignments: Option<Vec<serde_json::Value>>,
    #[serde(default)]
    priority: Option<i32>,
    #[serde(default)]
    device_enrollment_configuration_type: Option<String>,
    /// Present on `deviceEnrollmentPlatformRestrictionConfiguration` (singular).
    #[serde(default)]
    platform_type: Option<String>,
    #[serde(default)]
    platform: Option<String>,
    /// Present on `deviceEnrollmentLimitConfiguration`.
    #[serde(default)]
    limit: Option<i32>,
    #[serde(default)]
    status: Option<String>,
    #[serde(default)]
    error_code: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct TemplateReference {
    #[serde(default)]
    template_family: Option<String>,
    #[serde(default)]
    template_id: Option<String>,
    #[serde(default)]
    template_display_name: Option<String>,
}

async fn list_beta<T: DeserializeOwned + Send + 'static>(
    access_token: &str,
    path: &str,
) -> Result<Vec<T>, GraphError> {
    GraphClient::new()
        .fetch_all_pages(access_token, path, "beta", INVENTORY_LIST_MAX + 1)
        .await
}

async fn list_named(access_token: &str, path: &str) -> Result<Vec<GraphNamed>, GraphError> {
    list_beta(access_token, path).await
}

/// Pack and restore callers need the entire family. UI inventories retain their display limit.
pub(crate) async fn pack_rows(
    client: &GraphClient,
    token: &str,
    kind: &str,
) -> Result<Vec<GraphNamed>, GraphError> {
    let rings = format!("/deviceManagement/deviceConfigurations?$filter={WUFB_FILTER}");
    let path = match kind {
        "configurationPolicy" => "/deviceManagement/configurationPolicies?$select=id,name,description,platforms,technologies,settingCount,templateReference",
        "script:platform-powershell" => "/deviceManagement/deviceManagementScripts",
        "script:platform-shell" => "/deviceManagement/deviceShellScripts",
        "script:remediation" => "/deviceManagement/deviceHealthScripts",
        "script:compliance" => "/deviceManagement/deviceComplianceScripts",
        "endpointSecurityIntent" => "/deviceManagement/intents?$select=id,displayName,description,templateId",
        "windowsUpdate:rings" => rings.as_str(),
        _ => crate::pack_restore::named_collection_path(kind)
            .map_err(|error| GraphError::Request {
                status: 400, code: None, message: error.to_string(), permission_related: false,
            })?,
    };
    let mut rows = client.fetch_all_pages::<GraphNamed>(token, path, "beta", usize::MAX).await?;
    if kind == "script:remediation" {
        rows.retain(|row| row.is_global_script != Some(true));
    }
    if rows.iter().any(|row| {
        row.id.as_deref().unwrap_or("").trim().is_empty()
            || row.display_name.as_deref().or(row.name.as_deref()).unwrap_or("").trim().is_empty()
    }) {
        return Err(GraphError::Request {
            status: 502, code: None, permission_related: false,
            message: format!("Incomplete {kind} inventory. Graph returned an object without an ID or name."),
        });
    }
    Ok(rows)
}

fn title(row: &GraphNamed) -> String {
    row.display_name
        .as_deref()
        .or(row.name.as_deref())
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .unwrap_or("Untitled")
        .to_string()
}

fn take_id(row: &GraphNamed) -> Option<String> {
    row.id.clone().filter(|value| !value.is_empty())
}

fn as_app(row: GraphNamed, kind: &str) -> Option<MobileAppSummary> {
    let id = take_id(&row)?;
    let classified = classify_odata_type(row.odata_type.as_deref());
    Some(MobileAppSummary {
        display_name: title(&row),
        publisher: row.publisher,
        display_version: row.display_version,
        file_name: row.file_name,
        publishing_state: row.publishing_state,
        is_assigned: row.is_assigned,
        odata_type: row.odata_type,
        package_identifier: row.package_identifier,
        last_modified_date_time: row.last_modified_date_time,
        kind: Some(kind.into()),
        platform: classified.map(|value| value.0.to_string()),
        app_kind: classified.map(|value| value.1.to_string()),
        app_type_label: classified.map(|value| value.2.to_string()),
        id,
    })
}

fn assigned_from_row(row: &GraphNamed) -> Option<bool> {
    row.is_assigned
        .or_else(|| row.assignments.as_ref().map(|rows| !rows.is_empty()))
}

pub(crate) fn as_policy(row: GraphNamed) -> Option<CatalogPolicySummary> {
    let id = take_id(&row)?;
    let is_assigned = assigned_from_row(&row);
    // Single-platform restriction rows expose `platformType` (e.g. windows) instead of
    // Settings Catalog `platforms`. Surface it for list filters / search.
    let platforms = row
        .platforms
        .clone()
        .or_else(|| row.platform_type.clone())
        .or_else(|| row.platform.clone());
    // Device limit configs: surface Graph `limit` in setting_count for list columns.
    let setting_count = row
        .setting_count
        .or_else(|| row.limit.and_then(|n| u32::try_from(n).ok()));
    Some(CatalogPolicySummary {
        name: title(&row),
        description: row.description,
        platforms,
        technologies: row.technologies,
        setting_count,
        created_date_time: row.created_date_time,
        last_modified_date_time: row.last_modified_date_time,
        is_assigned,
        template_family: row
            .template_reference
            .as_ref()
            .and_then(|value| value.template_family.clone()),
        template_id: row
            .template_reference
            .as_ref()
            .and_then(|value| value.template_id.clone())
            .or(row.template_id),
        template_display_name: row
            .template_reference
            .as_ref()
            .and_then(|value| value.template_display_name.clone()),
        odata_type: row.odata_type,
        priority: row.priority,
        id,
    })
}

pub(crate) fn as_script(row: GraphNamed, kind: &str) -> Option<TenantScriptSummary> {
    let id = take_id(&row)?;
    Some(TenantScriptSummary {
        kind: kind.into(),
        display_name: title(&row),
        description: row.description,
        file_name: row.file_name,
        run_as_account: row.run_as_account,
        publisher: row.publisher,
        version: row.version,
        is_global_script: row.is_global_script,
        created_date_time: row.created_date_time,
        last_modified_date_time: row.last_modified_date_time,
        assignment_count: row.assignments.as_ref().map(|value| value.len() as u32),
        id,
    })
}

fn as_autopilot_device(row: GraphNamed) -> Option<AutopilotDevice> {
    let id = take_id(&row)?;
    Some(AutopilotDevice {
        serial_number: row.serial_number,
        group_tag: row.group_tag,
        manufacturer: row.manufacturer,
        model: row.model,
        enrollment_state: row.enrollment_state,
        last_contacted_date_time: row.last_contacted_date_time,
        user_principal_name: row.user_principal_name,
        display_name: row.display_name.or(row.name),
        azure_active_directory_device_id: row.azure_active_directory_device_id,
        managed_device_id: row.managed_device_id,
        deployment_profile_assignment_status: row.deployment_profile_assignment_status,
        id,
    })
}

fn as_autopilot_profile(row: GraphNamed) -> Option<AutopilotProfile> {
    let id = take_id(&row)?;
    let device_join_type = row.odata_type.as_deref().and_then(|odata| {
        let lower = odata.to_ascii_lowercase();
        if !lower.contains("windowsautopilotdeploymentprofile") {
            return None;
        }
        if lower.contains("activedirectory") {
            Some("hybrid".into())
        } else if lower.contains("azuread") {
            Some("entra".into())
        } else {
            Some("entra".into())
        }
    });
    Some(AutopilotProfile {
        display_name: title(&row),
        description: row.description,
        created_date_time: row.created_date_time,
        last_modified_date_time: row.last_modified_date_time,
        device_join_type,
        odata_type: row.odata_type,
        device_name_template: row.device_name_template,
        id,
    })
}

fn as_app_protection(row: GraphNamed) -> Option<AppProtectionPolicy> {
    let id = take_id(&row)?;
    Some(AppProtectionPolicy {
        display_name: title(&row),
        description: row.description,
        odata_type: row.odata_type,
        last_modified_date_time: row.last_modified_date_time,
        id,
    })
}

fn as_policy_set(row: GraphNamed) -> Option<PolicySetSummary> {
    let id = take_id(&row)?;
    Some(PolicySetSummary {
        display_name: title(&row),
        description: row.description,
        status: row.status,
        error_code: row.error_code,
        created_date_time: row.created_date_time,
        last_modified_date_time: row.last_modified_date_time,
        id,
    })
}

pub(crate) fn as_windows_update(row: GraphNamed, family: &str) -> Option<WindowsUpdatePolicy> {
    let id = take_id(&row)?;
    let ring_state = (family == "rings").then(|| {
        use crate::windows_update::{RingChannelState, RingUpdateState};
        RingUpdateState {
            quality: RingChannelState {
                paused: row.quality_updates_paused.unwrap_or(false),
                pause_expiry: row.quality_updates_pause_expiry_date_time.clone(),
                rolling_back: row.quality_updates_will_be_rolled_back.unwrap_or(false),
            },
            feature: RingChannelState {
                paused: row.feature_updates_paused.unwrap_or(false),
                pause_expiry: row.feature_updates_pause_expiry_date_time.clone(),
                rolling_back: row.feature_updates_will_be_rolled_back.unwrap_or(false),
            },
        }
    });
    Some(WindowsUpdatePolicy {
        ring_state,
        family: family.into(),
        name: title(&row),
        description: row.description,
        created_date_time: row.created_date_time,
        last_modified_date_time: row.last_modified_date_time,
        odata_type: row.odata_type,
        id,
    })
}

const WIN32_FILTER: &str = "(isof(%27microsoft.graph.win32LobApp%27)%20and%20not(isof(%27microsoft.graph.win32CatalogApp%27))%20and%20not(isof(%27microsoft.graph.winGetApp%27)))";
const WINGET_FILTER: &str = "isof(%27microsoft.graph.winGetApp%27)";
const WUFB_FILTER: &str = "isof(%27microsoft.graph.windowsUpdateForBusinessConfiguration%27)";
const DRIVER_FILTER: &str = "isof(%27microsoft.graph.windowsDriverUpdateProfile%27)";

#[derive(Clone, Copy)]
struct GraphAppType {
    odata_type: &'static str,
    platform: &'static str,
    kind: &'static str,
    label: &'static str,
    exclude_win32_catalog: bool,
}

const GRAPH_APP_TYPES: &[GraphAppType] = &[
    GraphAppType { odata_type: "microsoft.graph.win32LobApp", platform: "windows", kind: "lob", label: "Win32", exclude_win32_catalog: true },
    GraphAppType { odata_type: "microsoft.graph.windowsUniversalAppX", platform: "windows", kind: "lob", label: "AppX", exclude_win32_catalog: false },
    GraphAppType { odata_type: "microsoft.graph.windowsAppX", platform: "windows", kind: "lob", label: "AppX", exclude_win32_catalog: false },
    GraphAppType { odata_type: "microsoft.graph.windowsMobileMSI", platform: "windows", kind: "msi", label: "MSI", exclude_win32_catalog: false },
    GraphAppType { odata_type: "microsoft.graph.winGetApp", platform: "windows", kind: "store", label: "WinGet", exclude_win32_catalog: false },
    GraphAppType { odata_type: "microsoft.graph.officeSuiteApp", platform: "windows", kind: "store", label: "Microsoft 365", exclude_win32_catalog: false },
    GraphAppType { odata_type: "microsoft.graph.windowsMicrosoftEdgeApp", platform: "windows", kind: "store", label: "Edge", exclude_win32_catalog: false },
    GraphAppType { odata_type: "microsoft.graph.windowsWebApp", platform: "windows", kind: "store", label: "Web link", exclude_win32_catalog: false },
    GraphAppType { odata_type: "microsoft.graph.microsoftStoreForBusinessApp", platform: "windows", kind: "store", label: "Store for Business", exclude_win32_catalog: false },
    GraphAppType { odata_type: "microsoft.graph.windowsStoreApp", platform: "windows", kind: "store", label: "Microsoft Store", exclude_win32_catalog: false },
    GraphAppType { odata_type: "microsoft.graph.win32CatalogApp", platform: "windows", kind: "store", label: "Enterprise catalog", exclude_win32_catalog: false },
    GraphAppType { odata_type: "microsoft.graph.windowsAutoUpdateCatalogApp", platform: "windows", kind: "store", label: "Enterprise catalog (auto-update)", exclude_win32_catalog: false },
    GraphAppType { odata_type: "microsoft.graph.macOSDmgApp", platform: "macos", kind: "lob", label: "macOS DMG", exclude_win32_catalog: false },
    GraphAppType { odata_type: "microsoft.graph.macOSPkgApp", platform: "macos", kind: "lob", label: "macOS PKG", exclude_win32_catalog: false },
    GraphAppType { odata_type: "microsoft.graph.macOSLobApp", platform: "macos", kind: "lob", label: "macOS LOB", exclude_win32_catalog: false },
    GraphAppType { odata_type: "microsoft.graph.macOSMicrosoftEdgeApp", platform: "macos", kind: "store", label: "Edge", exclude_win32_catalog: false },
    GraphAppType { odata_type: "microsoft.graph.macOSOfficeSuiteApp", platform: "macos", kind: "store", label: "Microsoft 365", exclude_win32_catalog: false },
    GraphAppType { odata_type: "microsoft.graph.iosLobApp", platform: "ios", kind: "lob", label: "iOS LOB", exclude_win32_catalog: false },
    GraphAppType { odata_type: "microsoft.graph.managedIOSLobApp", platform: "ios", kind: "lob", label: "iOS LOB (managed)", exclude_win32_catalog: false },
    GraphAppType { odata_type: "microsoft.graph.iosStoreApp", platform: "ios", kind: "store", label: "App Store", exclude_win32_catalog: false },
    GraphAppType { odata_type: "microsoft.graph.iosVppApp", platform: "ios", kind: "store", label: "VPP", exclude_win32_catalog: false },
    GraphAppType { odata_type: "microsoft.graph.androidLobApp", platform: "android", kind: "lob", label: "Android LOB", exclude_win32_catalog: false },
    GraphAppType { odata_type: "microsoft.graph.managedAndroidLobApp", platform: "android", kind: "lob", label: "Android LOB (managed)", exclude_win32_catalog: false },
    GraphAppType { odata_type: "microsoft.graph.androidStoreApp", platform: "android", kind: "store", label: "Play Store", exclude_win32_catalog: false },
    GraphAppType { odata_type: "microsoft.graph.androidManagedStoreApp", platform: "android", kind: "store", label: "Managed Google Play", exclude_win32_catalog: false },
    GraphAppType { odata_type: "microsoft.graph.androidForWorkApp", platform: "android", kind: "store", label: "Android for Work", exclude_win32_catalog: false },
];

fn is_winget_odata(odata_type: Option<&str>) -> bool {
    odata_type
        .unwrap_or("")
        .trim()
        .trim_start_matches('#')
        .to_ascii_lowercase()
        .contains("winget")
}

/// Drop rows Intune returns for a broader `isof` than the list asked for.
fn requested_app_matches(
    item: &MobileAppSummary,
    platform: Option<&str>,
    app_kind: Option<&str>,
) -> bool {
    if let (Some(wanted), Some(actual)) = (platform, item.platform.as_deref()) {
        if !actual.eq_ignore_ascii_case(wanted) {
            return false;
        }
    }
    if let (Some(wanted), Some(actual)) = (app_kind, item.app_kind.as_deref()) {
        if !actual.eq_ignore_ascii_case(wanted) {
            return false;
        }
    }
    if app_kind == Some("lob") && is_winget_odata(item.odata_type.as_deref()) {
        return false;
    }
    true
}

fn classify_odata_type(odata_type: Option<&str>) -> Option<(&'static str, &'static str, &'static str)> {
    let needle = odata_type.unwrap_or("").trim().trim_start_matches('#').to_ascii_lowercase();
    if needle.is_empty() {
        return None;
    }
    GRAPH_APP_TYPES.iter().find(|entry| entry.odata_type.eq_ignore_ascii_case(&needle)).map(|entry| {
        (entry.platform, entry.kind, entry.label)
    })
}

fn mobile_app_filter(platform: Option<&str>, app_kind: Option<&str>) -> Option<String> {
    let clauses: Vec<String> = GRAPH_APP_TYPES
        .iter()
        .filter(|entry| platform.map(|value| entry.platform == value).unwrap_or(true))
        .filter(|entry| app_kind.map(|value| entry.kind == value).unwrap_or(true))
        .map(|entry| {
            let isof = format!("isof('{}')", entry.odata_type);
            if entry.exclude_win32_catalog {
                // WinGet apps match isof(win32LobApp) in Intune. Keep them on the Store list.
                format!(
                    "({isof} and not(isof('microsoft.graph.win32CatalogApp')) and not(isof('microsoft.graph.winGetApp')))"
                )
            } else {
                isof
            }
        })
        .collect();
    if clauses.is_empty() {
        return None;
    }
    if clauses.len() == 1 {
        return clauses.into_iter().next();
    }
    Some(
        clauses
            .into_iter()
            .map(|clause| format!("({clause})"))
            .collect::<Vec<_>>()
            .join(" or "),
    )
}

pub async fn fetch_mobile_apps(
    access_token: &str,
    platform: Option<&str>,
    app_kind: Option<&str>,
) -> Result<InventoryList<MobileAppSummary>, GraphError> {
    let Some(filter) = mobile_app_filter(platform, app_kind) else {
        return Ok(InventoryList::from_items(vec![]));
    };
    let encoded = urlencoding::encode(&filter);
    let rows = list_named(
        access_token,
        &format!("/deviceAppManagement/mobileApps?$filter={encoded}&$orderby=displayName%20asc"),
    )
    .await?;
    let kind_label = app_kind.unwrap_or("mobile");
    let mut items: Vec<_> = rows
        .into_iter()
        .filter_map(|row| as_app(row, kind_label))
        .filter(|item| requested_app_matches(item, platform, app_kind))
        .collect();
    items.sort_by(|a, b| {
        a.display_name
            .to_lowercase()
            .cmp(&b.display_name.to_lowercase())
    });
    Ok(InventoryList::from_items(items))
}

pub async fn fetch_win32_apps(
    access_token: &str,
) -> Result<InventoryList<MobileAppSummary>, GraphError> {
    let rows = list_named(
        access_token,
        &format!(
            "/deviceAppManagement/mobileApps?$filter={WIN32_FILTER}&$orderby=displayName%20asc"
        ),
    )
    .await?;
    let mut items: Vec<_> = rows
        .into_iter()
        .filter_map(|row| as_app(row, "win32"))
        .filter(|item| item.app_kind.as_deref() != Some("store"))
        .filter(|item| !is_winget_odata(item.odata_type.as_deref()))
        .collect();
    items.sort_by(|a, b| {
        a.display_name
            .to_lowercase()
            .cmp(&b.display_name.to_lowercase())
    });
    Ok(InventoryList::from_items(items))
}

pub async fn fetch_store_apps(
    access_token: &str,
) -> Result<InventoryList<MobileAppSummary>, GraphError> {
    let rows = list_named(
        access_token,
        &format!("/deviceAppManagement/mobileApps?$filter={WINGET_FILTER}"),
    )
    .await?;
    let mut items: Vec<_> = rows
        .into_iter()
        .filter_map(|row| as_app(row, "winget"))
        .collect();
    items.sort_by(|a, b| {
        a.display_name
            .to_lowercase()
            .cmp(&b.display_name.to_lowercase())
    });
    Ok(InventoryList::from_items(items))
}

pub async fn fetch_configuration_policies(
    access_token: &str,
) -> Result<InventoryList<CatalogPolicySummary>, GraphError> {
    let rows = list_named(
        access_token,
        "/deviceManagement/configurationPolicies?$select=id,name,description,platforms,technologies,settingCount,createdDateTime,lastModifiedDateTime,isAssigned,templateReference",
    )
    .await?;
    let mut items: Vec<_> = rows.into_iter().filter_map(as_policy).collect();
    items.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    Ok(InventoryList::from_items(items))
}

/// Classic deviceCompliancePolicy / deviceConfiguration have no isAssigned property (Graph 400s
/// if selected). Read assignment state from the assignments navigation, then fall back to
/// `select_path` alone if Graph rejects the expand.
async fn list_with_assignments(
    access_token: &str,
    select_path: &str,
) -> Result<Vec<GraphNamed>, GraphError> {
    for expand in ["$expand=assignments($select=id)", "$expand=assignments"] {
        match list_named(access_token, &format!("{select_path}&{expand}")).await {
            Ok(rows) => return Ok(rows),
            Err(error) if error.can_try_alternate_query() => continue,
            Err(error) => return Err(error),
        }
    }
    list_named(access_token, select_path).await
}

pub async fn fetch_compliance_policies(
    access_token: &str,
) -> Result<InventoryList<CatalogPolicySummary>, GraphError> {
    let rows = list_with_assignments(
        access_token,
        "/deviceManagement/deviceCompliancePolicies?$select=id,displayName,description,createdDateTime,lastModifiedDateTime",
    )
    .await?;
    let mut items: Vec<_> = rows
        .into_iter()
        .filter_map(as_policy)
        .map(|mut item| {
            if item.platforms.is_none() {
                item.platforms = crate::platforms_from_compliance_odata(item.odata_type.as_deref());
            }
            item
        })
        .collect();
    items.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    Ok(InventoryList::from_items(items))
}

pub async fn fetch_group_policy_configurations(
    access_token: &str,
) -> Result<InventoryList<CatalogPolicySummary>, GraphError> {
    let rows = list_named(
        access_token,
        "/deviceManagement/groupPolicyConfigurations?$select=id,displayName,description,createdDateTime,lastModifiedDateTime",
    )
    .await?;
    let mut items: Vec<_> = rows.into_iter().filter_map(as_policy).collect();
    items.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    Ok(InventoryList::from_items(items))
}

pub async fn fetch_device_configurations(
    access_token: &str,
) -> Result<InventoryList<CatalogPolicySummary>, GraphError> {
    let rows = list_with_assignments(
        access_token,
        "/deviceManagement/deviceConfigurations?$select=id,displayName,description,createdDateTime,lastModifiedDateTime",
    )
    .await?;
    let mut items: Vec<_> = rows.into_iter().filter_map(as_policy).collect();
    items.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    Ok(InventoryList::from_items(items))
}

pub async fn fetch_endpoint_security_intents(
    access_token: &str,
) -> Result<InventoryList<CatalogPolicySummary>, GraphError> {
    let rows = list_named(
        access_token,
        "/deviceManagement/intents?$select=id,displayName,description,isAssigned,lastModifiedDateTime,templateId",
    )
    .await?;
    let mut items: Vec<_> = rows.into_iter().filter_map(as_policy).collect();
    items.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    Ok(InventoryList::from_items(items))
}

pub async fn fetch_app_protection_policies(
    access_token: &str,
) -> Result<InventoryList<AppProtectionPolicy>, GraphError> {
    let rows = list_named(access_token, "/deviceAppManagement/managedAppPolicies").await?;
    let mut items: Vec<_> = rows.into_iter().filter_map(as_app_protection).collect();
    items.sort_by(|a, b| {
        a.display_name
            .to_lowercase()
            .cmp(&b.display_name.to_lowercase())
    });
    Ok(InventoryList::from_items(items))
}

pub async fn fetch_policy_sets(
    access_token: &str,
) -> Result<InventoryList<PolicySetSummary>, GraphError> {
    let rows = list_named(access_token, "/deviceAppManagement/policySets").await?;
    let mut items: Vec<_> = rows.into_iter().filter_map(as_policy_set).collect();
    items.sort_by(|a, b| {
        a.display_name
            .to_lowercase()
            .cmp(&b.display_name.to_lowercase())
    });
    Ok(InventoryList::from_items(items))
}

async fn list_scripts_kind(
    access_token: &str,
    path: &str,
    kind: &str,
) -> Result<Vec<TenantScriptSummary>, GraphError> {
    let expanded = format!("{path}?$expand=assignments");
    let rows = match list_named(access_token, &expanded).await {
        Ok(rows) => rows,
        Err(error) if error.can_try_alternate_query() => list_named(access_token, path).await?,
        Err(error) => return Err(error),
    };
    Ok(rows
        .into_iter()
        .filter_map(|row| as_script(row, kind))
        .collect())
}

pub async fn fetch_tenant_scripts(
    access_token: &str,
) -> Result<InventoryList<TenantScriptSummary>, GraphError> {
    let sources = [
        ("/deviceManagement/deviceManagementScripts", "platform-powershell"),
        ("/deviceManagement/deviceShellScripts", "platform-shell"),
        ("/deviceManagement/deviceHealthScripts", "remediation"),
        ("/deviceManagement/deviceComplianceScripts", "compliance"),
    ];
    let reads = sources.iter()
        .map(|&(path, kind)| list_scripts_kind(access_token, path, kind))
        .collect();
    let mut items = Vec::new();
    let mut errors = Vec::new();
    for ((_, kind), result) in sources.into_iter().zip(crate::graph::read_in_order(reads).await) {
        match result {
            Ok(rows) => items.extend(rows.into_iter()
                .filter(|row| kind != "remediation" || row.is_global_script != Some(true))),
            Err(error) => errors.push((kind, error)),
        }
    }
    items.sort_by_cached_key(|item| item.display_name.to_lowercase());
    InventoryList::combined(items, errors)
}

pub async fn fetch_remediation_scripts(
    access_token: &str,
) -> Result<InventoryList<TenantScriptSummary>, GraphError> {
    let mut items = list_scripts_kind(
        access_token,
        "/deviceManagement/deviceHealthScripts",
        "remediation",
    )
    .await?;
    items.retain(|row| row.is_global_script != Some(true));
    items.sort_by(|a, b| {
        a.display_name
            .to_lowercase()
            .cmp(&b.display_name.to_lowercase())
    });
    Ok(InventoryList::from_items(items))
}

pub async fn fetch_autopilot_devices(
    access_token: &str,
) -> Result<InventoryList<AutopilotDevice>, GraphError> {
    let rows = list_named(
        access_token,
        "/deviceManagement/windowsAutopilotDeviceIdentities",
    )
    .await?;
    let mut items: Vec<_> = rows.into_iter().filter_map(as_autopilot_device).collect();
    items.sort_by(|a, b| {
        a.serial_number
            .as_deref()
            .or(a.display_name.as_deref())
            .unwrap_or(&a.id)
            .to_lowercase()
            .cmp(
                &b.serial_number
                    .as_deref()
                    .or(b.display_name.as_deref())
                    .unwrap_or(&b.id)
                    .to_lowercase(),
            )
    });
    Ok(InventoryList::from_items(items))
}

/// Devices the portal shows on a deployment profile (`…/assignedDevices`).
pub async fn fetch_autopilot_profile_assigned_devices(
    access_token: &str,
    profile_id: &str,
) -> Result<InventoryList<AutopilotDevice>, GraphError> {
    let enc = urlencoding::encode(profile_id.trim());
    let path = format!(
        "/deviceManagement/windowsAutopilotDeploymentProfiles('{enc}')/assignedDevices?$top=50"
    );
    let rows = list_named(access_token, &path).await?;
    let mut items: Vec<_> = rows.into_iter().filter_map(as_autopilot_device).collect();
    items.sort_by(|a, b| {
        a.serial_number
            .as_deref()
            .or(a.display_name.as_deref())
            .unwrap_or(&a.id)
            .to_lowercase()
            .cmp(
                &b.serial_number
                    .as_deref()
                    .or(b.display_name.as_deref())
                    .unwrap_or(&b.id)
                    .to_lowercase(),
            )
    });
    Ok(InventoryList::from_items(items))
}

pub async fn fetch_autopilot_profiles(
    access_token: &str,
) -> Result<InventoryList<AutopilotProfile>, GraphError> {
    let rows = list_named(
        access_token,
        "/deviceManagement/windowsAutopilotDeploymentProfiles",
    )
    .await?;
    let mut items: Vec<_> = rows.into_iter().filter_map(as_autopilot_profile).collect();
    items.sort_by(|a, b| {
        a.display_name
            .to_lowercase()
            .cmp(&b.display_name.to_lowercase())
    });
    Ok(InventoryList::from_items(items))
}

pub async fn fetch_windows_update_policies(
    access_token: &str,
) -> Result<InventoryList<WindowsUpdatePolicy>, GraphError> {
    let rings = format!("/deviceManagement/deviceConfigurations?$filter={WUFB_FILTER}");
    let drivers = format!("/deviceManagement/windowsDriverUpdateProfiles?$filter={DRIVER_FILTER}");
    let (rings, feature, quality, drivers) = tokio::join!(
        list_named(access_token, &rings),
        list_named(access_token, "/deviceManagement/windowsFeatureUpdateProfiles"),
        list_named(access_token, "/deviceManagement/windowsQualityUpdateProfiles"),
        async {
            match list_named(access_token, &drivers).await {
                Err(error) if error.can_try_alternate_query() =>
                    list_named(access_token, "/deviceManagement/windowsDriverUpdateProfiles").await,
                result => result,
            }
        },
    );
    let mut items = Vec::new();
    let mut errors = Vec::new();
    for (kind, result) in [("rings", rings), ("feature", feature), ("quality", quality), ("drivers", drivers)] {
        match result {
            Ok(rows) => items.extend(rows.into_iter().filter_map(|row| as_windows_update(row, kind))),
            Err(error) => errors.push((kind, error)),
        }
    }
    items.sort_by_cached_key(|item| item.name.to_lowercase());
    InventoryList::combined(items, errors)
}

pub async fn fetch_enrollment_configurations(
    access_token: &str,
) -> Result<InventoryList<CatalogPolicySummary>, GraphError> {
    fetch_enrollment_configurations_filtered(access_token, EnrollmentConfigQuery::All).await
}

/// Which enrollment configuration list to load from Graph.
///
/// Filters use `deviceEnrollmentConfigurationType` the same way the Intune portal does.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EnrollmentConfigQuery {
    /// Unfiltered collection (environment report / broad scans).
    All,
    /// Device type / platform restrictions (default + single-platform).
    /// Portal: `deviceEnrollmentConfigurationType eq 'SinglePlatformRestriction'`.
    PlatformRestrictions,
    /// Device limit restrictions (default + custom).
    LimitRestrictions,
    /// Windows Enrollment Status Page (ESP).
    /// Loaded without a type `$filter`: Graph rewrites
    /// `'Windows10EnrollmentCompletionPageConfiguration'` into a camelCase enum
    /// literal that StatelessOnboardingService rejects with an empty Operation ID.
    EnrollmentStatusPage,
    /// Windows Hello for Business enrolment configuration.
    WindowsHelloForBusiness,
}

impl EnrollmentConfigQuery {
    pub fn parse(value: &str) -> Option<Self> {
        match value.trim().to_ascii_lowercase().as_str() {
            "all" | "" => Some(Self::All),
            "platformrestrictions" | "platform" | "singleplatformrestriction" => {
                Some(Self::PlatformRestrictions)
            }
            "limitrestrictions" | "limit" => Some(Self::LimitRestrictions),
            "esp" | "enrollmentstatuspage" | "windows10enrollmentcompletionpageconfiguration" => {
                Some(Self::EnrollmentStatusPage)
            }
            "windowshello" | "windowshelloforbusiness" | "whfb" => {
                Some(Self::WindowsHelloForBusiness)
            }
            _ => None,
        }
    }

    fn filter_clause(self) -> Option<&'static str> {
        match self {
            Self::All => None,
            // Matches Intune portal Device type restrictions query. Returns both the
            // default multi-platform profile and per-platform SinglePlatformRestriction rows.
            Self::PlatformRestrictions => {
                // Same filter the Intune portal uses for Device type restrictions.
                Some("deviceEnrollmentConfigurationType eq 'SinglePlatformRestriction'")
            }
            Self::LimitRestrictions => Some(
                "(deviceEnrollmentConfigurationType eq 'Limit' or deviceEnrollmentConfigurationType eq 'DefaultLimit')",
            ),
            Self::EnrollmentStatusPage => None,
            Self::WindowsHelloForBusiness => Some(
                "(deviceEnrollmentConfigurationType eq 'WindowsHelloForBusiness' or deviceEnrollmentConfigurationType eq 'DefaultWindowsHelloForBusiness')",
            ),
        }
    }

    fn list_path(self) -> String {
        let mut query = String::from("$expand=assignments&$orderby=priority");
        if let Some(filter) = self.filter_clause() {
            query.push_str("&$filter=");
            query.push_str(&urlencoding::encode(filter));
        }
        format!("/deviceManagement/deviceEnrollmentConfigurations?{query}")
    }

    fn matches(self, row: &GraphNamed) -> bool {
        match self {
            Self::EnrollmentStatusPage => is_enrollment_status_page(row),
            _ => true,
        }
    }
}

fn is_enrollment_status_page(row: &GraphNamed) -> bool {
    let type_name = row
        .device_enrollment_configuration_type
        .as_deref()
        .unwrap_or("");
    let odata = row.odata_type.as_deref().unwrap_or("");
    let id = row.id.as_deref().unwrap_or("");
    let haystack = format!("{type_name}\n{odata}\n{id}").to_ascii_lowercase();
    haystack.contains("windows10enrollmentcompletionpageconfiguration")
}

pub async fn fetch_enrollment_configurations_filtered(
    access_token: &str,
    query: EnrollmentConfigQuery,
) -> Result<InventoryList<CatalogPolicySummary>, GraphError> {
    let rows = list_named(access_token, &query.list_path()).await?;
    let mut items: Vec<_> = rows
        .into_iter()
        .filter(|row| query.matches(row))
        .filter_map(as_policy)
        .collect();
    // Match portal: $orderby=priority (then name for ties / missing priority).
    items.sort_by(|a, b| {
        match (a.priority, b.priority) {
            (Some(pa), Some(pb)) => pa.cmp(&pb).then_with(|| {
                a.name.to_lowercase().cmp(&b.name.to_lowercase())
            }),
            (Some(_), None) => std::cmp::Ordering::Less,
            (None, Some(_)) => std::cmp::Ordering::Greater,
            (None, None) => a.name.to_lowercase().cmp(&b.name.to_lowercase()),
        }
    });
    Ok(InventoryList::from_items(items))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compliance_row_derives_assigned_from_assignments() {
        let assigned: GraphNamed = serde_json::from_str(
            r#"{
                "id": "policy-1",
                "displayName": "Windows compliance",
                "assignments": [{ "id": "a1" }]
            }"#,
        )
        .unwrap();
        assert_eq!(assigned_from_row(&assigned), Some(true));
        assert_eq!(as_policy(assigned).unwrap().is_assigned, Some(true));

        let empty: GraphNamed = serde_json::from_str(
            r#"{
                "id": "policy-2",
                "displayName": "Unassigned",
                "assignments": []
            }"#,
        )
        .unwrap();
        assert_eq!(assigned_from_row(&empty), Some(false));
        assert_eq!(as_policy(empty).unwrap().is_assigned, Some(false));
    }

    #[test]
    fn explicit_is_assigned_wins_over_assignments() {
        let row: GraphNamed = serde_json::from_str(
            r#"{
                "id": "policy-3",
                "name": "Catalog",
                "isAssigned": true,
                "assignments": []
            }"#,
        )
        .unwrap();
        assert_eq!(assigned_from_row(&row), Some(true));
    }

    #[test]
    fn platform_restrictions_list_path_matches_portal() {
        let path = EnrollmentConfigQuery::PlatformRestrictions.list_path();
        assert!(path.starts_with("/deviceManagement/deviceEnrollmentConfigurations?"));
        assert!(path.contains("$expand=assignments"));
        assert!(path.contains("$orderby=priority"));
        assert!(path.contains(&*urlencoding::encode(
            "deviceEnrollmentConfigurationType eq 'SinglePlatformRestriction'"
        )));
    }

    #[test]
    fn as_policy_maps_platform_type_and_priority() {
        let row: GraphNamed = serde_json::from_str(
            r##"{
                "id": "11111111-1111-1111-1111-111111111111_SinglePlatformRestriction",
                "displayName": "Restrict Personal Device Enrolment (Windows)",
                "priority": 1,
                "platformType": "windows",
                "@odata.type": "#microsoft.graph.deviceEnrollmentPlatformRestrictionConfiguration",
                "assignments": []
            }"##,
        )
        .unwrap();
        let policy = as_policy(row).unwrap();
        assert_eq!(policy.priority, Some(1));
        assert_eq!(policy.platforms.as_deref(), Some("windows"));
        assert_eq!(policy.is_assigned, Some(false));
    }

    #[test]
    fn as_autopilot_profile_derives_join_type_from_odata() {
        let entra: GraphNamed = serde_json::from_str(
            r##"{
                "id": "p1",
                "displayName": "User driven",
                "@odata.type": "#microsoft.graph.azureADWindowsAutopilotDeploymentProfile"
            }"##,
        )
        .unwrap();
        assert_eq!(as_autopilot_profile(entra).unwrap().device_join_type.as_deref(), Some("entra"));

        let hybrid: GraphNamed = serde_json::from_str(
            r##"{
                "id": "p2",
                "displayName": "Hybrid",
                "@odata.type": "#microsoft.graph.activeDirectoryWindowsAutopilotDeploymentProfile"
            }"##,
        )
        .unwrap();
        assert_eq!(
            as_autopilot_profile(hybrid).unwrap().device_join_type.as_deref(),
            Some("hybrid")
        );
    }

    #[test]
    fn enrollment_restriction_row_accepts_numeric_version() {
        // Graph deviceEnrollmentConfigurations return version as an integer.
        // Scripts use a string — GraphNamed must accept both or the list decode fails.
        let row: GraphNamed = serde_json::from_str(
            r##"{
                "id": "22222222-2222-2222-2222-222222222222_DefaultPlatformRestrictions",
                "displayName": "All users and all devices",
                "description": "Default",
                "priority": 0,
                "version": 0,
                "deviceEnrollmentConfigurationType": "singlePlatformRestriction",
                "@odata.type": "#microsoft.graph.deviceEnrollmentPlatformRestrictionsConfiguration",
                "assignments": [{ "id": "a1" }]
            }"##,
        )
        .unwrap();
        assert_eq!(row.version.as_deref(), Some("0"));
        let policy = as_policy(row).unwrap();
        assert_eq!(policy.priority, Some(0));
        assert_eq!(policy.is_assigned, Some(true));
    }
}
