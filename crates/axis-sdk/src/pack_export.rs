use crate::graph::{GraphClient, GraphError};
use crate::inventory::{as_policy, as_script, as_windows_update, pack_rows, CatalogPolicySummary, TenantScriptSummary, WindowsUpdatePolicy};
use crate::object_detail::{fetch_graph_object_detail, GraphObjectDetail, SnapshotReads};
use chrono::Utc;
use futures::stream::{self, StreamExt};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use thiserror::Error;
use urlencoding::encode;

const AXIS_EXPORT_SCHEMA: &str = "axis.pack.artifact/v1";
/// Parallel Graph detail fetches during pack export / live compare.
const DEFAULT_EXPORT_CONCURRENCY: usize = 12;
const MAX_EXPORT_CONCURRENCY: usize = 32;

#[derive(Debug, Error)]
pub enum PackExportError {
    #[error(transparent)]
    Graph(#[from] GraphError),
    #[error(transparent)]
    Io(#[from] std::io::Error),
    #[error(transparent)]
    Json(#[from] serde_json::Error),
    #[error("{0}")]
    Message(String),
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PackExportOptions {
    #[serde(default)]
    pub pack_id: Option<String>,
    #[serde(default)]
    pub pack_name: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PackExportProgress {
    pub phase: String,
    pub current: u32,
    pub total: u32,
    pub message: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PackExportResult {
    pub root: String,
    pub files_written: u32,
    pub include_count: u32,
    pub catalog_count: u32,
    pub skipped: Vec<String>,
    pub warnings: Vec<String>,
    pub baseline_path: String,
    pub catalog_baseline_path: String,
    pub platforms: Vec<String>,
}

struct ExportWriter {
    root: PathBuf,
    used_names: HashSet<String>,
    includes: Vec<String>,
    catalog_includes: Vec<String>,
    platforms: HashSet<String>,
    files_written: u32,
}

impl ExportWriter {
    fn new(root: PathBuf) -> Self {
        Self {
            root,
            used_names: HashSet::new(),
            includes: Vec::new(),
            catalog_includes: Vec::new(),
            platforms: HashSet::new(),
            files_written: 0,
        }
    }

    fn unique_rel(&mut self, dir: &str, stem: &str, ext: &str) -> String {
        let clean = sanitize_file_stem(stem);
        let mut name = format!("{clean}.{ext}");
        let mut n = 2u32;
        loop {
            let rel = if dir.is_empty() {
                name.clone()
            } else {
                format!("{dir}/{name}")
            };
            if self.used_names.insert(rel.clone()) {
                return rel;
            }
            name = format!("{clean}-{n}.{ext}");
            n += 1;
        }
    }

    fn write_bytes(&mut self, rel: &str, bytes: &[u8]) -> Result<(), PackExportError> {
        let path = self.root.join(rel.replace('/', std::path::MAIN_SEPARATOR_STR));
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)?;
        }
        fs::write(path, bytes)?;
        self.files_written += 1;
        Ok(())
    }

    fn write_json(&mut self, rel: &str, value: &Value) -> Result<(), PackExportError> {
        let mut text = serde_json::to_string_pretty(value)?;
        text.push('\n');
        self.write_bytes(rel, text.as_bytes())
    }

    fn add_include(&mut self, rel: &str, catalog: bool) {
        if let Some(platform) = rel.split('/').next() {
            if matches!(platform, "windows" | "macos" | "android") {
                self.platforms.insert(platform.to_string());
            }
        }
        self.includes.push(rel.to_string());
        if catalog {
            self.catalog_includes.push(rel.to_string());
        }
    }

    fn write_prepared(&mut self, file: PreparedExportFile) -> Result<(), PackExportError> {
        let rel = self.unique_rel(&file.dir, &file.stem, &file.ext);
        self.write_bytes(&rel, &file.bytes)?;
        self.add_include(&rel, file.catalog);
        Ok(())
    }
}

struct PreparedExportFile {
    dir: String,
    stem: String,
    ext: String,
    bytes: Vec<u8>,
    catalog: bool,
    assignment_warning: Option<String>,
}

enum PreparedExport {
    Files {
        label: String,
        files: Vec<PreparedExportFile>,
    },
    Warning {
        label: String,
        message: String,
    },
    Skipped {
        label: String,
        message: String,
    },
}

/// Parallel object jobs for exports and reports. Each can issue multiple requests
/// within GraphClient's shared HTTP limit. AXIS_EXPORT_CONCURRENCY accepts 1–32 (default 12).
pub fn graph_fetch_concurrency() -> usize {
    std::env::var("AXIS_EXPORT_CONCURRENCY")
        .ok()
        .and_then(|value| value.parse::<usize>().ok())
        .unwrap_or(DEFAULT_EXPORT_CONCURRENCY)
        .clamp(1, MAX_EXPORT_CONCURRENCY)
}

fn export_concurrency() -> usize {
    graph_fetch_concurrency()
}

fn json_bytes(value: &Value) -> Result<Vec<u8>, PackExportError> {
    let mut text = serde_json::to_string_pretty(value)?;
    text.push('\n');
    Ok(text.into_bytes())
}

enum ExportJob {
    Catalog(CatalogPolicySummary),
    Script(TenantScriptSummary),
    Compliance(CatalogPolicySummary),
    EndpointSecurity(CatalogPolicySummary),
    WindowsUpdate(WindowsUpdatePolicy),
    Autopilot(CatalogPolicySummary),
    GroupPolicy(CatalogPolicySummary),
}

enum PrepareNamed {
    Files(Vec<PreparedExportFile>),
    Skipped(String),
}

async fn run_export_job(reads: &SnapshotReads<'_>, job: ExportJob, exported_at: &str) -> PreparedExport {
    match job {
        ExportJob::Catalog(policy) => {
            let label = policy.name.clone();
            match prepare_catalog_policy(reads, &policy, exported_at).await {
                Ok(files) => PreparedExport::Files { label, files },
                Err(error) => PreparedExport::Warning {
                    label,
                    message: error.to_string(),
                },
            }
        }
        ExportJob::Script(script) => {
            let label = script.display_name.clone();
            match prepare_script(reads, &script, exported_at).await {
                Ok(files) => PreparedExport::Files { label, files },
                Err(error) => PreparedExport::Warning {
                    label,
                    message: error.to_string(),
                },
            }
        }
        ExportJob::Compliance(policy) => {
            let label = policy.name.clone();
            match prepare_named_graph(
                reads,
                "compliancePolicy",
                &policy,
                pack_platform_from_graph(policy.platforms.as_deref(), policy.odata_type.as_deref()),
                "compliance",
                "compliancePolicy",
                exported_at,
            )
            .await
            {
                Ok(PrepareNamed::Files(files)) => PreparedExport::Files { label, files },
                Ok(PrepareNamed::Skipped(message)) => PreparedExport::Skipped { label, message },
                Err(error) => PreparedExport::Warning {
                    label,
                    message: error.to_string(),
                },
            }
        }
        ExportJob::EndpointSecurity(policy) => {
            let label = policy.name.clone();
            match prepare_endpoint_security(reads.token, &policy, exported_at).await {
                Ok(files) => PreparedExport::Files { label, files },
                Err(error) => PreparedExport::Warning {
                    label,
                    message: error.to_string(),
                },
            }
        }
        ExportJob::WindowsUpdate(policy) => {
            let label = policy.name.clone();
            match prepare_windows_update(reads, &policy, exported_at).await {
                Ok(files) => PreparedExport::Files { label, files },
                Err(error) => PreparedExport::Warning {
                    label,
                    message: error.to_string(),
                },
            }
        }
        ExportJob::Autopilot(policy) => {
            let label = policy.name.clone();
            match prepare_named_graph(
                reads,
                "autopilotProfile",
                &policy,
                Some("windows"),
                "enrollment/autopilot",
                "enrollment-autopilot",
                exported_at,
            )
            .await
            {
                Ok(PrepareNamed::Files(files)) => PreparedExport::Files { label, files },
                Ok(PrepareNamed::Skipped(message)) => PreparedExport::Skipped { label, message },
                Err(error) => PreparedExport::Warning {
                    label,
                    message: error.to_string(),
                },
            }
        }
        ExportJob::GroupPolicy(policy) => {
            let label = policy.name.clone();
            match prepare_named_graph(
                reads,
                "groupPolicyConfiguration",
                &policy,
                Some("windows"),
                "group-policy",
                "group-policy",
                exported_at,
            )
            .await
            {
                Ok(PrepareNamed::Files(files)) => PreparedExport::Files { label, files },
                Ok(PrepareNamed::Skipped(message)) => PreparedExport::Skipped { label, message },
                Err(error) => PreparedExport::Warning {
                    label,
                    message: error.to_string(),
                },
            }
        }
    }
}

/// With the Exchange Online token, Defender for Office policies are written under `defender-for-office/`;
/// with the Security & Compliance token, Purview policies and labels under `purview/`.
pub async fn export_tenant_pack<F>(
    access_token: &str,
    admin: &crate::exchange_write::AdminTokens,
    dest: &Path,
    options: PackExportOptions,
    on_progress: F,
) -> Result<PackExportResult, PackExportError>
where
    F: FnMut(PackExportProgress),
{
    export_snapshot_pack(&SnapshotReads::standalone(access_token), admin, dest, options, on_progress).await
}

pub async fn export_snapshot_pack(
    reads: &SnapshotReads<'_>,
    admin: &crate::exchange_write::AdminTokens,
    dest: &Path,
    options: PackExportOptions,
    mut on_progress: impl FnMut(PackExportProgress),
) -> Result<PackExportResult, PackExportError> {
    let access_token = reads.token;
    if dest.as_os_str().is_empty() {
        return Err(PackExportError::Message(
            "Choose a folder for the exported pack.".into(),
        ));
    }
    if dest.is_file() {
        return Err(PackExportError::Message(
            "The export path is a file. Choose a folder.".into(),
        ));
    }
    fs::create_dir_all(dest)?;

    let exported_at = Utc::now().to_rfc3339();
    let pack_name = options
        .pack_name
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .unwrap_or("Tenant Intune export")
        .to_string();
    let pack_id = options
        .pack_id
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| sanitize_file_stem(&pack_name));

    let mut warnings = Vec::new();
    let mut skipped = Vec::new();
    let mut writer = ExportWriter::new(dest.to_path_buf());
    let concurrency = export_concurrency();

    on_progress(progress(
        "listing",
        0,
        0,
        &format!("Listing tenant objects (then up to {concurrency} parallel fetches)…"),
    ));

    let client = GraphClient::new();
    let mut incomplete = std::collections::BTreeSet::new();
    struct FamilyJob {
        kind: &'static str,
        job: ExportJob,
    }
    let mut jobs = Vec::new();
    let families = [
        "configurationPolicy", "compliancePolicy", "groupPolicyConfiguration",
        "endpointSecurityIntent", "autopilotProfile", "script:platform-powershell",
        "script:platform-shell", "script:compliance", "script:remediation",
        "windowsUpdate:rings", "windowsUpdate:feature", "windowsUpdate:quality", "windowsUpdate:drivers",
    ];
    let lists = families.iter().map(|kind| pack_rows(&client, access_token, kind)).collect::<Vec<_>>();
    let mut results = stream::iter(lists)
        .buffered(crate::graph::READ_CONCURRENCY)
        .zip(stream::iter(families));
    while let Some((result, kind)) = results.next().await {
        let rows = match result {
            Ok(rows) => rows,
            Err(error) => {
                incomplete.insert(kind);
                warnings.push(format!("{kind}: {error}"));
                continue;
            }
        };
        for row in rows {
            let job = if let Some(script) = kind.strip_prefix("script:") {
                as_script(row, script).map(ExportJob::Script)
            } else if let Some(family) = kind.strip_prefix("windowsUpdate:") {
                as_windows_update(row, family).map(ExportJob::WindowsUpdate)
            } else {
                as_policy(row).map(|mut policy| match kind {
                    "configurationPolicy" => ExportJob::Catalog(policy),
                    "compliancePolicy" => {
                        if policy.platforms.is_none() {
                            policy.platforms = crate::platforms_from_compliance_odata(policy.odata_type.as_deref());
                        }
                        ExportJob::Compliance(policy)
                    }
                    "endpointSecurityIntent" => ExportJob::EndpointSecurity(policy),
                    "autopilotProfile" => ExportJob::Autopilot(policy),
                    "groupPolicyConfiguration" => ExportJob::GroupPolicy(policy),
                    _ => unreachable!("unknown export family"),
                })
            };
            if let Some(job) = job {
                jobs.push(FamilyJob { kind, job });
            } else {
                incomplete.insert(kind);
                warnings.push(format!("{kind}: a row had no usable ID."));
            }
        }
    }
    let total = jobs.len() as u32;

    on_progress(progress(
        "export",
        0,
        total.max(1),
        &format!("Fetching {total} objects (concurrency {concurrency})…"),
    ));

    let mut completed = 0u32;
    let timestamp = exported_at.as_str();
    let mut prepared = stream::iter(jobs)
        .map(|FamilyJob { kind, job }| async move {
            (kind, run_export_job(reads, job, timestamp).await)
        })
        .buffered(concurrency);
    while let Some((kind, item)) = prepared.next().await {
        completed += 1;
        let label = match &item {
            PreparedExport::Files { label, .. }
            | PreparedExport::Warning { label, .. }
            | PreparedExport::Skipped { label, .. } => label.as_str(),
        };
        on_progress(progress("export", completed, total.max(1), label));
        match item {
            PreparedExport::Files { label, files } => {
                if let Some(reason) = files.iter().find_map(|file| file.assignment_warning.as_deref()) {
                    warnings.push(format!("{kind} · {label}: {reason}"));
                }
                for file in files {
                    writer.write_prepared(file)?;
                }
            }
            PreparedExport::Warning { label, message } => {
                incomplete.insert(kind);
                warnings.push(format!("{kind} · {label}: {message}"));
            }
            PreparedExport::Skipped { label, message } => {
                incomplete.insert(kind);
                skipped.push(format!("{kind} · {label} ({message})"));
            }
        }
    }

    let (filters, policy_sets) = tokio::join!(
        crate::assignment_filters::fetch_filters(access_token),
        crate::policy_sets::fetch_policy_sets(access_token),
    );
    // Filters sit beside the platform folders: one filter can serve policies on several platforms.
    match filters {
        Ok(filters) => {
            for filter in filters {
                let name = filter["displayName"].as_str().unwrap_or("Filter").to_string();
                let rel = writer.unique_rel("assignment-filters", &name, "json");
                let document = json!({
                    "axisExport": envelope("assignmentFilter", filter["id"].as_str().unwrap_or_default(), &exported_at),
                    "object": crate::assignment_filters::filter_object(&filter),
                });
                writer.write_json(&rel, &document)?;
                writer.add_include(&rel, false);
            }
        }
        Err(error) => { incomplete.insert("assignmentFilter"); warnings.push(format!("Assignment filters: {error}")); }
    }

    // Policy sets name objects on every platform; restore puts them back after those objects.
    match policy_sets {
        Ok(sets) => {
            let mut details = stream::iter(sets)
                .map(|row| async move {
                    let id = row["id"].as_str().unwrap_or_default().to_string();
                    let name = row["displayName"].as_str().unwrap_or("Policy set").to_string();
                    let result = crate::policy_sets::fetch_policy_set(access_token, &id).await;
                    (id, name, result)
                })
                .buffered(concurrency.min(crate::graph::READ_CONCURRENCY));
            while let Some((id, name, result)) = details.next().await {
                let set = match result {
                    Ok(set) => set,
                    Err(error) => {
                        incomplete.insert("policySet");
                        warnings.push(format!("Policy set {name}: {error}"));
                        continue;
                    }
                };
                let rel = writer.unique_rel("policy-sets", &name, "json");
                let mut document = json!({
                    "axisExport": envelope("policySet", &id, &exported_at),
                    "object": crate::policy_sets::pack_object(&set),
                });
                if let Some(assignments) = set["assignments"].as_array() {
                    document["assignments"] = Value::Array(clean_assignment_rows(assignments));
                } else {
                    warnings.push(format!("Policy set {name}: assignments were unavailable."));
                }
                writer.write_json(&rel, &document)?;
                writer.add_include(&rel, false);
            }
        }
        Err(error) => { incomplete.insert("policySet"); warnings.push(format!("Policy sets: {error}")); }
    }

    let services = [
        (admin.exchange.as_ref(), crate::exchange_write::PACK_KINDS, "defender-for-office", "Defender for Office"),
        (admin.compliance.as_ref(), crate::exchange_write::PURVIEW_PACK_KINDS, "purview", "Purview"),
    ];
    for (auth, kinds, dir, service) in services {
        let Some((admin_token, tenant_id)) = auth else {
            incomplete.extend(kinds.iter().map(|entry| entry.0));
            continue;
        };
        on_progress(progress("export", total, total.max(1), &format!("Reading {service} policies…")));
        for ((kind, folder, label), rows) in crate::exchange_write::pack_rows(admin_token, tenant_id, kinds).await {
            let rows = match rows {
                Ok(rows) => rows,
                Err(error) => {
                    incomplete.insert(kind);
                    warnings.push(format!("{service} · {label}: {error}"));
                    continue;
                }
            };
            for row in rows {
                let name = crate::exchange_write::pack_name(kind, &row);
                let rel = writer.unique_rel(&format!("{dir}/{folder}"), &name, "json");
                let source_id = row["id"].as_str().unwrap_or_default();
                let document = json!({
                    "axisExport": envelope(kind, source_id, &exported_at),
                    "object": crate::exchange_write::pack_object(kind, &row),
                });
                writer.write_json(&rel, &document)?;
                writer.add_include(&rel, false);
            }
        }
    }

    writer
        .includes
        .sort_by(|a, b| a.to_lowercase().cmp(&b.to_lowercase()));
    writer
        .catalog_includes
        .sort_by(|a, b| a.to_lowercase().cmp(&b.to_lowercase()));
    let mut platforms: Vec<String> = writer.platforms.iter().cloned().collect();
    platforms.sort();
    if platforms.is_empty() {
        platforms.push("windows".into());
    }

    on_progress(progress("writing", total, total, "Writing pack manifest…"));

    let baseline_rel = "baselines/tenant-export.json";
    let catalog_baseline_rel = "baselines/tenant-export-catalog.json";
    writer.write_json(
        baseline_rel,
        &json!({
            "id": format!("{pack_id}-all"),
            "name": format!("{pack_name} (all)"),
            "description": "Every file Axis exported from this tenant. Device compare uses catalog paths under policies/.",
            "exportedAt": exported_at,
            "includes": writer.includes,
        }),
    )?;
    writer.write_json(
        catalog_baseline_rel,
        &json!({
            "id": format!("{pack_id}-catalog"),
            "name": format!("{pack_name} (Settings Catalog)"),
            "description": "Settings Catalog files only — import and device compare.",
            "exportedAt": exported_at,
            "includes": writer.catalog_includes,
        }),
    )?;

    writer.write_json(
        "axis-pack.json",
        &json!({
            "id": pack_id,
            "name": pack_name,
            "version": "0.1.0",
            "sourceLabel": "Axis tenant export",
            "exportedAt": exported_at,
            "incompleteKinds": incomplete,
            "warnings": warnings,
            "skipped": skipped,
            "paths": {
                "platforms": platforms,
                "baselines": "baselines"
            }
        }),
    )?;

    Ok(PackExportResult {
        root: dest.to_string_lossy().into_owned(),
        files_written: writer.files_written,
        include_count: writer.includes.len() as u32,
        catalog_count: writer.catalog_includes.len() as u32,
        skipped,
        warnings,
        baseline_path: dest.join("baselines").join("tenant-export.json").to_string_lossy().into_owned(),
        catalog_baseline_path: dest
            .join("baselines")
            .join("tenant-export-catalog.json")
            .to_string_lossy()
            .into_owned(),
        platforms,
    })
}

fn progress(phase: &str, current: u32, total: u32, message: &str) -> PackExportProgress {
    PackExportProgress {
        phase: phase.into(),
        current,
        total,
        message: message.into(),
    }
}


async fn prepare_catalog_policy(
    reads: &SnapshotReads<'_>,
    policy: &CatalogPolicySummary,
    exported_at: &str,
) -> Result<Vec<PreparedExportFile>, PackExportError> {
    let Some(platform) = pack_platform_from_graph(policy.platforms.as_deref(), None) else {
        return Err(PackExportError::Message(format!(
            "skipped unsupported platform ({})",
            policy.platforms.as_deref().unwrap_or("unknown")
        )));
    };
    let detail = fetch_graph_object_detail(reads.token, "configurationPolicy", &policy.id).await?;
    let rows = detail.settings.as_deref().ok_or_else(|| PackExportError::Message(format!(
        "Could not read Settings Catalog settings. {}", detail.warnings.join(" ")
    )))?;
    if rows.is_empty() || rows.iter().any(|row| !row["settingInstance"].is_object())
        || detail.object["settingCount"].as_u64().is_some_and(|count| count != rows.len() as u64)
    {
        return Err(PackExportError::Message("Incomplete Settings Catalog collection.".into()));
    }
    crate::settings_catalog::validate_setting_collection(rows)?;
    let settings = catalog_settings_for_export(rows);
    let mut document = json!({
        "axisExport": envelope("catalogPolicy", &detail.id, exported_at),
        "name": detail.object.get("name").cloned().unwrap_or(json!(policy.name)),
        "description": detail.object.get("description").cloned().unwrap_or(json!(policy.description.clone().unwrap_or_default())),
        "platforms": detail.object.get("platforms").cloned().unwrap_or(json!(policy.platforms.clone().unwrap_or_default())),
        "technologies": detail.object.get("technologies").cloned().unwrap_or(json!(policy.technologies.clone().unwrap_or_default())),
        "settings": settings,
    });
    if let Some(reference) = detail.object.get("templateReference") {
        if reference.is_object() {
            document
                .as_object_mut()
                .expect("object")
                .insert("templateReference".into(), reference.clone());
        }
    }
    attach_snapshot_assignments(&mut document, &detail);
    reads.keep_for_report(&detail);
    Ok(vec![PreparedExportFile {
        dir: format!("{platform}/policies"),
        stem: policy.name.clone(),
        ext: "json".into(),
        bytes: json_bytes(&document)?,
        catalog: true,
        assignment_warning: assignment_warning(&detail),
    }])
}

async fn prepare_script(
    reads: &SnapshotReads<'_>,
    script: &TenantScriptSummary,
    exported_at: &str,
) -> Result<Vec<PreparedExportFile>, PackExportError> {
    let kind = format!("script:{}", script.kind);
    let detail = fetch_graph_object_detail(reads.token, &kind, &script.id).await?;
    let platform = script_pack_platform(&script.kind);
    if let Some(warning) = detail.warnings.iter().find(|message| message.starts_with("Script:")) {
        return Err(PackExportError::Message(warning.clone()));
    }
    let folder = match script.kind.as_str() {
        "platform-powershell" | "platform-shell" => "scripts/platform",
        "remediation" => "scripts/remediation",
        "compliance" => "scripts/compliance",
        other => {
            return Err(PackExportError::Message(format!(
                "unknown script kind {other}"
            )));
        }
    };
    let dir = format!("{platform}/{folder}");
    let ext = if script.kind == "platform-shell" {
        "sh"
    } else {
        "ps1"
    };

    if script.kind == "remediation" {
        let detection = detail.detection_script_text.as_deref().unwrap_or("");
        let remediation = detail.remediation_script_text.as_deref().unwrap_or("");
        if detection.trim().is_empty() {
            return Err(PackExportError::Message("missing detection script".into()));
        }
        let mut files = Vec::new();
        if !detection.trim().is_empty() {
            let body = script_file_with_header(
                &script_meta(&detail, script, "script:remediation-detect", exported_at, "detect.ps1"),
                detection,
            );
            files.push(PreparedExportFile {
                dir: dir.clone(),
                stem: format!("{}-detect", script.display_name),
                ext: ext.into(),
                bytes: body.into_bytes(),
                catalog: false,
                assignment_warning: assignment_warning(&detail),
            });
        }
        if !remediation.trim().is_empty() {
            let body = script_file_with_header(
                &script_meta(
                    &detail,
                    script,
                    "script:remediation-remediate",
                    exported_at,
                    "remediate.ps1",
                ),
                remediation,
            );
            files.push(PreparedExportFile {
                dir,
                stem: format!("{}-remediate", script.display_name),
                ext: ext.into(),
                bytes: body.into_bytes(),
                catalog: false,
                assignment_warning: assignment_warning(&detail),
            });
        }
        reads.keep_for_report(&detail);
        return Ok(files);
    }

    let text = if script.kind == "compliance" {
        detail
            .detection_script_text
            .as_deref()
            .or(detail.script_text.as_deref())
            .unwrap_or("")
    } else {
        detail.script_text.as_deref().unwrap_or("")
    };
    if text.trim().is_empty() {
        return Err(PackExportError::Message("empty script body".into()));
    }
    let file_name = script
        .file_name
        .as_deref()
        .filter(|value| !value.trim().is_empty())
        .unwrap_or(if ext == "sh" { "script.sh" } else { "script.ps1" });
    let body = script_file_with_header(
        &script_meta(&detail, script, &kind, exported_at, file_name),
        text,
    );
    reads.keep_for_report(&detail);
    Ok(vec![PreparedExportFile {
        dir,
        stem: script.display_name.clone(),
        ext: ext.into(),
        bytes: body.into_bytes(),
        catalog: false,
        assignment_warning: assignment_warning(&detail),
    }])
}

async fn prepare_named_graph(
    reads: &SnapshotReads<'_>,
    graph_kind: &str,
    policy: &CatalogPolicySummary,
    platform: Option<&str>,
    folder: &str,
    axis_kind: &str,
    exported_at: &str,
) -> Result<PrepareNamed, PackExportError> {
    let Some(platform) = platform else {
        return Ok(PrepareNamed::Skipped(
            policy
                .odata_type
                .clone()
                .unwrap_or_else(|| "unsupported platform".into()),
        ));
    };
    let detail = fetch_graph_object_detail(reads.token, graph_kind, &policy.id).await?;
    if graph_kind == "groupPolicyConfiguration" {
        let settings = detail.settings.as_deref().ok_or_else(|| PackExportError::Message(
            format!("Could not read Group Policy definitions. {}", detail.warnings.join(" "))
        ))?;
        crate::object_duplicate::definition_bodies(settings)?;
    }
    let document = graph_object_document(&detail, axis_kind, exported_at);
    reads.keep_for_report(&detail);
    Ok(PrepareNamed::Files(vec![PreparedExportFile {
        dir: format!("{platform}/{folder}"),
        stem: policy.name.clone(),
        ext: "json".into(),
        bytes: json_bytes(&document)?,
        catalog: false,
        assignment_warning: assignment_warning(&detail),
    }]))
}

async fn prepare_endpoint_security(
    access_token: &str,
    policy: &CatalogPolicySummary,
    exported_at: &str,
) -> Result<Vec<PreparedExportFile>, PackExportError> {
    let client = GraphClient::new();
    let enc = encode(&policy.id);
    let mut object: Value = client
        .fetch_plain(
            access_token,
            &format!("/deviceManagement/intents/{enc}"),
            "beta",
        )
        .await?;
    let settings = client
        .fetch_all_pages::<Value>(
            access_token,
            &format!("/deviceManagement/intents/{enc}/settings"),
            "beta",
            usize::MAX,
        )
        .await?;
    strip_graph_noise(object.as_object_mut());
    let id = policy.id.clone();
    let mut document = json!({
        "axisExport": envelope("endpointSecurityIntent", &id, exported_at),
        "displayName": object.get("displayName").cloned().unwrap_or(json!(policy.name)),
        "description": object.get("description").cloned().unwrap_or(json!(policy.description.clone().unwrap_or_default())),
        "templateId": object.get("templateId").cloned().unwrap_or(json!(policy.template_id.clone().unwrap_or_default())),
        "intent": object,
        "settings": settings,
    });
    let assignment_warning = match client
        .fetch_all_pages::<Value>(
            access_token,
            &format!("/deviceManagement/intents/{enc}/assignments"),
            "beta",
            usize::MAX,
        )
        .await
    {
        Ok(rows) => {
            document.as_object_mut().expect("object").insert(
                "assignments".into(),
                Value::Array(clean_assignment_rows(&rows)),
            );
            None
        }
        Err(error) => Some(format!("Assignments were unavailable. {error}")),
    };
    Ok(vec![PreparedExportFile {
        dir: "windows/endpoint-security".into(),
        stem: policy.name.clone(),
        ext: "json".into(),
        bytes: json_bytes(&document)?,
        catalog: false,
        assignment_warning,
    }])
}

async fn prepare_windows_update(
    reads: &SnapshotReads<'_>,
    policy: &WindowsUpdatePolicy,
    exported_at: &str,
) -> Result<Vec<PreparedExportFile>, PackExportError> {
    let graph_kind = format!("windowsUpdate:{}", policy.family);
    let detail = fetch_graph_object_detail(reads.token, &graph_kind, &policy.id).await?;
    let document =
        graph_object_document(&detail, &format!("windowsUpdate:{}", policy.family), exported_at);
    reads.keep_for_report(&detail);
    Ok(vec![PreparedExportFile {
        dir: "windows/windows-update".into(),
        stem: policy.name.clone(),
        ext: "json".into(),
        bytes: json_bytes(&document)?,
        catalog: false,
        assignment_warning: assignment_warning(&detail),
    }])
}

fn envelope(kind: &str, source_id: &str, exported_at: &str) -> Value {
    json!({
        "schema": AXIS_EXPORT_SCHEMA,
        "completeCollections": true,
        "kind": kind,
        "sourceId": source_id,
        "exportedAt": exported_at,
    })
}

fn graph_object_document(detail: &GraphObjectDetail, axis_kind: &str, exported_at: &str) -> Value {
    let mut object = detail.object.clone();
    strip_graph_noise(object.as_object_mut());
    let mut document = json!({
        "axisExport": envelope(axis_kind, &detail.id, exported_at),
        "object": object,
    });
    let map = document.as_object_mut().expect("object");
    if let Some(settings) = &detail.settings {
        map.insert("settings".into(), json!(settings));
    }
    if let Some(extras) = &detail.extras {
        map.insert("extras".into(), extras.clone());
        if let Some(actions) = extras.get("scheduledActions") {
            if let Some(obj) = map.get_mut("object").and_then(Value::as_object_mut) {
                obj.insert(
                    "scheduledActionsForRule".into(),
                    crate::object_duplicate::strip_for_graph_create(actions),
                );
            }
        }
    }
    if axis_kind == "enrollment-autopilot" || axis_kind == "autopilotProfile" {
        if let Some(obj) = map.get_mut("object").and_then(Value::as_object_mut) {
            // Prefer create-safe singular OOBE; drop deprecated read-only plural.
            if obj.get("outOfBoxExperienceSetting").is_none() {
                if let Ok(body) =
                    crate::autopilot_profiles::autopilot_profile_create_body_from_export(
                        &Value::Object(obj.clone()),
                        obj.get("displayName")
                            .and_then(Value::as_str)
                            .unwrap_or("Autopilot"),
                        None,
                    )
                {
                    if let Some(oobe) = body.get("outOfBoxExperienceSetting").cloned() {
                        obj.insert("outOfBoxExperienceSetting".into(), oobe);
                    }
                }
            } else if let Some(oobe) = obj.get_mut("outOfBoxExperienceSetting") {
                *oobe = crate::object_duplicate::strip_for_graph_create(oobe);
            }
            obj.remove("outOfBoxExperienceSettings");
        }
    }
    attach_snapshot_assignments(&mut document, detail);
    document
}

fn catalog_settings_for_export(rows: &[Value]) -> Vec<Value> {
    rows.iter()
        .filter_map(|row| {
            let instance = row.get("settingInstance")?.clone();
            Some(json!({ "settingInstance": instance }))
        })
        .collect()
}

fn strip_graph_noise(object: Option<&mut Map<String, Value>>) {
    let Some(object) = object else {
        return;
    };
    for key in [
        "@odata.context",
        "@odata.id",
        "@odata.editLink",
        "@odata.etag",
        "id",
        "createdDateTime",
        "lastModifiedDateTime",
        "assignments",
        "isAssigned",
        "roleScopeTagIds",
        "version",
        "settingCount",
    ] {
        object.remove(key);
    }
}

fn assignment_warning(detail: &GraphObjectDetail) -> Option<String> {
    detail.warnings.iter().find(|warning| warning.starts_with("Assignments:")).cloned()
}

fn attach_snapshot_assignments(document: &mut Value, detail: &GraphObjectDetail) {
    let Some(rows) = snapshot_assignment_rows(detail) else {
        return;
    };
    if let Some(map) = document.as_object_mut() {
        map.insert("assignments".into(), Value::Array(rows));
    }
}

/// `None` when the assignment collection could not be read. An empty vec means
/// the object was exported and had no assignments.
fn snapshot_assignment_rows(detail: &GraphObjectDetail) -> Option<Vec<Value>> {
    if assignment_warning(detail).is_some() {
        return None;
    }
    Some(clean_assignment_rows(&detail.assignments))
}

fn clean_assignment_rows(rows: &[Value]) -> Vec<Value> {
    // Keep unreadable rows so restore can reject a partial replacement, including a false clear.
    rows.iter().cloned().map(|mut row| {
        if let Some(map) = row.as_object_mut() {
            if map.get("source").is_some_and(|source| source.is_null()
                || source.as_str().is_some_and(|name| name.eq_ignore_ascii_case("direct"))) {
                map.remove("source");
            }
            for key in ["id", "@odata.context", "@odata.id", "@odata.editLink", "@odata.etag", "sourceId"] {
                map.remove(key);
            }
        }
        row
    }).collect()
}

fn script_meta(
    detail: &GraphObjectDetail,
    script: &TenantScriptSummary,
    kind: &str,
    exported_at: &str,
    file_name: &str,
) -> Value {
    let mut meta = json!({
        "schema": AXIS_EXPORT_SCHEMA,
        "completeCollections": true,
        "kind": kind,
        "sourceId": detail.id,
        "hasRemediation": detail.remediation_script_text.as_deref().is_some_and(|text| !text.trim().is_empty()),
        "exportedAt": exported_at,
        "displayName": script.display_name,
        "description": script.description,
        "fileName": file_name,
        "runAsAccount": detail.object.get("runAsAccount").and_then(Value::as_str).or(script.run_as_account.as_deref()),
        "publisher": detail.object.get("publisher").and_then(Value::as_str).or(script.publisher.as_deref()),
        "runAs32Bit": detail.object.get("runAs32Bit").cloned(),
        "enforceSignatureCheck": detail.object.get("enforceSignatureCheck").cloned(),
    });
    attach_snapshot_assignments(&mut meta, detail);
    meta
}

fn script_file_with_header(meta: &Value, body: &str) -> String {
    let header = serde_json::to_string(meta).unwrap_or_else(|_| "{}".into());
    let trimmed = body.trim_start_matches('\u{FEFF}');
    format!("# @axis-pack {header}\n{trimmed}")
}

fn script_pack_platform(kind: &str) -> &'static str {
    if kind == "platform-shell" {
        "macos"
    } else {
        "windows"
    }
}

/// Maps Graph platform / OData type strings onto pack folders. iOS and Linux are skipped.
pub fn pack_platform_from_graph(platforms: Option<&str>, odata: Option<&str>) -> Option<&'static str> {
    let blob = format!(
        "{} {}",
        platforms.unwrap_or(""),
        odata.unwrap_or("")
    )
    .to_ascii_lowercase();
    if blob.contains("ios") || blob.contains("ipados") || blob.contains("ipad") {
        return None;
    }
    if blob.contains("linux") {
        return None;
    }
    if blob.contains("android") || blob.contains("aosp") {
        return Some("android");
    }
    if blob.contains("macos") {
        return Some("macos");
    }
    if blob.contains("windows") || blob.contains("win32") || blob.trim().is_empty() {
        return Some("windows");
    }
    Some("windows")
}

pub fn sanitize_file_stem(name: &str) -> String {
    let mut out = String::new();
    for ch in name.chars() {
        if ch.is_control() || "<>:\"/\\|?*".contains(ch) {
            out.push('-');
        } else {
            out.push(ch);
        }
    }
    let collapsed: String = out
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .trim_matches(|ch: char| ch == '.' || ch == ' ' || ch == '-')
        .chars()
        .take(120)
        .collect();
    let trimmed = collapsed.trim().to_string();
    if trimmed.is_empty() {
        return "item".into();
    }
    let reserved = [
        "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8",
        "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
    ];
    if reserved.iter().any(|row| trimmed.eq_ignore_ascii_case(row)) {
        return format!("{trimmed}-item");
    }
    trimmed
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PackExportObject {
    pub kind: String,
    pub id: String,
    #[serde(default)]
    pub title: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SelectedExportResult {
    pub path: String,
    pub files_written: u32,
    pub warnings: Vec<String>,
}

/// Same Graph JSON the inspector Export dialog shows. Assignments are omitted on purpose.
pub fn graph_object_export_value(detail: &GraphObjectDetail) -> Value {
    let mut root = detail.object.clone();
    let Some(map) = root.as_object_mut() else {
        return json!({
            "object": detail.object,
            "settings": detail.settings,
            "extras": detail.extras,
            "scriptText": detail.script_text,
            "detectionScriptText": detail.detection_script_text,
            "remediationScriptText": detail.remediation_script_text,
        });
    };
    map.remove("assignments");
    if let Some(settings) = &detail.settings {
        map.insert("settings".into(), json!(settings));
    }
    if let Some(extras) = &detail.extras {
        map.insert("extras".into(), extras.clone());
    }
    if let Some(text) = &detail.script_text {
        map.insert("scriptText".into(), json!(text));
    }
    if let Some(text) = &detail.detection_script_text {
        map.insert("detectionScriptText".into(), json!(text));
    }
    if let Some(text) = &detail.remediation_script_text {
        map.insert("remediationScriptText".into(), json!(text));
    }
    root
}

pub fn pretty_json(value: &Value) -> Result<String, PackExportError> {
    let mut text = serde_json::to_string_pretty(value)?;
    text.push('\n');
    Ok(text)
}

pub fn dest_dir_from_save_as(path: &Path) -> PathBuf {
    let lower = path.to_string_lossy().to_ascii_lowercase();
    if lower.ends_with(".json") || lower.ends_with(".zip") {
        path.with_extension("")
    } else {
        path.to_path_buf()
    }
}

pub async fn export_selected_graph_objects<F>(
    access_token: &str,
    dest: &Path,
    objects: &[PackExportObject],
    mut on_progress: F,
) -> Result<SelectedExportResult, PackExportError>
where
    F: FnMut(PackExportProgress),
{
    if objects.is_empty() {
        return Err(PackExportError::Message(
            "Select at least one object to export.".into(),
        ));
    }
    let total = objects.len() as u32;
    let mut warnings = Vec::new();
    let mut files_written = 0u32;

    if objects.len() == 1 {
        let item = &objects[0];
        on_progress(progress(
            "export",
            1,
            1,
            item.title.as_deref().unwrap_or(&item.id),
        ));
        let detail = fetch_graph_object_detail(access_token, &item.kind, &item.id).await?;
        let text = pretty_json(&graph_object_export_value(&detail))?;
        if let Some(parent) = dest.parent() {
            fs::create_dir_all(parent)?;
        }
        fs::write(dest, text)?;
        files_written = 1;
        return Ok(SelectedExportResult {
            path: dest.to_string_lossy().into_owned(),
            files_written,
            warnings,
        });
    }

    fs::create_dir_all(dest)?;
    let mut used = HashSet::new();
    for (index, item) in objects.iter().enumerate() {
        let label = item
            .title
            .as_deref()
            .filter(|value| !value.trim().is_empty())
            .unwrap_or(&item.id);
        on_progress(progress("export", (index + 1) as u32, total, label));
        match fetch_graph_object_detail(access_token, &item.kind, &item.id).await {
            Ok(detail) => {
                let stem = sanitize_file_stem(label);
                let mut name = format!("{stem}.json");
                let mut n = 2u32;
                while !used.insert(name.clone()) {
                    name = format!("{stem}-{n}.json");
                    n += 1;
                }
                let path = dest.join(&name);
                match pretty_json(&graph_object_export_value(&detail)) {
                    Ok(text) => {
                        fs::write(path, text)?;
                        files_written += 1;
                    }
                    Err(error) => warnings.push(format!("{label}: {error}")),
                }
            }
            Err(error) => warnings.push(format!("{label}: {error}")),
        }
    }
    Ok(SelectedExportResult {
        path: dest.to_string_lossy().into_owned(),
        files_written,
        warnings,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitizes_windows_reserved_and_separators() {
        assert_eq!(sanitize_file_stem("Win: BitLocker / OS"), "Win- BitLocker - OS");
        assert_eq!(sanitize_file_stem("CON"), "CON-item");
        assert_eq!(sanitize_file_stem("   "), "item");
    }

    #[test]
    fn routes_platforms() {
        assert_eq!(pack_platform_from_graph(Some("windows10"), None), Some("windows"));
        assert_eq!(pack_platform_from_graph(Some("macOS"), None), Some("macos"));
        assert_eq!(pack_platform_from_graph(Some("android"), None), Some("android"));
        assert_eq!(pack_platform_from_graph(None, Some("#microsoft.graph.iosCompliancePolicy")), None);
        assert_eq!(
            pack_platform_from_graph(None, Some("#microsoft.graph.macosCompliancePolicy")),
            Some("macos")
        );
    }

    #[test]
    fn catalog_settings_drop_definitions() {
        let rows = vec![json!({
            "id": "row-1",
            "settingInstance": { "settingDefinitionId": "def", "value": 1 },
            "settingDefinitions": [{ "id": "def" }]
        })];
        assert_eq!(
            catalog_settings_for_export(&rows),
            vec![json!({ "settingInstance": { "settingDefinitionId": "def", "value": 1 } })]
        );
    }

    #[test]
    fn script_header_is_parseable() {
        let meta = json!({"kind": "script:platform-powershell", "displayName": "TZ"});
        let text = script_file_with_header(&meta, "Write-Host hi\n");
        assert!(text.starts_with("# @axis-pack {"));
        assert!(text.contains("Write-Host hi"));
    }

    #[test]
    fn graph_export_omits_assignments() {
        let detail = GraphObjectDetail {
            id: "p1".into(),
            kind: "configurationPolicy".into(),
            title: "BitLocker".into(),
            object: json!({
                "name": "BitLocker",
                "assignments": [{ "id": "a1" }]
            }),
            assignments: vec![json!({ "id": "a1" })],
            settings: Some(vec![json!({ "settingInstance": { "id": "s1" } })]),
            script_text: None,
            detection_script_text: None,
            remediation_script_text: None,
            extras: None,
            warnings: Vec::new(),
        };
        let exported = graph_object_export_value(&detail);
        assert!(exported.get("assignments").is_none());
        assert_eq!(exported.get("name").and_then(Value::as_str), Some("BitLocker"));
        assert!(exported.get("settings").is_some());
    }

    #[test]
    fn snapshot_document_keeps_assignments_off_the_object() {
        let detail = GraphObjectDetail {
            id: "p1".into(),
            kind: "compliancePolicy".into(),
            title: "BitLocker".into(),
            object: json!({
                "displayName": "BitLocker",
                "assignments": [{ "id": "embedded" }]
            }),
            assignments: vec![json!({
                "id": "a1",
                "@odata.context": "https://graph.microsoft.com",
                "target": {
                    "@odata.type": "#microsoft.graph.groupAssignmentTarget",
                    "groupId": "g1"
                }
            })],
            settings: None,
            script_text: None,
            detection_script_text: None,
            remediation_script_text: None,
            extras: None,
            warnings: Vec::new(),
        };
        let document = graph_object_document(&detail, "compliancePolicy", "2026-01-01T00:00:00Z");
        let rows = document
            .get("assignments")
            .and_then(Value::as_array)
            .expect("assignments");
        assert_eq!(rows.len(), 1);
        assert!(rows[0].get("id").is_none());
        assert_eq!(
            rows[0].pointer("/target/groupId").and_then(Value::as_str),
            Some("g1")
        );
        assert!(document.pointer("/object/assignments").is_none());
    }

    #[test]
    fn snapshot_document_omits_assignments_when_fetch_failed() {
        let detail = GraphObjectDetail {
            id: "p1".into(),
            kind: "compliancePolicy".into(),
            title: "BitLocker".into(),
            object: json!({ "displayName": "BitLocker" }),
            assignments: Vec::new(),
            settings: None,
            script_text: None,
            detection_script_text: None,
            remediation_script_text: None,
            extras: None,
            warnings: vec!["Assignments: HTTP 403".into()],
        };
        let document = graph_object_document(&detail, "compliancePolicy", "2026-01-01T00:00:00Z");
        assert!(document.get("assignments").is_none());
    }

    #[test]
    fn dest_dir_strips_json_extension() {
        let path = dest_dir_from_save_as(Path::new(r"C:\Exports\Contoso.json"));
        assert_eq!(path, PathBuf::from(r"C:\Exports\Contoso"));
    }
}
