//! Remote Help enablement: tenant settings, the Windows app from the Enterprise
//! App Catalog, and an optional helper role.
//!
//! - Settings: `PATCH /deviceManagement/remoteAssistanceSettings` with
//!   `remoteAssistanceState` (`disabled` | `enabled`),
//!   `allowSessionsToUnenrolledDevices` and `blockChat`.
//! - App: the catalog package is turned into a `win32CatalogApp` body by
//!   `mobileApps/convertFromMobileAppCatalogPackage`, which carries the
//!   catalog's own install commands, return codes and detection rules, then
//!   POSTed to `mobileApps`.
//! - Role: `deviceAndAppManagementRoleDefinition` / `RoleAssignment`.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::device_recovery::annotate_scope;
use crate::graph::{GraphClient, GraphError};
use crate::object_duplicate::strip_for_graph_create;

const SETTINGS_PATH: &str = "/deviceManagement/remoteAssistanceSettings";
const CATALOG_PRODUCT: &str = "Remote Help";

/// Remote Help helper permissions, as listed on Learn (Remote Help > Plan).
pub const HELPER_ACTIONS: &[&str] = &[
    "Microsoft.Intune_RemoteTasks_RequestRemoteAssistance",
    "Microsoft.Intune_RemoteAssistance_Read",
    "Microsoft.Intune_RemoteAssistanceApp_ViewScreen",
    "Microsoft.Intune_RemoteAssistanceApp_TakeFullControl",
    "Microsoft.Intune_RemoteAssistanceApp_Elevation",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteHelpSettings {
    /// `enabled` or `disabled`.
    pub remote_assistance_state: String,
    pub allow_sessions_to_unenrolled_devices: bool,
    pub block_chat: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteHelpObject {
    pub id: String,
    pub display_name: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteHelpPackage {
    pub id: String,
    pub branch_display_name: String,
    pub version_display_name: String,
}

/// Everything the wizard reads before it shows its steps. Each part fails on
/// its own, so a missing permission for one doesn't hide the rest.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteHelpStatus {
    pub settings: Option<RemoteHelpSettings>,
    pub settings_error: Option<String>,
    pub licensed: Option<bool>,
    pub license_error: Option<String>,
    /// The signed-in account's REMOTE_HELP plan status (`Success`, `PendingProvisioning`, `PendingInput`, …); `None` when not assigned.
    pub user_plan_status: Option<String>,
    /// Remote Help apps already in the tenant (any Win32 catalog app whose name starts with "Remote Help").
    pub apps: Vec<RemoteHelpObject>,
    pub apps_error: Option<String>,
    pub packages: Vec<RemoteHelpPackage>,
    pub packages_error: Option<String>,
    /// Intune roles that already grant Remote Help (built-in or custom).
    pub roles: Vec<RemoteHelpObject>,
    pub roles_error: Option<String>,
}

fn input_error(message: impl Into<String>) -> GraphError {
    GraphError::Request {
        status: 400,
        code: None,
        message: message.into(),
        permission_related: false,
    }
}

/// The Remote Assistance service answers 403 even to a Global Administrator
/// with every Intune scope when Remote Help isn't active for the tenant, so
/// say that instead of blaming the token. The raw body is kept.
fn remote_assist_forbidden(error: GraphError) -> GraphError {
    match error {
        GraphError::Request { status: 403, code, message, permission_related } => GraphError::Request {
            status: 403,
            code,
            message: format!(
                "Intune's Remote Help service refused the request. This usually means Remote Help isn't active for the tenant: the REMOTE_HELP service plan must be provisioned (not pending) for the tenant and the signed-in account. {message}"
            ),
            permission_related,
        },
        other => other,
    }
}

/// Remote Help comes as its own add-on or in the Intune Suite; both carry the
/// REMOTE_HELP plan. Only a provisioned plan counts: a pending one still gets 403s.
async fn remote_help_licensed(access_token: &str) -> Result<bool, GraphError> {
    let skus: Vec<Value> = GraphClient::new()
        .fetch_all_pages(access_token, "/subscribedSkus?$select=capabilityStatus,servicePlans", "beta", 500)
        .await?;
    Ok(skus.iter().filter(|sku| sku["capabilityStatus"] == "Enabled").any(|sku| {
        sku["servicePlans"].as_array().into_iter().flatten().any(|plan| {
            plan["servicePlanName"] == "REMOTE_HELP" && plan["provisioningStatus"] == "Success"
        })
    }))
}

async fn user_plan_status(access_token: &str) -> Result<Option<String>, GraphError> {
    let rows: Vec<Value> = GraphClient::new()
        .fetch_all_pages(access_token, "/me/licenseDetails?$select=servicePlans", "beta", 100)
        .await?;
    let statuses: Vec<&str> = rows
        .iter()
        .flat_map(|row| row["servicePlans"].as_array().into_iter().flatten())
        .filter(|plan| plan["servicePlanName"] == "REMOTE_HELP")
        .filter_map(|plan| plan["provisioningStatus"].as_str())
        .collect();
    Ok(statuses
        .iter()
        .find(|status| **status == "Success")
        .or(statuses.first())
        .map(|status| status.to_string()))
}

async fn read_settings(access_token: &str) -> Result<RemoteHelpSettings, GraphError> {
    let raw: Value = GraphClient::new()
        .fetch_plain(access_token, SETTINGS_PATH, "beta")
        .await
        .map_err(remote_assist_forbidden)?;
    Ok(RemoteHelpSettings {
        remote_assistance_state: raw["remoteAssistanceState"]
            .as_str()
            .unwrap_or("disabled")
            .to_string(),
        allow_sessions_to_unenrolled_devices: raw["allowSessionsToUnenrolledDevices"]
            .as_bool()
            .unwrap_or(false),
        block_chat: raw["blockChat"].as_bool().unwrap_or(false),
    })
}

async fn existing_apps(access_token: &str) -> Result<Vec<RemoteHelpObject>, GraphError> {
    let rows: Vec<Value> = GraphClient::new()
        .fetch_all_pages(
            access_token,
            "/deviceAppManagement/mobileApps?$filter=isof('microsoft.graph.win32CatalogApp')&$select=id,displayName",
            "beta",
            2000,
        )
        .await?;
    Ok(rows
        .iter()
        .filter_map(|row| {
            let name = row["displayName"].as_str()?;
            name.starts_with(CATALOG_PRODUCT).then(|| RemoteHelpObject {
                id: row["id"].as_str().unwrap_or_default().to_string(),
                display_name: name.to_string(),
            })
        })
        .collect())
}

async fn catalog_packages(access_token: &str) -> Result<Vec<RemoteHelpPackage>, GraphError> {
    // The catalog answers filters with empty pages plus a nextLink until it
    // reaches the match, so every page is followed.
    let rows: Vec<Value> = GraphClient::new()
        .fetch_all_pages(
            access_token,
            &format!(
                "/deviceAppManagement/mobileAppCatalogPackages?$filter=productDisplayName eq '{CATALOG_PRODUCT}'"
            ),
            "beta",
            50,
        )
        .await?;
    Ok(rows
        .iter()
        .filter(|row| {
            row["publisherDisplayName"]
                .as_str()
                .is_some_and(|publisher| publisher.starts_with("Microsoft"))
        })
        .map(|row| RemoteHelpPackage {
            id: row["id"].as_str().unwrap_or_default().to_string(),
            branch_display_name: row["branchDisplayName"].as_str().unwrap_or_default().to_string(),
            version_display_name: row["versionDisplayName"].as_str().unwrap_or_default().to_string(),
        })
        .collect())
}

async fn remote_help_roles(access_token: &str) -> Result<Vec<RemoteHelpObject>, GraphError> {
    let rows: Vec<Value> = GraphClient::new()
        .fetch_all_pages(access_token, "/deviceManagement/roleDefinitions", "beta", 500)
        .await?;
    Ok(rows
        .iter()
        .filter(|row| {
            row["rolePermissions"]
                .as_array()
                .into_iter()
                .flatten()
                .flat_map(|permission| permission["resourceActions"].as_array().into_iter().flatten())
                .flat_map(|action| action["allowedResourceActions"].as_array().into_iter().flatten())
                .any(|action| action == "Microsoft.Intune_RemoteTasks_RequestRemoteAssistance")
        })
        .map(|row| RemoteHelpObject {
            id: row["id"].as_str().unwrap_or_default().to_string(),
            display_name: row["displayName"].as_str().unwrap_or_default().to_string(),
        })
        .collect())
}

fn split<T>(result: Result<T, GraphError>) -> (Option<T>, Option<String>) {
    match result {
        Ok(value) => (Some(value), None),
        Err(error) => (None, Some(error.to_string())),
    }
}

pub async fn fetch_remote_help_status(access_token: &str) -> RemoteHelpStatus {
    let (settings, licensed, user_plan, apps, packages, roles) = tokio::join!(
        read_settings(access_token),
        remote_help_licensed(access_token),
        user_plan_status(access_token),
        existing_apps(access_token),
        catalog_packages(access_token),
        remote_help_roles(access_token),
    );
    let (settings, settings_error) = split(settings);
    let (licensed, license_error) = split(licensed);
    let (apps, apps_error) = split(apps);
    let (packages, packages_error) = split(packages);
    let (roles, roles_error) = split(roles);
    RemoteHelpStatus {
        settings,
        settings_error,
        licensed,
        license_error,
        user_plan_status: user_plan.ok().flatten(),
        apps: apps.unwrap_or_default(),
        apps_error,
        packages: packages.unwrap_or_default(),
        packages_error,
        roles: roles.unwrap_or_default(),
        roles_error,
    }
}

/// The PATCH body for the tenant settings, as sent.
pub fn remote_help_settings_body(settings: &RemoteHelpSettings) -> Value {
    json!({
        "@odata.type": "#microsoft.graph.remoteAssistanceSettings",
        "remoteAssistanceState": settings.remote_assistance_state,
        "allowSessionsToUnenrolledDevices": settings.allow_sessions_to_unenrolled_devices,
        "blockChat": settings.block_chat,
    })
}

pub async fn update_remote_help_settings(
    access_token: &str,
    settings: RemoteHelpSettings,
) -> Result<(), GraphError> {
    if !matches!(settings.remote_assistance_state.as_str(), "enabled" | "disabled") {
        return Err(input_error("Remote Help state must be enabled or disabled."));
    }
    GraphClient::new()
        .patch_no_content(access_token, SETTINGS_PATH, "beta", &remote_help_settings_body(&settings))
        .await
        .map_err(remote_assist_forbidden)
}

/// The `win32CatalogApp` create body for a catalog package, built by Graph
/// from the catalog's own install and detection details.
pub async fn remote_help_app_body(access_token: &str, package_id: &str) -> Result<Value, GraphError> {
    if package_id.is_empty() || !package_id.chars().all(|c| c.is_ascii_hexdigit() || c == '-') {
        return Err(input_error("Catalog package id is not valid."));
    }
    let raw: Value = GraphClient::new()
        .fetch_plain(
            access_token,
            &format!(
                "/deviceAppManagement/mobileApps/convertFromMobileAppCatalogPackage(mobileAppCatalogPackageId='{package_id}')"
            ),
            "beta",
        )
        .await
        .map_err(|error| annotate_scope(error, "DeviceManagementApps.Read.All"))?;
    let mut body = strip_for_graph_create(&raw);
    if let Some(object) = body.as_object_mut() {
        for key in [
            "uploadState",
            "publishingState",
            "dependentAppCount",
            "supersedingAppCount",
            "supersededAppCount",
            "committedContentVersion",
            "size",
        ] {
            object.remove(key);
        }
    }
    Ok(body)
}

pub async fn create_remote_help_app(
    access_token: &str,
    package_id: &str,
) -> Result<RemoteHelpObject, GraphError> {
    let body = remote_help_app_body(access_token, package_id).await?;
    let created: Value = GraphClient::new()
        .post(access_token, "/deviceAppManagement/mobileApps", "beta", &body)
        .await
        .map_err(|error| annotate_scope(error, "DeviceManagementApps.ReadWrite.All"))?;
    Ok(RemoteHelpObject {
        id: created["id"].as_str().unwrap_or_default().to_string(),
        display_name: created["displayName"].as_str().unwrap_or_default().to_string(),
    })
}

/// The role definition body for a custom Remote Help helper role.
pub fn remote_help_role_body(display_name: &str) -> Value {
    let permission = json!({
        "@odata.type": "microsoft.graph.rolePermission",
        "resourceActions": [{
            "@odata.type": "microsoft.graph.resourceAction",
            "allowedResourceActions": HELPER_ACTIONS,
            "notAllowedResourceActions": [],
        }],
    });
    json!({
        "@odata.type": "#microsoft.graph.deviceAndAppManagementRoleDefinition",
        "displayName": display_name,
        "description": "Start Remote Help sessions: view screen, take full control and elevation.",
        "rolePermissions": [permission],
        "isBuiltIn": false,
    })
}

/// The role assignment body. Scope is all licensed users and devices; Learn
/// notes the All Devices scope alone leaves out unenrolled devices.
pub fn remote_help_assignment_body(display_name: &str, role_id: &str, group_id: &str) -> Value {
    json!({
        "@odata.type": "#microsoft.graph.deviceAndAppManagementRoleAssignment",
        "displayName": display_name,
        "description": "Remote Help helpers",
        "members": [group_id],
        "scopeType": "allDevicesAndLicensedUsers",
        "roleDefinition@odata.bind": format!("https://graph.microsoft.com/beta/deviceManagement/roleDefinitions('{role_id}')"),
    })
}

fn is_guid(value: &str) -> bool {
    value.len() == 36 && value.chars().all(|c| c.is_ascii_hexdigit() || c == '-')
}

/// Create the custom Remote Help helper role.
pub async fn create_remote_help_role(
    access_token: &str,
    display_name: &str,
) -> Result<RemoteHelpObject, GraphError> {
    let name = display_name.trim();
    if name.is_empty() {
        return Err(input_error("Role name is required."));
    }
    let created: Value = GraphClient::new()
        .post(access_token, "/deviceManagement/roleDefinitions", "beta", &remote_help_role_body(name))
        .await
        .map_err(|error| annotate_scope(error, "DeviceManagementRBAC.ReadWrite.All"))?;
    Ok(RemoteHelpObject {
        id: created["id"].as_str().unwrap_or_default().to_string(),
        display_name: name.to_string(),
    })
}

/// Assign a role (built-in or custom) to the helper group. Returns the assignment id.
pub async fn assign_remote_help_role(
    access_token: &str,
    role_id: &str,
    assignment_name: &str,
    group_id: &str,
) -> Result<String, GraphError> {
    let assignment_name = assignment_name.trim();
    if assignment_name.is_empty() || assignment_name.chars().count() > 128 {
        return Err(input_error("Assignment name is required (128 characters or fewer)."));
    }
    if !is_guid(role_id) {
        return Err(input_error("Pick a role."));
    }
    if !is_guid(group_id) {
        return Err(input_error("Pick a helper group."));
    }
    let created: Value = GraphClient::new()
        .post(
            access_token,
            "/deviceManagement/roleAssignments",
            "beta",
            &remote_help_assignment_body(assignment_name, role_id, group_id),
        )
        .await
        .map_err(|error| annotate_scope(error, "DeviceManagementRBAC.ReadWrite.All"))?;
    Ok(created["id"].as_str().unwrap_or_default().to_string())
}
