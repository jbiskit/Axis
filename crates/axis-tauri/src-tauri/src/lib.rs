use axis_sdk::{
    decode_access_token_claims, fetch_managed_device_list, fetch_tenant_glance, AuthManager,
    BrowserSignIn, ManagedDeviceList, PollResult, SessionMode, SessionTokens, StoredSignIn,
    StoredSignInOutcome, TenantConnectionPreview, TenantGlance,
};
use serde::Serialize;
use std::sync::Arc;
use tauri::{Manager, State};
use tauri_plugin_opener::OpenerExt;
use tokio::sync::Mutex;

mod catalog_index;
mod client_container;
mod commands;
mod preferences;
mod script_lint;
mod updater;

pub(crate) struct AppState {
    pub auth: Arc<AuthManager>,
    pub account_name: Mutex<Option<String>>,
    pub catalog_index: Arc<catalog_index::CatalogIndexRuntime>,
    pub client_container: Arc<client_container::ClientContainerRuntime>,
    pub updater: updater::UpdaterRuntime,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct SessionStatus {
    signed_in: bool,
    account_name: Option<String>,
    mode: SessionMode,
    read_only_scope_exceeds_request: bool,
    exceeded_write_scopes: Vec<String>,
    tenant_id: Option<String>,
    client_id: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct GlanceResponse {
    tenant_id: Option<String>,
    glance: TenantGlance,
    error: Option<String>,
    mode: &'static str,
}

#[tauri::command]
async fn browser_login_start(
    state: State<'_, AppState>,
    mode: Option<String>,
    extra_scopes: Option<String>,
    client_id: Option<String>,
) -> Result<BrowserSignIn, String> {
    let requested = mode.as_deref().map(SessionMode::parse).transpose()?;
    state
        .auth
        .start_browser_sign_in(requested, extra_scopes.as_deref(), client_id.as_deref())
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
async fn browser_login_cancel(state: State<'_, AppState>, flow_id: String) -> Result<(), String> {
    state.auth.cancel_browser_sign_in(&flow_id).await;
    Ok(())
}

#[tauri::command]
async fn browser_login_wait(
    state: State<'_, AppState>,
    flow_id: String,
) -> Result<PollResult, String> {
    let result = state
        .auth
        .wait_browser_sign_in(&flow_id)
        .await
        .map_err(|error| error.to_string())?;

    if let PollResult::SignedIn {
        account_name,
        access_token,
        ..
    } = &result
    {
        let claims = decode_access_token_claims(access_token);
        let name = account_name.clone().or(claims.name).or(claims.upn);
        *state.account_name.lock().await = name;
    }

    Ok(result)
}

#[tauri::command]
async fn preview_tenant_connection(
    state: State<'_, AppState>,
    flow_id: String,
    tenant_id: Option<String>,
    edit_client_id: Option<String>,
) -> Result<TenantConnectionPreview, String> {
    let preview = match state.auth.preview_tenant_connection(
        &flow_id, tenant_id.as_deref(), edit_client_id.as_deref(),
    ).await {
        Ok(preview) => preview,
        Err(error) => {
            state.auth.cancel_browser_sign_in(&flow_id).await;
            return Err(error.to_string());
        }
    };
    // Discard unconfirmed credentials even if the window is closed during review.
    let auth = Arc::downgrade(&state.auth);
    tokio::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_secs(600)).await;
        if let Some(auth) = auth.upgrade() {
            auth.cancel_browser_sign_in(&flow_id).await;
        }
    });
    Ok(preview)
}

#[tauri::command]
async fn save_tenant_connection(
    state: State<'_, AppState>,
    flow_id: String,
    replace: bool,
) -> Result<StoredSignIn, String> {
    let saved = state.auth.save_tenant_connection(&flow_id, replace).await.map_err(|error| error.to_string())?;
    if state.auth.session_client_id().await.is_some_and(|id| id.eq_ignore_ascii_case(&saved.client_id)) {
        *state.account_name.lock().await = saved.account_name.clone();
    }
    Ok(saved)
}

