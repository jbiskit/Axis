import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { PackExportProgress } from "../types/inventory";
import type { UpdateDownloadProgress } from "../types/updater";
import type { Win32UploadProgress } from "./tauri";

// Keep polling, searches and ordinary navigation out of task history.
const labels: Record<string, string> = {
  undo_write_cmd: "Undo change",
  apply_windows_update_ring_action_cmd: "Apply Windows update ring action",
  update_mdm_user_scope_cmd: "Update MDM user scope",
  update_windows_update_ring_cmd: "Update Windows update ring",
  create_windows_update_ring_cmd: "Create Windows update ring",
  update_feature_update_profile_cmd: "Update feature update profile",
  create_feature_update_profile_cmd: "Create feature update profile",
  fetch_assignment_snapshot_cmd: "Load assignment snapshot",
  fetch_setting_usage_index_cmd: "Index setting usage",
  update_directory_group_cmd: "Update directory group",
  add_directory_group_member_cmd: "Add directory group member",
  remove_directory_group_member_cmd: "Remove directory group member",
  sync_managed_device_cmd: "Sync managed device",
  reboot_managed_device_cmd: "Reboot managed device",
  remote_lock_managed_device_cmd: "Lock managed device",
  collect_device_diagnostics_cmd: "Collect device diagnostics",
  initiate_on_demand_remediation_cmd: "Initiate on demand remediation",
  retire_managed_device_cmd: "Retire managed device",
  wipe_managed_device_cmd: "Wipe managed device",
  delete_managed_device_cmd: "Delete managed device",
  rotate_laps_password_cmd: "Rotate LAPS password",
  save_device_configuration_cmd: "Save device configuration",
  configuration_policy_impact_cmd: "Calculate policy impact",
  fetch_conditional_access_coverage_cmd: "Calculate Conditional Access coverage",
  update_conditional_access_policy_cmd: "Update Conditional Access policy",
  create_conditional_access_policy_cmd: "Create Conditional Access policy",
  create_named_location_cmd: "Create named location",
  write_pack_kit_cmd: "Write pack kit",
  create_pack_kit_cmd: "Create pack kit",
  create_local_pack_cmd: "Create local pack",
  link_catalog_dependency_cmd: "Link catalog dependency",
  unlink_mobile_app_dependency_cmd: "Unlink mobile app dependency",
  link_mobile_app_supersedence_cmd: "Link mobile app supersedence",
  unlink_mobile_app_supersedence_cmd: "Unlink mobile app supersedence",
  create_catalog_app_cmd: "Create catalog app",
  attach_catalog_intunewin_cmd: "Attach IntuneWin package",
  attach_catalog_icon_cmd: "Attach catalog icon",
  save_catalog_app_config_cmd: "Save catalog app config",
  delete_catalog_apps_cmd: "Delete catalog apps",
  copy_catalog_app_version_cmd: "Copy catalog app version",
  plan_pack_kit_apply_cmd: "Preview kit changes",
  plan_pack_compare_cmd: "Compare pack with tenant",
  apply_pack_changes_cmd: "Apply pack changes",
  apply_pack_kit_cmd: "Apply pack kit",
  client_container_create_cmd: "Create client container",
  client_container_export_snapshot_cmd: "Export client snapshot",
  client_container_diff_cmd: "Compare snapshots",
  client_container_restore_plan_cmd: "Preview snapshot restore",
  client_container_restore_apply_cmd: "Restore snapshot",
  generate_environment_report_cmd: "Generate environment report",
  export_tenant_pack_cmd: "Export tenant pack",
  export_selected_objects_cmd: "Export selected objects",
  import_pack_json_document_cmd: "Import pack JSON document",
  import_pack_script_text_cmd: "Import pack script",
  create_settings_catalog_policy_cmd: "Create Settings Catalog policy",
  create_laps_policy_cmd: "Create LAPS policy",
  enable_laps_for_tenant_cmd: "Enable LAPS for tenant",
  update_remote_help_settings_cmd: "Update Remote Help settings",
  create_remote_help_app_cmd: "Create Remote Help app",
  create_remote_help_role_cmd: "Create Remote Help role",
  assign_remote_help_role_cmd: "Assign Remote Help role",
  create_endpoint_security_policy_cmd: "Create endpoint security policy",
  update_script_content_cmd: "Update script content",
  create_compliance_policy_cmd: "Create compliance policy",
  create_enrollment_platform_restriction_cmd: "Create enrollment platform restriction",
  create_enrollment_limit_cmd: "Create enrollment limit",
  create_autopilot_profile_cmd: "Create Autopilot profile",
  create_enrollment_status_page_cmd: "Create enrollment status page",
  create_domain_join_profile_cmd: "Create domain join profile",
  update_autopilot_profile_cmd: "Update Autopilot profile",
  create_winget_app_cmd: "Create WinGet app",
  update_winget_app_cmd: "Update WinGet app",
  update_win32_app_cmd: "Update Win32 app",
  update_compliance_policy_cmd: "Update compliance policy",
  update_enrollment_platform_restrictions_cmd: "Update enrollment platform restrictions",
  save_assignment_filter_cmd: "Save assignment filter",
  save_policy_set_cmd: "Save policy set",
  remove_policy_set_member_cmd: "Remove policy set member",
  update_enrollment_limit_cmd: "Update enrollment limit",
  create_tenant_script_cmd: "Create tenant script",
  duplicate_graph_object_cmd: "Duplicate graph object",
  update_object_metadata_cmd: "Update object metadata",
  update_object_scope_tags_cmd: "Update object scope tags",
  delete_graph_object_cmd: "Delete graph object",
  exchange_save_cmd: "Save Exchange settings",
  exchange_set_enabled_cmd: "Change Exchange policy status",
  exchange_rotate_dkim_cmd: "Rotate DKIM keys",
  update_autopilot_device_group_tag_cmd: "Update Autopilot device group tag",
  sync_windows_autopilot_devices_cmd: "Sync Windows Autopilot devices",
  export_directory_groups_cmd: "Export directory groups",
  create_directory_group_cmd: "Create directory group",
  assign_object_assignments_cmd: "Update assignments",
  add_settings_to_policy_cmd: "Add settings to policy",
  remove_settings_from_policy_cmd: "Remove settings from policy",
  download_update: "Download Axis update",
  refresh_glance: "Refresh tenant overview",
};

