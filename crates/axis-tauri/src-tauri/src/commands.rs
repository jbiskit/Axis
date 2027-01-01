use crate::AppState;
use axis_sdk::{
    add_directory_group_member, edit_policy_settings, apply_filter_names, apply_group_metadata, apply_kit_apply,
    apply_restore, assign_object_assignments, assignment_capabilities_for, assignment_target_ids,
    attach_catalog_icon, attach_catalog_intunewin, catalog_dependency_chain,
    collect_managed_device_diagnostics, copy_catalog_app_version, create_autopilot_profile,
    create_catalog_app, create_compliance_policy, create_directory_group,
    create_domain_join_profile, create_empty_kit, create_enrollment_limit,
    create_enrollment_platform_restriction, create_enrollment_status_page, create_laps_policy,
    create_local_pack, create_policy_with_settings, create_policy_with_template,
    create_tenant_script, create_winget_app, decode_access_token_claims, delete_catalog_apps,
    delete_graph_object, delete_managed_device, dest_dir_from_save_as, diff_pack_roots,
    checked_assignment_drafts, download_public_icon, drafts_from_graph_assignments, duplicate_graph_object_step, DuplicateError,
    enable_laps_for_tenant, export_selected_graph_objects, export_tenant_pack,
    fetch_app_protection_policies, fetch_applied_policy_settings, fetch_assignment_snapshot,
    fetch_autopilot_devices, fetch_autopilot_profile_assigned_devices, fetch_autopilot_profiles,
    fetch_baseline_export_json, fetch_baseline_reference_sources, fetch_catalog_icon,
    fetch_compliance_policies, fetch_compliance_policy_status_with_options,
    fetch_compliance_property_docs, fetch_configuration_policies,
    fetch_configuration_policy_template, fetch_device_configurations,
    fetch_endpoint_security_intents, fetch_enrollment_configurations_filtered,
    fetch_esp_blocking_apps, fetch_inspector_detail, fetch_group_policy_configurations,
    fetch_intune_readiness, fetch_laps_tenant_status, fetch_managed_device_detail,
    fetch_mdm_user_scope, update_mdm_user_scope, MdmUserScope, MdmUserScopePatch,
    fetch_mobile_apps, fetch_pack_artifact_text, fetch_policy_sets, fetch_policy_setting_issues,
    fetch_remediation_scripts, fetch_script_run_status, fetch_setting_conflict_details,
    fetch_store_apps, fetch_store_catalog_manifest, fetch_tenant_scripts,
    fetch_user_group_memberships, fetch_user_readiness, fetch_win32_apps,
    fetch_windows_autopilot_settings, fetch_windows_update_policies, finalize_snapshot,
    find_catalog_upload_matches, generate_environment_report, get_laps_credential_info,
    import_pack_json_document, import_pack_script_text, initiate_on_demand_remediation,
    label_assignment_ids, link_win32_app_dependency, link_win32_app_supersedence,
    list_assignment_filters, list_bitlocker_recovery_keys, list_catalog_apps,
    list_catalog_categories, list_configuration_policy_templates, list_directory_group_members,
    list_directory_groups, list_intune_audit_events,
    list_restore_candidates, list_snapshots, load_category_settings, mobile_app_delete_links,
    mobile_app_relationships, normalize_assignment_drafts_for, open_pack_workspace,
    open_pack_workspace_from_source, plan_kit_apply, plan_restore, prepare_snapshot_export,
    read_catalog_app_config, read_local_icon, reboot_managed_device, remote_lock_managed_device,
    remove_directory_group_member, remove_settings_from_policy, resolve_directory_groups,
    retire_managed_device,
    reveal_bitlocker_recovery_key, reveal_laps_credentials, rotate_managed_device_laps_password,
    save_catalog_app_config, search_catalog_settings, search_directory_groups,
    search_readiness_users, search_store_catalog, snapshot_label, snapshot_pack_dir,
    sync_managed_device, sync_windows_autopilot_devices, unlink_win32_app_dependency,
    unlink_win32_app_supersedence, update_autopilot_device_properties, update_autopilot_profile,
    update_directory_group,
    update_compliance_policy, update_enrollment_limit, update_enrollment_platform_restrictions,
    create_windows_update_ring, fetch_windows_update_ring, update_windows_update_ring,
    WindowsUpdateRing,
    create_feature_update_profile, fetch_feature_update_profile, update_feature_update_profile,
    FeatureUpdateProfile,
    fetch_feature_update_eligibility, FeatureUpdateEligibility,
    fetch_feature_update_catalog, FeatureUpdateCatalogItem,
    update_object_metadata, update_script_content, update_win32_app, update_winget_app,
    upload_catalog_win32, wipe_managed_device, write_pack_kit, AppProtectionPolicy,
    AppliedPolicySettingsLoad, AssignmentCapabilities, AssignmentDraft, AssignmentFilter,
    AssignmentSnapshot, AutopilotDevice, AutopilotProfile, BaselineReferenceSourceInput,
    BaselineReferenceSourceLoad, BitLockerRecoveryKeySummary, CatalogAppDocument, CatalogAppIcon,
    CatalogAppSummary, CatalogCategory, CatalogDependencyChain, CatalogIndexState,
    CatalogIntuneWinFile, CatalogPolicySummary, CatalogSearchResult, CategorySettingsLoad,
    ClientContainerStatus, ClientSnapshotSummary, CompliancePolicyStatusReport,
    ConfigurationPolicyTemplateSummary, CopyCatalogAppInput, CreateAutopilotProfileInput,
    CreateCatalogAppInput, CreateCompliancePolicyInput, CreateDirectoryGroupInput,
    CreateDomainJoinInput, CreateEnrollmentLimitInput, CreateEnrollmentPlatformRestrictionInput,
    CreateEnrollmentStatusPageInput, CreateLapsPolicyInput, CreateLocalPackInput,
    CreateTenantScriptInput, CreateWinGetAppInput, CreatedCatalogPolicy, CreatedDomainJoinProfile,
    CreatedEnrollmentStatusPage, DirectoryAuditEvent, DirectoryGroup, DirectoryGroupMember,
    DirectoryGroupMembership,
    DuplicatedObject, EnvironmentReport, EnvironmentReportProgress, EnvironmentReportSelection,
    EspBlockingApp, GraphObjectDetail, InventoryList, KitApplyPlan, KitApplyResult,
    LapsCredentialInfo, LapsTenantStatus, MobileAppSummary, PackDiffReport, PackExportObject,
    PackExportOptions, PackExportProgress, PackExportResult, PackImportResult, PackKitSummary,
    PackKitWriteInput, PackWorkspace, PolicySetSummary, PolicySettingIssue, ReadinessReport,
    ReadinessUserHit, RemediationDeviceStatusReport, RestoreApplyResult, RestoreCandidate,
    RestoreMode, RestoreOptions, RestorePlan, RestoreStep, SaveCatalogAppInput, SelectedExportResult, SessionMode,
    SettingConflictDetail, SettingsCatalogPlatform, SnapshotManifest, StoreCatalogHit,
    StoreCatalogManifest, TenantScriptSummary, UpdateAutopilotProfileInput,
    UpdateCompliancePolicyInput, UpdateEnrollmentLimitInput,
    UpdateEnrollmentPlatformRestrictionsInput, UpdateObjectMetadataInput, UpdateScriptContentInput,
    UpdateWin32AppInput, UpdateWinGetAppInput, UpdatedObjectMetadata, UserReadinessReport,
    Win32AppMatch, Win32UploadResult, WindowsAutopilotSettings, WindowsUpdatePolicy,
    SNAPSHOT_REPORT_DIR,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InventoryResponse<T> {
    pub list: InventoryList<T>,
    pub error: Option<String>,
    pub transient: bool,
    pub mode: &'static str,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceDetailResponse {
    pub device: Option<axis_sdk::ManagedDeviceDetail>,
    pub error: Option<String>,
    pub mode: &'static str,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CapabilityStatus {
    pub available: bool,
    pub reason: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BaselineReferenceSourcesResponse {
    pub sources: Vec<BaselineReferenceSourceLoad>,
}

#[tauri::command]
pub async fn fetch_baseline_reference_sources_cmd(
    sources: Option<Vec<BaselineReferenceSourceInput>>,
) -> Result<BaselineReferenceSourcesResponse, String> {
    let load = fetch_baseline_reference_sources(sources.unwrap_or_default()).await;
    Ok(BaselineReferenceSourcesResponse {
        sources: load.sources,
    })
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BaselineExportResponse {
    pub document: Option<Value>,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn fetch_baseline_export_cmd(
    download_url: String,
    token: Option<String>,
) -> Result<BaselineExportResponse, String> {
    match fetch_baseline_export_json(&download_url, token.as_deref()).await {
        Ok(document) => Ok(BaselineExportResponse {
            document: Some(document),
            error: None,
        }),
        Err(error) => Ok(BaselineExportResponse {
            document: None,
            error: Some(error.to_string()),
        }),
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PackArtifactTextResponse {
    pub text: Option<String>,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn fetch_pack_artifact_text_cmd(
    download_url: String,
    token: Option<String>,
) -> Result<PackArtifactTextResponse, String> {
    match fetch_pack_artifact_text(&download_url, token.as_deref()).await {
        Ok(text) => Ok(PackArtifactTextResponse {
            text: Some(text),
            error: None,
        }),
        Err(error) => Ok(PackArtifactTextResponse {
            text: None,
            error: Some(error.to_string()),
        }),
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PackImportResponse {
    pub result: Option<PackImportResult>,
    pub error: Option<String>,
    pub mode: &'static str,
}

#[tauri::command]
pub async fn import_pack_json_document_cmd(
    state: State<'_, AppState>,
    document: Value,
    display_name: Option<String>,
    description: Option<String>,
) -> Result<PackImportResponse, String> {
    ensure_write_allowed(&state).await?;
    let Some(token) = session_token(&state).await? else {
        return Ok(PackImportResponse {
            result: None,
            error: Some("Not signed in.".into()),
            mode: "live",
        });
    };
    match import_pack_json_document(
        &token,
        &document,
        display_name.as_deref(),
        description.as_deref(),
    )
    .await
    {
        Ok(result) => Ok(PackImportResponse {
            result: Some(result),
            error: None,
            mode: "live",
        }),
        Err(error) => Ok(PackImportResponse {
            result: None,
            error: Some(error.to_string()),
            mode: "live",
        }),
    }
}

#[tauri::command]
pub async fn import_pack_script_text_cmd(
    state: State<'_, AppState>,
    text: String,
    display_name: Option<String>,
    description: Option<String>,
) -> Result<PackImportResponse, String> {
    ensure_write_allowed(&state).await?;
    let Some(token) = session_token(&state).await? else {
        return Ok(PackImportResponse {
            result: None,
            error: Some("Not signed in.".into()),
            mode: "live",
        });
    };
    match import_pack_script_text(
        &token,
        &text,
        display_name.as_deref(),
        description.as_deref(),
    )
    .await
    {
        Ok(result) => Ok(PackImportResponse {
            result: Some(result),
            error: None,
            mode: "live",
        }),
        Err(error) => Ok(PackImportResponse {
            result: None,
            error: Some(error.to_string()),
            mode: "live",
        }),
    }
}

#[tauri::command]
pub async fn pick_local_pack_folder_cmd(title: Option<String>) -> Result<Option<String>, String> {
    let title = title
        .and_then(|value| {
            let trimmed = value.trim().to_string();
            if trimmed.is_empty() {
                None
            } else {
                Some(trimmed)
            }
        })
        .unwrap_or_else(|| "Choose an Axis pack folder".into());
    tokio::task::spawn_blocking(move || {
        rfd::FileDialog::new()
            .set_title(&title)
            .pick_folder()
            .map(|path| path.to_string_lossy().into_owned())
    })
    .await
    .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn open_pack_workspace_cmd(pack_root: String) -> Result<PackWorkspace, String> {
    open_pack_workspace(&pack_root).map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn open_pack_workspace_from_source_cmd(
    source: BaselineReferenceSourceInput,
) -> Result<PackWorkspace, String> {
    open_pack_workspace_from_source(source)
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn write_pack_kit_cmd(input: PackKitWriteInput) -> Result<PackKitSummary, String> {
    write_pack_kit(input).map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn create_pack_kit_cmd(
    pack_root: String,
    name: Option<String>,
) -> Result<PackKitSummary, String> {
    create_empty_kit(&pack_root, name.as_deref().unwrap_or("New kit"))
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn create_local_pack_cmd(input: CreateLocalPackInput) -> Result<PackWorkspace, String> {
    create_local_pack(input).map_err(|error| error.to_string())
}

/// An explicit folder is that catalog. With no folder, the open tenant container is the catalog.
fn catalog_root(state: &AppState, requested: Option<&str>) -> Result<std::path::PathBuf, String> {
    if let Some(requested) = requested.map(str::trim).filter(|value| !value.is_empty()) {
        let path = std::path::PathBuf::from(requested);
        if !path.is_dir() {
            return Err(format!("Local repo not found: {}", path.display()));
        }
        return Ok(path);
    }
    if let Some(active) = state.client_container.active_path() {
        return Ok(active);
    }
    Err("Choose a local repo, or open a client container.".into())
}

fn path_inside(root: &std::path::Path, candidate: &std::path::Path) -> bool {
    let root = root.canonicalize().unwrap_or_else(|_| root.to_path_buf());
    let candidate = candidate
        .canonicalize()
        .unwrap_or_else(|_| candidate.to_path_buf());
    candidate.starts_with(&root)
}

fn same_open_container(state: &AppState, root: &std::path::Path) -> bool {
    let Some(active) = state.client_container.active_path() else {
        return false;
    };
    path_inside(&active, root) && path_inside(root, &active)
}

fn discard_if_container_closed(
    state: &AppState,
    root: &std::path::Path,
    snap_root: &std::path::Path,
) -> Result<(), String> {
    if same_open_container(state, root) {
        return Ok(());
    }
    let _ = std::fs::remove_dir_all(snap_root);
    Err("Client container was closed. Snapshot files were removed from that folder.".into())
}

#[tauri::command]
pub async fn list_catalog_apps_cmd(
    state: State<'_, AppState>,
    source_root: Option<String>,
) -> Result<Vec<CatalogAppSummary>, String> {
    let requested = source_root
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty());
    if state.client_container.active_path().is_none() && requested.is_none() {
        return Ok(Vec::new());
    }
    let root = catalog_root(&state, requested)?;
    list_catalog_apps(&root.to_string_lossy()).map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn create_catalog_app_cmd(
    state: State<'_, AppState>,
    mut input: CreateCatalogAppInput,
) -> Result<CatalogAppSummary, String> {
    let root = catalog_root(&state, Some(input.source_root.as_str()))?;
    input.source_root = root.to_string_lossy().into_owned();
    create_catalog_app(input).map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn copy_catalog_app_version_cmd(
    state: State<'_, AppState>,
    input: CopyCatalogAppInput,
) -> Result<CatalogAppSummary, String> {
    let root = catalog_root(&state, input.source_root.as_deref())?;
    let source = std::path::PathBuf::from(input.source_app_path.trim());
    if !source.is_dir() || !path_inside(&root, &source) {
        return Err("That package is not in the selected catalog.".into());
    }
    copy_catalog_app_version(input).map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn delete_catalog_apps_cmd(
    state: State<'_, AppState>,
    source_root: Option<String>,
    app_paths: Vec<String>,
) -> Result<Vec<String>, String> {
    let root = catalog_root(&state, source_root.as_deref())?;
    for path in &app_paths {
        let app = std::path::PathBuf::from(path.trim());
        if path.trim().is_empty() || !app.is_dir() || !path_inside(&root, &app) {
            return Err("That package is not in the selected catalog.".into());
        }
    }
    delete_catalog_apps(&root.to_string_lossy(), &app_paths).map_err(|error| error.to_string())
}

fn require_catalog_package(
    state: &AppState,
    source_root: Option<&str>,
    app_path: &str,
) -> Result<std::path::PathBuf, String> {
    let root = catalog_root(state, source_root)?;
    let app = std::path::PathBuf::from(app_path.trim());
    if !app.is_dir() || !path_inside(&root, &app) {
        return Err("That package is not in the selected catalog.".into());
    }
    Ok(app)
}

#[tauri::command]
pub async fn catalog_dependency_chain_cmd(
    state: State<'_, AppState>,
    app_path: String,
    source_root: Option<String>,
) -> Result<CatalogDependencyChain, String> {
    let app = require_catalog_package(&state, source_root.as_deref(), &app_path)?;
    let root = catalog_root(&state, source_root.as_deref())?;
    tokio::task::spawn_blocking(move || catalog_dependency_chain(&root.to_string_lossy(), &app.to_string_lossy()))
        .await.map_err(|error| error.to_string())?
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn read_catalog_app_config_cmd(
    state: State<'_, AppState>,
    app_path: String,
    source_root: Option<String>,
) -> Result<CatalogAppDocument, String> {
    let app = require_catalog_package(&state, source_root.as_deref(), &app_path)?;
    tokio::task::spawn_blocking(move || read_catalog_app_config(&app.to_string_lossy()))
        .await.map_err(|error| error.to_string())?
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn save_catalog_app_config_cmd(
    state: State<'_, AppState>,
    source_root: Option<String>,
    input: SaveCatalogAppInput,
) -> Result<CatalogAppDocument, String> {
    let app = require_catalog_package(&state, source_root.as_deref(), &input.app_path)?;
    tokio::task::spawn_blocking(move || save_catalog_app_config(SaveCatalogAppInput {
        app_path: app.to_string_lossy().into_owned(),
        config: input.config,
    }))
    .await.map_err(|error| error.to_string())?
    .map_err(|error| error.to_string())
}

const INTUNEWIN_UPLOAD_PROGRESS_EVENT: &str = "axis-intunewin-upload-progress";

#[tauri::command]
pub async fn pick_intunewin_file_cmd() -> Result<Option<String>, String> {
    let path = tokio::task::spawn_blocking(|| {
        rfd::FileDialog::new()
            .set_title("Attach IntuneWin package")
            .add_filter("IntuneWin", &["intunewin"])
            .pick_file()
    })
    .await
    .map_err(|error| error.to_string())?;
    Ok(path.map(|path| path.to_string_lossy().into_owned()))
}

#[tauri::command]
pub async fn attach_catalog_intunewin_cmd(
    state: State<'_, AppState>,
    app_path: String,
    source_root: Option<String>,
    file_path: String,
) -> Result<CatalogIntuneWinFile, String> {
    let app = require_catalog_package(&state, source_root.as_deref(), &app_path)?;
    let package = app.to_string_lossy().into_owned();
    tokio::task::spawn_blocking(move || attach_catalog_intunewin(&package, &file_path))
        .await
        .map_err(|error| error.to_string())?
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn find_catalog_upload_matches_cmd(
    state: State<'_, AppState>,
    app_path: String,
    source_root: Option<String>,
) -> Result<Vec<Win32AppMatch>, String> {
    let Some(token) = session_token(&state).await? else {
        return Err("Not signed in.".into());
    };
    let package = require_catalog_package(&state, source_root.as_deref(), &app_path)?;
    find_catalog_upload_matches(&token, &package.to_string_lossy())
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn link_catalog_dependency_cmd(
    state: State<'_, AppState>,
    parent_app_id: String,
    target_app_id: String,
    auto_install: bool,
) -> Result<(), String> {
    ensure_write_allowed(&state).await?;
    let Some(token) = session_token(&state).await? else {
        return Err("Not signed in.".into());
    };
    link_win32_app_dependency(&token, &parent_app_id, &target_app_id, auto_install)
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn unlink_mobile_app_dependency_cmd(
    state: State<'_, AppState>,
    parent_app_id: String,
    target_app_id: String,
) -> Result<(), String> {
    ensure_write_allowed(&state).await?;
    let Some(token) = session_token(&state).await? else {
        return Err("Not signed in.".into());
    };
    unlink_win32_app_dependency(&token, &parent_app_id, &target_app_id)
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn link_mobile_app_supersedence_cmd(
    state: State<'_, AppState>,
    newer_app_id: String,
    older_app_id: String,
    replace: bool,
) -> Result<(), String> {
    ensure_write_allowed(&state).await?;
    let Some(token) = session_token(&state).await? else {
        return Err("Not signed in.".into());
    };
    link_win32_app_supersedence(&token, &newer_app_id, &older_app_id, replace)
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn unlink_mobile_app_supersedence_cmd(
    state: State<'_, AppState>,
    newer_app_id: String,
    older_app_id: String,
) -> Result<(), String> {
    ensure_write_allowed(&state).await?;
    let Some(token) = session_token(&state).await? else {
        return Err("Not signed in.".into());
    };
    unlink_win32_app_supersedence(&token, &newer_app_id, &older_app_id)
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn upload_catalog_intunewin_cmd(
    app: AppHandle,
    state: State<'_, AppState>,
    app_path: String,
    source_root: Option<String>,
    expected_selection: String,
    existing_app_id: Option<String>,
    content_only: Option<bool>,
) -> Result<Win32UploadResult, String> {
    ensure_write_allowed(&state).await?;
    let Some(token) = session_token(&state).await? else {
        return Err("Not signed in.".into());
    };
    let package = require_catalog_package(&state, source_root.as_deref(), &app_path)?;
    let package = package.to_string_lossy().into_owned();
    upload_catalog_win32(
        &token,
        &package,
        &expected_selection,
        existing_app_id.as_deref(),
        content_only.unwrap_or(false),
        |progress| {
            let _ = app.emit(INTUNEWIN_UPLOAD_PROGRESS_EVENT, &progress);
        },
    )
    .await
    .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn pick_app_icon_cmd() -> Result<Option<String>, String> {
    let path = tokio::task::spawn_blocking(|| {
        rfd::FileDialog::new()
            .set_title("Choose app icon")
            .add_filter("PNG or JPEG", &["png", "jpg", "jpeg"])
            .pick_file()
    })
    .await
    .map_err(|error| error.to_string())?;
    Ok(path.map(|path| path.to_string_lossy().into_owned()))
}

#[tauri::command]
pub async fn read_local_app_icon_cmd(file_path: String) -> Result<CatalogAppIcon, String> {
    let source = std::path::PathBuf::from(file_path);
    tokio::task::spawn_blocking(move || read_local_icon(&source))
        .await
        .map_err(|error| error.to_string())?
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn fetch_public_app_icon_cmd(url: String) -> Result<CatalogAppIcon, String> {
    download_public_icon(&url)
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn attach_catalog_icon_cmd(
    state: State<'_, AppState>,
    app_path: String,
    source_root: Option<String>,
    file_path: String,
) -> Result<CatalogAppIcon, String> {
    let app = require_catalog_package(&state, source_root.as_deref(), &app_path)?;
    let source = std::path::PathBuf::from(file_path);
    tokio::task::spawn_blocking(move || attach_catalog_icon(&app, &source))
        .await
        .map_err(|error| error.to_string())?
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn fetch_catalog_icon_cmd(
    state: State<'_, AppState>,
    app_path: String,
    source_root: Option<String>,
    url: String,
) -> Result<CatalogAppIcon, String> {
    let app = require_catalog_package(&state, source_root.as_deref(), &app_path)?;
    fetch_catalog_icon(&app, &url)
        .await
        .map_err(|error| error.to_string())
}

const KIT_APPLY_PROGRESS_EVENT: &str = "axis-pack-kit-apply-progress";

#[tauri::command]
pub async fn plan_pack_kit_apply_cmd(
    state: State<'_, AppState>,
    pack_root: String,
    kit_rel_path: String,
    mode: String,
) -> Result<KitApplyPlan, String> {
    let Some(token) = session_token(&state).await? else {
        return Err("Sign in to plan applying a kit.".into());
    };
    let mode = RestoreMode::parse(&mode).map_err(|error| error.to_string())?;
    let root = std::path::PathBuf::from(pack_root.trim());
    if !root.is_dir() {
        return Err("Local pack folder is required to apply a kit.".into());
    }
    let exchange = pack_admin_tokens(&state).await;
    plan_kit_apply(&token, &exchange, &root, kit_rel_path.trim(), mode)
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn apply_pack_kit_cmd(
    app: AppHandle,
    state: State<'_, AppState>,
    pack_root: String,
    kit_rel_path: String,
    mode: String,
    keys: Vec<String>,
    expected_live_ids: std::collections::HashMap<String, String>,
    retry_step: Option<RestoreStep>,
) -> Result<KitApplyResult, String> {
    ensure_write_allowed(&state).await?;
    let Some(token) = session_token(&state).await? else {
        return Err("Sign in to apply a kit.".into());
    };
    let mode = RestoreMode::parse(&mode).map_err(|error| error.to_string())?;
    let root = std::path::PathBuf::from(pack_root.trim());
    if !root.is_dir() {
        return Err("Local pack folder is required to apply a kit.".into());
    }
    if keys.is_empty() {
        return Err("Select at least one object to apply.".into());
    }
    let exchange = pack_admin_tokens(&state).await;
    let options = RestoreOptions { expected_live_ids, retry_step, ..Default::default() };
    apply_kit_apply(&token, &exchange, &root, kit_rel_path.trim(), mode, &keys, options, |message| {
        let _ = app.emit(KIT_APPLY_PROGRESS_EVENT, &message);
    })
    .await
    .map_err(|error| error.to_string())
}

/// Pack (or one kit) compared with the signed-in tenant, for the Policy Packs drift view.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PackComparePlan {
    pub revision: Option<String>,
    pub items: Vec<axis_sdk::RestorePlanItem>,
    pub warnings: Vec<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PackTarget {
    tenant_id: String,
    client_id: String,
    revision: Option<String>,
}

fn pack_revision(root: &std::path::Path) -> Result<String, String> {
    use sha2::{Digest, Sha256};
    let paths = axis_sdk::list_restore_candidates(root).map_err(|e| e.to_string())?
        .into_iter().flat_map(|item| item.rel_paths).collect::<std::collections::BTreeSet<_>>();
    if paths.is_empty() {
        return Err("This folder contains no supported policy artifacts.".into());
    }
    let mut hash = Sha256::new();
    for path in paths {
        let bytes = std::fs::read(root.join(&path)).map_err(|e| format!("{path}: {e}"))?;
        hash.update(Sha256::digest(path.as_bytes()));
        hash.update(Sha256::digest(bytes));
    }
    Ok(format!("{:x}", hash.finalize()))
}

async fn saved_connection(state: &State<'_, AppState>, tenant_id: &str, client_id: &str, write: bool)
    -> Result<(axis_sdk::AuthManager, String), String> {
    let auth = axis_sdk::AuthManager::detached();
    let outcome = auth.use_saved_connection(client_id, state.auth.discovery_active().await)
        .await.map_err(|e| e.to_string())?;
    let axis_sdk::StoredSignInOutcome::SignedIn { mode, .. } = outcome else {
        return Err("Saved sign-in expired. In Portfolio → Tenants, choose Sign in and then Renew.".into());
    };
    if write && mode != SessionMode::Admin {
        return Err("Choose a Read & Write connection in Portfolio → Tenants.".into());
    }
    let token = auth.get_session_token().await.map_err(|e| e.to_string())?
        .ok_or("Saved connection expired.")?.access_token;
    if !matches_tenant(&token, tenant_id) {
        return Err("The saved connection belongs to a different tenant. Reconnect and preview again.".into());
    }
    Ok((auth, token))
}

fn matches_tenant(token: &str, tenant_id: &str) -> bool {
    axis_sdk::decode_access_token_claims(token).tid
        .is_some_and(|id| !id.is_empty() && id.eq_ignore_ascii_case(tenant_id))
}

#[tauri::command]
pub async fn archive_usage_cmd(
    state: State<'_, AppState>, tenant_id: String, client_id: Option<String>, upn: String,
) -> Result<serde_json::Value, String> {
    let connection = match client_id {
        Some(client) => saved_connection(&state, &tenant_id, &client, false).await?.0.get_exchange_token().await,
        None => state.auth.get_exchange_token().await,
    };
    let (token, id) = connection.map_err(|e| e.to_string())?.ok_or("Exchange sign-in required.")?;
    if !id.eq_ignore_ascii_case(&tenant_id) || !matches_tenant(&token, &tenant_id) {
        return Err("Exchange connection does not match the selected tenant.".into());
    }
    axis_sdk::archive_usage(&token, &tenant_id, &upn).await
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum TenantSection { Overview, Health, Settings, Report, Insights, Checks, AuditRecords }

#[tauri::command]
pub async fn tenant_insights_cmd(
    state: State<'_, AppState>, app: AppHandle, tenant_id: String,
    client_id: Option<String>, section: TenantSection,
    sources: Option<Vec<axis_sdk::ReportSource>>,
    audit_query_id: Option<String>,
    checks: Option<Vec<axis_sdk::InventoryCheck>>,
    webview: tauri::Webview, on_progress: Option<tauri::ipc::JavaScriptChannelId>,
) -> Result<serde_json::Value, String> {
    // Progress belongs to the invoking view. It contains only source keys or counts.
    let progress = on_progress.map(|id| id.channel_on::<_, serde_json::Value>(webview));
    let notify = |value| {
        if let Some(channel) = &progress { let _ = channel.send(value); }
    };
    let (connection, token) = match client_id {
        Some(client) => {
            let (auth, token) = saved_connection(&state, &tenant_id, &client, false).await?;
            (Some(auth), token)
        }
        None => {
            let token = session_token(&state).await?.ok_or("Connect this tenant from Portfolio → Tenants.")?;
            if !matches_tenant(&token, &tenant_id) {
                return Err("The active tenant changed. Refresh the dashboard.".into());
            }
            (None, token)
        }
    };
    let scopes = decode_access_token_claims(&token).scp.unwrap_or_default()
        .split_whitespace().map(str::to_owned).collect::<Vec<_>>();
    match section {
        TenantSection::Overview => {
            let (glance, health) = tokio::join!(
                axis_sdk::fetch_tenant_glance(&token, &scopes),
                axis_sdk::fetch_tenant_health(&token),
            );
            let data = glance.map_err(|e| e.to_string())?;
            Ok(serde_json::json!({
                "inventory": data.inventory, "conflicts": data.conflicts,
                "secureScore": data.secure_score, "secureScoreWarning": data.secure_score_warning,
                "failures": data.failures, "health": health, "at": data.fetched_at,
                "devices": data.devices, "compliance": data.compliance, "warnings": data.warnings,
            }))
        }
        TenantSection::Checks => {
            let checks = checks.filter(|items| !items.is_empty()).ok_or("Select an inventory check.")?;
            Ok(axis_sdk::fetch_assessment_inventory_with_progress(&token, &checks,
                |done| notify(serde_json::json!(done))).await)
        }
        TenantSection::Health => serde_json::to_value(axis_sdk::fetch_tenant_health(&token).await)
            .map_err(|e| e.to_string()),
        TenantSection::Settings => axis_sdk::dashboard_settings(&token).await.map_err(|e| e.to_string()),
        TenantSection::AuditRecords => {
            let id = audit_query_id.ok_or("Choose a completed Purview audit search.")?;
            axis_sdk::audit_search_records(&token, &tenant_id, &id).await
        }
        TenantSection::Insights => {
            let auth = connection.as_ref().unwrap_or(state.auth.as_ref());
            let kinds = sources.iter().flatten().filter_map(axis_sdk::ReportSource::admin_kind);
            let mut admin = axis_sdk::AdminTokens::default();
            let for_tenant = |(access, id): &(String, String)| {
                id.eq_ignore_ascii_case(&tenant_id) && matches_tenant(access, &tenant_id)
            };
            if kinds.clone().any(axis_sdk::is_exchange_review_kind) {
                admin.exchange = auth.get_exchange_token().await.ok().flatten().filter(for_tenant);
            }
            if kinds.clone().any(axis_sdk::is_compliance_review_kind) {
                admin.compliance = auth.get_compliance_token().await.ok().flatten().filter(for_tenant);
            }
            let mut data = axis_sdk::tenant_reports_with_progress(&token, &scopes, sources.as_deref(), &admin,
                |source| notify(serde_json::json!(source))).await;
            let concealed = data["mailboxes"].as_array().is_some_and(|rows| !rows.is_empty() &&
                rows.iter().all(|row| !row["User Principal Name"].as_str().is_some_and(|s| s.contains('@'))));
            if concealed || data["errors"]["mailboxes"].is_string() {
                let result = match auth.get_exchange_token().await {
                    Ok(Some((exchange, id))) if id.eq_ignore_ascii_case(&tenant_id) && matches_tenant(&exchange, &tenant_id) =>
                        axis_sdk::exchange_mailboxes(&exchange, &tenant_id).await,
                    Ok(Some(_)) => Err("Exchange connection does not match the selected tenant.".into()),
                    Ok(None) => Err("Exchange sign-in required.".into()),
                    Err(e) => Err(e.to_string()),
                };
                match result {
                    Ok(rows) => {
                        data["mailboxes"] = Value::Array(rows);
                        if let Some(errors) = data["errors"].as_object_mut() { errors.remove("mailboxes"); }
                    }
                    Err(reason) => data["mailboxWarning"] = Value::String(reason),
                }
            }
            Ok(data)
        }
        TenantSection::Report => {
            let report = generate_environment_report(&token, &app.package_info().version.to_string(),
                None, None, &scopes, &EnvironmentReportSelection::default(), |_| {})
                .await.map_err(|e| e.to_string())?;
            serde_json::to_value(report).map_err(|e| e.to_string())
        }
    }
}

// A dashboard deployment never replaces the interactive session, even when another tenant is open.
async fn pack_connection(state: &State<'_, AppState>, target: Option<&PackTarget>, write: bool)
    -> Result<(String, axis_sdk::AdminTokens), String>
{
    let Some(target) = target else {
        let token = session_token(state).await?.ok_or("Sign in to use this pack.")?;
        return Ok((token, pack_admin_tokens(state).await));
    };
    let (auth, token) = saved_connection(state, &target.tenant_id, &target.client_id, write).await?;
    let admin = axis_sdk::AdminTokens {
        exchange: auth.get_exchange_token().await.ok().flatten(),
        compliance: auth.get_compliance_token().await.ok().flatten(),
    };
    for (access, id) in [&admin.exchange, &admin.compliance].into_iter().flatten() {
        if !id.eq_ignore_ascii_case(&target.tenant_id) || !matches_tenant(access, &target.tenant_id) {
            return Err("Admin token tenant mismatch. Reconnect and preview again.".into());
        }
    }
    Ok((token, admin))
}

fn local_pack_root(pack_root: &str) -> Result<std::path::PathBuf, String> {
    let root = std::path::PathBuf::from(pack_root.trim());
    if !root.is_dir() {
        return Err("Comparing needs a local pack folder. Clone GitHub packs first.".into());
    }
    Ok(root)
}

#[tauri::command]
pub async fn preview_pack_policy_cmd(
    state: State<'_, AppState>, pack_root: String, key: String, dependencies: Value,
) -> Result<Value, String> {
    let root = local_pack_root(&pack_root)?;
    let mut preview = axis_sdk::preview_pack_policy(&root, key, &dependencies).map_err(|error| error.to_string())?;
    // Some exported packs omit expanded definitions. Use the local Graph index without a tenant read.
    if preview["kind"] == "catalogPolicy" {
        let platform = parse_catalog_platform(preview["platform"].as_str().unwrap_or_default());
        let rows = preview["rows"].as_array().ok_or("Missing policy conditions")?;
        let ids = rows.iter().filter_map(|r| r["condition"].as_str()?.rsplit('/').next()).collect();
        let mut labels = serde_json::Map::new();
        let mut categories = std::collections::HashMap::new();
        for setting in state.catalog_index.definitions(platform, &ids) {
            let mut choices = serde_json::Map::new();
            if let Some(category) = &setting.category_id {
                let cached = categories.entry(category.clone())
                    .or_insert_with(|| state.catalog_index.cached_category_settings(platform, category));
                if let Some(detail) = cached.as_ref().and_then(|c| c.by_id.get(&setting.id)) {
                    for option in &detail.options {
                        choices.insert(option.item_id.clone(), Value::String(option.display_name.clone()));
                    }
                }
            }
            labels.insert(setting.id, serde_json::json!({
                "title": setting.display_name, "description": setting.description.or(setting.help_text), "choices": choices,
            }));
        }
        preview["definitions"] = Value::Object(labels);
    }
    Ok(preview)
}

/// Items in a local pack (kit or flat) without touching the tenant.
#[tauri::command]
pub fn list_pack_items_cmd(pack_root: String) -> Result<Vec<axis_sdk::RestoreCandidate>, String> {
    let root = local_pack_root(&pack_root)?;
    axis_sdk::list_restore_candidates(&root).map_err(|error| error.to_string())
}

/// Plan in Add mode: that one pass labels every item as missing (`willAdd`),
/// identical, differing (`settingsDiffer`), present-but-not-compared
/// (`skipExists`) or unsupported, which is everything the drift view shows.
#[tauri::command]
pub async fn plan_pack_compare_cmd(
    state: State<'_, AppState>,
    pack_root: String,
    kit_rel_path: Option<String>,
    target: Option<PackTarget>,
    selected_keys: Option<Vec<String>>,
) -> Result<PackComparePlan, String> {
    if let Some(keys) = &selected_keys {
        if keys.is_empty() || keys.iter().any(|key| key.trim().is_empty()) {
            return Err("Select at least one policy to compare.".into());
        }
        if kit_rel_path.as_deref().is_some_and(|kit| !kit.trim().is_empty()) {
            return Err("Choose either a kit or individual pack policies.".into());
        }
    }
    let root = local_pack_root(&pack_root)?;
    let (token, exchange) = pack_connection(&state, target.as_ref(), false).await?;
    let revision = target.as_ref().map(|_| pack_revision(&root)).transpose()?;
    let plan = match kit_rel_path.as_deref().map(str::trim).filter(|kit| !kit.is_empty()) {
        Some(kit) => plan_kit_apply(&token, &exchange, &root, kit, RestoreMode::Add)
            .await
            .map(|plan| PackComparePlan {
                revision,
                items: plan.items,
                warnings: plan.warnings,
            })
            .map_err(|error| error.to_string()),
        None => plan_restore(&token, &exchange, &root, "pack", RestoreMode::Add,
            selected_keys.as_deref().unwrap_or_default(), target.is_some())
            .await
            .map(|plan| PackComparePlan {
                revision,
                items: plan.items,
                warnings: plan.warnings,
            })
            .map_err(|error| error.to_string()),
    }?;
    if target.is_some() && plan.revision.as_ref() != Some(&pack_revision(&root)?) {
        return Err("Pack changed during comparison. Evaluate again.".into());
    }
    Ok(plan)
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PackApplyChangesResult {
    pub items: Vec<axis_sdk::RestorePlanItem>,
    pub added: u32,
    pub updated: u32,
    pub skipped: u32,
    pub failed: u32,
    pub warnings: Vec<String>,
}

/// Create the missing items (`add_keys`, Add mode), then update differing ones
/// in place (`update_keys`, Update mode). Nothing is deleted.
#[tauri::command]
pub async fn apply_pack_changes_cmd(
    app: AppHandle,
    state: State<'_, AppState>,
    target: Option<PackTarget>,
    pack_root: String,
    kit_rel_path: Option<String>,
    add_keys: Vec<String>,
    update_keys: Vec<String>,
    expected_live_ids: std::collections::HashMap<String, String>,
    retry_step: Option<RestoreStep>,
) -> Result<PackApplyChangesResult, String> {
    if target.is_none() || state.auth.is_signed_in().await {
        ensure_write_allowed(&state).await?;
    }
    if add_keys.is_empty() && update_keys.is_empty() {
        return Err("Select at least one item to apply.".into());
    }
    let root = local_pack_root(&pack_root)?;
    let kit = kit_rel_path
        .as_deref()
        .map(str::trim)
        .filter(|kit| !kit.is_empty())
        .map(str::to_string);

    let (token, exchange) = pack_connection(&state, target.as_ref(), true).await?;
    if let Some(target) = &target {
        if target.revision.as_ref() != Some(&pack_revision(&root)?) {
            return Err("Pack contents changed. Preview again before deploying.".into());
        }
    }
    let mut out = PackApplyChangesResult {
        items: Vec::new(),
        added: 0,
        updated: 0,
        skipped: 0,
        failed: 0,
        warnings: Vec::new(),
    };
    for (mode, keys) in [(RestoreMode::Add, &add_keys), (RestoreMode::Update, &update_keys)] {
        if keys.is_empty() {
            continue;
        }
        let progress = |message: String| {
            let _ = app.emit(KIT_APPLY_PROGRESS_EVENT, &message);
        };
        let options = RestoreOptions {
            check_similar: target.is_some(),
            expected_live_ids: expected_live_ids.clone(),
            retry_step,
            ..Default::default()
        };
        let batch = match kit.as_deref() {
            Some(kit) => apply_kit_apply(&token, &exchange, &root, kit, mode, keys, options, progress)
                .await.map(|r| (r.items, r.added, r.updated, r.skipped, r.failed, r.warnings)),
            None => apply_restore(&token, &exchange, &root, "pack", mode, keys, options, progress)
                .await.map(|r| (r.items, r.added, r.updated, r.skipped, r.failed, r.warnings)),
        };
        let (items, added, updated, skipped, failed, warnings) = match batch {
            Ok(result) => result,
            Err(error) => {
                let reason = error.to_string();
                out.failed += keys.len() as u32;
                out.items.extend(keys.iter().map(|key| axis_sdk::RestorePlanItem {
                    assignment_review: None,
                    key: key.clone(),
                    kind: key.split("::").next().unwrap_or_default().into(),
                    display_name: key.clone(),
                    status: axis_sdk::RestoreItemStatus::Failed,
                    live_id: None,
                    message: Some(reason.clone()),
                    retry_step: None,
                }));
                continue;
            }
        };
        out.items.extend(items);
        out.added += added;
        out.updated += updated;
        out.skipped += skipped;
        out.failed += failed;
        out.warnings.extend(warnings);
    }
    Ok(out)
}

#[tauri::command]
pub async fn client_container_status_cmd(
    state: State<'_, AppState>,
) -> Result<ClientContainerStatus, String> {
    let tenant_id = state.auth.session_tenant_id().await;
    state.client_container.status(tenant_id.as_deref())
}

#[tauri::command]
pub async fn client_container_pick_open_cmd(
    state: State<'_, AppState>,
) -> Result<Option<ClientContainerStatus>, String> {
    let path = tokio::task::spawn_blocking(|| {
        rfd::FileDialog::new()
            .set_title("Open client container")
            .pick_folder()
            .map(|path| path.to_string_lossy().into_owned())
    })
    .await
    .map_err(|error| error.to_string())?;
    let Some(path) = path else {
        return Ok(None);
    };
    state
        .client_container
        .set_active(std::path::PathBuf::from(&path))?;
    let tenant_id = state.auth.session_tenant_id().await;
    Ok(Some(state.client_container.status(tenant_id.as_deref())?))
}

#[tauri::command]
pub async fn client_container_pick_create_cmd() -> Result<Option<String>, String> {
    tokio::task::spawn_blocking(|| {
        rfd::FileDialog::new()
            .set_title("Choose a parent folder for the new client container")
            .pick_folder()
            .map(|path| path.to_string_lossy().into_owned())
    })
    .await
    .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn client_container_create_cmd(
    state: State<'_, AppState>,
    path: String,
    name: String,
    primary_domain: Option<String>,
) -> Result<ClientContainerStatus, String> {
    let tenant_id = state.auth.session_tenant_id().await.ok_or_else(|| {
        "Sign in so Axis can bind this container to your Entra tenant.".to_string()
    })?;
    let domain = primary_domain
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty());
    state.client_container.create_and_activate(
        std::path::PathBuf::from(path.trim()),
        name.trim(),
        &tenant_id,
        domain,
    )?;
    state.client_container.status(Some(&tenant_id))
}

#[tauri::command]
pub async fn client_container_clear_cmd(
    state: State<'_, AppState>,
) -> Result<ClientContainerStatus, String> {
    state.client_container.clear();
    let tenant_id = state.auth.session_tenant_id().await;
    state.client_container.status(tenant_id.as_deref())
}

#[tauri::command]
pub async fn client_container_snooze_stale_cmd(
    state: State<'_, AppState>,
    days: u32,
) -> Result<ClientContainerStatus, String> {
    state.client_container.snooze(days)?;
    let tenant_id = state.auth.session_tenant_id().await;
    state.client_container.status(tenant_id.as_deref())
}

#[tauri::command]
pub async fn client_container_list_snapshots_cmd(
    state: State<'_, AppState>,
) -> Result<Vec<ClientSnapshotSummary>, String> {
    let path = state
        .client_container
        .active_path()
        .ok_or_else(|| "No client container is open.".to_string())?;
    list_snapshots(&path).map_err(|error| error.to_string())
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClientSnapshotExportResult {
    pub snapshot: SnapshotManifest,
    pub pack: PackExportResult,
    pub report_warnings: Vec<String>,
    pub status: ClientContainerStatus,
}

#[tauri::command]
pub async fn client_container_export_snapshot_cmd(
    app: AppHandle,
    state: State<'_, AppState>,
    pack_name: Option<String>,
) -> Result<ClientSnapshotExportResult, String> {
    let Some(token) = session_token(&state).await? else {
        return Err("Sign in to export a snapshot.".into());
    };
    let root = state
        .client_container
        .active_path()
        .ok_or_else(|| "Open a client container before exporting a snapshot.".to_string())?;
    let status = {
        let tenant_id = state.auth.session_tenant_id().await;
        state.client_container.status(tenant_id.as_deref())?
    };
    if status.tenant_mismatch {
        return Err(
            "Signed-in tenant does not match this client container. Swap session or open another container."
                .into(),
        );
    }
    let tenant_id = status
        .manifest
        .as_ref()
        .map(|m| m.tenant_id.clone())
        .or(status.session_tenant_id.clone())
        .ok_or_else(|| "Missing tenant id for snapshot.".to_string())?;

    let (snap_root, pack_root, report_root, exported_at) =
        prepare_snapshot_export(&root).map_err(|error| error.to_string())?;

    let suggested = pack_name
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_string)
        .or_else(|| {
            status
                .manifest
                .as_ref()
                .map(|m| format!("{} Intune export", m.name))
        })
        .unwrap_or_else(|| "Tenant Intune export".into());

    let options = PackExportOptions {
        pack_id: status.manifest.as_ref().map(|m| m.id.clone()),
        pack_name: Some(suggested.clone()),
    };

    let exchange = pack_admin_tokens(&state).await;
    let reads = axis_sdk::SnapshotReads::new(&token);
    let pack = match axis_sdk::export_snapshot_pack(
        &reads,
        &exchange,
        &pack_root,
        options,
        |progress: PackExportProgress| {
            let _ = app.emit(PACK_EXPORT_PROGRESS_EVENT, &progress);
        },
    )
    .await
    {
        Ok(result) => result,
        Err(error) => {
            let _ = std::fs::remove_dir_all(&snap_root);
            return Err(error.to_string());
        }
    };
    discard_if_container_closed(&state, &root, &snap_root)?;

    let axis_version = app.package_info().version.to_string();
    let claims = decode_access_token_claims(&token);
    let token_scopes = claims
        .scp
        .unwrap_or_default()
        .split_whitespace()
        .map(str::to_string)
        .collect::<Vec<_>>();
    let prepared_for = status.manifest.as_ref().map(|m| m.name.clone());
    let report = match axis_sdk::generate_snapshot_report(
        reads,
        &axis_version,
        prepared_for.as_deref(),
        None,
        &token_scopes,
        &EnvironmentReportSelection::default(),
        |progress: EnvironmentReportProgress| {
            let _ = app.emit(ENVIRONMENT_REPORT_PROGRESS_EVENT, &progress);
        },
    )
    .await
    {
        Ok(report) => {
            if let Err(error) =
                std::fs::write(report_root.join(&report.suggested_name), report.html.as_bytes())
            {
                let _ = std::fs::remove_dir_all(&snap_root);
                return Err(format!("Failed to write environment report HTML: {error}"));
            }
            if let Err(error) =
                std::fs::write(report_root.join(&report.suggested_markdown_name), report.markdown.as_bytes())
            {
                let _ = std::fs::remove_dir_all(&snap_root);
                return Err(format!(
                    "Failed to write environment report Markdown: {error}"
                ));
            }
            report
        }
        Err(error) => {
            let _ = std::fs::remove_dir_all(&snap_root);
            return Err(format!("Environment report failed: {error}"));
        }
    };

    let report_html = format!("{}/{}", SNAPSHOT_REPORT_DIR, report.suggested_name);
    let report_markdown = format!("{}/{}", SNAPSHOT_REPORT_DIR, report.suggested_markdown_name);
    discard_if_container_closed(&state, &root, &snap_root)?;

    let snapshot = finalize_snapshot(
        &root,
        &snap_root,
        &exported_at,
        &tenant_id,
        Some(&suggested),
        pack.files_written,
        pack.catalog_count,
        pack.include_count,
        Some(&report_html),
        Some(&report_markdown),
        Some(report.object_count),
        Some(&axis_version),
    )
    .map_err(|error| error.to_string())?;

    let tenant_id = state.auth.session_tenant_id().await;
    let status = state.client_container.status(tenant_id.as_deref())?;
    Ok(ClientSnapshotExportResult {
        snapshot,
        pack,
        report_warnings: report.warnings,
        status,
    })
}

async fn resolve_diff_side(
    app: &AppHandle,
    state: &State<'_, AppState>,
    root: &std::path::Path,
    side: &str,
    pack_name: &str,
) -> Result<(std::path::PathBuf, String, Option<std::path::PathBuf>), String> {
    let trimmed = side.trim();
    if trimmed.eq_ignore_ascii_case("live") {
        let Some(token) = session_token(state).await? else {
            return Err("Sign in to compare against the live tenant.".into());
        };
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let temp = std::env::temp_dir().join(format!("axis-live-diff-{nanos}"));
        std::fs::create_dir_all(&temp).map_err(|error| error.to_string())?;
        let options = PackExportOptions {
            pack_id: Some("live-diff".into()),
            pack_name: Some(pack_name.to_string()),
        };
        let exchange = pack_admin_tokens(&state).await;
        match export_tenant_pack(&token, &exchange, &temp, options, |progress: PackExportProgress| {
            let _ = app.emit(PACK_EXPORT_PROGRESS_EVENT, &progress);
        })
        .await
        {
            Ok(_) => Ok((temp.clone(), "Live tenant".into(), Some(temp))),
            Err(error) => {
                let _ = std::fs::remove_dir_all(&temp);
                Err(error.to_string())
            }
        }
    } else {
        let pack = snapshot_pack_dir(root, trimmed).map_err(|error| error.to_string())?;
        let label = snapshot_label(root, trimmed);
        Ok((pack, label, None))
    }
}

#[tauri::command]
pub async fn client_container_diff_cmd(
    app: AppHandle,
    state: State<'_, AppState>,
    left: String,
    right: String,
) -> Result<PackDiffReport, String> {
    let root = state
        .client_container
        .active_path()
        .ok_or_else(|| "Open a client container before comparing snapshots.".to_string())?;
    let status = {
        let tenant_id = state.auth.session_tenant_id().await;
        state.client_container.status(tenant_id.as_deref())?
    };
    if status.tenant_mismatch
        && (left.trim().eq_ignore_ascii_case("live") || right.trim().eq_ignore_ascii_case("live"))
    {
        return Err(
            "Signed-in tenant does not match this client container. Live compare is blocked."
                .into(),
        );
    }
    if left.trim().eq_ignore_ascii_case(&right) {
        return Err("Pick two different sides to compare.".into());
    }

    let pack_name = status
        .manifest
        .as_ref()
        .map(|m| format!("{} Intune export", m.name))
        .unwrap_or_else(|| "Tenant Intune export".into());

    let (left_pack, left_label, left_cleanup) =
        resolve_diff_side(&app, &state, &root, &left, &pack_name).await?;
    let (right_pack, right_label, right_cleanup) =
        match resolve_diff_side(&app, &state, &root, &right, &pack_name).await {
            Ok(value) => value,
            Err(error) => {
                if let Some(path) = left_cleanup {
                    let _ = std::fs::remove_dir_all(path);
                }
                return Err(error);
            }
        };

    let mut report = diff_pack_roots(&left_pack, &right_pack, &left_label, &right_label)
        .map_err(|error| error.to_string())?;
    if let Some(token) = session_token(&state).await? {
        let ids = assignment_target_ids(&report);
        if !ids.is_empty() {
            let mut names = std::collections::HashMap::new();
            if let Ok(groups) = resolve_directory_groups(&token, &ids).await {
                for group in groups {
                    names.insert(group.id, group.display_name);
                }
            }
            if let Ok(filters) = list_assignment_filters(&token).await {
                for filter in filters {
                    names.entry(filter.id).or_insert(filter.display_name);
                }
            }
            label_assignment_ids(&mut report, &names);
        }
    }
    if let Some(path) = left_cleanup {
        let _ = std::fs::remove_dir_all(path);
    }
    if let Some(path) = right_cleanup {
        let _ = std::fs::remove_dir_all(path);
    }
    Ok(report)
}

const RESTORE_PROGRESS_EVENT: &str = "axis-client-restore-progress";

#[tauri::command]
pub async fn client_container_restore_candidates_cmd(
    state: State<'_, AppState>,
    snapshot_id: String,
) -> Result<Vec<RestoreCandidate>, String> {
    let root = state
        .client_container
        .active_path()
        .ok_or_else(|| "Open a client container before restoring.".to_string())?;
    let pack = snapshot_pack_dir(&root, &snapshot_id).map_err(|error| error.to_string())?;
    list_restore_candidates(&pack).map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn client_container_restore_plan_cmd(
    state: State<'_, AppState>,
    snapshot_id: String,
    mode: String,
    keys: Vec<String>,
) -> Result<RestorePlan, String> {
    let Some(token) = session_token(&state).await? else {
        return Err("Sign in to plan a restore.".into());
    };
    let root = state
        .client_container
        .active_path()
        .ok_or_else(|| "Open a client container before restoring.".to_string())?;
    let status = {
        let tenant_id = state.auth.session_tenant_id().await;
        state.client_container.status(tenant_id.as_deref())?
    };
    if status.tenant_mismatch {
        return Err(
            "Signed-in tenant does not match this client container. Restore is blocked.".into(),
        );
    }
    let mode = RestoreMode::parse(&mode).map_err(|error| error.to_string())?;
    let pack = snapshot_pack_dir(&root, &snapshot_id).map_err(|error| error.to_string())?;
    let exchange = pack_admin_tokens(&state).await;
    plan_restore(&token, &exchange, &pack, snapshot_id.trim(), mode, &keys, false)
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn client_container_restore_apply_cmd(
    app: AppHandle,
    state: State<'_, AppState>,
    snapshot_id: String,
    mode: String,
    keys: Vec<String>,
    restore_assignments: Option<bool>,
    expected_live_ids: std::collections::HashMap<String, String>,
    retry_step: Option<RestoreStep>,
) -> Result<RestoreApplyResult, String> {
    ensure_write_allowed(&state).await?;
    let Some(token) = session_token(&state).await? else {
        return Err("Sign in to restore from a snapshot.".into());
    };
    let root = state
        .client_container
        .active_path()
        .ok_or_else(|| "Open a client container before restoring.".to_string())?;
    let status = {
        let tenant_id = state.auth.session_tenant_id().await;
        state.client_container.status(tenant_id.as_deref())?
    };
    if status.tenant_mismatch {
        return Err(
            "Signed-in tenant does not match this client container. Restore is blocked.".into(),
        );
    }
    if keys.is_empty() {
        return Err("Select at least one object to restore.".into());
    }
    let mode = RestoreMode::parse(&mode).map_err(|error| error.to_string())?;
    let pack = snapshot_pack_dir(&root, &snapshot_id).map_err(|error| error.to_string())?;
    let exchange = pack_admin_tokens(&state).await;
    apply_restore(
        &token,
        &exchange,
        &pack,
        snapshot_id.trim(),
        mode,
        &keys,
        RestoreOptions {
            check_similar: false,
            restore_assignments: restore_assignments.unwrap_or(false),
            expected_live_ids,
            retry_step,
        },
        |message| {
            let _ = app.emit(RESTORE_PROGRESS_EVENT, &message);
        },
    )
    .await
    .map_err(|error| error.to_string())
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PickedJsonFile {
    pub path: String,
    pub file_name: String,
    pub document: Option<Value>,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn pick_json_files_cmd(
    title: Option<String>,
) -> Result<Option<Vec<PickedJsonFile>>, String> {
    let title = dialog_title(title, "Import Settings Catalog policies");
    let paths = tokio::task::spawn_blocking(move || {
        rfd::FileDialog::new()
            .set_title(&title)
            .add_filter("JSON", &["json"])
            .pick_files()
    })
    .await
    .map_err(|error| error.to_string())?;
    let Some(paths) = paths else {
        return Ok(None);
    };
    Ok(Some(
        paths
            .into_iter()
            .map(|path| {
                let file_name = path
                    .file_name()
                    .map(|name| name.to_string_lossy().into_owned())
                    .unwrap_or_else(|| "policy.json".into());
                match std::fs::read_to_string(&path) {
                    Ok(text) => {
                        match serde_json::from_str::<Value>(text.trim_start_matches('\u{FEFF}')) {
                            Ok(document) => PickedJsonFile {
                                path: path.to_string_lossy().into_owned(),
                                file_name,
                                document: Some(document),
                                error: None,
                            },
                            Err(error) => PickedJsonFile {
                                path: path.to_string_lossy().into_owned(),
                                file_name,
                                document: None,
                                error: Some(format!("Invalid JSON: {error}")),
                            },
                        }
                    }
                    Err(error) => PickedJsonFile {
                        path: path.to_string_lossy().into_owned(),
                        file_name,
                        document: None,
                        error: Some(error.to_string()),
                    },
                }
            })
            .collect(),
    ))
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PickedTextFile {
    pub path: String,
    pub file_name: String,
    pub text: Option<String>,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn pick_script_files_cmd(
    title: Option<String>,
) -> Result<Option<Vec<PickedTextFile>>, String> {
    let title = dialog_title(title, "Import scripts");
    let paths = tokio::task::spawn_blocking(move || {
        rfd::FileDialog::new()
            .set_title(&title)
            .add_filter("Scripts", &["ps1", "sh", "zsh", "bash", "json"])
            .add_filter("JSON", &["json"])
            .pick_files()
    })
    .await
    .map_err(|error| error.to_string())?;
    let Some(paths) = paths else {
        return Ok(None);
    };
    Ok(Some(
        paths
            .into_iter()
            .map(|path| {
                let file_name = path
                    .file_name()
                    .map(|name| name.to_string_lossy().into_owned())
                    .unwrap_or_else(|| "script.ps1".into());
                match std::fs::read_to_string(&path) {
                    Ok(text) => PickedTextFile {
                        path: path.to_string_lossy().into_owned(),
                        file_name,
                        text: Some(text),
                        error: None,
                    },
                    Err(error) => PickedTextFile {
                        path: path.to_string_lossy().into_owned(),
                        file_name,
                        text: None,
                        error: Some(error.to_string()),
                    },
                }
            })
            .collect(),
    ))
}

const PACK_EXPORT_PROGRESS_EVENT: &str = "axis-pack-export-progress";
const ENVIRONMENT_REPORT_PROGRESS_EVENT: &str = "axis-environment-report-progress";

fn dialog_title(title: Option<String>, fallback: &str) -> String {
    title
        .and_then(|value| {
            let trimmed = value.trim().to_string();
            if trimmed.is_empty() {
                None
            } else {
                Some(trimmed)
            }
        })
        .unwrap_or_else(|| fallback.to_string())
}

async fn save_as_path(
    title: String,
    suggested_name: String,
    json_filter: bool,
) -> Result<Option<std::path::PathBuf>, String> {
    tokio::task::spawn_blocking(move || {
        let mut dialog = rfd::FileDialog::new()
            .set_title(&title)
            .set_file_name(&suggested_name);
        if json_filter {
            let ext = suggested_name
                .rsplit('.')
                .next()
                .unwrap_or("")
                .to_ascii_lowercase();
            dialog = match ext.as_str() {
                "html" | "htm" => dialog.add_filter("HTML", &["html"]),
                "csv" => dialog.add_filter("CSV", &["csv"]),
                "md" | "markdown" => dialog.add_filter("Markdown", &["md"]),
                _ => dialog.add_filter("JSON", &["json"]),
            };
        }
        dialog.save_file()
    })
    .await
    .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn save_text_file_cmd(
    contents: String,
    suggested_name: Option<String>,
    title: Option<String>,
) -> Result<Option<String>, String> {
    let title = dialog_title(title, "Save as");
    let suggested = suggested_name
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .unwrap_or("export.json")
        .to_string();
    let Some(path) = save_as_path(title, suggested, true).await? else {
        return Ok(None);
    };
    tokio::task::spawn_blocking(move || {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).map_err(|error| error.to_string())?;
        }
        std::fs::write(&path, contents).map_err(|error| error.to_string())?;
        Ok(Some(path.to_string_lossy().into_owned()))
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn generate_environment_report_cmd(
    app: AppHandle,
    state: State<'_, AppState>,
    prepared_for: Option<String>,
    prepared_by: Option<String>,
    selection: Option<EnvironmentReportSelection>,
) -> Result<EnvironmentReport, String> {
    let Some(token) = session_token(&state).await? else {
        return Err("Sign in to generate an as-built report.".into());
    };
    let claims = decode_access_token_claims(&token);
    let token_scopes = claims
        .scp
        .unwrap_or_default()
        .split_whitespace()
        .map(str::to_string)
        .collect::<Vec<_>>();
    let version = app.package_info().version.to_string();
    let selection = selection.unwrap_or_default();
    generate_environment_report(
        &token,
        &version,
        prepared_for.as_deref(),
        prepared_by.as_deref(),
        &token_scopes,
        &selection,
        |progress: EnvironmentReportProgress| {
            let _ = app.emit(ENVIRONMENT_REPORT_PROGRESS_EVENT, &progress);
        },
    )
    .await
    .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn export_tenant_pack_cmd(
    app: AppHandle,
    state: State<'_, AppState>,
    dest: Option<String>,
    pack_name: Option<String>,
    pack_id: Option<String>,
) -> Result<Option<PackExportResult>, String> {
    let Some(token) = session_token(&state).await? else {
        return Err("Sign in to export this tenant.".into());
    };
    let suggested = pack_name
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .unwrap_or("Tenant Intune export")
        .to_string();
    let dest = if let Some(dest) = dest.filter(|value| !value.trim().is_empty()) {
        std::path::PathBuf::from(dest.trim())
    } else {
        let Some(path) =
            save_as_path("Save tenant pack as".into(), suggested.clone(), false).await?
        else {
            return Ok(None);
        };
        dest_dir_from_save_as(&path)
    };
    if dest.is_file() {
        return Err("That path is an existing file. Choose a new folder name in Save As.".into());
    }
    let options = PackExportOptions {
        pack_id,
        pack_name: Some(suggested),
    };
    let exchange = pack_admin_tokens(&state).await;
    let result = export_tenant_pack(&token, &exchange, &dest, options, |progress: PackExportProgress| {
        let _ = app.emit(PACK_EXPORT_PROGRESS_EVENT, &progress);
    })
    .await
    .map_err(|error| error.to_string())?;
    Ok(Some(result))
}

#[tauri::command]
pub async fn export_selected_objects_cmd(
    app: AppHandle,
    state: State<'_, AppState>,
    objects: Vec<PackExportObject>,
) -> Result<Option<SelectedExportResult>, String> {
    let Some(token) = session_token(&state).await? else {
        return Err("Sign in to export.".into());
    };
    if objects.is_empty() {
        return Err("Select at least one object to export.".into());
    }
    let dest = if objects.len() == 1 {
        let suggested = format!(
            "{}.json",
            objects[0]
                .title
                .as_deref()
                .map(str::trim)
                .filter(|value| !value.is_empty())
                .unwrap_or("export")
        );
        let Some(path) = save_as_path("Save export as".into(), suggested, true).await? else {
            return Ok(None);
        };
        path
    } else {
        let Some(path) = save_as_path(
            "Save selected exports as".into(),
            "Intune export".into(),
            false,
        )
        .await?
        else {
            return Ok(None);
        };
        dest_dir_from_save_as(&path)
    };
    export_selected_graph_objects(&token, &dest, &objects, |progress: PackExportProgress| {
        let _ = app.emit(PACK_EXPORT_PROGRESS_EVENT, &progress);
    })
    .await
    .map(Some)
    .map_err(|error| error.to_string())
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppliedPolicySettingsResponse {
    pub load: Option<AppliedPolicySettingsLoad>,
    pub error: Option<String>,
    pub mode: &'static str,
}

#[tauri::command]
pub async fn fetch_applied_policy_settings_cmd(
    state: State<'_, AppState>,
    policy_ids: Vec<String>,
) -> Result<AppliedPolicySettingsResponse, String> {
    let Some(token) = session_token(&state).await? else {
        return Ok(AppliedPolicySettingsResponse {
            load: None,
            error: Some("Not signed in.".into()),
            mode: "live",
        });
    };
    Ok(AppliedPolicySettingsResponse {
        load: Some(fetch_applied_policy_settings(&token, &policy_ids).await),
        error: None,
        mode: "live",
    })
}

async fn with_inventory<T, Fut>(
    state: &State<'_, AppState>,
    live: Fut,
) -> Result<InventoryResponse<T>, String>
where
    Fut: std::future::Future<Output = Result<InventoryList<T>, axis_sdk::GraphError>>,
{
    let tokens = state
        .auth
        .get_session_token()
        .await
        .map_err(|error| error.to_string())?;
    let Some(_tokens) = tokens else {
        return Ok(InventoryResponse {
            transient: false,
            list: InventoryList::empty_now(),
            error: Some("Not signed in.".into()),
            mode: "live",
        });
    };

    match live.await {
        Ok(mut list) => Ok(InventoryResponse {
            transient: false,
            error: list.warning.take(),
            list,
            mode: "live",
        }),
        Err(error) => Ok(InventoryResponse {
            transient: matches!(error.status(), Some(408 | 429 | 500 | 502 | 503 | 504))
                || matches!(&error, axis_sdk::GraphError::Http(e) if e.is_timeout() || e.is_connect()),
            list: InventoryList::empty_now(),
            error: Some(error.to_string()),
            mode: "live",
        }),
    }
}

async fn session_token(state: &State<'_, AppState>) -> Result<Option<String>, String> {
    Ok(state
        .auth
        .get_session_token()
        .await
        .map_err(|error| error.to_string())?
        .map(|token| token.access_token))
}

async fn ensure_write_allowed(state: &State<'_, AppState>) -> Result<(), String> {
    if state.auth.session_mode().await != SessionMode::Admin {
        return Err("Action blocked: Axis is running in Read-only mode.".into());
    }
    Ok(())
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IntuneAuditLogResponse {
    pub events: Vec<DirectoryAuditEvent>,
    pub error: Option<String>,
    pub truncated: bool,
}

#[tauri::command]
pub async fn list_intune_audit_events_cmd(
    state: State<'_, AppState>,
) -> Result<IntuneAuditLogResponse, String> {
    let Some(token) = session_token(&state).await? else {
        return Ok(IntuneAuditLogResponse {
            events: vec![],
            error: Some("Not signed in.".into()),
            truncated: false,
        });
    };
    match list_intune_audit_events(&token, 250).await {
        Ok(events) => Ok(IntuneAuditLogResponse {
            truncated: events.len() >= 250,
            events,
            error: None,
        }),
        Err(error) => Ok(IntuneAuditLogResponse {
            events: vec![],
            error: Some(error.to_string()),
            truncated: false,
        }),
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WriteLogResponse {
    pub entries: Vec<axis_sdk::WriteLogRow>,
    pub tenant_id: Option<String>,
    pub folder: Option<String>,
    pub truncated: bool,
}

/// Writes Axis made against the signed-in tenant, newest first.
#[tauri::command]
pub async fn list_write_log_cmd(
    state: State<'_, AppState>,
    limit: Option<usize>,
) -> Result<WriteLogResponse, String> {
    let limit = limit.unwrap_or(500).clamp(1, 5000);
    let tenant_id = state.auth.session_tenant_id().await;
    let entries = tenant_id
        .as_deref()
        .map(|tenant| axis_sdk::list_write_log(tenant, limit))
        .unwrap_or_default();
    let folder = axis_sdk::write_log_dir().map(|root| match tenant_id.as_deref() {
        Some(tenant) => root.join(tenant).to_string_lossy().into_owned(),
        None => root.to_string_lossy().into_owned(),
    });
    Ok(WriteLogResponse {
        truncated: entries.len() >= limit,
        entries,
        tenant_id,
        folder,
    })
}

/// Reverse one logged write. Without `force`, stops when the object changed since.
#[tauri::command]
pub async fn undo_write_cmd(
    state: State<'_, AppState>,
    entry_id: String,
    force: Option<bool>,
) -> Result<axis_sdk::UndoOutcome, String> {
    ensure_write_allowed(&state).await?;
    let Some(token) = session_token(&state).await? else {
        return Err("Not signed in.".into());
    };
    Ok(axis_sdk::undo_write(&token, &entry_id, force.unwrap_or(false)).await)
}

#[tauri::command]
pub async fn fetch_win32_apps_cmd(
    state: State<'_, AppState>,
) -> Result<InventoryResponse<MobileAppSummary>, String> {
    let token = session_token(&state).await?.unwrap_or_default();
    with_inventory(&state, fetch_win32_apps(&token)).await
}

#[tauri::command]
pub async fn fetch_mobile_apps_cmd(
    state: State<'_, AppState>,
    platform: Option<String>,
    app_kind: Option<String>,
) -> Result<InventoryResponse<MobileAppSummary>, String> {
    let token = session_token(&state).await?.unwrap_or_default();
    with_inventory(
        &state,
        fetch_mobile_apps(&token, platform.as_deref(), app_kind.as_deref()),
    )
    .await
}

#[tauri::command]
pub async fn fetch_store_apps_cmd(
    state: State<'_, AppState>,
) -> Result<InventoryResponse<MobileAppSummary>, String> {
    let token = session_token(&state).await?.unwrap_or_default();
    with_inventory(&state, fetch_store_apps(&token)).await
}

#[tauri::command]
pub async fn fetch_configuration_policies_cmd(
    state: State<'_, AppState>,
) -> Result<InventoryResponse<CatalogPolicySummary>, String> {
    let token = session_token(&state).await?.unwrap_or_default();
    with_inventory(&state, fetch_configuration_policies(&token)).await
}

#[tauri::command]
pub async fn fetch_compliance_policies_cmd(
    state: State<'_, AppState>,
) -> Result<InventoryResponse<CatalogPolicySummary>, String> {
    let token = session_token(&state).await?.unwrap_or_default();
    with_inventory(&state, fetch_compliance_policies(&token)).await
}

#[tauri::command]
pub async fn fetch_group_policy_configurations_cmd(
    state: State<'_, AppState>,
) -> Result<InventoryResponse<CatalogPolicySummary>, String> {
    let token = session_token(&state).await?.unwrap_or_default();
    with_inventory(&state, fetch_group_policy_configurations(&token)).await
}

#[tauri::command]
pub async fn device_configuration_schema_cmd() -> Result<String, String> {
    reqwest::Client::new().get("https://graph.microsoft.com/beta/$metadata")
        .timeout(std::time::Duration::from_secs(30)).send().await
        .and_then(reqwest::Response::error_for_status).map_err(|e| e.to_string())?
        .text().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn save_device_configuration_cmd(
    state: State<'_, AppState>,
    id: Option<String>,
    last_modified: Option<String>,
    body: Value,
) -> Result<String, String> {
    ensure_write_allowed(&state).await?;
    let token = session_token(&state).await?.ok_or("Not signed in.")?;
    axis_sdk::save_device_configuration(&token, id.as_deref(), last_modified.as_deref(), body).await
}

#[tauri::command]
pub async fn fetch_device_configurations_cmd(
    state: State<'_, AppState>,
) -> Result<InventoryResponse<CatalogPolicySummary>, String> {
    let token = session_token(&state).await?.unwrap_or_default();
    with_inventory(&state, fetch_device_configurations(&token)).await
}

#[tauri::command]
pub async fn fetch_endpoint_security_intents_cmd(
    state: State<'_, AppState>,
) -> Result<InventoryResponse<CatalogPolicySummary>, String> {
    let token = session_token(&state).await?.unwrap_or_default();
    with_inventory(&state, fetch_endpoint_security_intents(&token)).await
}

#[tauri::command]
pub async fn fetch_app_protection_policies_cmd(
    state: State<'_, AppState>,
) -> Result<InventoryResponse<AppProtectionPolicy>, String> {
    let token = session_token(&state).await?.unwrap_or_default();
    with_inventory(&state, fetch_app_protection_policies(&token)).await
}

#[tauri::command]
pub async fn fetch_review_objects_cmd(
    state: State<'_, AppState>,
    kind: String,
) -> Result<InventoryResponse<serde_json::Value>, String> {
    if axis_sdk::is_exchange_review_kind(&kind) || axis_sdk::is_compliance_review_kind(&kind) {
        let (token, tenant_id) = match admin_api_token(&state, &kind).await {
            Ok(Some(pair)) => pair,
            Ok(None) => (String::new(), String::new()),
            Err(error) => {
                return Ok(InventoryResponse {
                    transient: false,
                    list: InventoryList::empty_now(),
                    error: Some(error.to_string()),
                    mode: "live",
                })
            }
        };
        return with_inventory(
            &state,
            axis_sdk::fetch_exchange_review_objects(&token, &tenant_id, &kind),
        )
        .await;
    }
    let token = session_token(&state).await?.unwrap_or_default();
    with_inventory(&state, axis_sdk::fetch_review_objects(&token, &kind)).await
}

#[tauri::command]
pub async fn fetch_conditional_access_coverage_cmd(
    state: State<'_, AppState>,
) -> Result<axis_sdk::ConditionalAccessCoverage, String> {
    let token = session_token(&state).await?.unwrap_or_default();
    axis_sdk::fetch_conditional_access_coverage(&token)
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn fetch_conditional_access_sign_ins_cmd(
    state: State<'_, AppState>,
    search: String,
) -> Result<Vec<serde_json::Value>, String> {
    let token = session_token(&state).await?.unwrap_or_default();
    axis_sdk::fetch_conditional_access_sign_ins(&token, &search)
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn evaluate_conditional_access_cmd(
    state: State<'_, AppState>,
    request: serde_json::Value,
) -> Result<Vec<serde_json::Value>, String> {
    let token = session_token(&state).await?.unwrap_or_default();
    axis_sdk::evaluate_conditional_access(&token, request)
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn search_conditional_access_apps_cmd(
    state: State<'_, AppState>,
    query: String,
) -> Result<Vec<serde_json::Value>, String> {
    let token = session_token(&state).await?.unwrap_or_default();
    axis_sdk::search_conditional_access_apps(&token, &query)
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn fetch_signed_in_user_cmd(state: State<'_, AppState>) -> Result<serde_json::Value, String> {
    let token = session_token(&state).await?.ok_or("Not signed in.")?;
    axis_sdk::fetch_signed_in_user(&token)
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn update_conditional_access_policy_cmd(
    state: State<'_, AppState>,
    id: String,
    policy: serde_json::Value,
) -> Result<(), String> {
    ensure_write_allowed(&state).await?;
    let token = session_token(&state).await?.ok_or("Not signed in.")?;
    axis_sdk::update_conditional_access_policy(&token, &id, policy)
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn create_conditional_access_policy_cmd(
    state: State<'_, AppState>,
    policy: serde_json::Value,
) -> Result<serde_json::Value, String> {
    ensure_write_allowed(&state).await?;
    let token = session_token(&state).await?.ok_or("Not signed in.")?;
    axis_sdk::create_conditional_access_policy(&token, policy)
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn create_named_location_cmd(
    state: State<'_, AppState>,
    location: serde_json::Value,
) -> Result<serde_json::Value, String> {
    ensure_write_allowed(&state).await?;
    let token = session_token(&state).await?.ok_or("Not signed in.")?;
    axis_sdk::create_named_location(&token, location)
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn configuration_policy_impact_cmd(
    state: State<'_, AppState>,
) -> Result<std::collections::HashMap<String, u32>, String> {
    let token = session_token(&state).await?.ok_or("Not signed in.")?;
    let rows = axis_sdk::fetch_configuration_policy_health(&token)
        .await
        .map_err(|error| error.to_string())?;
    Ok(rows.into_iter().map(|row| (row.policy_id.clone(), row.targeted_devices())).collect())
}

#[tauri::command]
pub async fn fetch_app_install_health_cmd(
    state: State<'_, AppState>,
) -> Result<InventoryResponse<axis_sdk::AppInstallHealth>, String> {
    let token = session_token(&state).await?.ok_or("Not signed in.")?;
    with_inventory(&state, async {
        let items = axis_sdk::fetch_app_install_health(&token).await?;
        Ok(InventoryList { items, ..InventoryList::empty_now() })
    }).await
}

#[tauri::command]
pub async fn fetch_policy_health_cmd(
    state: State<'_, AppState>,
    compliance: bool,
) -> Result<InventoryResponse<axis_sdk::PolicyHealth>, String> {
    let token = session_token(&state).await?.ok_or("Not signed in.")?;
    with_inventory(&state, async {
        let items = if compliance {
            axis_sdk::fetch_compliance_policy_health(&token).await?
        } else {
            axis_sdk::fetch_configuration_policy_health(&token).await?
        };
        Ok(InventoryList { items, ..InventoryList::empty_now() })
    }).await
}

#[tauri::command]
pub async fn fetch_deployment_status_cmd(
    state: State<'_, AppState>,
    kind: String,
    id: String,
) -> Result<InventoryResponse<serde_json::Value>, String> {
    let token = session_token(&state).await?.ok_or("Not signed in.")?;
    with_inventory(&state, async {
        let items = axis_sdk::fetch_deployment_status(&token, &kind, &id).await?;
        Ok(InventoryList { items, ..InventoryList::empty_now() })
    }).await
}

#[tauri::command]
pub async fn resolve_review_names_cmd(
    state: State<'_, AppState>,
    refs: axis_sdk::ReviewReferences,
) -> Result<std::collections::HashMap<String, String>, String> {
    let token = session_token(&state).await?.unwrap_or_default();
    Ok(axis_sdk::resolve_review_names(&token, refs).await)
}

#[tauri::command]
pub async fn fetch_policy_sets_cmd(
    state: State<'_, AppState>,
) -> Result<InventoryResponse<PolicySetSummary>, String> {
    let token = session_token(&state).await?.unwrap_or_default();
    with_inventory(&state, fetch_policy_sets(&token)).await
}

#[tauri::command]
pub async fn fetch_tenant_scripts_cmd(
    state: State<'_, AppState>,
) -> Result<InventoryResponse<TenantScriptSummary>, String> {
    let token = session_token(&state).await?.unwrap_or_default();
    with_inventory(&state, fetch_tenant_scripts(&token)).await
}

#[tauri::command]
pub async fn fetch_autopilot_devices_cmd(
    state: State<'_, AppState>,
) -> Result<InventoryResponse<AutopilotDevice>, String> {
    let token = session_token(&state).await?.unwrap_or_default();
    with_inventory(&state, fetch_autopilot_devices(&token)).await
}

#[tauri::command]
pub async fn fetch_autopilot_profile_assigned_devices_cmd(
    state: State<'_, AppState>,
    profile_id: String,
) -> Result<InventoryResponse<AutopilotDevice>, String> {
    let token = session_token(&state).await?.unwrap_or_default();
    with_inventory(
        &state,
        fetch_autopilot_profile_assigned_devices(&token, &profile_id),
    )
    .await
}

#[tauri::command]
pub async fn fetch_autopilot_profiles_cmd(
    state: State<'_, AppState>,
) -> Result<InventoryResponse<AutopilotProfile>, String> {
    let token = session_token(&state).await?.unwrap_or_default();
    with_inventory(&state, fetch_autopilot_profiles(&token)).await
}

#[tauri::command]
pub async fn autopatch_cmd(
    state: State<'_, AppState>,
    request: axis_sdk::autopatch::Request,
) -> Result<Value, String> {
    if !matches!(&request, axis_sdk::autopatch::Request::List { .. }) {
        ensure_write_allowed(&state).await?;
    }
    let token = session_token(&state).await?.ok_or("Not signed in.")?;
    request.execute(&token).await
}

#[tauri::command]
pub async fn fetch_windows_update_policies_cmd(
    state: State<'_, AppState>,
) -> Result<InventoryResponse<WindowsUpdatePolicy>, String> {
    let token = session_token(&state).await?.unwrap_or_default();
    with_inventory(&state, fetch_windows_update_policies(&token)).await
}

#[tauri::command]
pub async fn fetch_enrollment_configurations_cmd(
    state: State<'_, AppState>,
    kind: Option<String>,
) -> Result<InventoryResponse<CatalogPolicySummary>, String> {
    let token = session_token(&state).await?.unwrap_or_default();
    let query = kind
        .as_deref()
        .and_then(axis_sdk::EnrollmentConfigQuery::parse)
        .unwrap_or(axis_sdk::EnrollmentConfigQuery::All);
    with_inventory(
        &state,
        fetch_enrollment_configurations_filtered(&token, query),
    )
    .await
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GraphObjectDetailResponse {
    pub detail: Option<GraphObjectDetail>,
    pub error: Option<String>,
    pub mode: &'static str,
}

/// Both admin API tokens for packs: Defender for Office rows need Exchange Online, Purview rows
/// Security & Compliance. A sign-in without one leaves those rows out.
async fn pack_admin_tokens(state: &State<'_, AppState>) -> axis_sdk::AdminTokens {
    axis_sdk::AdminTokens {
        exchange: state.auth.get_exchange_token().await.ok().flatten(),
        compliance: state.auth.get_compliance_token().await.ok().flatten(),
    }
}

/// Exchange token for `mdo:` kinds, Security & Compliance token for `purview:` kinds.
async fn admin_api_token(
    state: &State<'_, AppState>,
    kind: &str,
) -> Result<Option<(String, String)>, axis_sdk::AuthError> {
    if axis_sdk::is_compliance_review_kind(kind) {
        state.auth.get_compliance_token().await
    } else {
        state.auth.get_exchange_token().await
    }
}

/// Exchange token for Defender for Office writes, Security & Compliance token for Purview writes. A
/// Read-only sign-in still gets one that carries Exchange.Manage, so the session mode is checked first.
async fn exchange_write_token(state: &State<'_, AppState>, kind: &str) -> Result<(String, String), String> {
    ensure_write_allowed(state).await?;
    admin_api_token(state, kind)
        .await
        .map_err(|error| error.to_string())?
        .ok_or_else(|| "This sign-in can't reach Exchange Online. Sign in again to grant Exchange.Manage.".to_string())
}

fn mdo_kind(kind: &str) -> Result<(), String> {
    if axis_sdk::is_exchange_review_kind(kind) || axis_sdk::is_compliance_review_kind(kind) {
        Ok(())
    } else {
        Err(format!("{kind} isn't a Defender for Office or Purview kind."))
    }
}

/// Settable Defender for Office parameters per kind, with Standard/Strict values. Sent as the JSON
/// text so the UI keeps the catalog's (the portal's) order.
#[tauri::command]
pub fn mdo_catalog_cmd() -> &'static str {
    axis_sdk::MDO_CATALOG_JSON
}

/// Settable Purview parameters per kind, from Microsoft Learn. JSON text, like `mdo_catalog_cmd`.
#[tauri::command]
pub fn purview_catalog_cmd() -> &'static str {
    axis_sdk::PURVIEW_CATALOG_JSON
}

/// Sensitive information types for the DLP condition picker (name, id, description, publisher).
#[tauri::command]
pub async fn purview_sensitive_types_cmd(state: State<'_, AppState>) -> Result<Vec<Value>, String> {
    let (token, tenant_id) = admin_api_token(&state, "purview:dlp")
        .await
        .map_err(|error| error.to_string())?
        .ok_or_else(|| "This sign-in can't reach Security & Compliance PowerShell.".to_string())?;
    axis_sdk::fetch_sensitive_types(&token, &tenant_id).await.map_err(|error| error.to_string())
}

/// Creates (`id` None) or updates one Defender for Office object from a row. A dry run returns the
/// cmdlet calls for review without running them.
#[tauri::command]
pub async fn exchange_save_cmd(
    state: State<'_, AppState>,
    kind: String,
    id: Option<String>,
    object: Value,
    dry_run: bool,
) -> Result<axis_sdk::ExchangeWriteResult, String> {
    mdo_kind(&kind)?;
    let (token, tenant_id) = exchange_write_token(&state, &kind).await?;
    // Label policy locations read back as display names; removing one needs its address from Entra.
    let graph_token = if kind == "purview:labelPolicy" { session_token(&state).await? } else { None };
    let name = object["Name"].as_str().or(object["DomainName"].as_str()).unwrap_or("item");
    let label = format!("{} {name}", if id.is_some() { "Update" } else { "Create" });
    let save = axis_sdk::exchange_save(&token, &tenant_id, graph_token.as_deref(), &kind, id.as_deref(), &object, dry_run);
    axis_sdk::with_write_operation(label, save).await.map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn exchange_set_enabled_cmd(
    state: State<'_, AppState>,
    kind: String,
    ids: Vec<String>,
    enabled: bool,
) -> Result<Vec<axis_sdk::ExchangeWriteResult>, String> {
    mdo_kind(&kind)?;
    let (token, tenant_id) = exchange_write_token(&state, &kind).await?;
    let label = format!("Turn {} {} policies", if enabled { "on" } else { "off" }, ids.len());
    let toggle = axis_sdk::exchange_set_enabled(&token, &tenant_id, &kind, &ids, enabled);
    axis_sdk::with_write_operation(label, toggle).await.map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn exchange_rotate_dkim_cmd(state: State<'_, AppState>, id: String) -> Result<axis_sdk::ExchangeWriteResult, String> {
    let (token, tenant_id) = exchange_write_token(&state, "mdo:dkim").await?;
    axis_sdk::exchange_rotate_dkim(&token, &tenant_id, &id).await.map_err(|error| error.to_string())
}

/// Defender for Office 365 rows come from Exchange `Get-` cmdlets, shaped like a Graph detail for the inspector.
async fn exchange_review_detail(
    state: &State<'_, AppState>,
    kind: &str,
    id: &str,
) -> GraphObjectDetailResponse {
    let failed = |error: String| GraphObjectDetailResponse {
        detail: None,
        error: Some(error),
        mode: "live",
    };
    let (token, tenant_id) = match admin_api_token(state, kind).await {
        Ok(Some(pair)) => pair,
        Ok(None) => return failed("Not signed in.".into()),
        Err(error) => return failed(error.to_string()),
    };
    let row = axis_sdk::fetch_exchange_review_object(&token, &tenant_id, kind, id).await;
    review_row_detail(kind, id, row)
}

/// A review row with no Graph object of its own, shaped like a Graph detail for the inspector.
fn review_row_detail(
    kind: &str,
    id: &str,
    row: Result<serde_json::Value, axis_sdk::GraphError>,
) -> GraphObjectDetailResponse {
    match row {
        Ok(object) => GraphObjectDetailResponse {
            detail: Some(axis_sdk::GraphObjectDetail {
                id: id.to_string(),
                kind: kind.to_string(),
                title: ["/Name", "/name", "/DeviceName", "/PolicyName", "/appName", "/roleName", "/settingName", "/principal/displayName", "/displayName"]
                    .iter()
                    .find_map(|key| object.pointer(key).and_then(|value| value.as_str()))
                    .unwrap_or(id)
                    .to_string(),
                object,
                assignments: vec![],
                settings: None,
                script_text: None,
                detection_script_text: None,
                remediation_script_text: None,
                extras: None,
                warnings: vec![],
            }),
            error: None,
            mode: "live",
        },
        Err(error) => GraphObjectDetailResponse {
            detail: None,
            error: Some(error.to_string()),
            mode: "live",
        },
    }
}

#[tauri::command]
pub async fn fetch_graph_object_detail_cmd(
    state: State<'_, AppState>,
    kind: String,
    id: String,
) -> Result<GraphObjectDetailResponse, String> {
    if axis_sdk::is_exchange_review_kind(&kind) || axis_sdk::is_compliance_review_kind(&kind) {
        return Ok(exchange_review_detail(&state, &kind, &id).await);
    }
    if axis_sdk::is_row_only_review_kind(&kind) {
        let token = session_token(&state).await?.unwrap_or_default();
        let row = axis_sdk::fetch_review_row(&token, &kind, &id).await;
        return Ok(review_row_detail(&kind, &id, row));
    }
    let Some(token) = session_token(&state).await? else {
        return Ok(GraphObjectDetailResponse {
            detail: None,
            error: Some("Not signed in.".into()),
            mode: "live",
        });
    };
    match fetch_inspector_detail(&token, &kind, &id).await {
        Ok(detail) => Ok(GraphObjectDetailResponse {
            detail: Some(detail),
            error: None,
            mode: "live",
        }),
        Err(error) => Ok(GraphObjectDetailResponse {
            detail: None,
            error: Some(error.to_string()),
            mode: "live",
        }),
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConfigurationPolicyTemplateResponse {
    templates: Vec<serde_json::Value>,
    error: Option<String>,
}

#[tauri::command]
pub async fn fetch_configuration_policy_template_cmd(
    state: State<'_, AppState>,
    template_id: String,
) -> Result<ConfigurationPolicyTemplateResponse, String> {
    let Some(token) = session_token(&state).await? else {
        return Ok(ConfigurationPolicyTemplateResponse {
            templates: vec![],
            error: Some("Not signed in.".into()),
        });
    };
    match fetch_configuration_policy_template(&token, &template_id).await {
        Ok(templates) => Ok(ConfigurationPolicyTemplateResponse {
            templates,
            error: None,
        }),
        Err(error) => Ok(ConfigurationPolicyTemplateResponse {
            templates: vec![],
            error: Some(error.to_string()),
        }),
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConfigurationPolicyTemplatesListResponse {
    templates: Vec<ConfigurationPolicyTemplateSummary>,
    error: Option<String>,
}

#[tauri::command]
pub async fn list_configuration_policy_templates_cmd(
    state: State<'_, AppState>,
    template_family: String,
) -> Result<ConfigurationPolicyTemplatesListResponse, String> {
    let Some(token) = session_token(&state).await? else {
        return Ok(ConfigurationPolicyTemplatesListResponse {
            templates: vec![],
            error: Some("Not signed in.".into()),
        });
    };
    match list_configuration_policy_templates(&token, &template_family).await {
        Ok(templates) => Ok(ConfigurationPolicyTemplatesListResponse {
            templates,
            error: None,
        }),
        Err(error) => Ok(ConfigurationPolicyTemplatesListResponse {
            templates: vec![],
            error: Some(error.to_string()),
        }),
    }
}

#[tauri::command]
pub async fn fetch_managed_device_detail_cmd(
    state: State<'_, AppState>,
    device_id: String,
) -> Result<DeviceDetailResponse, String> {
    let tokens = state
        .auth
        .get_session_token()
        .await
        .map_err(|error| error.to_string())?;
    let Some(tokens) = tokens else {
        return Ok(DeviceDetailResponse {
            device: None,
            error: Some("Not signed in.".into()),
            mode: "live",
        });
    };

    match fetch_managed_device_detail(&tokens.access_token, &device_id).await {
        Ok(device) => Ok(DeviceDetailResponse {
            device: Some(device),
            error: None,
            mode: "live",
        }),
        Err(error) => Ok(DeviceDetailResponse {
            device: None,
            error: Some(error.to_string()),
            mode: "live",
        }),
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AssignmentSnapshotResponse {
    pub snapshot: Option<AssignmentSnapshot>,
    pub error: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingUsageIndexResponse {
    pub index: Option<axis_sdk::SettingUsageIndex>,
    pub error: Option<String>,
}

/// Tenant-wide "where used" index for Settings Catalog settings (catalog explorer).
#[tauri::command]
pub async fn fetch_setting_usage_index_cmd(
    state: State<'_, AppState>,
) -> Result<SettingUsageIndexResponse, String> {
    let Some(token) = session_token(&state).await? else {
        return Ok(SettingUsageIndexResponse {
            index: None,
            error: Some("Not signed in.".into()),
        });
    };
    match axis_sdk::fetch_setting_usage_index(&token).await {
        Ok(index) => Ok(SettingUsageIndexResponse {
            index: Some(index),
            error: None,
        }),
        Err(error) => Ok(SettingUsageIndexResponse {
            index: None,
            error: Some(error.to_string()),
        }),
    }
}

#[tauri::command]
pub async fn fetch_assignment_snapshot_cmd(
    state: State<'_, AppState>,
) -> Result<AssignmentSnapshotResponse, String> {
    let Some(token) = session_token(&state).await? else {
        return Ok(AssignmentSnapshotResponse {
            snapshot: None,
            error: Some("Not signed in.".into()),
        });
    };
    match fetch_assignment_snapshot(&token).await {
        Ok(snapshot) => Ok(AssignmentSnapshotResponse {
            snapshot: Some(snapshot),
            error: None,
        }),
        Err(error) => Ok(AssignmentSnapshotResponse {
            snapshot: None,
            error: Some(error.to_string()),
        }),
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UserGroupsResponse {
    pub groups: Vec<DirectoryGroupMembership>,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn fetch_user_group_memberships_cmd(
    state: State<'_, AppState>,
    user_id: String,
) -> Result<UserGroupsResponse, String> {
    let Some(token) = session_token(&state).await? else {
        return Ok(UserGroupsResponse {
            groups: Vec::new(),
            error: Some("Not signed in.".into()),
        });
    };
    match fetch_user_group_memberships(&token, &user_id).await {
        Ok(groups) => Ok(UserGroupsResponse {
            groups,
            error: None,
        }),
        Err(error) => Ok(UserGroupsResponse {
            groups: Vec::new(),
            error: Some(error.to_string()),
        }),
    }
}

#[tauri::command]
pub async fn add_directory_group_member_cmd(
    state: State<'_, AppState>,
    group_id: String,
    member_id: String,
) -> Result<ActionResponse, String> {
    ensure_write_allowed(&state).await?;
    let Some(token) = session_token(&state).await? else {
        return Ok(ActionResponse {
            ok: false,
            error: Some("Not signed in.".into()),
        });
    };
    match add_directory_group_member(&token, &group_id, &member_id).await {
        Ok(()) => Ok(ActionResponse {
            ok: true,
            error: None,
        }),
        Err(error) => Ok(ActionResponse {
            ok: false,
            error: Some(error.to_string()),
        }),
    }
}

#[tauri::command]
pub async fn remove_directory_group_member_cmd(
    state: State<'_, AppState>,
    group_id: String,
    member_id: String,
) -> Result<ActionResponse, String> {
    ensure_write_allowed(&state).await?;
    let Some(token) = session_token(&state).await? else {
        return Ok(ActionResponse {
            ok: false,
            error: Some("Not signed in.".into()),
        });
    };
    match remove_directory_group_member(&token, &group_id, &member_id).await {
        Ok(()) => Ok(ActionResponse {
            ok: true,
            error: None,
        }),
        Err(error) => Ok(ActionResponse {
            ok: false,
            error: Some(error.to_string()),
        }),
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateDirectoryGroupInput {
    pub id: String,
    pub display_name: Option<String>,
    pub description: Option<String>,
    pub membership_rule: Option<String>,
}

/// Certificates, tokens, and connectors Intune depends on, each graded.
#[tauri::command]
pub async fn fetch_tenant_health_cmd(
    state: State<'_, AppState>,
) -> Result<axis_sdk::TenantHealth, String> {
    let Some(token) = session_token(&state).await? else {
        return Err("Not signed in.".into());
    };
    Ok(axis_sdk::fetch_tenant_health(&token).await)
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FeatureUpdateCatalogResponse {
    pub items: Vec<FeatureUpdateCatalogItem>,
    pub error: Option<String>,
}

/// Windows versions Intune will accept as a deployment's feature update.
#[tauri::command]
pub async fn fetch_feature_update_catalog_cmd(
    state: State<'_, AppState>,
) -> Result<FeatureUpdateCatalogResponse, String> {
    let Some(token) = session_token(&state).await? else {
        return Ok(FeatureUpdateCatalogResponse {
            items: vec![],
            error: Some("Not signed in.".into()),
        });
    };
    Ok(match fetch_feature_update_catalog(&token).await {
        Ok(items) => FeatureUpdateCatalogResponse { items, error: None },
        Err(error) => FeatureUpdateCatalogResponse {
            items: vec![],
            error: Some(error.to_string()),
        },
    })
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FeatureUpdateEligibilityResponse {
    pub eligibility: Option<FeatureUpdateEligibility>,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn fetch_feature_update_eligibility_cmd(
    state: State<'_, AppState>,
) -> Result<FeatureUpdateEligibilityResponse, String> {
    let Some(token) = session_token(&state).await? else {
        return Ok(FeatureUpdateEligibilityResponse {
            eligibility: None,
            error: Some("Not signed in.".into()),
        });
    };
    match fetch_feature_update_eligibility(&token).await {
        Ok(eligibility) => Ok(FeatureUpdateEligibilityResponse {
            eligibility: Some(eligibility),
            error: None,
        }),
        Err(error) => Ok(FeatureUpdateEligibilityResponse {
            eligibility: None,
            error: Some(error.to_string()),
        }),
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FeatureUpdateProfileResponse {
    pub profile: Option<FeatureUpdateProfile>,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn fetch_feature_update_profile_cmd(
    state: State<'_, AppState>,
    id: String,
) -> Result<FeatureUpdateProfileResponse, String> {
    let Some(token) = session_token(&state).await? else {
        return Ok(FeatureUpdateProfileResponse {
            profile: None,
            error: Some("Not signed in.".into()),
        });
    };
    match fetch_feature_update_profile(&token, &id).await {
        Ok(profile) => Ok(FeatureUpdateProfileResponse {
            profile: Some(profile),
            error: None,
        }),
        Err(error) => Ok(FeatureUpdateProfileResponse {
            profile: None,
            error: Some(error.to_string()),
        }),
    }
}

#[tauri::command]
pub async fn update_feature_update_profile_cmd(
    state: State<'_, AppState>,
    profile: FeatureUpdateProfile,
) -> Result<ActionResponse, String> {
    ensure_write_allowed(&state).await?;
    let Some(token) = session_token(&state).await? else {
        return Ok(ActionResponse {
            ok: false,
            error: Some("Not signed in.".into()),
        });
    };
    match update_feature_update_profile(&token, &profile).await {
        Ok(()) => Ok(ActionResponse {
            ok: true,
            error: None,
        }),
        Err(error) => Ok(ActionResponse {
            ok: false,
            error: Some(error.to_string()),
        }),
    }
}

#[tauri::command]
pub async fn create_feature_update_profile_cmd(
    state: State<'_, AppState>,
    profile: FeatureUpdateProfile,
) -> Result<FeatureUpdateProfileResponse, String> {
    ensure_write_allowed(&state).await?;
    let Some(token) = session_token(&state).await? else {
        return Ok(FeatureUpdateProfileResponse {
            profile: None,
            error: Some("Not signed in.".into()),
        });
    };
    match create_feature_update_profile(&token, &profile).await {
        Ok(profile) => Ok(FeatureUpdateProfileResponse {
            profile: Some(profile),
            error: None,
        }),
        Err(error) => Ok(FeatureUpdateProfileResponse {
            profile: None,
            error: Some(error.to_string()),
        }),
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowsUpdateRingResponse {
    pub ring: Option<WindowsUpdateRing>,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn fetch_windows_update_ring_cmd(
    state: State<'_, AppState>,
    id: String,
) -> Result<WindowsUpdateRingResponse, String> {
    let Some(token) = session_token(&state).await? else {
        return Ok(WindowsUpdateRingResponse {
            ring: None,
            error: Some("Not signed in.".into()),
        });
    };
    match fetch_windows_update_ring(&token, &id).await {
        Ok(ring) => Ok(WindowsUpdateRingResponse {
            ring: Some(ring),
            error: None,
        }),
        Err(error) => Ok(WindowsUpdateRingResponse {
            ring: None,
            error: Some(error.to_string()),
        }),
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RingActionResult {
    pub id: String,
    pub ok: bool,
    /// Why the ring was left alone, when the action would have done nothing.
    pub skipped: Option<String>,
    pub error: Option<String>,
}

/// Pause, resume, extend, or uninstall quality or feature updates on rings.
/// One ring at a time, so throttling retries stay per ring; every write is
/// tagged with one operation label in Write activity.
#[tauri::command]
pub async fn apply_windows_update_ring_action_cmd(
    state: State<'_, AppState>,
    ids: Vec<String>,
    channel: axis_sdk::RingChannel,
    action: axis_sdk::RingAction,
) -> Result<Vec<RingActionResult>, String> {
    ensure_write_allowed(&state).await?;
    let Some(token) = session_token(&state).await? else {
        return Err("Not signed in.".into());
    };
    let verb = match action {
        axis_sdk::RingAction::Pause => "Pause",
        axis_sdk::RingAction::Resume => "Resume",
        axis_sdk::RingAction::Extend => "Extend pause of",
        axis_sdk::RingAction::Uninstall => "Uninstall",
    };
    let what = match channel {
        axis_sdk::RingChannel::Quality => "quality",
        axis_sdk::RingChannel::Feature => "feature",
    };
    let label = format!(
        "{verb} {what} updates on {} ring{}",
        ids.len(),
        if ids.len() == 1 { "" } else { "s" }
    );
    let results = axis_sdk::with_write_operation(label, async {
        let mut results = Vec::with_capacity(ids.len());
        for id in &ids {
            let result = axis_sdk::apply_ring_action_checked(&token, id, channel, action).await;
            results.push(match result {
                Ok(skipped) => RingActionResult {
                    id: id.clone(),
                    ok: true,
                    skipped,
                    error: None,
                },
                Err(error) => RingActionResult {
                    id: id.clone(),
                    ok: false,
                    skipped: None,
                    error: Some(error.to_string()),
                },
            });
        }
        results
    })
    .await;
    Ok(results)
}

#[tauri::command]
pub async fn update_windows_update_ring_cmd(
    state: State<'_, AppState>,
    ring: WindowsUpdateRing,
) -> Result<ActionResponse, String> {
    ensure_write_allowed(&state).await?;
    let Some(token) = session_token(&state).await? else {
        return Ok(ActionResponse {
            ok: false,
            error: Some("Not signed in.".into()),
        });
    };
    match update_windows_update_ring(&token, &ring).await {
        Ok(()) => Ok(ActionResponse {
            ok: true,
            error: None,
        }),
        Err(error) => Ok(ActionResponse {
            ok: false,
            error: Some(error.to_string()),
        }),
    }
}

#[tauri::command]
pub async fn create_windows_update_ring_cmd(
    state: State<'_, AppState>,
    ring: WindowsUpdateRing,
) -> Result<WindowsUpdateRingResponse, String> {
    ensure_write_allowed(&state).await?;
    let Some(token) = session_token(&state).await? else {
        return Ok(WindowsUpdateRingResponse {
            ring: None,
            error: Some("Not signed in.".into()),
        });
    };
    match create_windows_update_ring(&token, &ring).await {
        Ok(ring) => Ok(WindowsUpdateRingResponse {
            ring: Some(ring),
            error: None,
        }),
        Err(error) => Ok(WindowsUpdateRingResponse {
            ring: None,
            error: Some(error.to_string()),
        }),
    }
}

#[tauri::command]
pub async fn update_directory_group_cmd(
    state: State<'_, AppState>,
    input: UpdateDirectoryGroupInput,
) -> Result<ActionResponse, String> {
    ensure_write_allowed(&state).await?;
    let Some(token) = session_token(&state).await? else {
        return Ok(ActionResponse {
            ok: false,
            error: Some("Not signed in.".into()),
        });
    };
    match update_directory_group(
        &token,
        &input.id,
        input.display_name.as_deref(),
        input.description.as_deref(),
        input.membership_rule.as_deref(),
    )
    .await
    {
        Ok(()) => Ok(ActionResponse {
            ok: true,
            error: None,
        }),
        Err(error) => Ok(ActionResponse {
            ok: false,
            error: Some(error.to_string()),
        }),
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DirectoryGroupsResponse {
    pub groups: Vec<DirectoryGroup>,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn export_directory_groups_cmd(state: State<'_, AppState>) -> Result<Vec<serde_json::Value>, String> {
    let token = session_token(&state).await?.ok_or("Not signed in.")?;
    axis_sdk::export_directory_groups(&token)
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn list_directory_groups_cmd(
    state: State<'_, AppState>,
) -> Result<DirectoryGroupsResponse, String> {
    let Some(token) = session_token(&state).await? else {
        return Ok(DirectoryGroupsResponse {
            groups: Vec::new(),
            error: Some("Not signed in.".into()),
        });
    };
    match list_directory_groups(&token).await {
        Ok(groups) => Ok(DirectoryGroupsResponse {
            groups,
            error: None,
        }),
        Err(error) => Ok(DirectoryGroupsResponse {
            groups: Vec::new(),
            error: Some(error.to_string()),
        }),
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GroupMembersResponse {
    pub members: Vec<DirectoryGroupMember>,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn list_directory_group_members_cmd(
    state: State<'_, AppState>,
    group_id: String,
) -> Result<GroupMembersResponse, String> {
    let Some(token) = session_token(&state).await? else {
        return Ok(GroupMembersResponse {
            members: Vec::new(),
            error: Some("Not signed in.".into()),
        });
    };
    match list_directory_group_members(&token, &group_id).await {
        Ok(members) => Ok(GroupMembersResponse {
            members,
            error: None,
        }),
        Err(error) => Ok(GroupMembersResponse {
            members: Vec::new(),
            error: Some(error.to_string()),
        }),
    }
}

#[tauri::command]
pub async fn desktop_capability(name: String) -> Result<CapabilityStatus, String> {
    let reason = match name.as_str() {
        "intunewin" | "localCatalog" | "uploads" | "appsSetup" => {
            "Win32 packaging, local catalog folders, and IntuneWinAppUtil still run on the Next.js host. The Tauri shell has not wired local filesystem packaging yet."
        }
        "gitBaselines" | "localBaselinePack" => {
            return Ok(CapabilityStatus {
                available: true,
                reason: "GitHub and local template stores are listed on Templates. ASD hard baselines stay on Baselines. The desktop app fetches these sources directly.".into(),
            });
        }
        "monacoScripts" => {
            return Ok(CapabilityStatus {
                available: true,
                reason: "Monaco is available in script / remediation / compliance inspectors.".into(),
            });
        }
        "admxStudio" => {
            "List and metadata are live. The full authoring surface (ADMX Studio, Settings Catalog forms) is not ported in this pass."
        }
        "settingsCatalogEditor" => {
            "Browse + create a freeform Settings Catalog policy is live. Group-collection value editors and IndexedDB catalog cache are not ported."
        }
        other => {
            return Ok(CapabilityStatus {
                available: false,
                reason: format!("Unknown desktop capability '{other}'."),
            });
        }
    };
    Ok(CapabilityStatus {
        available: false,
        reason: reason.into(),
    })
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogCategoriesResponse {
    pub categories: Vec<CatalogCategory>,
    pub error: Option<String>,
    pub mode: &'static str,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CategorySettingsResponse {
    pub load: Option<CategorySettingsLoad>,
    pub error: Option<String>,
    pub mode: &'static str,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogSearchResponse {
    pub result: CatalogSearchResult,
    pub error: Option<String>,
    pub mode: &'static str,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateCatalogPolicyResponse {
    pub policy: Option<CreatedCatalogPolicy>,
    pub error: Option<String>,
    pub mode: &'static str,
}

fn parse_catalog_platform(platform: &str) -> SettingsCatalogPlatform {
    SettingsCatalogPlatform::parse(platform)
}

#[tauri::command]
pub async fn list_catalog_categories_cmd(
    state: State<'_, AppState>,
    platform: String,
) -> Result<CatalogCategoriesResponse, String> {
    let catalog_platform = parse_catalog_platform(&platform);
    if let Some(categories) = state.catalog_index.cached_categories(catalog_platform) {
        return Ok(CatalogCategoriesResponse {
            categories,
            error: None,
            mode: "cache",
        });
    }
    let Some(token) = session_token(&state).await? else {
        return Ok(CatalogCategoriesResponse {
            categories: vec![],
            error: Some("Not signed in.".into()),
            mode: "live",
        });
    };
    match list_catalog_categories(&token, catalog_platform).await {
        Ok(categories) => {
            state
                .catalog_index
                .store_categories(catalog_platform, &categories);
            Ok(CatalogCategoriesResponse {
                categories,
                error: None,
                mode: "live",
            })
        }
        Err(error) => Ok(CatalogCategoriesResponse {
            categories: vec![],
            error: Some(error.to_string()),
            mode: "live",
        }),
    }
}

#[tauri::command]
pub async fn load_category_settings_cmd(
    state: State<'_, AppState>,
    category_id: String,
    platform: String,
) -> Result<CategorySettingsResponse, String> {
    let catalog_platform = parse_catalog_platform(&platform);
    if let Some(load) = state
        .catalog_index
        .cached_category_settings(catalog_platform, &category_id)
    {
        state.catalog_index.merge_settings(
            catalog_platform,
            load.by_id.values().map(|detail| detail.summary.clone()),
        );
        return Ok(CategorySettingsResponse {
            load: Some(load),
            error: None,
            mode: "cache",
        });
    }
    let Some(token) = session_token(&state).await? else {
        return Ok(CategorySettingsResponse {
            load: None,
            error: Some("Not signed in.".into()),
            mode: "live",
        });
    };
    match load_category_settings(&token, &category_id, catalog_platform).await {
        Ok(load) => {
            state
                .catalog_index
                .store_category_settings(catalog_platform, &load);
            Ok(CategorySettingsResponse {
                load: Some(load),
                error: None,
                mode: "live",
            })
        }
        Err(error) => Ok(CategorySettingsResponse {
            load: None,
            error: Some(error.to_string()),
            mode: "live",
        }),
    }
}

#[tauri::command]
pub async fn search_catalog_settings_cmd(
    state: State<'_, AppState>,
    query: String,
    platform: String,
    limit: Option<usize>,
) -> Result<CatalogSearchResponse, String> {
    let catalog_platform = parse_catalog_platform(&platform);
    let limit = limit.unwrap_or(25);
    let (indexed, index_state) = state.catalog_index.search(catalog_platform, &query, limit);
    if !indexed.settings.is_empty() || index_state.complete {
        return Ok(CatalogSearchResponse {
            result: indexed,
            error: None,
            mode: if index_state.complete {
                "index"
            } else {
                "index-partial"
            },
        });
    }

    let Some(token) = session_token(&state).await? else {
        return Ok(CatalogSearchResponse {
            result: CatalogSearchResult {
                settings: vec![],
                mode: "indexing".into(),
            },
            error: Some("Not signed in.".into()),
            mode: "indexing",
        });
    };
    match search_catalog_settings(&token, &query, catalog_platform).await {
        Ok(mut result) => {
            result.settings.truncate(limit);
            if !result.settings.is_empty() {
                state
                    .catalog_index
                    .merge_settings(catalog_platform, result.settings.clone());
            }
            Ok(CatalogSearchResponse {
                result,
                error: None,
                mode: "live",
            })
        }
        Err(error) => Ok(CatalogSearchResponse {
            result: CatalogSearchResult {
                settings: vec![],
                mode: "error".into(),
            },
            error: Some(error.to_string()),
            mode: "live",
        }),
    }
}

#[tauri::command]
pub async fn ensure_catalog_index_cmd(
    state: State<'_, AppState>,
    platform: String,
    force: Option<bool>,
) -> Result<CatalogIndexState, String> {
    let catalog_platform = parse_catalog_platform(&platform);
    if let Some(token) = session_token(&state).await? {
        state
            .catalog_index
            .ensure(catalog_platform, token, force.unwrap_or(false));
    }
    Ok(state.catalog_index.status(catalog_platform))
}

#[tauri::command]
pub async fn catalog_index_status_cmd(
    state: State<'_, AppState>,
    platform: String,
) -> Result<CatalogIndexState, String> {
    Ok(state
        .catalog_index
        .status(parse_catalog_platform(&platform)))
}

#[tauri::command]
pub async fn pause_catalog_index_cmd(state: State<'_, AppState>) -> Result<(), String> {
    state.catalog_index.pause();
    Ok(())
}

#[tauri::command]
pub async fn create_settings_catalog_policy_cmd(
    state: State<'_, AppState>,
    name: String,
    description: Option<String>,
    platform: String,
    settings: Vec<Value>,
) -> Result<CreateCatalogPolicyResponse, String> {
    ensure_write_allowed(&state).await?;
    let catalog_platform = parse_catalog_platform(&platform);
    let Some(token) = session_token(&state).await? else {
        return Ok(CreateCatalogPolicyResponse {
            policy: None,
            error: Some("Not signed in.".into()),
            mode: "live",
        });
    };
    match create_policy_with_settings(
        &token,
        &name,
        description.as_deref(),
        catalog_platform,
        &settings,
    )
    .await
    {
        Ok(policy) => Ok(CreateCatalogPolicyResponse {
            policy: Some(policy),
            error: None,
            mode: "live",
        }),
        Err(error) => Ok(CreateCatalogPolicyResponse {
            policy: None,
            error: Some(error.to_string()),
            mode: "live",
        }),
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateLapsPolicyResponse {
    pub policy: Option<CreatedCatalogPolicy>,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn create_laps_policy_cmd(
    state: State<'_, AppState>,
    input: CreateLapsPolicyInput,
) -> Result<CreateLapsPolicyResponse, String> {
    ensure_write_allowed(&state).await?;
    let Some(token) = session_token(&state).await? else {
        return Ok(CreateLapsPolicyResponse {
            policy: None,
            error: Some("Not signed in.".into()),
        });
    };
    match create_laps_policy(&token, input).await {
        Ok(policy) => Ok(CreateLapsPolicyResponse {
            policy: Some(policy),
            error: None,
        }),
        Err(error) => Ok(CreateLapsPolicyResponse {
            policy: None,
            error: Some(error.to_string()),
        }),
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LapsTenantStatusResponse {
    pub status: Option<LapsTenantStatus>,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn fetch_laps_tenant_status_cmd(
    state: State<'_, AppState>,
) -> Result<LapsTenantStatusResponse, String> {
    let Some(token) = session_token(&state).await? else {
        return Ok(LapsTenantStatusResponse {
            status: None,
            error: Some("Not signed in.".into()),
        });
    };
    match fetch_laps_tenant_status(&token).await {
        Ok(status) => Ok(LapsTenantStatusResponse {
            status: Some(status),
            error: None,
        }),
        Err(error) => Ok(LapsTenantStatusResponse {
            status: None,
            error: Some(error.to_string()),
        }),
    }
}

#[tauri::command]
pub async fn enable_laps_for_tenant_cmd(
    state: State<'_, AppState>,
) -> Result<ActionResponse, String> {
    ensure_write_allowed(&state).await?;
    let Some(token) = session_token(&state).await? else {
        return Ok(ActionResponse {
            ok: false,
            error: Some("Not signed in.".into()),
        });
    };
    match enable_laps_for_tenant(&token).await {
        Ok(()) => Ok(ActionResponse {
            ok: true,
            error: None,
        }),
        Err(error) => Ok(ActionResponse {
            ok: false,
            error: Some(error.to_string()),
        }),
    }
}

/// Result of a Remote Help wizard call: the value, or the raw Graph error.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteHelpResponse<T> {
    pub value: Option<T>,
    pub error: Option<String>,
}

fn remote_help_response<T>(result: Result<T, axis_sdk::GraphError>) -> RemoteHelpResponse<T> {
    match result {
        Ok(value) => RemoteHelpResponse { value: Some(value), error: None },
        Err(error) => RemoteHelpResponse { value: None, error: Some(error.to_string()) },
    }
}

fn remote_help_signed_out<T>() -> RemoteHelpResponse<T> {
    RemoteHelpResponse { value: None, error: Some("Not signed in.".into()) }
}

#[tauri::command]
pub async fn fetch_remote_help_status_cmd(
    state: State<'_, AppState>,
) -> Result<RemoteHelpResponse<axis_sdk::RemoteHelpStatus>, String> {
    let Some(token) = session_token(&state).await? else {
        return Ok(remote_help_signed_out());
    };
    Ok(remote_help_response(Ok(axis_sdk::fetch_remote_help_status(&token).await)))
}

/// Read-only: the app body Graph builds from the catalog package, for the review.
#[tauri::command]
pub async fn remote_help_app_body_cmd(
    state: State<'_, AppState>,
    package_id: String,
) -> Result<RemoteHelpResponse<serde_json::Value>, String> {
    let Some(token) = session_token(&state).await? else {
        return Ok(remote_help_signed_out());
    };
    Ok(remote_help_response(axis_sdk::remote_help_app_body(&token, &package_id).await))
}

/// Creates an assignment filter, or saves an existing one's name, description and rule. Returns its id.
#[tauri::command]
pub async fn save_assignment_filter_cmd(
    state: State<'_, AppState>,
    input: axis_sdk::AssignmentFilterInput,
) -> Result<String, String> {
    ensure_write_allowed(&state).await?;
    let token = session_token(&state).await?.ok_or_else(|| "Sign in to save filters.".to_string())?;
    axis_sdk::save_assignment_filter(&token, input).await.map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn remove_policy_set_member_cmd(
    state: State<'_, AppState>,
    set_id: String,
    payload_id: String,
    item_id: String,
    last_modified: String,
    targets: Vec<Value>,
) -> Result<(), String> {
    ensure_write_allowed(&state).await?;
    let token = session_token(&state).await?.ok_or("Not signed in.")?;
    axis_sdk::remove_policy_set_member(&token, &set_id, &payload_id, &item_id, &last_modified, &targets)
        .await.map_err(|error| error.to_string())
}

/// Creates a policy set, or saves an existing one's name, description and items. Returns its id.
#[tauri::command]
pub async fn save_policy_set_cmd(
    state: State<'_, AppState>,
    input: axis_sdk::PolicySetInput,
) -> Result<String, String> {
    ensure_write_allowed(&state).await?;
    let token = session_token(&state).await?.ok_or_else(|| "Sign in to save policy sets.".to_string())?;
    axis_sdk::save_policy_set(&token, input).await.map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn preview_policy_set_import_cmd(state: State<'_, AppState>, document: Value) -> Result<usize, String> {
    let token = session_token(&state).await?.ok_or("Not signed in.")?;
    axis_sdk::preview_policy_set_import(&token, &document).await
}

/// Apps, policies and profiles in this tenant a policy set can hold.
#[tauri::command]
pub async fn policy_set_candidates_cmd(state: State<'_, AppState>) -> Result<axis_sdk::PolicySetCandidates, String> {
    let token = session_token(&state).await?.ok_or_else(|| "Sign in to list policy set items.".to_string())?;
    Ok(axis_sdk::policy_set_candidates(&token).await)
}

#[tauri::command]
pub async fn update_remote_help_settings_cmd(
    state: State<'_, AppState>,
    settings: axis_sdk::RemoteHelpSettings,
) -> Result<RemoteHelpResponse<bool>, String> {
    ensure_write_allowed(&state).await?;
    let Some(token) = session_token(&state).await? else {
        return Ok(remote_help_signed_out());
    };
    Ok(remote_help_response(
        axis_sdk::update_remote_help_settings(&token, settings).await.map(|()| true),
    ))
}

#[tauri::command]
pub async fn create_remote_help_app_cmd(
    state: State<'_, AppState>,
    package_id: String,
) -> Result<RemoteHelpResponse<axis_sdk::RemoteHelpObject>, String> {
    ensure_write_allowed(&state).await?;
    let Some(token) = session_token(&state).await? else {
        return Ok(remote_help_signed_out());
    };
    Ok(remote_help_response(axis_sdk::create_remote_help_app(&token, &package_id).await))
}

#[tauri::command]
pub async fn create_remote_help_role_cmd(
    state: State<'_, AppState>,
    display_name: String,
) -> Result<RemoteHelpResponse<axis_sdk::RemoteHelpObject>, String> {
    ensure_write_allowed(&state).await?;
    let Some(token) = session_token(&state).await? else {
        return Ok(remote_help_signed_out());
    };
    Ok(remote_help_response(axis_sdk::create_remote_help_role(&token, &display_name).await))
}

#[tauri::command]
pub async fn assign_remote_help_role_cmd(
    state: State<'_, AppState>,
    role_id: String,
    assignment_name: String,
    group_id: String,
) -> Result<RemoteHelpResponse<String>, String> {
    ensure_write_allowed(&state).await?;
    let Some(token) = session_token(&state).await? else {
        return Ok(remote_help_signed_out());
    };
    Ok(remote_help_response(
        axis_sdk::assign_remote_help_role(&token, &role_id, &assignment_name, &group_id).await,
    ))
}

#[tauri::command]
pub async fn create_endpoint_security_policy_cmd(
    state: State<'_, AppState>,
    name: String,
    description: Option<String>,
    platform: String,
    template_id: String,
    template_family: String,
    settings: Vec<Value>,
    platforms: Option<String>,
    technologies: Option<String>,
) -> Result<CreateCatalogPolicyResponse, String> {
    ensure_write_allowed(&state).await?;
    let catalog_platform = parse_catalog_platform(&platform);
    let Some(token) = session_token(&state).await? else {
        return Ok(CreateCatalogPolicyResponse {
            policy: None,
            error: Some("Not signed in.".into()),
            mode: "live",
        });
    };
    match create_policy_with_template(
        &token,
        &name,
        description.as_deref(),
        catalog_platform,
        &template_id,
        Some(&template_family),
        &settings,
        platforms.as_deref(),
        technologies.as_deref(),
    )
    .await
    {
        Ok(policy) => Ok(CreateCatalogPolicyResponse {
            policy: Some(policy),
            error: None,
            mode: "live",
        }),
        Err(error) => Ok(CreateCatalogPolicyResponse {
            policy: None,
            error: Some(error.to_string()),
            mode: "live",
        }),
    }
}

#[tauri::command]
pub async fn add_settings_to_policy_cmd(
    state: State<'_, AppState>,
    policy_id: String,
    settings: Vec<Value>,
    remove_definition_ids: Option<Vec<String>>,
    group_rows: Option<Vec<axis_sdk::SettingGroupRows>>,
) -> Result<CreateCatalogPolicyResponse, String> {
    ensure_write_allowed(&state).await?;
    let Some(token) = session_token(&state).await? else {
        return Ok(CreateCatalogPolicyResponse {
            policy: None,
            error: Some("Not signed in.".into()),
            mode: "live",
        });
    };
    let removals = remove_definition_ids.unwrap_or_default();
    let groups = group_rows.unwrap_or_default();
    match edit_policy_settings(&token, &policy_id, &settings, &removals, &groups).await {
        Ok(()) => Ok(CreateCatalogPolicyResponse {
            policy: Some(CreatedCatalogPolicy {
                id: policy_id,
                name: String::new(),
            }),
            error: None,
            mode: "live",
        }),
        Err(error) => Ok(CreateCatalogPolicyResponse {
            policy: None,
            error: Some(error.to_string()),
            mode: "live",
        }),
    }
}

#[tauri::command]
pub async fn remove_settings_from_policy_cmd(
    state: State<'_, AppState>,
    policy_id: String,
    definition_ids: Vec<String>,
) -> Result<CreateCatalogPolicyResponse, String> {
    ensure_write_allowed(&state).await?;
    let Some(token) = session_token(&state).await? else {
        return Ok(CreateCatalogPolicyResponse {
            policy: None,
            error: Some("Not signed in.".into()),
            mode: "live",
        });
    };
    match remove_settings_from_policy(&token, &policy_id, &definition_ids).await {
        Ok(()) => Ok(CreateCatalogPolicyResponse {
            policy: Some(CreatedCatalogPolicy {
                id: policy_id,
                name: String::new(),
            }),
            error: None,
            mode: "live",
        }),
        Err(error) => Ok(CreateCatalogPolicyResponse {
            policy: None,
            error: Some(error.to_string()),
            mode: "live",
        }),
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ActionResponse {
    pub ok: bool,
    pub error: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PolicyIssuesResponse {
    pub issues: Vec<PolicySettingIssue>,
    pub error: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingConflictDetailsResponse {
    pub details: Vec<SettingConflictDetail>,
    pub error: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LapsResponse {
    pub laps: Option<LapsCredentialInfo>,
    pub error: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BitLockerKeysResponse {
    pub keys: Vec<BitLockerRecoveryKeySummary>,
    pub error: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BitLockerKeyResponse {
    pub key: Option<BitLockerRecoveryKeySummary>,
    pub error: Option<String>,
}

fn action_err(error: axis_sdk::GraphError) -> ActionResponse {
    ActionResponse {
        ok: false,
        error: Some(error.to_string()),
    }
}

#[tauri::command]
pub async fn fetch_policy_setting_issues_cmd(
    state: State<'_, AppState>,
    device_id: String,
    policy_id: String,
    report_user_id: Option<String>,
    device_user_id: Option<String>,
) -> Result<PolicyIssuesResponse, String> {
    let Some(token) = session_token(&state).await? else {
        return Ok(PolicyIssuesResponse {
            issues: vec![],
            error: Some("Not signed in.".into()),
        });
    };
    match fetch_policy_setting_issues(
        &token,
        &device_id,
        &policy_id,
        report_user_id.as_deref(),
        device_user_id.as_deref(),
    )
    .await
    {
        Ok(issues) => Ok(PolicyIssuesResponse {
            issues,
            error: None,
        }),
        Err(error) => Ok(PolicyIssuesResponse {
            issues: vec![],
            error: Some(error.to_string()),
        }),
    }
}

#[tauri::command]
pub async fn fetch_setting_conflict_details_cmd(
    state: State<'_, AppState>,
    device_id: String,
    setting_id: String,
    setting_instance_id: String,
    user_id: Option<String>,
    device_user_id: Option<String>,
) -> Result<SettingConflictDetailsResponse, String> {
    let Some(token) = session_token(&state).await? else {
        return Ok(SettingConflictDetailsResponse {
            details: vec![],
            error: Some("Not signed in.".into()),
        });
    };
    match fetch_setting_conflict_details(
        &token,
        &device_id,
        &setting_id,
        &setting_instance_id,
        user_id.as_deref(),
        device_user_id.as_deref(),
    )
    .await
    {
        Ok(details) => Ok(SettingConflictDetailsResponse {
            details,
            error: None,
        }),
        Err(error) => Ok(SettingConflictDetailsResponse {
            details: vec![],
            error: Some(error.to_string()),
        }),
    }
}

#[tauri::command]
pub async fn fetch_remediation_scripts_cmd(
    state: State<'_, AppState>,
) -> Result<InventoryResponse<TenantScriptSummary>, String> {
    let token = session_token(&state).await?.unwrap_or_default();
    with_inventory(&state, fetch_remediation_scripts(&token)).await
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RemediationDeviceStatusResponse {
    pub report: Option<RemediationDeviceStatusReport>,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn fetch_remediation_device_status_cmd(
    state: State<'_, AppState>,
    script_id: String,
    kind: Option<String>,
) -> Result<RemediationDeviceStatusResponse, String> {
    let Some(token) = session_token(&state).await? else {
        return Ok(RemediationDeviceStatusResponse {
            report: None,
            error: Some("Not signed in.".into()),
        });
    };
    let kind = kind.unwrap_or_else(|| "script:remediation".into());
    match fetch_script_run_status(&token, &kind, &script_id).await {
        Ok(report) => Ok(RemediationDeviceStatusResponse {
            report: Some(report),
            error: None,
        }),
        Err(error) => Ok(RemediationDeviceStatusResponse {
            report: None,
            error: Some(error.to_string()),
        }),
    }
}

#[tauri::command]
pub async fn sync_managed_device_cmd(
    state: State<'_, AppState>,
    device_id: String,
) -> Result<ActionResponse, String> {
    ensure_write_allowed(&state).await?;
    let Some(token) = session_token(&state).await? else {
        return Ok(ActionResponse {
            ok: false,
            error: Some("Not signed in.".into()),
        });
    };
    match sync_managed_device(&token, &device_id).await {
        Ok(()) => Ok(ActionResponse {
            ok: true,
            error: None,
        }),
        Err(error) => Ok(action_err(error)),
    }
}

#[tauri::command]
pub async fn reboot_managed_device_cmd(
    state: State<'_, AppState>,
    device_id: String,
) -> Result<ActionResponse, String> {
    ensure_write_allowed(&state).await?;
    let Some(token) = session_token(&state).await? else {
        return Ok(ActionResponse {
            ok: false,
            error: Some("Not signed in.".into()),
        });
    };
    match reboot_managed_device(&token, &device_id).await {
        Ok(()) => Ok(ActionResponse {
            ok: true,
            error: None,
        }),
        Err(error) => Ok(action_err(error)),
    }
}

#[tauri::command]
pub async fn remote_lock_managed_device_cmd(
    state: State<'_, AppState>,
    device_id: String,
) -> Result<ActionResponse, String> {
    ensure_write_allowed(&state).await?;
    let Some(token) = session_token(&state).await? else {
        return Ok(ActionResponse {
            ok: false,
            error: Some("Not signed in.".into()),
        });
    };
    match remote_lock_managed_device(&token, &device_id).await {
        Ok(()) => Ok(ActionResponse {
            ok: true,
            error: None,
        }),
        Err(error) => Ok(action_err(error)),
    }
}

#[tauri::command]
pub async fn collect_device_diagnostics_cmd(
    state: State<'_, AppState>,
    device_id: String,
) -> Result<ActionResponse, String> {
    ensure_write_allowed(&state).await?;
    let Some(token) = session_token(&state).await? else {
        return Ok(ActionResponse {
            ok: false,
            error: Some("Not signed in.".into()),
        });
    };
    match collect_managed_device_diagnostics(&token, &device_id).await {
        Ok(()) => Ok(ActionResponse {
            ok: true,
            error: None,
        }),
        Err(error) => Ok(action_err(error)),
    }
}

#[tauri::command]
pub async fn initiate_on_demand_remediation_cmd(
    state: State<'_, AppState>,
    device_id: String,
    script_policy_id: String,
) -> Result<ActionResponse, String> {
    ensure_write_allowed(&state).await?;
    let Some(token) = session_token(&state).await? else {
        return Ok(ActionResponse {
            ok: false,
            error: Some("Not signed in.".into()),
        });
    };
    match initiate_on_demand_remediation(&token, &device_id, &script_policy_id).await {
        Ok(()) => Ok(ActionResponse {
            ok: true,
            error: None,
        }),
        Err(error) => Ok(action_err(error)),
    }
}

#[tauri::command]
pub async fn retire_managed_device_cmd(
    state: State<'_, AppState>,
    device_id: String,
) -> Result<ActionResponse, String> {
    ensure_write_allowed(&state).await?;
    let Some(token) = session_token(&state).await? else {
        return Ok(ActionResponse {
            ok: false,
            error: Some("Not signed in.".into()),
        });
    };
    match retire_managed_device(&token, &device_id).await {
        Ok(()) => Ok(ActionResponse {
            ok: true,
            error: None,
        }),
        Err(error) => Ok(action_err(error)),
    }
}

#[tauri::command]
pub async fn wipe_managed_device_cmd(
    state: State<'_, AppState>,
    device_id: String,
) -> Result<ActionResponse, String> {
    ensure_write_allowed(&state).await?;
    let Some(token) = session_token(&state).await? else {
        return Ok(ActionResponse {
            ok: false,
            error: Some("Not signed in.".into()),
        });
    };
    match wipe_managed_device(&token, &device_id).await {
        Ok(()) => Ok(ActionResponse {
            ok: true,
            error: None,
        }),
        Err(error) => Ok(action_err(error)),
    }
}

#[tauri::command]
pub async fn delete_managed_device_cmd(
    state: State<'_, AppState>,
    device_id: String,
) -> Result<ActionResponse, String> {
    ensure_write_allowed(&state).await?;
    let Some(token) = session_token(&state).await? else {
        return Ok(ActionResponse {
            ok: false,
            error: Some("Not signed in.".into()),
        });
    };
    match delete_managed_device(&token, &device_id).await {
        Ok(()) => Ok(ActionResponse {
            ok: true,
            error: None,
        }),
        Err(error) => Ok(action_err(error)),
    }
}

async fn recovery_token(state: &State<'_, AppState>) -> Result<Option<String>, String> {
    if state.auth.session_mode().await == SessionMode::Discovery {
        return Err("Device recovery is unavailable in Discovery mode.".into());
    }
    session_token(state).await
}

#[tauri::command]
pub async fn get_laps_info_cmd(
    state: State<'_, AppState>,
    entra_device_id: String,
) -> Result<LapsResponse, String> {
    let Some(token) = recovery_token(&state).await? else {
        return Ok(LapsResponse {
            laps: None,
            error: Some("Not signed in.".into()),
        });
    };
    match get_laps_credential_info(&token, &entra_device_id).await {
        Ok(laps) => Ok(LapsResponse {
            laps: Some(laps),
            error: None,
        }),
        Err(error) => Ok(LapsResponse {
            laps: None,
            error: Some(error.to_string()),
        }),
    }
}

#[tauri::command]
pub async fn reveal_laps_cmd(
    state: State<'_, AppState>,
    entra_device_id: String,
) -> Result<LapsResponse, String> {
    let Some(token) = recovery_token(&state).await? else {
        return Ok(LapsResponse {
            laps: None,
            error: Some("Not signed in.".into()),
        });
    };
    match reveal_laps_credentials(&token, &entra_device_id).await {
        Ok(laps) => Ok(LapsResponse {
            laps: Some(laps),
            error: None,
        }),
        Err(error) => Ok(LapsResponse {
            laps: None,
            error: Some(error.to_string()),
        }),
    }
}

#[tauri::command]
pub async fn list_bitlocker_keys_cmd(
    state: State<'_, AppState>,
    entra_device_id: String,
) -> Result<BitLockerKeysResponse, String> {
    let Some(token) = recovery_token(&state).await? else {
        return Ok(BitLockerKeysResponse {
            keys: vec![],
            error: Some("Not signed in.".into()),
        });
    };
    match list_bitlocker_recovery_keys(&token, &entra_device_id).await {
        Ok(keys) => Ok(BitLockerKeysResponse { keys, error: None }),
        Err(error) => Ok(BitLockerKeysResponse {
            keys: vec![],
            error: Some(error.to_string()),
        }),
    }
}

#[tauri::command]
pub async fn reveal_bitlocker_key_cmd(
    state: State<'_, AppState>,
    recovery_key_id: String,
) -> Result<BitLockerKeyResponse, String> {
    let Some(token) = recovery_token(&state).await? else {
        return Ok(BitLockerKeyResponse {
            key: None,
            error: Some("Not signed in.".into()),
        });
    };
    match reveal_bitlocker_recovery_key(&token, &recovery_key_id).await {
        Ok(key) => Ok(BitLockerKeyResponse {
            key: Some(key),
            error: None,
        }),
        Err(error) => Ok(BitLockerKeyResponse {
            key: None,
            error: Some(error.to_string()),
        }),
    }
}

#[tauri::command]
pub async fn rotate_laps_password_cmd(
    state: State<'_, AppState>,
    managed_device_id: String,
) -> Result<ActionResponse, String> {
    ensure_write_allowed(&state).await?;
    let Some(token) = session_token(&state).await? else {
        return Ok(ActionResponse {
            ok: false,
            error: Some("Not signed in.".into()),
        });
    };
    match rotate_managed_device_laps_password(&token, &managed_device_id).await {
        Ok(()) => Ok(ActionResponse {
            ok: true,
            error: None,
        }),
        Err(error) => Ok(action_err(error)),
    }
}

fn popout_label(kind: &str, id: &str) -> String {
    format!("popout-{kind}-{id}")
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '/') {
                c
            } else {
                '-'
            }
        })
        .collect()
}

#[tauri::command]
pub async fn update_script_content_cmd(
    state: State<'_, AppState>,
    input: UpdateScriptContentInput,
) -> Result<ActionResponse, String> {
    ensure_write_allowed(&state).await?;
    let Some(token) = session_token(&state).await? else {
        return Ok(ActionResponse {
            ok: false,
            error: Some("Not signed in.".into()),
        });
    };
    match update_script_content(&token, &input).await {
        Ok(()) => Ok(ActionResponse {
            ok: true,
            error: None,
        }),
        Err(error) => Ok(action_err(error)),
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateTenantScriptResponse {
    pub script: Option<TenantScriptSummary>,
    pub error: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateCompliancePolicyResponse {
    pub policy: Option<CatalogPolicySummary>,
    pub error: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateEnrollmentPlatformRestrictionResponse {
    pub policy: Option<CatalogPolicySummary>,
    pub error: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateEnrollmentLimitResponse {
    pub policy: Option<CatalogPolicySummary>,
    pub error: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompliancePropertyDocsResponse {
    pub properties: Vec<axis_sdk::CompliancePropertyDoc>,
    pub error: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompliancePolicyStatusResponse {
    pub report: Option<CompliancePolicyStatusReport>,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn fetch_compliance_policy_status_cmd(
    state: State<'_, AppState>,
    policy_id: String,
    generate_settings: Option<bool>,
) -> Result<CompliancePolicyStatusResponse, String> {
    let Some(token) = session_token(&state).await? else {
        return Ok(CompliancePolicyStatusResponse {
            report: None,
            error: Some("Not signed in.".into()),
        });
    };
    match fetch_compliance_policy_status_with_options(
        &token,
        &policy_id,
        generate_settings.unwrap_or(false),
    )
    .await
    {
        Ok(report) => Ok(CompliancePolicyStatusResponse {
            report: Some(report),
            error: None,
        }),
        Err(error) => Ok(CompliancePolicyStatusResponse {
            report: None,
            error: Some(error.to_string()),
        }),
    }
}

#[tauri::command]
pub async fn fetch_compliance_policy_settings_cmd(
    state: State<'_, AppState>,
    policy_id: String,
    generate: bool,
) -> Result<(Vec<axis_sdk::ComplianceSettingStatusSummary>, axis_sdk::ComplianceSettingsReportState), String> {
    let token = session_token(&state).await?.ok_or("Not signed in.")?;
    axis_sdk::fetch_compliance_policy_settings(&token, &policy_id, generate)
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn fetch_compliance_property_docs_cmd(
    odata_type: String,
) -> Result<CompliancePropertyDocsResponse, String> {
    match fetch_compliance_property_docs(&odata_type).await {
        Ok(properties) => Ok(CompliancePropertyDocsResponse {
            properties,
            error: None,
        }),
        Err(error) => Ok(CompliancePropertyDocsResponse {
            properties: Vec::new(),
            error: Some(error.to_string()),
        }),
    }
}

#[tauri::command]
pub async fn create_compliance_policy_cmd(
    state: State<'_, AppState>,
    input: CreateCompliancePolicyInput,
) -> Result<CreateCompliancePolicyResponse, String> {
    ensure_write_allowed(&state).await?;
    let Some(token) = session_token(&state).await? else {
        return Ok(CreateCompliancePolicyResponse {
            policy: None,
            error: Some("Not signed in.".into()),
        });
    };
    match create_compliance_policy(&token, input).await {
        Ok(policy) => Ok(CreateCompliancePolicyResponse {
            policy: Some(policy),
            error: None,
        }),
        Err(error) => Ok(CreateCompliancePolicyResponse {
            policy: None,
            error: Some(error.to_string()),
        }),
    }
}

#[tauri::command]
pub async fn create_enrollment_platform_restriction_cmd(
    state: State<'_, AppState>,
    input: CreateEnrollmentPlatformRestrictionInput,
) -> Result<CreateEnrollmentPlatformRestrictionResponse, String> {
    ensure_write_allowed(&state).await?;
    let Some(token) = session_token(&state).await? else {
        return Ok(CreateEnrollmentPlatformRestrictionResponse {
            policy: None,
            error: Some("Not signed in.".into()),
        });
    };
    match create_enrollment_platform_restriction(&token, input).await {
        Ok(policy) => Ok(CreateEnrollmentPlatformRestrictionResponse {
            policy: Some(policy),
            error: None,
        }),
        Err(error) => Ok(CreateEnrollmentPlatformRestrictionResponse {
            policy: None,
            error: Some(error.to_string()),
        }),
    }
}

#[tauri::command]
pub async fn create_enrollment_limit_cmd(
    state: State<'_, AppState>,
    input: CreateEnrollmentLimitInput,
) -> Result<CreateEnrollmentLimitResponse, String> {
    ensure_write_allowed(&state).await?;
    let Some(token) = session_token(&state).await? else {
        return Ok(CreateEnrollmentLimitResponse {
            policy: None,
            error: Some("Not signed in.".into()),
        });
    };
    match create_enrollment_limit(&token, input).await {
        Ok(policy) => Ok(CreateEnrollmentLimitResponse {
            policy: Some(policy),
            error: None,
        }),
        Err(error) => Ok(CreateEnrollmentLimitResponse {
            policy: None,
            error: Some(error.to_string()),
        }),
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateAutopilotProfileResponse {
    pub profile: Option<AutopilotProfile>,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn create_autopilot_profile_cmd(
    state: State<'_, AppState>,
    input: CreateAutopilotProfileInput,
) -> Result<CreateAutopilotProfileResponse, String> {
    ensure_write_allowed(&state).await?;
    let Some(token) = session_token(&state).await? else {
        return Ok(CreateAutopilotProfileResponse {
            profile: None,
            error: Some("Not signed in.".into()),
        });
    };
    match create_autopilot_profile(&token, input).await {
        Ok(profile) => Ok(CreateAutopilotProfileResponse {
            profile: Some(profile),
            error: None,
        }),
        Err(error) => Ok(CreateAutopilotProfileResponse {
            profile: None,
            error: Some(error.to_string()),
        }),
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateDomainJoinResponse {
    pub profile: Option<CreatedDomainJoinProfile>,
    pub error: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateEnrollmentStatusPageResponse {
    pub page: Option<CreatedEnrollmentStatusPage>,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn create_enrollment_status_page_cmd(
    state: State<'_, AppState>,
    input: CreateEnrollmentStatusPageInput,
) -> Result<CreateEnrollmentStatusPageResponse, String> {
    ensure_write_allowed(&state).await?;
    let Some(token) = session_token(&state).await? else {
        return Ok(CreateEnrollmentStatusPageResponse {
            page: None,
            error: Some("Not signed in.".into()),
        });
    };
    match create_enrollment_status_page(&token, input).await {
        Ok(page) => Ok(CreateEnrollmentStatusPageResponse {
            page: Some(page),
            error: None,
        }),
        Err(error) => Ok(CreateEnrollmentStatusPageResponse {
            page: None,
            error: Some(error.to_string()),
        }),
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EspBlockingAppsResponse {
    pub apps: Vec<EspBlockingApp>,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn fetch_esp_blocking_apps_cmd(
    state: State<'_, AppState>,
) -> Result<EspBlockingAppsResponse, String> {
    let Some(token) = session_token(&state).await? else {
        return Ok(EspBlockingAppsResponse {
            apps: Vec::new(),
            error: Some("Not signed in.".into()),
        });
    };
    match fetch_esp_blocking_apps(&token).await {
        Ok(apps) => Ok(EspBlockingAppsResponse { apps, error: None }),
        Err(error) => Ok(EspBlockingAppsResponse {
            apps: Vec::new(),
            error: Some(error.to_string()),
        }),
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MdmUserScopeResponse {
    pub scope: Option<MdmUserScope>,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn fetch_mdm_user_scope_cmd(
    state: State<'_, AppState>,
) -> Result<MdmUserScopeResponse, String> {
    let Some(token) = session_token(&state).await? else {
        return Ok(MdmUserScopeResponse {
            scope: None,
            error: Some("Not signed in.".into()),
        });
    };
    match fetch_mdm_user_scope(&token).await {
        Ok(scope) => Ok(MdmUserScopeResponse {
            scope: Some(scope),
            error: None,
        }),
        Err(error) => Ok(MdmUserScopeResponse {
            scope: None,
            error: Some(error.to_string()),
        }),
    }
}

#[tauri::command]
pub async fn update_mdm_user_scope_cmd(
    state: State<'_, AppState>,
    patch: MdmUserScopePatch,
) -> Result<ActionResponse, String> {
    ensure_write_allowed(&state).await?;
    let Some(token) = session_token(&state).await? else {
        return Ok(ActionResponse {
            ok: false,
            error: Some("Not signed in.".into()),
        });
    };
    match update_mdm_user_scope(&token, patch).await {
        Ok(()) => Ok(ActionResponse {
            ok: true,
            error: None,
        }),
        Err(error) => Ok(ActionResponse {
            ok: false,
            error: Some(error.to_string()),
        }),
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadinessResponse {
    report: Option<ReadinessReport>,
    error: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadinessUsersResponse {
    users: Vec<ReadinessUserHit>,
    error: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UserReadinessResponse {
    report: Option<UserReadinessReport>,
    error: Option<String>,
}

#[tauri::command]
pub async fn fetch_intune_readiness_cmd(
    state: State<'_, AppState>,
) -> Result<ReadinessResponse, String> {
    let Some(token) = session_token(&state).await? else {
        return Ok(ReadinessResponse {
            report: None,
            error: Some("Not signed in.".into()),
        });
    };
    match fetch_intune_readiness(&token).await {
        Ok(report) => Ok(ReadinessResponse {
            report: Some(report),
            error: None,
        }),
        Err(error) => Ok(ReadinessResponse {
            report: None,
            error: Some(error.to_string()),
        }),
    }
}

#[tauri::command]
pub async fn search_readiness_users_cmd(
    state: State<'_, AppState>,
    query: String,
) -> Result<ReadinessUsersResponse, String> {
    let Some(token) = session_token(&state).await? else {
        return Ok(ReadinessUsersResponse {
            users: Vec::new(),
            error: Some("Not signed in.".into()),
        });
    };
    match search_readiness_users(&token, &query).await {
        Ok(users) => Ok(ReadinessUsersResponse { users, error: None }),
        Err(error) => Ok(ReadinessUsersResponse {
            users: Vec::new(),
            error: Some(error.to_string()),
        }),
    }
}

#[tauri::command]
pub async fn fetch_user_readiness_cmd(
    state: State<'_, AppState>,
    user_id: String,
) -> Result<UserReadinessResponse, String> {
    let Some(token) = session_token(&state).await? else {
        return Ok(UserReadinessResponse {
            report: None,
            error: Some("Not signed in.".into()),
        });
    };
    match fetch_user_readiness(&token, &user_id).await {
        Ok(report) => Ok(UserReadinessResponse {
            report: Some(report),
            error: None,
        }),
        Err(error) => Ok(UserReadinessResponse {
            report: None,
            error: Some(error.to_string()),
        }),
    }
}

#[tauri::command]
pub async fn create_domain_join_profile_cmd(
    state: State<'_, AppState>,
    input: CreateDomainJoinInput,
) -> Result<CreateDomainJoinResponse, String> {
    ensure_write_allowed(&state).await?;
    let Some(token) = session_token(&state).await? else {
        return Ok(CreateDomainJoinResponse {
            profile: None,
            error: Some("Not signed in.".into()),
        });
    };
    match create_domain_join_profile(&token, input).await {
        Ok(profile) => Ok(CreateDomainJoinResponse {
            profile: Some(profile),
            error: None,
        }),
        Err(error) => Ok(CreateDomainJoinResponse {
            profile: None,
            error: Some(error.to_string()),
        }),
    }
}

#[tauri::command]
pub async fn update_autopilot_profile_cmd(
    state: State<'_, AppState>,
    input: UpdateAutopilotProfileInput,
) -> Result<ActionResponse, String> {
    ensure_write_allowed(&state).await?;
    let Some(token) = session_token(&state).await? else {
        return Ok(ActionResponse {
            ok: false,
            error: Some("Not signed in.".into()),
        });
    };
    match update_autopilot_profile(&token, input).await {
        Ok(()) => Ok(ActionResponse {
            ok: true,
            error: None,
        }),
        Err(error) => Ok(ActionResponse {
            ok: false,
            error: Some(error.to_string()),
        }),
    }
}

#[tauri::command]
pub async fn update_win32_app_cmd(
    state: State<'_, AppState>,
    input: UpdateWin32AppInput,
) -> Result<ActionResponse, String> {
    ensure_write_allowed(&state).await?;
    let Some(token) = session_token(&state).await? else {
        return Ok(ActionResponse {
            ok: false,
            error: Some("Not signed in.".into()),
        });
    };
    match update_win32_app(&token, input).await {
        Ok(()) => Ok(ActionResponse {
            ok: true,
            error: None,
        }),
        Err(error) => Ok(ActionResponse {
            ok: false,
            error: Some(error.to_string()),
        }),
    }
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StoreCatalogSearchResponse {
    pub hits: Vec<StoreCatalogHit>,
    pub error: Option<String>,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StoreCatalogManifestResponse {
    pub manifest: Option<StoreCatalogManifest>,
    pub error: Option<String>,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateWinGetAppResponse {
    pub app: Option<MobileAppSummary>,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn search_store_catalog_cmd(query: String) -> Result<StoreCatalogSearchResponse, String> {
    match search_store_catalog(&query).await {
        Ok(hits) => Ok(StoreCatalogSearchResponse { hits, error: None }),
        Err(error) => Ok(StoreCatalogSearchResponse {
            hits: Vec::new(),
            error: Some(error.to_string()),
        }),
    }
}

#[tauri::command]
pub async fn fetch_store_catalog_manifest_cmd(
    package_identifier: String,
) -> Result<StoreCatalogManifestResponse, String> {
    match fetch_store_catalog_manifest(&package_identifier).await {
        Ok(manifest) => Ok(StoreCatalogManifestResponse {
            manifest: Some(manifest),
            error: None,
        }),
        Err(error) => Ok(StoreCatalogManifestResponse {
            manifest: None,
            error: Some(error.to_string()),
        }),
    }
}

#[tauri::command]
pub async fn create_winget_app_cmd(
    state: State<'_, AppState>,
    input: CreateWinGetAppInput,
) -> Result<CreateWinGetAppResponse, String> {
    ensure_write_allowed(&state).await?;
    let Some(token) = session_token(&state).await? else {
        return Ok(CreateWinGetAppResponse {
            app: None,
            error: Some("Not signed in.".into()),
        });
    };
    match create_winget_app(&token, input).await {
        Ok(app) => Ok(CreateWinGetAppResponse {
            app: Some(app),
            error: None,
        }),
        Err(error) => Ok(CreateWinGetAppResponse {
            app: None,
            error: Some(error.to_string()),
        }),
    }
}

#[tauri::command]
pub async fn update_winget_app_cmd(
    state: State<'_, AppState>,
    input: UpdateWinGetAppInput,
) -> Result<ActionResponse, String> {
    ensure_write_allowed(&state).await?;
    let Some(token) = session_token(&state).await? else {
        return Ok(ActionResponse {
            ok: false,
            error: Some("Not signed in.".into()),
        });
    };
    match update_winget_app(&token, input).await {
        Ok(()) => Ok(ActionResponse {
            ok: true,
            error: None,
        }),
        Err(error) => Ok(ActionResponse {
            ok: false,
            error: Some(error.to_string()),
        }),
    }
}

#[tauri::command]
pub async fn update_compliance_policy_cmd(
    state: State<'_, AppState>,
    input: UpdateCompliancePolicyInput,
) -> Result<ActionResponse, String> {
    ensure_write_allowed(&state).await?;
    let Some(token) = session_token(&state).await? else {
        return Ok(ActionResponse {
            ok: false,
            error: Some("Not signed in.".into()),
        });
    };
    match update_compliance_policy(&token, input).await {
        Ok(()) => Ok(ActionResponse {
            ok: true,
            error: None,
        }),
        Err(error) => Ok(ActionResponse {
            ok: false,
            error: Some(error.to_string()),
        }),
    }
}

#[tauri::command]
pub async fn update_enrollment_platform_restrictions_cmd(
    state: State<'_, AppState>,
    input: UpdateEnrollmentPlatformRestrictionsInput,
) -> Result<ActionResponse, String> {
    ensure_write_allowed(&state).await?;
    let Some(token) = session_token(&state).await? else {
        return Ok(ActionResponse {
            ok: false,
            error: Some("Not signed in.".into()),
        });
    };
    match update_enrollment_platform_restrictions(&token, input).await {
        Ok(()) => Ok(ActionResponse {
            ok: true,
            error: None,
        }),
        Err(error) => Ok(ActionResponse {
            ok: false,
            error: Some(error.to_string()),
        }),
    }
}

#[tauri::command]
pub async fn update_enrollment_limit_cmd(
    state: State<'_, AppState>,
    input: UpdateEnrollmentLimitInput,
) -> Result<ActionResponse, String> {
    ensure_write_allowed(&state).await?;
    let Some(token) = session_token(&state).await? else {
        return Ok(ActionResponse {
            ok: false,
            error: Some("Not signed in.".into()),
        });
    };
    match update_enrollment_limit(&token, input).await {
        Ok(()) => Ok(ActionResponse {
            ok: true,
            error: None,
        }),
        Err(error) => Ok(ActionResponse {
            ok: false,
            error: Some(error.to_string()),
        }),
    }
}

#[tauri::command]
pub async fn create_tenant_script_cmd(
    state: State<'_, AppState>,
    input: CreateTenantScriptInput,
) -> Result<CreateTenantScriptResponse, String> {
    ensure_write_allowed(&state).await?;
    let Some(token) = session_token(&state).await? else {
        return Ok(CreateTenantScriptResponse {
            script: None,
            error: Some("Not signed in.".into()),
        });
    };
    match create_tenant_script(&token, input).await {
        Ok(script) => Ok(CreateTenantScriptResponse {
            script: Some(script),
            error: None,
        }),
        Err(error) => Ok(CreateTenantScriptResponse {
            script: None,
            error: Some(error.to_string()),
        }),
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DuplicateGraphObjectResponse {
    pub object: Option<DuplicatedObject>,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn duplicate_graph_object_cmd(
    state: State<'_, AppState>,
    kind: String,
    id: String,
    display_name: Option<String>,
    description: Option<String>,
    copy_assignments: Option<bool>,
    resume_id: Option<String>,
) -> Result<DuplicateGraphObjectResponse, String> {
    ensure_write_allowed(&state).await?;
    let Some(token) = session_token(&state).await? else {
        return Ok(DuplicateGraphObjectResponse {
            object: None,
            error: Some("Not signed in.".into()),
        });
    };
    match duplicate_graph_object_step(
        &token,
        &kind,
        &id,
        display_name.as_deref(),
        description.as_deref(),
        copy_assignments.unwrap_or(false),
        resume_id.as_deref(),
    )
    .await
    {
        Ok(object) => Ok(DuplicateGraphObjectResponse {
            object: Some(object),
            error: None,
        }),
        Err(DuplicateError::Definitions { object, source }) => Ok(DuplicateGraphObjectResponse {
            object: Some(object),
            error: Some(source.to_string()),
        }),
        Err(error) => Ok(DuplicateGraphObjectResponse {
            object: None,
            error: Some(error.to_string()),
        }),
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateObjectMetadataResponse {
    pub object: Option<UpdatedObjectMetadata>,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn update_object_metadata_cmd(
    state: State<'_, AppState>,
    input: UpdateObjectMetadataInput,
) -> Result<UpdateObjectMetadataResponse, String> {
    ensure_write_allowed(&state).await?;
    let Some(token) = session_token(&state).await? else {
        return Ok(UpdateObjectMetadataResponse {
            object: None,
            error: Some("Not signed in.".into()),
        });
    };
    match update_object_metadata(&token, input).await {
        Ok(object) => Ok(UpdateObjectMetadataResponse {
            object: Some(object),
            error: None,
        }),
        Err(error) => Ok(UpdateObjectMetadataResponse {
            object: None,
            error: Some(error.to_string()),
        }),
    }
}

#[tauri::command]
pub async fn list_role_scope_tags_cmd(
    state: State<'_, AppState>,
) -> Result<Vec<axis_sdk::RoleScopeTag>, String> {
    let Some(token) = session_token(&state).await? else {
        return Err("Not signed in.".into());
    };
    axis_sdk::list_role_scope_tags(&token)
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn fetch_object_scope_tags_cmd(
    state: State<'_, AppState>,
    kind: String,
    id: String,
) -> Result<Vec<String>, String> {
    let Some(token) = session_token(&state).await? else {
        return Err("Not signed in.".into());
    };
    axis_sdk::fetch_object_scope_tags(&token, &kind, &id)
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn update_object_scope_tags_cmd(
    state: State<'_, AppState>,
    input: axis_sdk::UpdateObjectScopeTagsInput,
) -> Result<Vec<String>, String> {
    ensure_write_allowed(&state).await?;
    let Some(token) = session_token(&state).await? else {
        return Err("Not signed in.".into());
    };
    axis_sdk::update_object_scope_tags(&token, input)
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn preview_mobile_app_delete_cmd(
    state: State<'_, AppState>,
    ids: Vec<String>,
) -> Result<Vec<axis_sdk::MobileAppDeleteLink>, String> {
    let Some(token) = session_token(&state).await? else {
        return Err("Not signed in.".into());
    };
    mobile_app_delete_links(&token, &ids)
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn list_mobile_app_relationships_cmd(
    state: State<'_, AppState>,
    ids: Vec<String>,
) -> Result<Vec<axis_sdk::MobileAppDeleteLink>, String> {
    let Some(token) = session_token(&state).await? else {
        return Err("Not signed in.".into());
    };
    mobile_app_relationships(&token, &ids)
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn delete_graph_object_cmd(
    state: State<'_, AppState>,
    kind: String,
    id: String,
) -> Result<ActionResponse, String> {
    ensure_write_allowed(&state).await?;
    let Some(token) = session_token(&state).await? else {
        return Ok(ActionResponse {
            ok: false,
            error: Some("Not signed in.".into()),
        });
    };
    if axis_sdk::is_exchange_review_kind(&kind) || axis_sdk::is_compliance_review_kind(&kind) {
        let (token, tenant_id) = exchange_write_token(&state, &kind).await?;
        let error = match axis_sdk::exchange_delete(&token, &tenant_id, &kind, &[id]).await {
            Ok(mut results) => results.pop().and_then(|result| result.error),
            Err(error) => Some(error.to_string()),
        };
        return Ok(ActionResponse { ok: error.is_none(), error });
    }
    match delete_graph_object(&token, &kind, &id).await {
        Ok(()) => Ok(ActionResponse {
            ok: true,
            error: None,
        }),
        Err(error) => Ok(ActionResponse {
            ok: false,
            error: Some(error.to_string()),
        }),
    }
}

#[tauri::command]
pub async fn update_autopilot_device_group_tag_cmd(
    state: State<'_, AppState>,
    id: String,
    group_tag: String,
) -> Result<ActionResponse, String> {
    ensure_write_allowed(&state).await?;
    let Some(token) = session_token(&state).await? else {
        return Ok(ActionResponse {
            ok: false,
            error: Some("Not signed in.".into()),
        });
    };
    match update_autopilot_device_properties(&token, &id, &group_tag).await {
        Ok(()) => Ok(ActionResponse {
            ok: true,
            error: None,
        }),
        Err(error) => Ok(ActionResponse {
            ok: false,
            error: Some(error.to_string()),
        }),
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowsAutopilotSettingsResponse {
    pub settings: Option<WindowsAutopilotSettings>,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn fetch_windows_autopilot_settings_cmd(
    state: State<'_, AppState>,
) -> Result<WindowsAutopilotSettingsResponse, String> {
    let Some(token) = session_token(&state).await? else {
        return Ok(WindowsAutopilotSettingsResponse {
            settings: None,
            error: Some("Not signed in.".into()),
        });
    };
    match fetch_windows_autopilot_settings(&token).await {
        Ok(settings) => Ok(WindowsAutopilotSettingsResponse {
            settings: Some(settings),
            error: None,
        }),
        Err(error) => Ok(WindowsAutopilotSettingsResponse {
            settings: None,
            error: Some(error.to_string()),
        }),
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncWindowsAutopilotResponse {
    pub ok: bool,
    pub error: Option<String>,
    pub status: Option<u16>,
    pub settings: Option<WindowsAutopilotSettings>,
}

#[tauri::command]
pub async fn sync_windows_autopilot_devices_cmd(
    state: State<'_, AppState>,
) -> Result<SyncWindowsAutopilotResponse, String> {
    ensure_write_allowed(&state).await?;
    let Some(token) = session_token(&state).await? else {
        return Ok(SyncWindowsAutopilotResponse {
            ok: false,
            error: Some("Not signed in.".into()),
            status: None,
            settings: None,
        });
    };
    match sync_windows_autopilot_devices(&token).await {
        Ok(settings) => Ok(SyncWindowsAutopilotResponse {
            ok: true,
            error: None,
            status: None,
            settings: Some(settings),
        }),
        Err(error) => {
            let status = error.status();
            let settings = fetch_windows_autopilot_settings(&token).await.ok();
            let message = match status {
                Some(409) => "An Autopilot sync is already in progress.".into(),
                Some(429) => {
                    "Autopilot sync is on cooldown (Graph allows one manual sync every 10 minutes)."
                        .into()
                }
                _ => error.to_string(),
            };
            Ok(SyncWindowsAutopilotResponse {
                ok: false,
                error: Some(message),
                status,
                settings,
            })
        }
    }
}

#[tauri::command]
pub async fn lint_script_cmd(
    language: String,
    source: String,
) -> Result<crate::script_lint::ScriptLintResult, String> {
    tokio::task::spawn_blocking(move || crate::script_lint::lint_script(&language, &source))
        .await
        .map_err(|error| error.to_string())
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateDirectoryGroupResponse {
    pub group: Option<DirectoryGroup>,
    pub error: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AssignmentFiltersResponse {
    pub filters: Vec<AssignmentFilter>,
    pub error: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AssignmentWorkspaceResponse {
    pub drafts: Vec<AssignmentDraft>,
    pub filters: Vec<AssignmentFilter>,
    pub capabilities: AssignmentCapabilities,
    pub filters_error: Option<String>,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn fetch_verified_domains_cmd(state: State<'_, AppState>) -> Result<InventoryResponse<String>, String> {
    let token = session_token(&state).await?.unwrap_or_default();
    with_inventory(&state, axis_sdk::fetch_verified_domains(&token)).await
}

#[tauri::command]
pub async fn search_directory_devices_cmd(
    state: State<'_, AppState>,
    query: String,
) -> Result<Vec<DirectoryGroupMember>, String> {
    let token = session_token(&state).await?.ok_or("Not signed in.")?;
    axis_sdk::search_directory_devices(&token, &query)
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn search_directory_groups_cmd(
    state: State<'_, AppState>,
    query: String,
    mail_enabled_only: Option<bool>,
) -> Result<DirectoryGroupsResponse, String> {
    let Some(token) = session_token(&state).await? else {
        return Ok(DirectoryGroupsResponse {
            groups: Vec::new(),
            error: Some("Not signed in.".into()),
        });
    };
    match search_directory_groups(&token, &query, mail_enabled_only.unwrap_or(false)).await {
        Ok(groups) => Ok(DirectoryGroupsResponse {
            groups,
            error: None,
        }),
        Err(error) => Ok(DirectoryGroupsResponse {
            groups: Vec::new(),
            error: Some(error.to_string()),
        }),
    }
}

#[tauri::command]
pub async fn create_directory_group_cmd(
    state: State<'_, AppState>,
    input: CreateDirectoryGroupInput,
) -> Result<CreateDirectoryGroupResponse, String> {
    ensure_write_allowed(&state).await?;
    let Some(token) = session_token(&state).await? else {
        return Ok(CreateDirectoryGroupResponse {
            group: None,
            error: Some("Not signed in.".into()),
        });
    };
    match create_directory_group(&token, input).await {
        Ok(group) => Ok(CreateDirectoryGroupResponse {
            group: Some(group),
            error: None,
        }),
        Err(error) => {
            let message = error.to_string();
            let lowered = message.to_ascii_lowercase();
            let error = if error.permission_related()
                || lowered.contains("403")
                || lowered.contains("401")
                || lowered.contains("permission")
                || lowered.contains("accessdenied")
                || lowered.contains("forbidden")
            {
                "Missing Group.ReadWrite.All — switch to Admin and grant write access, then retry."
                    .into()
            } else {
                message
            };
            Ok(CreateDirectoryGroupResponse {
                group: None,
                error: Some(error),
            })
        }
    }
}

#[tauri::command]
pub async fn list_assignment_filters_cmd(
    state: State<'_, AppState>,
) -> Result<AssignmentFiltersResponse, String> {
    let Some(token) = session_token(&state).await? else {
        return Ok(AssignmentFiltersResponse {
            filters: Vec::new(),
            error: Some("Not signed in.".into()),
        });
    };
    match list_assignment_filters(&token).await {
        Ok(filters) => Ok(AssignmentFiltersResponse {
            filters,
            error: None,
        }),
        Err(error) => Ok(AssignmentFiltersResponse {
            filters: Vec::new(),
            error: Some(error.to_string()),
        }),
    }
}

#[tauri::command]
pub async fn load_assignment_workspace_cmd(
    state: State<'_, AppState>,
    kind: String,
    assignments: Vec<Value>,
    object_odata_type: Option<String>,
    for_replacement: Option<bool>,
) -> Result<AssignmentWorkspaceResponse, String> {
    let odata = object_odata_type.as_deref();
    let capabilities = assignment_capabilities_for(&kind, odata);
    let mut drafts = if for_replacement.unwrap_or(false) {
        checked_assignment_drafts(&kind, odata, &assignments).map_err(|error| error.to_string())?
    } else {
        let mut drafts = drafts_from_graph_assignments(&assignments, capabilities.supports_intent);
        normalize_assignment_drafts_for(&kind, odata, &mut drafts);
        drafts
    };
    let Some(token) = session_token(&state).await? else {
        return Ok(AssignmentWorkspaceResponse {
            drafts,
            filters: Vec::new(),
            capabilities,
            filters_error: Some("Not signed in.".into()),
            error: Some("Not signed in.".into()),
        });
    };

    let mut lookup_warning = None;
    let group_ids: Vec<String> = drafts
        .iter()
        .filter_map(|draft| draft.group_id.clone())
        .collect();
    if !group_ids.is_empty() {
        match resolve_directory_groups(&token, &group_ids).await {
            Ok(groups) => apply_group_metadata(&mut drafts, &groups),
            Err(error) => {
                // Group IDs are present and remain editable when names are unavailable.
                lookup_warning = Some(format!("Could not resolve group names. {error}"));
            }
        }
    }

    let (filters, filters_error) = match list_assignment_filters(&token).await {
        Ok(filters) => {
            apply_filter_names(&mut drafts, &filters);
            (filters, None)
        }
        Err(error) => {
            let message = error.to_string();
            let friendly = if error.permission_related() {
                "Cannot load filters — check DeviceManagementConfiguration.Read.All.".to_string()
            } else {
                message
            };
            (Vec::new(), Some(friendly))
        }
    };

    Ok(AssignmentWorkspaceResponse {
        drafts,
        filters,
        capabilities,
        filters_error: match (lookup_warning, filters_error) {
            (Some(left), Some(right)) => Some(format!("{left} {right}")),
            (left, right) => left.or(right),
        },
        error: None,
    })
}

#[tauri::command]
pub async fn assign_object_assignments_cmd(
    state: State<'_, AppState>,
    kind: String,
    id: String,
    drafts: Vec<AssignmentDraft>,
    object_odata_type: Option<String>,
) -> Result<ActionResponse, String> {
    ensure_write_allowed(&state).await?;
    let Some(token) = session_token(&state).await? else {
        return Ok(ActionResponse {
            ok: false,
            error: Some("Not signed in.".into()),
        });
    };
    match assign_object_assignments(&token, &kind, &id, &drafts, object_odata_type.as_deref()).await
    {
        Ok(()) => Ok(ActionResponse {
            ok: true,
            error: None,
        }),
        Err(error) => Ok(action_err(error)),
    }
}

#[tauri::command]
pub async fn open_popout_window(
    app: AppHandle,
    kind: String,
    id: String,
    title: Option<String>,
) -> Result<(), String> {
    let label = popout_label(&kind, &id);
    if let Some(existing) = app.get_webview_window(&label) {
        let _ = existing.unminimize();
        existing.set_focus().map_err(|error| error.to_string())?;
        return Ok(());
    }
    let hash = format!(
        "index.html#/popout?kind={}&id={}",
        urlencoding::encode(&kind),
        urlencoding::encode(&id)
    );
    let window_title = title
        .filter(|value| !value.trim().is_empty())
        .unwrap_or_else(|| "Inspector".into());
    WebviewWindowBuilder::new(&app, &label, WebviewUrl::App(hash.into()))
        .title(format!("{window_title} — Axis"))
        .inner_size(1040.0, 840.0)
        .min_inner_size(720.0, 520.0)
        .build()
        .map_err(|error| error.to_string())?;
    Ok(())
}

/// `{ source: "key" | "bedrock" | "aws" | "ant" | null, problem }`; `problem` says why nothing is usable.
#[tauri::command]
pub async fn chat_key_status_cmd(source: Option<String>) -> serde_json::Value {
    match axis_sdk::chat::chat_credential_source(source.as_deref()).await {
        Ok(source) => serde_json::json!({ "source": source, "problem": null }),
        Err(problem) => serde_json::json!({ "source": null, "problem": problem }),
    }
}

/// OpenAI is scoped to policy explanations. The other providers also support Tenant chat.
#[tauri::command]
pub async fn chat_key_set_cmd(key: String, provider: Option<String>, region: Option<String>) -> Result<(), String> {
    match provider.as_deref() {
        Some("openai") => axis_sdk::chat::set_openai_policy_key(&key),
        Some("bedrock") => axis_sdk::chat::set_bedrock_key(&key, region.as_deref().unwrap_or_default()),
        Some("aws") => axis_sdk::chat::set_bedrock_profile(&key, region.as_deref().unwrap_or_default()).await,
        Some("anthropic") | None => axis_sdk::chat::set_chat_key(&key),
        _ => Err("Unknown model provider.".into()),
    }
}

#[tauri::command]
pub fn chat_key_clear_cmd(source: String) -> Result<(), String> {
    axis_sdk::chat::clear_chat_key(&source)
}

#[tauri::command]
pub fn saved_ai_connections_cmd() -> Result<Vec<&'static str>, String> {
    axis_sdk::chat::saved_ai_connections()
}

#[tauri::command]
pub async fn explain_policy_cmd(
    evidence: String,
    source: Option<String>,
    anthropic_model: Option<String>,
    bedrock_model: Option<String>,
) -> Result<serde_json::Value, String> {
    axis_sdk::chat::explain_policy(&evidence, source.as_deref(), anthropic_model.as_deref(), bedrock_model.as_deref()).await
}

/// Read-only tenant chat. Returns `messages` with the assistant turns and tool results appended.
/// Emits `chat-progress` `{ requestId, messages }` after each tool round so the panel shows calls as they run.
#[tauri::command]
pub async fn chat_send_cmd(
    app: AppHandle,
    state: State<'_, AppState>,
    messages: Vec<serde_json::Value>,
    source: String,
    model: Option<String>,
    effort: Option<String>,
    request_id: Option<String>,
) -> Result<Vec<serde_json::Value>, String> {
    let progress = |so_far: &[serde_json::Value]| {
        let _ = app.emit("chat-progress", serde_json::json!({ "requestId": request_id, "messages": so_far }));
    };
    axis_sdk::chat::chat_turn(&state.auth, messages, &source, model.as_deref(), effort.as_deref(), &progress).await
}