#[tauri::command]
async fn device_session_status(state: State<'_, AppState>) -> Result<SessionStatus, String> {
    let (signed_in, account_name) = state.auth.restore_session().await;
    *state.account_name.lock().await = account_name.clone();
    let mode = state.auth.session_mode().await;
    let (read_only_scope_exceeds_request, exceeded_write_scopes) = if mode != SessionMode::Admin {
        let scopes = state.auth.token_write_scopes().await;
        (!scopes.is_empty(), scopes)
    } else {
        (false, Vec::new())
    };
    Ok(SessionStatus {
        signed_in,
        account_name,
        mode,
        read_only_scope_exceeds_request,
        exceeded_write_scopes,
        tenant_id: state.auth.session_tenant_id().await,
        client_id: state.auth.session_client_id().await,
    })
}

#[tauri::command]
async fn device_session_token(state: State<'_, AppState>) -> Result<Option<SessionTokens>, String> {
    state
        .auth
        .get_session_token()
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
async fn fetch_glance(state: State<'_, AppState>) -> Result<GlanceResponse, String> {
    let tokens = state
        .auth
        .get_session_token()
        .await
        .map_err(|error| error.to_string())?;

    let Some(tokens) = tokens else {
        return Ok(GlanceResponse {
            tenant_id: None,
            glance: TenantGlance::empty_with_now(),
            error: Some("Not signed in.".into()),
            mode: "live",
        });
    };

    let claims = decode_access_token_claims(&tokens.access_token);
    let token_scopes = claims
        .scp
        .unwrap_or_default()
        .split_whitespace()
        .map(str::to_string)
        .collect::<Vec<_>>();

    match fetch_tenant_glance(&tokens.access_token, &token_scopes).await {
        Ok(glance) => Ok(GlanceResponse {
            tenant_id: claims.tid,
            glance,
            error: None,
            mode: "live",
        }),
        Err(error) => Ok(GlanceResponse {
            tenant_id: claims.tid,
            glance: TenantGlance::empty_with_now(),
            error: Some(error.to_string()),
            mode: "live",
        }),
    }
}

#[tauri::command]
async fn refresh_glance(state: State<'_, AppState>) -> Result<GlanceResponse, String> {
    fetch_glance(state).await
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct DevicesResponse {
    list: ManagedDeviceList,
    error: Option<String>,
    mode: &'static str,
}

#[tauri::command]
async fn fetch_managed_devices(state: State<'_, AppState>) -> Result<DevicesResponse, String> {
    let tokens = state
        .auth
        .get_session_token()
        .await
        .map_err(|error| error.to_string())?;

    let Some(tokens) = tokens else {
        return Ok(DevicesResponse {
            list: ManagedDeviceList::empty_with_now(),
            error: Some("Not signed in.".into()),
            mode: "live",
        });
    };

    match fetch_managed_device_list(&tokens.access_token).await {
        Ok(list) => Ok(DevicesResponse {
            list,
            error: None,
            mode: "live",
        }),
        Err(error) => Ok(DevicesResponse {
            list: ManagedDeviceList::empty_with_now(),
            error: Some(error.to_string()),
            mode: "live",
        }),
    }
}

#[tauri::command]
async fn remember_tenant_name(
    state: State<'_, AppState>,
    tenant_id: String,
    tenant_name: String,
) -> Result<(), String> {
    state.auth.remember_tenant_name(&tenant_id, &tenant_name);
    Ok(())
}

#[tauri::command]
async fn list_stored_sign_ins(state: State<'_, AppState>) -> Result<Vec<StoredSignIn>, String> {
    Ok(state.auth.saved_connections())
}

#[tauri::command]
async fn use_stored_sign_in(
    state: State<'_, AppState>,
    client_id: String,
    tenant_id: Option<String>,
) -> Result<StoredSignInOutcome, String> {
    let outcome = state
        .auth
        .open_tenant_connection(&client_id, tenant_id.as_deref())
        .await
        .map_err(|error| error.to_string())?;
    if let StoredSignInOutcome::SignedIn { account_name, .. } = &outcome {
        *state.account_name.lock().await = account_name.clone();
    }
    Ok(outcome)
}

#[tauri::command]
async fn forget_stored_sign_in(
    state: State<'_, AppState>,
    client_id: String,
) -> Result<(), String> {
    if state.auth.session_client_id().await.is_some_and(|id| id.eq_ignore_ascii_case(&client_id)) {
        return Err("Sign out of this connection before removing it.".into());
    }
    state.auth.forget_stored_sign_in(&client_id).await;
    Ok(())
}

#[tauri::command]
async fn sign_out(state: State<'_, AppState>) -> Result<(), String> {
    state.auth.end_session().await;
    *state.account_name.lock().await = None;
    Ok(())
}

#[tauri::command]
async fn open_external_url(app: tauri::AppHandle, url: String) -> Result<(), String> {
    let trimmed = url.trim();
    if trimmed.starts_with("https://") || trimmed.starts_with("http://") {
        app.opener()
            .open_url(trimmed, None::<&str>)
            .map_err(|error| error.to_string())
    } else {
        app.opener()
            .open_path(trimmed, None::<&str>)
            .map_err(|error| error.to_string())
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_wayland_nvidia_quirk::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_shell::init())
        .setup(|app| {
            #[cfg(all(debug_assertions, target_os = "linux"))]
            {
                eprintln!(
                    "axis wayland-nvidia-quirk: {:?}",
                    tauri_plugin_wayland_nvidia_quirk::status()
                );
            }
            updater::cleanup_previous_install();
            let app_data = app
                .path()
                .app_data_dir()
                .map_err(|error| error.to_string())?;
            axis_sdk::init_write_log(app_data.join("write-log"));
            preferences::init(&app_data);
            let throttle_handle = app.handle().clone();
            axis_sdk::set_throttle_listener(move |notice| {
                let _ = tauri::Emitter::emit(&throttle_handle, "graph-throttle", notice);
            });
            let cache_dir = app_data.join("catalog-index");
            app.manage(AppState {
                auth: Arc::new(AuthManager::new()),
                account_name: Mutex::new(None),
                catalog_index: Arc::new(catalog_index::CatalogIndexRuntime::new(cache_dir)),
                client_container: Arc::new(client_container::ClientContainerRuntime::new(
                    &app_data,
                )),
                updater: updater::UpdaterRuntime::new(),
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            browser_login_start,
            browser_login_wait,
            browser_login_cancel,
            preview_tenant_connection,
            save_tenant_connection,
            remember_tenant_name,
            list_stored_sign_ins,
            use_stored_sign_in,
            forget_stored_sign_in,
            device_session_status,
            device_session_token,
            fetch_glance,
            refresh_glance,
            commands::list_intune_audit_events_cmd,
            commands::list_write_log_cmd,
            commands::chat_key_status_cmd,
            commands::chat_key_set_cmd,
            commands::chat_key_clear_cmd,
            commands::saved_ai_connections_cmd,
            commands::explain_policy_cmd,
            commands::chat_send_cmd,
            commands::undo_write_cmd,
            preferences::get_preferences_cmd,
            preferences::set_preferences_cmd,
            fetch_managed_devices,
            sign_out,
            open_external_url,
            commands::fetch_win32_apps_cmd,
            commands::fetch_mobile_apps_cmd,
            commands::fetch_store_apps_cmd,
            commands::fetch_configuration_policies_cmd,
            commands::fetch_compliance_policies_cmd,
            commands::fetch_group_policy_configurations_cmd,
            commands::fetch_device_configurations_cmd,
            commands::device_configuration_schema_cmd,
            commands::save_device_configuration_cmd,
            commands::fetch_endpoint_security_intents_cmd,
            commands::fetch_app_protection_policies_cmd,
            commands::fetch_review_objects_cmd,
            commands::fetch_app_install_health_cmd,
            commands::fetch_policy_health_cmd,
            commands::fetch_deployment_status_cmd,
            commands::configuration_policy_impact_cmd,
            commands::resolve_review_names_cmd,
            commands::fetch_conditional_access_coverage_cmd,
            commands::fetch_conditional_access_sign_ins_cmd,
            commands::evaluate_conditional_access_cmd,
            commands::search_conditional_access_apps_cmd,
            commands::create_conditional_access_policy_cmd,
            commands::create_named_location_cmd,
            commands::update_conditional_access_policy_cmd,
            commands::fetch_signed_in_user_cmd,
            commands::fetch_policy_sets_cmd,
            commands::fetch_tenant_scripts_cmd,
            commands::fetch_autopilot_devices_cmd,
            commands::fetch_autopilot_profile_assigned_devices_cmd,
            commands::fetch_autopilot_profiles_cmd,
            commands::autopatch_cmd,
            commands::fetch_windows_update_policies_cmd,
            commands::fetch_enrollment_configurations_cmd,
            commands::fetch_graph_object_detail_cmd,
            commands::fetch_configuration_policy_template_cmd,
            commands::list_configuration_policy_templates_cmd,
            commands::fetch_managed_device_detail_cmd,
            commands::fetch_user_group_memberships_cmd,
            commands::fetch_assignment_snapshot_cmd,
            commands::fetch_setting_usage_index_cmd,
            commands::tenant_insights_cmd,
            commands::archive_usage_cmd,
            commands::plan_pack_compare_cmd,
            commands::list_pack_items_cmd,
            commands::preview_pack_policy_cmd,
            commands::apply_pack_changes_cmd,
            commands::list_directory_group_members_cmd,
            commands::list_directory_groups_cmd,
            commands::export_directory_groups_cmd,
            commands::update_directory_group_cmd,
            commands::fetch_windows_update_ring_cmd,
            commands::update_windows_update_ring_cmd,
            commands::create_windows_update_ring_cmd,
            commands::fetch_feature_update_profile_cmd,
            commands::fetch_feature_update_eligibility_cmd,
            commands::fetch_feature_update_catalog_cmd,
            commands::fetch_tenant_health_cmd,
            commands::apply_windows_update_ring_action_cmd,
            commands::update_feature_update_profile_cmd,
            commands::create_feature_update_profile_cmd,
            commands::add_directory_group_member_cmd,
            commands::remove_directory_group_member_cmd,
            commands::fetch_baseline_reference_sources_cmd,
            commands::fetch_baseline_export_cmd,
            commands::fetch_pack_artifact_text_cmd,
            commands::import_pack_json_document_cmd,
            commands::import_pack_script_text_cmd,
            commands::pick_local_pack_folder_cmd,
            commands::open_pack_workspace_cmd,
            commands::open_pack_workspace_from_source_cmd,
            commands::write_pack_kit_cmd,
            commands::create_pack_kit_cmd,
            commands::create_local_pack_cmd,
            commands::list_catalog_apps_cmd,
            commands::create_catalog_app_cmd,
            commands::copy_catalog_app_version_cmd,
            commands::delete_catalog_apps_cmd,
            commands::catalog_dependency_chain_cmd,
            commands::read_catalog_app_config_cmd,
            commands::save_catalog_app_config_cmd,
            commands::pick_intunewin_file_cmd,
            commands::attach_catalog_intunewin_cmd,
            commands::find_catalog_upload_matches_cmd,
            commands::link_catalog_dependency_cmd,
            commands::unlink_mobile_app_dependency_cmd,
            commands::link_mobile_app_supersedence_cmd,
            commands::unlink_mobile_app_supersedence_cmd,
            commands::upload_catalog_intunewin_cmd,
            commands::pick_app_icon_cmd,
            commands::read_local_app_icon_cmd,
            commands::fetch_public_app_icon_cmd,
            commands::attach_catalog_icon_cmd,
            commands::fetch_catalog_icon_cmd,
            commands::plan_pack_kit_apply_cmd,
            commands::apply_pack_kit_cmd,
            commands::client_container_status_cmd,
            commands::client_container_pick_open_cmd,
            commands::client_container_pick_create_cmd,
            commands::client_container_create_cmd,
            commands::client_container_clear_cmd,
            commands::client_container_snooze_stale_cmd,
            commands::client_container_list_snapshots_cmd,
            commands::client_container_export_snapshot_cmd,
            commands::client_container_diff_cmd,
            commands::client_container_restore_candidates_cmd,
            commands::client_container_restore_plan_cmd,
            commands::client_container_restore_apply_cmd,
            commands::pick_json_files_cmd,
            commands::pick_script_files_cmd,
            commands::save_text_file_cmd,
            commands::generate_environment_report_cmd,
            commands::export_tenant_pack_cmd,
            commands::export_selected_objects_cmd,
            commands::fetch_applied_policy_settings_cmd,
            commands::desktop_capability,
            commands::list_catalog_categories_cmd,
            commands::load_category_settings_cmd,
            commands::search_catalog_settings_cmd,
            commands::ensure_catalog_index_cmd,
            commands::catalog_index_status_cmd,
            commands::pause_catalog_index_cmd,
            commands::create_settings_catalog_policy_cmd,
            commands::create_laps_policy_cmd,
            commands::fetch_laps_tenant_status_cmd,
            commands::enable_laps_for_tenant_cmd,
            commands::fetch_remote_help_status_cmd,
            commands::remote_help_app_body_cmd,
            commands::update_remote_help_settings_cmd,
            commands::save_assignment_filter_cmd,
            commands::save_policy_set_cmd,
            commands::remove_policy_set_member_cmd,
            commands::policy_set_candidates_cmd,
            commands::preview_policy_set_import_cmd,
            commands::create_remote_help_app_cmd,
            commands::create_remote_help_role_cmd,
            commands::assign_remote_help_role_cmd,
            commands::create_endpoint_security_policy_cmd,
            commands::add_settings_to_policy_cmd,
            commands::remove_settings_from_policy_cmd,
            commands::fetch_policy_setting_issues_cmd,
            commands::fetch_setting_conflict_details_cmd,
            commands::fetch_remediation_scripts_cmd,
            commands::fetch_remediation_device_status_cmd,
            commands::sync_managed_device_cmd,
            commands::reboot_managed_device_cmd,
            commands::remote_lock_managed_device_cmd,
            commands::collect_device_diagnostics_cmd,
            commands::initiate_on_demand_remediation_cmd,
            commands::retire_managed_device_cmd,
            commands::wipe_managed_device_cmd,
            commands::delete_managed_device_cmd,
            commands::get_laps_info_cmd,
            commands::reveal_laps_cmd,
            commands::list_bitlocker_keys_cmd,
            commands::reveal_bitlocker_key_cmd,
            commands::rotate_laps_password_cmd,
            commands::update_script_content_cmd,
            commands::create_tenant_script_cmd,
            commands::create_compliance_policy_cmd,
            commands::create_enrollment_platform_restriction_cmd,
            commands::create_enrollment_limit_cmd,
            commands::create_autopilot_profile_cmd,
            commands::create_domain_join_profile_cmd,
            commands::create_enrollment_status_page_cmd,
            commands::fetch_esp_blocking_apps_cmd,
            commands::fetch_intune_readiness_cmd,
            commands::fetch_mdm_user_scope_cmd,
            commands::update_mdm_user_scope_cmd,
            commands::search_readiness_users_cmd,
            commands::fetch_user_readiness_cmd,
            commands::update_autopilot_profile_cmd,
            commands::update_win32_app_cmd,
            commands::search_store_catalog_cmd,
            commands::fetch_store_catalog_manifest_cmd,
            commands::create_winget_app_cmd,
            commands::update_winget_app_cmd,
            commands::update_compliance_policy_cmd,
            commands::update_enrollment_platform_restrictions_cmd,
            commands::update_enrollment_limit_cmd,
            commands::fetch_compliance_policy_status_cmd,
            commands::fetch_compliance_policy_settings_cmd,
            commands::fetch_compliance_property_docs_cmd,
            commands::duplicate_graph_object_cmd,
            commands::update_object_metadata_cmd,
            commands::list_role_scope_tags_cmd,
            commands::fetch_object_scope_tags_cmd,
            commands::update_object_scope_tags_cmd,
            commands::preview_mobile_app_delete_cmd,
            commands::list_mobile_app_relationships_cmd,
            commands::delete_graph_object_cmd,
            commands::mdo_catalog_cmd,
            commands::purview_catalog_cmd,
            commands::purview_sensitive_types_cmd,
            commands::exchange_save_cmd,
            commands::exchange_set_enabled_cmd,
            commands::exchange_rotate_dkim_cmd,
            commands::update_autopilot_device_group_tag_cmd,
            commands::fetch_windows_autopilot_settings_cmd,
            commands::sync_windows_autopilot_devices_cmd,
            commands::lint_script_cmd,
            commands::search_directory_groups_cmd,
            commands::search_directory_devices_cmd,
            commands::fetch_verified_domains_cmd,
            commands::create_directory_group_cmd,
            commands::list_assignment_filters_cmd,
            commands::load_assignment_workspace_cmd,
            commands::assign_object_assignments_cmd,
            commands::open_popout_window,
            updater::check_for_update,
            updater::download_update,
            updater::apply_update_and_relaunch,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