type Task = {
  id: number;
  command: string;
  label: string;
  status: "running" | "done" | "failed" | "cancelled";
  percent: number | null;
  message: string;
  upload?: { step: number; total: number };
};

let nextId = 0;
let tasks: Task[] = [];
const listeners = new Set<() => void>();

function publish(next: Task[]) {
  tasks = next;
  for (const listener of listeners) listener();
}

export function subscribeTasks(listener: () => void) {
  if (!listening) listenForProgress();
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function getTasks() {
  return tasks;
}

export function clearTasks() {
  publish([]);
}

export function dismissFinishedTasks() {
  publish(tasks.filter((task) => task.status === "running"));
}

export function startTask(command: string, label: string, upload?: Task["upload"]) {
  const id = ++nextId;
  const task: Task = { id, command, label, upload, status: "running", percent: upload ? 0 : null, message: "" };
  publish([task, ...tasks]);
  return id;
}

export function finishTask(id: number, status: Exclude<Task["status"], "running">, message = "") {
  const current = tasks.find((task) => task.id === id);
  if (!current) return;
  const finished = { ...current, status, message, percent: status === "done" ? 100 : current.percent };
  const remaining = tasks.filter((task) => task.id !== id);
  publish([
    ...remaining.filter((task) => task.status === "running"),
    finished,
    ...remaining.filter((task) => task.status !== "running").slice(0, 23),
  ]);
}

export function updateTaskProgress(id: number, message: string, percent: number | null) {
  const current = tasks.find(task => task.id === id && task.status === "running");
  if (!current || current.percent === percent && current.message === message) return;
  publish(tasks.map(task => task === current ? { ...task, message, percent } : task));
}

function progress(commands: string[], message: string, percent: number | null = null) {
  // Events carry no request ID. Don't guess when two jobs share a channel.
  const active = tasks.filter((task) => task.status === "running" && commands.includes(task.command));
  if (active.length !== 1) return;
  updateTaskProgress(active[0].id, message, percent);
}

function reportProgress(commands: string[], { message, current, total }: PackExportProgress) {
  progress(commands, message, total > 0 ? Math.min(100, Math.round(100 * current / total)) : null);
}

let listening = false;
function listenForProgress() {
  listening = true;
  const snapshot = "client_container_export_snapshot_cmd";
  void listen<Win32UploadProgress>("axis-intunewin-upload-progress", ({ payload }) =>
    progress(["upload_catalog_intunewin_cmd"], payload.message, payload.percent));
  void listen<PackExportProgress>("axis-pack-export-progress", ({ payload }) =>
    reportProgress([snapshot, "export_tenant_pack_cmd", "export_selected_objects_cmd"], payload));
  void listen<PackExportProgress>("axis-environment-report-progress", ({ payload }) =>
    reportProgress([snapshot, "generate_environment_report_cmd"], payload));
  void listen<string>("axis-pack-kit-apply-progress", ({ payload }) =>
    progress(["apply_pack_kit_cmd", "apply_pack_changes_cmd"], payload));
  void listen<string>("axis-client-restore-progress", ({ payload }) =>
    progress(["client_container_restore_apply_cmd"], payload));
  void listen<UpdateDownloadProgress>("axis-updater-progress", ({ payload: { downloaded, total } }) =>
    progress(["download_update"], "", total ? Math.min(100, Math.round(100 * downloaded / total)) : null));
}

function taskLabel(label: string, args: Record<string, unknown>) {
  const target = args.input ?? args.body ?? args.policy ?? args.profile ?? args;
  if (!target || typeof target !== "object") return label;
  const { displayName, name, kind, id, deviceId } = target as Record<string, unknown>;
  const detail = displayName || name || (kind && id ? `${kind} · ${id}` : deviceId || kind);
  return typeof detail === "string" ? `${label} · ${detail}` : label;
}

export async function invokeWithTasks<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  let label = labels[command];
  if (command === "autopatch_cmd") {
    const { action } = args?.request as { action: string };
    if (action === "save") label = "Save Autopatch changes";
    if (action === "delete") label = "Delete Autopatch item";
  }
  if (!label) return invoke<T>(command, args);

  const id = startTask(command, args ? taskLabel(label, args) : label);
  try {
    const result = await invoke<T>(command, args);
    if (result === null && (command === "export_tenant_pack_cmd" || command === "export_selected_objects_cmd")) {
      finishTask(id, "cancelled");
    } else if (Array.isArray(result) && (command === "apply_windows_update_ring_action_cmd" || command === "exchange_set_enabled_cmd")) {
      const failures = result.filter((item) => item.ok === false || item.error);
      if (failures.length) finishTask(id, "failed", `${failures.length} of ${result.length} failed`);
      else finishTask(id, "done");
    } else {
      const { ok, error, failed, warnings } = (result ?? {}) as {
        ok?: boolean; error?: string; failed?: number; warnings?: string[];
      };
      if (failed || error || ok === false) {
        finishTask(id, "failed", error || (failed ? `${failed} items failed` : "Operation unsuccessful."));
      } else {
        finishTask(id, "done", warnings?.length ? warnings.join(" ") : "");
      }
    }
    return result;
  } catch (error) {
    finishTask(id, "failed", error instanceof Error ? error.message : String(error));
    throw error;
  }
}
