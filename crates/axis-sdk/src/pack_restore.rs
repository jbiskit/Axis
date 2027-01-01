//! Selective restore of snapshot pack artifacts into the live tenant.
//!
//! Supports Settings Catalog policies, scripts, compliance, group policy,
//! Windows Update profiles, endpoint security intents, and enrolment objects
//! (e.g. Autopilot deployment profiles) as exported into packs.
//! Modes:
//! - **Add** — create when missing; skip when a live match exists (identical or settings differ)
//! - **Update** — patch matching live objects' settings/script content in place when content
//!   differs; skip identical / missing
//!
//! After an identity match (Graph id or display name), Axis compares settings / script text
//! (or enrolment Graph payload) so the plan can show **Identical** vs **Settings differ**.
//! Update is not delete+create — it patches the existing Graph object.

use crate::inventory::{as_policy, pack_rows, CatalogPolicySummary};
use crate::graph::GraphClient;
use crate::object_detail::{
    create_tenant_script, fetch_graph_object_detail, update_script_content, CreateTenantScriptInput,
    UpdateScriptContentInput,
};
use crate::object_duplicate::{
    copy_gpo_definition_values, strip_for_graph_create, strip_keys, strip_setting_definitions,
};
use crate::settings_catalog::{
    create_policy_with_settings, create_policy_with_template, replace_catalog_policy_settings,
    SettingsCatalogPlatform,
};
use crate::exchange_write::AdminTokens;
use crate::GraphError;
use futures::stream::{self, StreamExt};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::sync::Arc;
use std::fs;
use std::path::{Path, PathBuf};
use thiserror::Error;

mod preview;
pub use preview::preview_pack_policy;

#[derive(Debug, Error)]
pub enum PackRestoreError {
    #[error(transparent)]
    Io(#[from] std::io::Error),
    #[error(transparent)]
    Json(#[from] serde_json::Error),
    #[error(transparent)]
    Graph(#[from] GraphError),
    #[error("{source}")]
    Definitions { live_id: String, source: GraphError },
    #[error("{0}")]
    Message(String),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum RestoreMode {
    Add,
    Update,
}

impl RestoreMode {
    pub fn parse(value: &str) -> Result<Self, PackRestoreError> {
        match value.trim().to_ascii_lowercase().as_str() {
            "add" => Ok(Self::Add),
            "update" => Ok(Self::Update),
            other => Err(PackRestoreError::Message(format!(
                "Unknown restore mode: {other}"
            ))),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum RestoreItemStatus {
    WillAdd,
    WillUpdate,
    SkipExists,
    SkipMissing,
    /// Live object matches and settings/script content are the same.
    Identical,
    /// Live object matches by identity, but settings/script content differ.
    SettingsDiffer,
    Unsupported,
    Applied,
    Failed,
    Skipped,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RestoreCandidate {
    pub key: String,
    pub kind: String,
    pub display_name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source_id: Option<String>,
    pub rel_paths: Vec<String>,
    pub restorable: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum RestoreStep {
    Definitions,
    Assignments,
}

#[derive(Default)]
pub struct RestoreOptions {
    pub check_similar: bool,
    pub restore_assignments: bool,
    pub expected_live_ids: HashMap<String, String>,
    pub retry_step: Option<RestoreStep>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AssignmentReview {
    pub expected: Option<BTreeSet<String>>,
    pub live: Option<BTreeSet<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RestorePlanItem {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub assignment_review: Option<AssignmentReview>,
    pub key: String,
    pub kind: String,
    pub display_name: String,
    pub status: RestoreItemStatus,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub live_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub retry_step: Option<RestoreStep>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RestorePlan {
    pub mode: RestoreMode,
    pub snapshot_id: String,
    pub items: Vec<RestorePlanItem>,
    pub warnings: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RestoreApplyResult {
    pub mode: RestoreMode,
    pub snapshot_id: String,
    pub items: Vec<RestorePlanItem>,
    pub added: u32,
    pub updated: u32,
    pub skipped: u32,
    pub failed: u32,
    pub warnings: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PackImportResult {
    pub id: String,
    pub kind: String,
    pub display_name: String,
}

#[derive(Debug, Clone)]
enum RestorePayload {
    Catalog {
        name: String,
        description: Option<String>,
        platform: SettingsCatalogPlatform,
        platforms_raw: Option<String>,
        technologies_raw: Option<String>,
        template_id: Option<String>,
        template_family: Option<String>,
        settings: Vec<Value>,
        source_id: Option<String>,
        rel_paths: Vec<String>,
        /// `None` when the snapshot predates assignment capture or the collection
        /// could not be read. `Some([])` means the object had no assignments.
        assignments: Option<Value>,
    },
    Script {
        kind: String,
        display_name: String,
        description: Option<String>,
        publisher: Option<String>,
        run_as_account: Option<String>,
        run_as_32_bit: Option<bool>,
        enforce_signature_check: Option<bool>,
        script_text: Option<String>,
        detection_script_text: Option<String>,
        remediation_script_text: Option<String>,
        source_id: Option<String>,
        rel_paths: Vec<String>,
        assignments: Option<Value>,
    },
    /// Pack JSON with `axisExport` + `object` (compliance, GPO, WU, Autopilot, enrolment).
    Named {
        graph_kind: String,
        axis_kind: String,
        display_name: String,
        description: Option<String>,
        source_id: Option<String>,
        object: Value,
        /// GPO definition values (and similar) exported at the document root.
        settings: Vec<Value>,
        rel_paths: Vec<String>,
        assignments: Option<Value>,
    },
    /// Endpoint security intent export (`displayName` / `templateId` / `settings` / `intent`).
    EndpointSecurity {
        display_name: String,
        description: Option<String>,
        template_id: String,
        settings: Vec<Value>,
        source_id: Option<String>,
        rel_paths: Vec<String>,
        assignments: Option<Value>,
    },
    /// Defender for Office or Purview pack JSON (`axisExport` kind `mdo:*` or `purview:*` + `object`),
    /// written through Exchange Online or Security & Compliance PowerShell.
    Defender {
        kind: String,
        name: String,
        object: Value,
        source_id: Option<String>,
        rel_paths: Vec<String>,
    },
}

const NAMED_STRIP_KEYS: &[&str] = &[
    "id",
    "@odata.context",
    "@odata.etag",
    "@odata.id",
    "@odata.editLink",
    "createdDateTime",
    "lastModifiedDateTime",
    "modifiedDateTime",
    "version",
    "assignments",
    "isAssigned",
    "priority",
];

impl RestorePayload {
    fn key(&self) -> String {
        match self {
            Self::Catalog {
                source_id, name, ..
            } => identity_key("catalogPolicy", source_id.as_deref(), name),
            Self::Script {
                kind,
                source_id,
                display_name,
                ..
            } => identity_key(kind, source_id.as_deref(), display_name),
            Self::Named {
                graph_kind,
                source_id,
                display_name,
                ..
            } => identity_key(graph_kind, source_id.as_deref(), display_name),
            Self::EndpointSecurity {
                source_id,
                display_name,
                ..
            } => identity_key("endpointSecurityIntent", source_id.as_deref(), display_name),
            Self::Defender {
                kind, source_id, name, ..
            } => identity_key(kind, source_id.as_deref(), name),
        }
    }

    fn kind_label(&self) -> &str {
        match self {
            Self::Catalog { .. } => "catalogPolicy",
            Self::Script { kind, .. } => kind.as_str(),
            Self::Named { axis_kind, .. } => axis_kind.as_str(),
            Self::EndpointSecurity { .. } => "endpointSecurityIntent",
            Self::Defender { kind, .. } => kind.as_str(),
        }
    }

    fn display_name(&self) -> &str {
        match self {
            Self::Catalog { name, .. } | Self::Defender { name, .. } => name.as_str(),
            Self::Script { display_name, .. }
            | Self::Named { display_name, .. }
            | Self::EndpointSecurity { display_name, .. } => display_name.as_str(),
        }
    }

    fn assignment_record(&self) -> Option<&Value> {
        match self {
            Self::Catalog { assignments, .. }
            | Self::Script { assignments, .. }
            | Self::Named { assignments, .. }
            | Self::EndpointSecurity { assignments, .. } => assignments.as_ref(),
            Self::Defender { .. } => None,
        }
    }

    fn captured_assignments(&self) -> Option<&[Value]> {
        self.assignment_record()?.as_array().map(Vec::as_slice)
    }

    fn assignment_graph_kind(&self) -> &str {
        match self {
            Self::Catalog { .. } => "configurationPolicy",
            Self::Script { kind, .. } => kind.as_str(),
            Self::Named { graph_kind, .. } => graph_kind.as_str(),
            Self::EndpointSecurity { .. } => "endpointSecurityIntent",
            Self::Defender { kind, .. } => kind.as_str(),
        }
    }

    fn assignment_odata_type(&self) -> Option<&str> {
        match self {
            Self::Named { object, .. } => object.get("@odata.type").and_then(Value::as_str),
            _ => None,
        }
    }

    fn source_id(&self) -> Option<&str> {
        match self {
            Self::Catalog { source_id, .. }
            | Self::Script { source_id, .. }
            | Self::Named { source_id, .. }
            | Self::EndpointSecurity { source_id, .. }
            | Self::Defender { source_id, .. } => source_id.as_deref(),
        }
    }

    fn rel_paths(&self) -> &[String] {
        match self {
            Self::Catalog { rel_paths, .. }
            | Self::Script { rel_paths, .. }
            | Self::Named { rel_paths, .. }
            | Self::EndpointSecurity { rel_paths, .. }
            | Self::Defender { rel_paths, .. } => rel_paths,
        }
    }

    fn with_display_overrides(
        mut self,
        display_name: Option<&str>,
        description: Option<&str>,
    ) -> Self {
        let name = display_name
            .map(str::trim)
            .filter(|v| !v.is_empty())
            .map(str::to_string);
        let desc = description.map(|v| v.to_string());
        match &mut self {
            Self::Catalog {
                name: n,
                description: d,
                ..
            } => {
                if let Some(name) = name {
                    *n = name;
                }
                if let Some(desc) = desc {
                    *d = Some(desc);
                }
            }
            Self::Script {
                display_name: n,
                description: d,
                ..
            }
            | Self::Named {
                display_name: n,
                description: d,
                ..
            }
            | Self::EndpointSecurity {
                display_name: n,
                description: d,
                ..
            } => {
                if let Some(name) = name {
                    *n = name;
                }
                if let Some(desc) = desc {
                    *d = Some(desc);
                }
            }
            Self::Defender { .. } => {}
        }
        self
    }
}

pub(crate) fn canonical_kind(kind: &str) -> &str {
    match kind {
        "configurationPolicy" => "catalogPolicy",
        "enrollment-autopilot" => "autopilotProfile",
        "group-policy" => "groupPolicyConfiguration",
        "script:remediation-detect" | "script:remediation-remediate" | "remediation" => "script:remediation",
        "platform-shell" => "script:platform-shell",
        "platform-powershell" => "script:platform-powershell",
        "compliance" => "script:compliance",
        _ => kind,
    }
}

pub(crate) fn identity_key(kind: &str, source_id: Option<&str>, name: &str) -> String {
    let kind = canonical_kind(kind);
    if let Some(id) = source_id.map(str::trim).filter(|v| !v.is_empty()) {
        return format!("{kind}::{id}");
    }
    format!("{kind}::name:{}", name.trim().to_ascii_lowercase())
}

fn select_payloads(
    payloads: Vec<RestorePayload>,
    keys: &[String],
) -> Result<Vec<RestorePayload>, PackRestoreError> {
    let mut remaining: BTreeSet<String> = keys.iter().map(|key| {
        match key.split_once("::") {
            Some((kind, id)) => format!("{}::{id}", canonical_kind(kind)),
            None => key.clone(),
        }
    }).collect();
    let mut selected = Vec::new();
    let mut seen = BTreeSet::new();
    for payload in payloads {
        let key = payload.key();
        if keys.is_empty() || remaining.contains(&key) || seen.contains(&key) {
            if !seen.insert(key.clone()) {
                return Err(PackRestoreError::Message(format!("Multiple pack objects have the same identity {key}. Resolve the duplicate before applying.")));
            }
            remaining.remove(&key);
            selected.push(payload);
        }
    }
    if !remaining.is_empty() {
        return Err(PackRestoreError::Message(format!(
            "These selections no longer resolve in the pack: {}. Refresh the comparison before applying.",
            remaining.into_iter().collect::<Vec<_>>().join(", ")
        )));
    }
    Ok(selected)
}

fn is_restorable_kind(kind: &str) -> bool {
    matches!(
        kind,
        "catalogPolicy"
            | "script:platform-powershell"
            | "script:platform-shell"
            | "platform-powershell"
            | "platform-shell"
            | "script:remediation"
            | "remediation"
            | "script:compliance"
            | "compliance"
            | "enrollment-autopilot"
            | "enrollmentConfiguration"
            | "autopilotProfile"
            | "compliancePolicy"
            | "group-policy"
            | "groupPolicyConfiguration"
            | "endpointSecurityIntent"
            | "windowsUpdate:rings"
            | "windowsUpdate:feature"
            | "windowsUpdate:quality"
            | "windowsUpdate:drivers"
    ) || kind.starts_with("enrollment-")
        || kind.starts_with("windowsUpdate:")
        || kind.starts_with("script:")
        || kind.starts_with("mdo:")
        || kind.starts_with("purview:")
        || kind == "assignmentFilter"
        || kind == "policySet"
}

pub fn list_restore_candidates(pack_root: &Path) -> Result<Vec<RestoreCandidate>, PackRestoreError> {
    let payloads = load_restore_payloads(pack_root)?;
    Ok(payloads
        .into_iter()
        .map(|payload| {
            let restorable = is_restorable_kind(payload.kind_label());
            RestoreCandidate {
                key: payload.key(),
                kind: payload.kind_label().to_string(),
                display_name: payload.display_name().to_string(),
                source_id: payload.source_id().map(str::to_string),
                rel_paths: payload.rel_paths().to_vec(),
                restorable,
                note: if restorable {
                    None
                } else {
                    Some("This artifact type is not restorable in this version.".into())
                },
            }
        })
        .collect())
}

pub async fn plan_restore(
    access_token: &str,
    admin: &AdminTokens,
    pack_root: &Path,
    snapshot_id: &str,
    mode: RestoreMode,
    selected_keys: &[String],
    check_similar: bool,
) -> Result<RestorePlan, PackRestoreError> {
    let targets = select_payloads(load_restore_payloads(pack_root)?, selected_keys)?;
    let mut warnings = Vec::new();
    let live = load_live_index(access_token, admin, &targets, check_similar).await?;
    let items = plan_items(access_token, &targets, mode, &live, &mut warnings).await;

    Ok(RestorePlan {
        mode,
        snapshot_id: snapshot_id.to_string(),
        items,
        warnings,
    })
}

pub async fn apply_restore(
    access_token: &str,
    admin: &AdminTokens,
    pack_root: &Path,
    snapshot_id: &str,
    mode: RestoreMode,
    selected_keys: &[String],
    options: RestoreOptions,
    on_progress: impl FnMut(String),
) -> Result<RestoreApplyResult, PackRestoreError> {
    let payloads = load_restore_payloads(pack_root)?;
    let filters = if options.restore_assignments {
        payloads.iter().filter(|payload| is_filter(payload)).cloned().collect()
    } else {
        Vec::new()
    };
    let targets = select_payloads(payloads, selected_keys)?;
    apply_targets(access_token, admin, targets, &filters, snapshot_id, mode, options, on_progress).await
}

async fn apply_targets(
    access_token: &str,
    admin: &AdminTokens,
    mut targets: Vec<RestorePayload>,
    filter_sources: &[RestorePayload],
    snapshot_id: &str,
    mode: RestoreMode,
    options: RestoreOptions,
    mut on_progress: impl FnMut(String),
) -> Result<RestoreApplyResult, PackRestoreError> {
    let RestoreOptions { restore_assignments, expected_live_ids, retry_step, check_similar } = options;
    if retry_step.is_some() && targets.len() != 1 {
        return Err(PackRestoreError::Message("Retry one failed step at a time.".into()));
    }
    let mut warnings = Vec::new();
    let mut items = Vec::new();
    let mut added = 0u32;
    let mut updated = 0u32;
    let mut skipped = 0u32;
    let mut failed = 0u32;
    let mut missing_assignment_records = 0u32;
    dependency_order(&mut targets);
    let live = load_live_index(access_token, admin, &targets, check_similar).await?;
    let total = targets.len();
    let mut filter_ids = if restore_assignments {
        resolve_assignment_filters(access_token, &targets, filter_sources, &mut warnings).await
    } else {
        HashMap::new()
    };

    for (index, payload) in targets.into_iter().enumerate() {
        let mut planned = plan_item(access_token, &payload, mode, &live, &mut warnings).await;
        let expected = expected_live_ids.get(&planned.key);
        let needs_id = retry_step.is_some() || planned.status == RestoreItemStatus::WillUpdate
            || (expected.is_some() && planned.status == RestoreItemStatus::WillAdd)
            || (restore_assignments && mode == RestoreMode::Update
                && planned.status == RestoreItemStatus::Identical && payload.assignment_record().is_some());
        if needs_id && (expected.is_none() || expected != planned.live_id.as_ref()) {
            failed += 1;
            items.push(RestorePlanItem {
                status: RestoreItemStatus::Failed,
                message: Some("The live target no longer matches the reviewed ID. Compare again before applying.".into()),
                ..planned
            });
            continue;
        }
        if let Some(step) = retry_step {
            // A retry can only touch the previously created/updated object, never create a second one.
            let allowed = match step {
                RestoreStep::Assignments => restore_assignments && payload.assignment_record().is_some()
                    && matches!(planned.status, RestoreItemStatus::Identical | RestoreItemStatus::WillUpdate
                        | RestoreItemStatus::SkipExists | RestoreItemStatus::SettingsDiffer),
                RestoreStep::Definitions => payload.assignment_graph_kind() == "groupPolicyConfiguration"
                    && planned.status == RestoreItemStatus::SkipExists,
            };
            if !allowed {
                failed += 1;
                items.push(RestorePlanItem {
                    status: RestoreItemStatus::Failed,
                    message: Some("Cannot verify the previous restore step. Compare again before retrying.".into()),
                    ..planned
                });
                continue;
            }
            planned.status = match step {
                RestoreStep::Assignments => RestoreItemStatus::Identical,
                RestoreStep::Definitions => RestoreItemStatus::WillUpdate,
            };
        }
        let write_assignments = restore_assignments && !is_filter(&payload)
            && !matches!(payload, RestorePayload::Defender { .. })
            && (mode == RestoreMode::Update || retry_step.is_some() || planned.status == RestoreItemStatus::WillAdd)
            && matches!(planned.status, RestoreItemStatus::WillAdd | RestoreItemStatus::WillUpdate | RestoreItemStatus::Identical);
        if write_assignments && payload.assignment_record().is_some() {
            let check = payload.captured_assignments()
                .ok_or_else(|| "assignment data is malformed or incomplete".to_string())
                .and_then(|rows| crate::assignments::checked_assignment_drafts(
                    payload.assignment_graph_kind(), payload.assignment_odata_type(), rows,
                ).map_err(|error| error.to_string()))
                .and_then(|drafts| {
                    if drafts.iter().filter_map(|draft| draft.filter_id.as_ref()).any(|id| !filter_ids.contains_key(id)) {
                        return Err("An assignment filter is missing, ambiguous or different. Restore the filter first".into());
                    }
                    Ok(())
                });
            if let Err(error) = check {
                failed += 1;
                let message = format!("{}: {error}. No changes were made to this object.", payload.display_name());
                warnings.push(message.clone());
                items.push(RestorePlanItem { status: RestoreItemStatus::Failed, message: Some(message), ..planned });
                continue;
            }
        }
        if planned.status == RestoreItemStatus::Identical {
            record_filter(&mut filter_ids, &payload, planned.live_id.as_deref());
        }
        on_progress(format!(
            "{} {} ({}/{})…",
            match planned.status {
                RestoreItemStatus::WillAdd => "Adding",
                RestoreItemStatus::WillUpdate => "Updating",
                status
                    if write_assignments
                        && assignments_apply_without_content_change(status)
                        && planned.live_id.is_some()
                        && payload.captured_assignments().is_some() =>
                {
                    "Restoring assignments on"
                }
                _ => "Skipping",
            },
            payload.display_name(),
            index + 1,
            total
        ));

        match planned.status {
            RestoreItemStatus::WillAdd | RestoreItemStatus::WillUpdate => {
                let creating = planned.status == RestoreItemStatus::WillAdd;
                let result = if creating {
                    apply_add(access_token, &payload, live.exchange.as_deref()).await
                } else if retry_step == Some(RestoreStep::Definitions) {
                    let id = planned.live_id.clone().expect("verified retry target");
                    if let RestorePayload::Named { settings, .. } = &payload {
                        crate::object_duplicate::resume_gpo_definition_values(access_token, &id, settings, payload.display_name())
                            .await.map_err(|source| PackRestoreError::Definitions { live_id: id.clone(), source })
                            .map(|()| id)
                    } else {
                        Err(PackRestoreError::Message("Missing Group Policy definitions.".into()))
                    }
                } else if let Some(id) = planned.live_id.clone() {
                    apply_update(access_token, &payload, &id, live.exchange.as_deref()).await.map(|()| id)
                } else {
                    Err(PackRestoreError::Message("Missing live id for update.".into()))
                };
                let live_id = match result {
                    Ok(id) => id,
                    Err(error) => {
                        failed += 1;
                        if let PackRestoreError::Definitions { live_id, .. } = &error {
                            planned.live_id = Some(live_id.clone());
                            planned.retry_step = Some(RestoreStep::Definitions);
                        }
                        items.push(RestorePlanItem {
                            status: RestoreItemStatus::Failed,
                            message: Some(error.to_string()),
                            ..planned
                        });
                        continue;
                    }
                };
                record_filter(&mut filter_ids, &payload, Some(&live_id));
                let action = if creating { "Created" } else { "Updated" };
                let outcome = restore_captured_assignments(
                    access_token, &payload, &live_id, write_assignments,
                    &mut missing_assignment_records, &filter_ids,
                ).await;
                let (status, message) = match outcome {
                    AssignmentRestore::Failed(reason) => {
                        failed += 1;
                        planned.retry_step = Some(RestoreStep::Assignments);
                        (RestoreItemStatus::Failed, format!("{action} {live_id}, but assignment restore failed. {reason}"))
                    }
                    other => {
                        if creating { added += 1; } else { updated += 1; }
                        let note = match other {
                            AssignmentRestore::Restored(note) => note,
                            AssignmentRestore::MissingRecord => " No assignment record. Assignments unchanged.".into(),
                            _ => String::new(),
                        };
                        (RestoreItemStatus::Applied, format!("{action}{note}"))
                    }
                };
                items.push(RestorePlanItem { status, live_id: Some(live_id), message: Some(message), ..planned });
            }
            status
                if write_assignments
                    && assignments_apply_without_content_change(status)
                    && planned.live_id.is_some() =>
            {
                let live_id = planned.live_id.clone().expect("live id");
                match restore_captured_assignments(
                    access_token,
                    &payload,
                    &live_id,
                    true,
                    &mut missing_assignment_records,
                    &filter_ids,
                )
                .await
                {
                    AssignmentRestore::Restored(note) => {
                        updated += 1;
                        items.push(RestorePlanItem {
                            status: RestoreItemStatus::Applied,
                            message: Some(format!("Settings unchanged.{note}")),
                            ..planned
                        });
                    }
                    AssignmentRestore::Failed(message) => {
                        failed += 1;
                        items.push(RestorePlanItem {
                            status: RestoreItemStatus::Failed,
                            retry_step: Some(RestoreStep::Assignments),
                            message: Some(message),
                            ..planned
                        });
                    }
                    AssignmentRestore::NotRequested | AssignmentRestore::MissingRecord => {
                        skipped += 1;
                        items.push(RestorePlanItem {
                            status: RestoreItemStatus::Skipped,
                            message: Some("Settings unchanged. No assignment record was available.".into()),
                            ..planned
                        });
                    }
                }
            }
            RestoreItemStatus::SkipExists
            | RestoreItemStatus::SkipMissing
            | RestoreItemStatus::Identical
            | RestoreItemStatus::SettingsDiffer
            | RestoreItemStatus::Unsupported
            | RestoreItemStatus::Skipped => {
                skipped += 1;
                items.push(RestorePlanItem {
                    status: RestoreItemStatus::Skipped,
                    ..planned
                });
            }
            RestoreItemStatus::Applied | RestoreItemStatus::Failed => items.push(planned),
        }
    }

    if restore_assignments && missing_assignment_records > 0 {
        warnings.push(format!(
            "{missing_assignment_records} object(s) had no assignment record in this snapshot, so their live assignments were left unchanged."
        ));
    }

    Ok(RestoreApplyResult {
        mode,
        snapshot_id: snapshot_id.to_string(),
        items,
        added,
        updated,
        skipped,
        failed,
        warnings,
    })
}

enum AssignmentRestore {
    NotRequested,
    MissingRecord,
    Restored(String),
    Failed(String),
}


/// Settings-only compare treats an assignment-only difference as identical and
/// would otherwise skip the object. Those statuses can still write assignments.
fn assignments_apply_without_content_change(status: RestoreItemStatus) -> bool {
    matches!(
        status,
        RestoreItemStatus::Identical
            | RestoreItemStatus::SkipExists
            | RestoreItemStatus::SettingsDiffer
    )
}

async fn restore_captured_assignments(
    access_token: &str,
    payload: &RestorePayload,
    live_id: &str,
    restore_assignments: bool,
    missing_records: &mut u32,
    filter_ids: &HashMap<String, String>,
) -> AssignmentRestore {
    // Who a Defender for Office policy applies to lives on its rule, which travels in the object.
    if !restore_assignments || matches!(payload, RestorePayload::Defender { .. }) || is_filter(payload) {
        return AssignmentRestore::NotRequested;
    }
    let Some(rows) = payload.captured_assignments() else {
        *missing_records += 1;
        return AssignmentRestore::MissingRecord;
    };
    let rows: Vec<Value> = rows.iter().map(|row| remap_filter(row, filter_ids)).collect();
    let rows = rows.as_slice();
    let drafts = match crate::assignments::checked_assignment_drafts(
        payload.assignment_graph_kind(), payload.assignment_odata_type(), rows,
    ) {
        Ok(drafts) => drafts,
        Err(error) => {
            let message = format!("{}: {error}. Assignments unchanged.", payload.display_name());
            return AssignmentRestore::Failed(message);
        }
    };
    match crate::assignments::assign_object_assignments(
        access_token,
        payload.assignment_graph_kind(),
        live_id,
        &drafts,
        payload.assignment_odata_type(),
    )
    .await
    {
        Ok(()) => {
            if drafts.is_empty() {
                AssignmentRestore::Restored(" Assignments cleared.".into())
            } else {
                AssignmentRestore::Restored(format!(" {} assignment(s) restored.", drafts.len()))
            }
        }
        Err(error) => {
            let message = format!(
                "{}: assignments were not restored ({error}).",
                payload.display_name()
            );
            AssignmentRestore::Failed(message)
        }
    }
}

fn captured_assignments(value: &Value) -> Option<Value> {
    let rows = value.get("assignments")?;
    let metadata = value.get("axisExport").unwrap_or(value);
    // Legacy snapshots capped ordinary assignments at 200 and intent assignments at 1,000.
    let limit = if metadata["kind"] == "endpointSecurityIntent" { 1000 } else { 200 };
    if value.get("assignments@odata.nextLink").is_some()
        || value.get("assignments@odata.count").is_some_and(|count| {
            count.as_u64() != rows.as_array().map(|rows| rows.len() as u64)
        })
        || (metadata["completeCollections"] != true && rows.as_array().is_some_and(|rows| rows.len() == limit))
    {
        return Some(Value::Null);
    }
    Some(rows.clone())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KitApplyPlan {
    pub mode: RestoreMode,
    pub kit_id: String,
    pub kit_name: String,
    pub kit_rel_path: String,
    pub items: Vec<RestorePlanItem>,
    pub warnings: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KitApplyResult {
    pub mode: RestoreMode,
    pub kit_id: String,
    pub kit_name: String,
    pub kit_rel_path: String,
    pub items: Vec<RestorePlanItem>,
    pub added: u32,
    pub updated: u32,
    pub skipped: u32,
    pub failed: u32,
    pub warnings: Vec<String>,
}

struct KitApplySelection {
    kit_id: String,
    kit_name: String,
    kit_rel_path: String,
    payloads: Vec<RestorePayload>,
    unsupported: Vec<RestorePlanItem>,
    warnings: Vec<String>,
}

fn normalize_include_path(value: &str) -> String {
    value.replace('\\', "/").trim().trim_matches('/').to_string()
}

fn join_pack_rel(root: &Path, rel: &str) -> PathBuf {
    let mut path = root.to_path_buf();
    for part in normalize_include_path(rel).split('/') {
        if !part.is_empty() {
            path.push(part);
        }
    }
    path
}

fn unsupported_reason_for_include(pack_root: &Path, rel: &str) -> String {
    let lower = rel.to_ascii_lowercase();
    if lower.starts_with("kits/") {
        return "Kit membership files are selections, not Intune objects.".into();
    }
    let path = join_pack_rel(pack_root, rel);
    if !path.is_file() {
        return "File is missing from the pack.".into();
    }
    if lower.starts_with("defender-for-office/") || lower.starts_with("purview/") {
        return "Defender for Office or Purview item could not be loaded for apply (expected axisExport + object).".into();
    }
    if lower.contains("/compliance/") {
        return "Compliance policy could not be loaded for apply (expected axisExport + object)."
            .into();
    }
    if lower.contains("/endpoint-security/") {
        return "Endpoint security intent could not be loaded for apply (expected axisExport + templateId + settings).".into();
    }
    if lower.contains("/enrollment/") || lower.contains("/autopilot/") {
        return "Enrolment object could not be loaded for apply (expected axisExport + object).".into();
    }
    if lower.contains("/applications/") {
        return "Applications are not applied from kits in this version.".into();
    }
    if lower.contains("/windows-update/") {
        return "Windows Update profile could not be loaded for apply (expected axisExport + object).".into();
    }
    if lower.contains("/group-policy/") {
        return "Group Policy configuration could not be loaded for apply (expected axisExport + object + settings).".into();
    }
    if lower.ends_with(".json") && lower.contains("/policies/") {
        return "Not a Settings Catalog export (missing settings / catalogPolicy).".into();
    }
    if lower.ends_with(".ps1") || lower.ends_with(".sh") {
        return "Script could not be loaded for apply.".into();
    }
    "Not a supported pack artifact for kit apply.".into()
}

fn read_kit_for_apply(pack_root: &Path, kit_rel_path: &str) -> Result<(String, String, String, Vec<String>), PackRestoreError> {
    let rel = normalize_include_path(kit_rel_path);
    if rel.is_empty() {
        return Err(PackRestoreError::Message("Kit path is required.".into()));
    }
    let path = join_pack_rel(pack_root, &rel);
    if !path.is_file() {
        return Err(PackRestoreError::Message(format!(
            "Kit file not found: {rel}"
        )));
    }
    let text = fs::read_to_string(&path)?;
    let value: Value = serde_json::from_str(text.trim_start_matches('\u{FEFF}'))?;
    let includes: Vec<String> = value
        .get("includes")
        .and_then(Value::as_array)
        .map(|rows| {
            rows.iter()
                .filter_map(Value::as_str)
                .map(normalize_include_path)
                .filter(|row| !row.is_empty())
                .collect()
        })
        .unwrap_or_default();
    let id = value
        .get("id")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| {
            Path::new(&rel)
                .file_stem()
                .map(|s| s.to_string_lossy().into_owned())
                .unwrap_or_else(|| "kit".into())
        });
    let name = value
        .get("name")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| id.clone());
    Ok((id, name, rel, includes))
}

fn select_kit_apply_targets(
    pack_root: &Path,
    kit_rel_path: &str,
) -> Result<KitApplySelection, PackRestoreError> {
    let (kit_id, kit_name, kit_rel_path, includes) = read_kit_for_apply(pack_root, kit_rel_path)?;
    let mut warnings = Vec::new();
    if includes.is_empty() {
        warnings.push("This kit has no includes to apply.".into());
    }
    let include_set: std::collections::HashSet<String> = includes.iter().cloned().collect();
    let payloads = load_restore_payloads(pack_root)?;
    let mut matched = Vec::new();
    let mut covered: std::collections::HashSet<String> = std::collections::HashSet::new();
    for payload in payloads {
        let hit: Vec<String> = payload
            .rel_paths()
            .iter()
            .map(|p| normalize_include_path(p))
            .filter(|p| include_set.contains(p))
            .collect();
        if hit.is_empty() {
            continue;
        }
        for path in &hit {
            covered.insert(path.clone());
        }
        matched.push(payload);
    }

    let mut unsupported = Vec::new();
    for rel in &includes {
        if covered.contains(rel) {
            continue;
        }
        let reason = unsupported_reason_for_include(pack_root, rel);
        unsupported.push(RestorePlanItem {
            assignment_review: None,
            key: format!("unsupported::{rel}"),
            kind: "unsupported".into(),
            display_name: rel.clone(),
            status: RestoreItemStatus::Unsupported,
            retry_step: None,
            live_id: None,
            message: Some(reason),
        });
    }

    Ok(KitApplySelection {
        kit_id,
        kit_name,
        kit_rel_path,
        payloads: matched,
        unsupported,
        warnings,
    })
}

/// Plan applying a kit's `includes` into the signed-in tenant (catalog, scripts, enrolment).
pub async fn plan_kit_apply(
    access_token: &str,
    admin: &AdminTokens,
    pack_root: &Path,
    kit_rel_path: &str,
    mode: RestoreMode,
) -> Result<KitApplyPlan, PackRestoreError> {
    let selection = select_kit_apply_targets(pack_root, kit_rel_path)?;
    let live = load_live_index(access_token, admin, &selection.payloads, false).await?;
    let mut warnings = selection.warnings;
    let mut items =
        plan_items(access_token, &selection.payloads, mode, &live, &mut warnings).await;
    items.extend(selection.unsupported);
    Ok(KitApplyPlan {
        mode,
        kit_id: selection.kit_id,
        kit_name: selection.kit_name,
        kit_rel_path: selection.kit_rel_path,
        items,
        warnings,
    })
}

/// Apply selected kit plan keys (or all restorable kit payloads when `selected_keys` is empty).
pub async fn apply_kit_apply(
    access_token: &str,
    admin: &AdminTokens,
    pack_root: &Path,
    kit_rel_path: &str,
    mode: RestoreMode,
    selected_keys: &[String],
    options: RestoreOptions,
    on_progress: impl FnMut(String),
) -> Result<KitApplyResult, PackRestoreError> {
    let selection = select_kit_apply_targets(pack_root, kit_rel_path)?;
    let targets = select_payloads(selection.payloads, selected_keys)?;
    let mut result = apply_targets(
        access_token, admin, targets, &[], &selection.kit_id, mode, options, on_progress,
    ).await?;
    result.warnings.extend(selection.warnings);
    if selected_keys.is_empty() {
        for row in selection.unsupported {
            result.skipped += 1;
            result.items.push(RestorePlanItem { status: RestoreItemStatus::Skipped, ..row });
        }
    }
    Ok(KitApplyResult {
        mode,
        kit_id: selection.kit_id,
        kit_name: selection.kit_name,
        kit_rel_path: selection.kit_rel_path,
        items: result.items,
        added: result.added,
        updated: result.updated,
        skipped: result.skipped,
        failed: result.failed,
        warnings: result.warnings,
    })
}

/// Offline helper for tests: which includes map to restorable payloads vs unsupported.
pub fn kit_apply_selection_preview(
    pack_root: &Path,
    kit_rel_path: &str,
) -> Result<(Vec<String>, Vec<RestorePlanItem>), PackRestoreError> {
    let selection = select_kit_apply_targets(pack_root, kit_rel_path)?;
    let keys = selection
        .payloads
        .iter()
        .map(|payload| payload.key())
        .collect();
    Ok((keys, selection.unsupported))
}

#[derive(Clone)]
struct LiveIndex {
    check_similar: bool,
    similar: Arc<HashMap<String, Vec<String>>>,
    families: Arc<HashMap<String, Result<LiveFamily, String>>>,
    exchange: Option<Arc<ExchangeLive>>,
}

#[derive(Default)]
struct LiveFamily {
    by_id: HashMap<String, CatalogPolicySummary>,
    by_name: HashMap<String, Vec<String>>,
}

impl LiveFamily {
    fn insert(&mut self, row: CatalogPolicySummary) {
        if !self.by_id.contains_key(&row.id) {
            self.by_name.entry(row.name.trim().to_ascii_lowercase()).or_default().push(row.id.clone());
        }
        self.by_id.insert(row.id.clone(), row);
    }

    fn compatible(payload: &RestorePayload, row: &CatalogPolicySummary) -> bool {
            let same = |left: &str, right: &str| left.trim().trim_start_matches('#')
                .eq_ignore_ascii_case(right.trim().trim_start_matches('#'));
            if let Some(expected) = payload.assignment_odata_type() {
                match row.odata_type.as_deref() {
                    Some(actual) if !same(expected, actual) => return false,
                    None if matches!(payload.assignment_graph_kind(),
                        "compliancePolicy" | "enrollmentConfiguration" | "autopilotProfile" | "deviceConfiguration"
                    ) => return false,
                    _ => {}
                }
            }
            match payload {
                RestorePayload::Catalog { platforms_raw, template_id, .. } => {
                    platforms_raw.as_deref().filter(|value| !value.trim().is_empty())
                        .is_none_or(|expected| row.platforms.as_deref().is_some_and(|actual| same(expected, actual)))
                        && same(template_id.as_deref().unwrap_or(""), row.template_id.as_deref().unwrap_or(""))
                }
                RestorePayload::EndpointSecurity { template_id, .. } =>
                    row.template_id.as_deref().is_some_and(|actual| same(template_id, actual)),
                RestorePayload::Named { object, .. } => object["platformType"].as_str()
                    .or_else(|| object["platform"].as_str())
                    .is_none_or(|expected| row.platforms.as_deref().is_some_and(|actual| same(expected, actual))),
                _ => true,
            }
    }

    fn resolve(&self, payload: &RestorePayload) -> Result<Option<String>, String> {
        let name = payload.display_name().trim();
        let compatible = |row: &CatalogPolicySummary| Self::compatible(payload, row);
        if let Some(row) = payload.source_id().and_then(|id| self.by_id.get(id.trim())) {
            return if compatible(row) {
                Ok(Some(row.id.clone()))
            } else {
                Err(format!("{name}: live object {} uses a different type, platform or template.", row.id))
            };
        }
        let Some(ids) = self.by_name.get(&name.to_ascii_lowercase()) else { return Ok(None) };
        let mut candidates = ids.iter().filter(|id| compatible(&self.by_id[*id]));
        let Some(id) = candidates.next() else {
            return Err(format!("{name}: matching names have incompatible types, platforms or templates."));
        };
        if candidates.next().is_some() {
            return Err(format!("Multiple compatible live {} objects are named {name:?}. Resolve the duplicate names before restoring.", payload.kind_label()));
        }
        Ok(Some(id.clone()))
    }
}

/// Exchange Online and Security & Compliance rows for the Defender for Office and Purview kinds a
/// run touches, read once per kind. A kind without a token has no entry.
struct ExchangeLive {
    tokens: AdminTokens,
    rows: HashMap<String, Result<Vec<Value>, String>>,
}

impl ExchangeLive {
    fn row(&self, kind: &str, id: &str) -> Option<&Value> {
        self.rows.get(kind)?.as_ref().ok()?.iter().find(|row| row["id"].as_str() == Some(id))
    }

    fn auth(&self, kind: &str) -> Result<(&str, &str), PackRestoreError> {
        self.tokens
            .for_kind(kind)
            .map(|(token, tenant_id)| (token.as_str(), tenant_id.as_str()))
            .ok_or_else(|| PackRestoreError::Message(admin_required(kind)))
    }
}

/// Objects others name go first: quarantine policies (`*QuarantineTag`), adaptive scopes, label
/// groups before their sublabels, and labels before the policies that publish them.
fn dependency_order(targets: &mut [RestorePayload]) {
    targets.sort_by_key(|payload| match payload {
        // Assignments name filters by id, so filters exist before anything that uses them.
        payload if is_filter(payload) => 0,
        // A set names apps, policies and profiles; they exist before it.
        RestorePayload::Named { graph_kind, .. } if graph_kind == "policySet" => 5,
        RestorePayload::Defender { kind, object, .. } => match kind.as_str() {
            "mdo:quarantine" | "purview:adaptiveScope" => 0,
            "purview:label" if object["ParentName"].is_string() => 2,
            "purview:label" => 1,
            "purview:labelPolicy" => 3,
            _ => 4,
        },
        _ => 4,
    });
}

fn is_filter(payload: &RestorePayload) -> bool {
    matches!(payload, RestorePayload::Named { graph_kind, .. } if graph_kind == "assignmentFilter")
}

/// A retry or a second batch may refer to a filter created by an earlier batch.
/// Resolve just the referenced filters. Never bind a same-named but different rule.
async fn resolve_assignment_filters(
    access_token: &str,
    targets: &[RestorePayload],
    sources: &[RestorePayload],
    warnings: &mut Vec<String>,
) -> HashMap<String, String> {
    let ids: BTreeSet<&str> = targets.iter().filter_map(RestorePayload::captured_assignments)
        .flatten().filter_map(|row| row.pointer("/target/deviceAndAppManagementAssignmentFilterId")?.as_str())
        .filter(|id| !id.trim().is_empty() && *id != "00000000-0000-0000-0000-000000000000")
        .collect();
    let mut mapped = HashMap::new();
    if ids.is_empty() { return mapped; }
    let live = match crate::assignment_filters::fetch_filters(access_token).await {
        Ok(rows) => rows,
        Err(error) => {
            warnings.push(format!("Could not verify assignment filters. {error}"));
            return mapped;
        }
    };
    for id in ids {
        let mut originals = sources.iter().filter(|source| source.source_id() == Some(id));
        let original = originals.next();
        if originals.next().is_some() { continue; }
        let same_id = live.iter().find(|row| row["id"].as_str() == Some(id));
        let found = if let Some(RestorePayload::Named { object, .. }) = original {
            if let Some(row) = same_id {
                crate::assignment_filters::filters_equivalent(object, row).then_some(row)
            } else {
                let mut matches = live.iter().filter(|row| crate::assignment_filters::filters_equivalent(object, row));
                let first = matches.next();
                if matches.next().is_some() { continue; }
                first
            }
        } else {
            same_id
        };
        if let Some(live_id) = found.and_then(|row| row["id"].as_str()).filter(|s| !s.is_empty()) {
            mapped.insert(id.into(), live_id.into());
        }
    }
    mapped
}

/// Pack filter id to live filter id, so restored assignments point at the filter in this tenant.
fn record_filter(filter_ids: &mut HashMap<String, String>, payload: &RestorePayload, live_id: Option<&str>) {
    if let (RestorePayload::Named { graph_kind, source_id: Some(source), .. }, Some(live_id)) = (payload, live_id) {
        if graph_kind == "assignmentFilter" {
            filter_ids.insert(source.clone(), live_id.to_string());
        }
    }
}

fn remap_filter(row: &Value, filter_ids: &HashMap<String, String>) -> Value {
    let mut row = row.clone();
    let pack_id = row.pointer("/target/deviceAndAppManagementAssignmentFilterId").and_then(Value::as_str).map(str::to_string);
    if let Some(live_id) = pack_id.and_then(|id| filter_ids.get(&id)) {
        row["target"]["deviceAndAppManagementAssignmentFilterId"] = Value::String(live_id.clone());
    }
    row
}

fn admin_service(kind: &str) -> &'static str {
    if crate::exchange_admin::is_compliance_review_kind(kind) {
        "Security & Compliance"
    } else {
        "Exchange Online"
    }
}

fn admin_required(kind: &str) -> String {
    format!("This sign-in can't reach {}. Sign in again to grant Exchange.Manage.", admin_service(kind))
}

async fn load_live_index(
    access_token: &str,
    admin: &AdminTokens,
    payloads: &[RestorePayload],
    check_similar: bool,
) -> Result<LiveIndex, PackRestoreError> {
    let kinds: BTreeSet<_> = payloads.iter()
        .filter(|payload| !matches!(payload, RestorePayload::Defender { .. }))
        .map(RestorePayload::assignment_graph_kind)
        .collect();
    let client = GraphClient::new();
    let reads = kinds.iter().map(|&kind| load_live_family(&client, access_token, kind)).collect();
    let (results, exchange) = tokio::join!(
        crate::graph::read_in_order(reads),
        load_exchange_live(admin, payloads),
    );
    let families: HashMap<_, _> = kinds.into_iter().map(str::to_string).zip(results).collect();
    // Validate the whole selection before the first write. Two different source IDs
    // can resolve to the same live object (or the same pending creation) by name.
    let mut claimed = BTreeSet::new();
    for payload in payloads {
        let kind = payload.assignment_graph_kind();
        let Some(Ok(family)) = families.get(kind) else { continue };
        let Ok(id) = family.resolve(payload) else { continue };
        let target = id.unwrap_or_else(|| format!("name:{}", payload.display_name().trim().to_ascii_lowercase()));
        if !claimed.insert((kind, target)) {
            return Err(PackRestoreError::Message(format!(
                "Multiple selected {kind} objects would target {:?}. Select only one source.", payload.display_name()
            )));
        }
    }
    let similar = if check_similar {
        let mut found = scan_similar(access_token, payloads, &families).await;
        for payload in payloads {
            let RestorePayload::Defender { kind, object, .. } = payload else { continue };
            let Some(Ok(rows)) = exchange.as_ref().and_then(|live| live.rows.get(kind)) else { continue };
            let name = crate::exchange_write::pack_name(kind, object);
            if rows.iter().any(|row| crate::exchange_write::pack_name(kind, row).eq_ignore_ascii_case(&name)
                || payload.source_id().is_some_and(|id| row["id"].as_str() == Some(id))) {
                continue;
            }
            let wanted = defender_settings(object);
            for row in rows {
                if crate::exchange_write::plan_update(kind, row, &wanted).is_ok_and(|calls| calls.is_empty()) {
                    found.entry(payload.key()).or_default().push(format!(
                        "Matching writable settings under another name — {}", crate::exchange_write::pack_name(kind, row)));
                }
            }
        }
        found
    } else {
        HashMap::new()
    };
    Ok(LiveIndex {
        check_similar,
        similar: Arc::new(similar),
        families: Arc::new(families),
        exchange,
    })
}

// Read each candidate once per tenant. A content match is evidence for review, never an update target.
async fn scan_similar(
    token: &str,
    payloads: &[RestorePayload],
    families: &HashMap<String, Result<LiveFamily, String>>,
) -> HashMap<String, Vec<String>> {
    let mut findings: HashMap<String, Vec<String>> = HashMap::new();
    for (kind, family) in families {
        let Ok(family) = family else { continue };
        let missing: Vec<_> = payloads.iter().filter(|p| p.assignment_graph_kind() == kind
            && matches!(family.resolve(p), Ok(None))).collect();
        if missing.is_empty() { continue; }
        let mut rows: Vec<_> = family.by_id.values().filter(|row|
            missing.iter().any(|p| LiveFamily::compatible(p, row))).collect();
        rows.sort_by(|a, b| a.name.cmp(&b.name));
        if kind == "endpointSecurityIntent" || kind == "assignmentFilter" {
            for payload in missing {
                for row in rows.iter().filter(|row| LiveFamily::compatible(payload, row)) {
                    let reason = if kind == "endpointSecurityIntent" {
                        "Same endpoint security template. Review separately".to_string()
                    } else {
                        let RestorePayload::Named { object, .. } = payload else { continue };
                        let path = format!("{}/{}", crate::assignment_filters::FILTERS_PATH, urlencoding::encode(&row.id));
                        match GraphClient::new().fetch::<Value>(token, &path, "beta").await {
                            Ok(value) if ["platform", "assignmentFilterManagementType", "rule"].iter()
                                .all(|key| value[*key] == object[*key]) => "Matching assignment filter rule".to_string(),
                            Ok(_) => continue,
                            Err(e) => format!("Could not verify assignment filter ({e})"),
                        }
                    };
                    findings.entry(payload.key()).or_default().push(format!("{reason} — {} ({})", row.name, row.id));
                }
            }
            continue;
        }
        let detail_kind = match missing[0] {
            RestorePayload::Script { .. } => format!("script:{}", normalize_script_kind(kind)),
            _ => kind.clone(),
        };
        for chunk in rows.chunks(crate::graph::READ_CONCURRENCY) {
            let reads = chunk.iter().map(|row| fetch_graph_object_detail(token, &detail_kind, &row.id)).collect();
            let details = crate::graph::read_in_order(reads).await;
            for (row, detail) in chunk.iter().zip(details) {
                for payload in &missing {
                    if !LiveFamily::compatible(payload, row) { continue; }
                    let reason = match &detail {
                        Ok(detail) => content_overlap(payload, detail),
                        Err(error) => Some(format!("Could not verify settings ({error})")),
                    };
                    if let Some(reason) = reason {
                        findings.entry(payload.key()).or_default().push(
                            format!("{reason} — {} ({})", row.name, row.id));
                    }
                }
            }
        }
    }
    findings
}

fn content_overlap(payload: &RestorePayload, detail: &crate::object_detail::GraphObjectDetail) -> Option<String> {
    match payload {
        RestorePayload::Catalog { settings, .. } => {
            let Some(live) = detail.settings.as_deref() else {
                return Some("Could not verify live settings".into());
            };
            if crate::settings_catalog::validate_setting_collection(live).is_err()
                || crate::settings_catalog::validate_setting_collection(settings).is_err()
                || detail.object["settingCount"].as_u64().is_some_and(|n| n != live.len() as u64) {
                return Some("Incomplete settings comparison".into());
            }
            let proposed = settings_map_for_compare(settings);
            let current = settings_map_for_compare(live);
            if proposed == current {
                return Some(format!("Equivalent settings under another name ({} settings)", current.len()));
            }
            let shared: Vec<_> = proposed.keys().filter(|k| current.contains_key(*k)).collect();
            if shared.is_empty() { return None; }
            let changed: Vec<_> = shared.iter().filter(|k| proposed[**k] != current[**k])
                .map(|k| k.as_str()).collect();
            let conflicts = if changed.is_empty() { String::new() } else { format!(": {}", changed.join(", ")) };
            Some(format!("Overlap: {} of {} proposed settings also configured here, {} different{conflicts}",
                shared.len(), proposed.len(), changed.len()))
        }
        RestorePayload::Script { script_text, detection_script_text, remediation_script_text, .. } => {
            if detail.warnings.iter().any(|w| w.starts_with("Script:"))
                || (script_text.is_some() && detail.script_text.is_none())
                || (detection_script_text.is_some() && detail.detection_script_text.is_none())
                || (remediation_script_text.is_some() && detail.remediation_script_text.is_none()) {
                return Some("Could not verify script content".into());
            }
            script_content_equivalent(script_text.as_deref(), detection_script_text.as_deref(),
                remediation_script_text.as_deref(), detail.script_text.as_deref(),
                detail.detection_script_text.as_deref(), detail.remediation_script_text.as_deref())
                .then(|| "Equivalent script content under another name".into())
        }
        RestorePayload::Named { graph_kind, settings, .. } if graph_kind == "groupPolicyConfiguration" => {
            let Some(live) = &detail.settings else { return Some("Could not verify definitions".into()) };
            let ids = |values: &[Value]| values.iter().filter_map(|v| v.pointer("/definition/id")
                .or_else(|| v.get("definitionId")).and_then(Value::as_str).map(str::to_owned))
                .collect::<BTreeSet<_>>();
            let (a, b) = (ids(settings), ids(live));
            if a.len() != settings.len() || b.len() != live.len() { return Some("Incomplete policy definitions".into()); }
            let count = a.intersection(&b).count();
            (count > 0).then(|| format!("Overlap: {count} shared ADMX definitions"))
        }
        RestorePayload::Named { object, .. } => {
            let fields = |value: &Value| {
                let mut body = named_settings(value);
                if let Some(map) = body.as_object_mut() {
                    for key in ["name", "displayName", "description", "roleScopeTagIds", "scheduledActionsForRule"] {
                        map.remove(key);
                    }
                    map.retain(|_, v| !v.is_null());
                }
                body
            };
            let proposed = fields(object);
            let current = fields(&detail.object);
            let entries = proposed.as_object()?;
            let count = entries.iter().filter(|(key, _)| !key.starts_with('@')).count();
            let equal = entries.iter().filter(|(k, v)| !k.starts_with('@') && current.get(k.as_str()) == Some(*v)).count();
            if count > 0 && proposed == current {
                Some("Matching policy properties under another name".into())
            } else if count >= 3 && equal * 5 >= count * 4 {
                Some(format!("Similar policy: {equal} of {count} proposed properties match"))
            } else { None }
        }
        RestorePayload::EndpointSecurity { .. } | RestorePayload::Defender { .. } => None,
    }
}

async fn load_live_family(client: &GraphClient, access_token: &str, kind: &str) -> Result<LiveFamily, String> {
    let rows = pack_rows(client, access_token, kind).await
        .map_err(|error| format!("{kind}: live inventory is incomplete ({error}). No changes allowed."))?;
    let mut family = LiveFamily::default();
    for row in rows.into_iter().filter_map(as_policy) {
        family.insert(row);
    }
    Ok(family)
}

async fn load_exchange_live(
    admin: &AdminTokens,
    payloads: &[RestorePayload],
) -> Option<Arc<ExchangeLive>> {
    if admin.exchange.is_none() && admin.compliance.is_none() {
        return None;
    }
    let kinds: BTreeSet<&str> = payloads
        .iter()
        .filter_map(|payload| match payload {
            RestorePayload::Defender { kind, .. } => Some(kind.as_str()),
            _ => None,
        })
        .collect();
    let mut rows = HashMap::new();
    for kind in kinds {
        let Some((token, tenant_id)) = admin.for_kind(kind) else { continue };
        let read = crate::exchange_admin::fetch_exchange_rows(token, tenant_id, kind)
            .await
            .map_err(|error| error.to_string());
        rows.insert(kind.to_string(), read);
    }
    Some(Arc::new(ExchangeLive {
        tokens: admin.clone(),
        rows,
    }))
}

/// A pack's Defender object without its rule. Pack compare and Update change settings only; who a
/// policy applies to, its priority and on/off stay as the tenant has them. Create uses the rule.
/// Purview objects keep their locations and DLP rules: those are the policy.
fn defender_settings(object: &Value) -> Value {
    let mut object = object.clone();
    if let Some(map) = object.as_object_mut() {
        map.remove("rule");
    }
    object
}

fn plan_defender_item(
    payload: &RestorePayload,
    kind: &str,
    object: &Value,
    mode: RestoreMode,
    live: &LiveIndex,
) -> RestorePlanItem {
    let item = |status, live_id: Option<String>, message: String| RestorePlanItem {
        assignment_review: None,
        retry_step: None,
        key: payload.key(),
        kind: kind.to_string(),
        display_name: payload.display_name().to_string(),
        status,
        live_id,
        message: Some(message),
    };
    let Some(exchange) = live.exchange.as_deref() else {
        return item(RestoreItemStatus::Unsupported, None, admin_required(kind));
    };
    let rows = match exchange.rows.get(kind) {
        Some(Ok(rows)) => rows,
        Some(Err(error)) => {
            return item(RestoreItemStatus::Unsupported, None, format!("{} couldn't be read: {error}", admin_service(kind)))
        }
        None => return item(RestoreItemStatus::Unsupported, None, admin_required(kind)),
    };
    let name = crate::exchange_write::pack_name(kind, object);
    let mut matches = rows.iter().filter(|row| crate::exchange_write::pack_name(kind, row).eq_ignore_ascii_case(&name));
    let found = if let Some(row) = payload.source_id().filter(|id| !id.trim().is_empty())
        .and_then(|id| rows.iter().find(|row| row["id"].as_str() == Some(id))) {
        Some(row)
    } else {
        let first = matches.next();
        if matches.next().is_some() {
            return item(RestoreItemStatus::Unsupported, None, format!("Multiple live objects are named {name:?}. Resolve the duplicate names before restoring."));
        }
        first
    };
    let Some(row) = found else {
        return match mode {
            RestoreMode::Add => item(RestoreItemStatus::WillAdd, None, "Will create.".into()),
            RestoreMode::Update => item(
                RestoreItemStatus::SkipMissing,
                None,
                "No live match — skipped for Update.".into(),
            ),
        };
    };
    let live_id = row["id"].as_str().map(str::to_string);
    match (crate::exchange_write::plan_update(kind, row, &defender_settings(object)), mode) {
        (Err(error), _) => item(RestoreItemStatus::Unsupported, live_id, error),
        (Ok(calls), _) if calls.is_empty() => item(
            RestoreItemStatus::Identical,
            live_id,
            "Already present with the same settings.".into(),
        ),
        (Ok(_), RestoreMode::Add) => item(
            RestoreItemStatus::SettingsDiffer,
            live_id,
            "Exists with different settings — switch to Update to align.".into(),
        ),
        (Ok(calls), RestoreMode::Update) => item(
            RestoreItemStatus::WillUpdate,
            live_id,
            format!("Will update settings in place ({} {} call(s)).", calls.len(), admin_service(kind)),
        ),
    }
}

/// A failed Exchange write as a restore error, with any note (such as a rollback) after it.
fn exchange_outcome(
    result: crate::exchange_write::ExchangeWriteResult,
) -> Result<crate::exchange_write::ExchangeWriteResult, PackRestoreError> {
    let Some(error) = result.error.clone() else {
        return Ok(result);
    };
    let ran = if result.done > 0 {
        format!("{} of {} calls ran, then: ", result.done, result.calls.len())
    } else {
        String::new()
    };
    Err(PackRestoreError::Message(
        std::iter::once(format!("{ran}{error}"))
            .chain(result.warnings)
            .collect::<Vec<_>>()
            .join(" "),
    ))
}


const COMPARE_STRIP_KEYS: &[&str] = &[
    "@odata.type",
    "@odata.id",
    "@odata.context",
    "@odata.editLink",
    "@odata.associationLink",
    "@odata.navigationLink",
    "@odata.count",
    "id",
    "settingDefinitions",
    "settingDefinition",
    "settingInstanceTemplateReference",
    "settingValueTemplateReference",
];

const PLAN_COMPARE_CONCURRENCY: usize = 8;

async fn plan_items(
    access_token: &str,
    payloads: &[RestorePayload],
    mode: RestoreMode,
    live: &LiveIndex,
    warnings: &mut Vec<String>,
) -> Vec<RestorePlanItem> {
    let live = live.clone();
    let planned: Vec<(usize, RestorePlanItem, Vec<String>)> =
        stream::iter(payloads.iter().cloned().enumerate())
            .map(|(index, payload)| {
                let token = access_token.to_string();
                let live = live.clone();
                async move {
                    let mut local_warnings = Vec::new();
                    let item =
                        plan_item(&token, &payload, mode, &live, &mut local_warnings).await;
                    (index, item, local_warnings)
                }
            })
            .buffer_unordered(PLAN_COMPARE_CONCURRENCY)
            .collect()
            .await;

    let mut ordered = planned;
    ordered.sort_by_key(|(index, _, _)| *index);
    let mut out = Vec::with_capacity(ordered.len());
    for (_, item, local_warnings) in ordered {
        warnings.extend(local_warnings);
        out.push(item);
    }
    out
}

async fn plan_item(
    access_token: &str,
    payload: &RestorePayload,
    mode: RestoreMode,
    live: &LiveIndex,
    warnings: &mut Vec<String>,
) -> RestorePlanItem {
    if let RestorePayload::Defender { kind, object, .. } = payload {
        return plan_defender_item(payload, kind, object, mode, live);
    }
    let kind = payload.assignment_graph_kind();
    let blocked = |message: String, live_id: Option<String>| RestorePlanItem {
        assignment_review: None,
        retry_step: None,
        key: payload.key(),
        kind: payload.kind_label().into(),
        display_name: payload.display_name().into(),
        status: RestoreItemStatus::Unsupported,
        message: Some(message),
        live_id,
    };
    if let Some(reasons) = live.similar.get(&payload.key()) {
        return blocked(reasons.join("\n"), None);
    }
    let lookup = match live.families.get(kind) {
        Some(Ok(family)) => family.resolve(payload),
        Some(Err(reason)) => Err(reason.clone()),
        None => Err(format!("No complete live inventory for {kind}.")),
    };
    let match_live = match lookup {
        Ok(id) => id,
        Err(reason) => {
            warnings.push(reason.clone());
            return blocked(reason, None);
        }
    };
    if match_live.is_some() && matches!(kind, "groupPolicyConfiguration" | "endpointSecurityIntent") {
        let mut item = blocked(
            format!("{} already exists. Restore supports creation only for {kind}.", payload.display_name()),
            match_live,
        );
        if mode == RestoreMode::Add {
            item.status = RestoreItemStatus::SkipExists;
        }
        return item;
    }
    let mut comparison = None;
    let mut assignment_review = (live.check_similar && !is_filter(payload) && kind != "policySet").then(|| AssignmentReview {
        expected: payload.captured_assignments().and_then(|rows|
            crate::policy_facts::scope(kind, payload.assignment_odata_type(), rows)),
        live: None,
    });
    let content = if let Some(id) = match_live.as_deref() {
        match compare_payload_to_live(access_token, payload, id, live.check_similar.then_some(&mut comparison), assignment_review.as_mut()).await {
            Ok(equal) => Some(equal),
            Err(error) => {
                let message = format!("{}: could not compare live content ({error}). No changes made.", payload.display_name());
                warnings.push(message.clone());
                return blocked(message, match_live);
            }
        }
    } else {
        None
    };

    let (status, message) = match (mode, match_live.as_ref(), content) {
        (RestoreMode::Add, None, _) => (
            RestoreItemStatus::WillAdd,
            Some(if matches!(kind, "groupPolicyConfiguration" | "endpointSecurityIntent") {
                "Will create. This family supports creation only.".into()
            } else {
                "Will create.".into()
            }),
        ),
        (RestoreMode::Update, None, _) => (
            RestoreItemStatus::SkipMissing,
            Some("No live match — skipped for Update.".into()),
        ),
        (_, Some(_), Some(true)) => (
            RestoreItemStatus::Identical,
            Some("Already present with the same settings.".into()),
        ),
        (RestoreMode::Add, Some(_), Some(false)) => (
            RestoreItemStatus::SettingsDiffer,
            Some("Exists with different settings — switch to Update to align.".into()),
        ),
        (RestoreMode::Update, Some(_), Some(false)) => (
            RestoreItemStatus::WillUpdate,
            Some("Will update live object settings in place.".into()),
        ),
        (RestoreMode::Add, Some(_), None) => (
            RestoreItemStatus::SkipExists,
            Some("Already present in tenant — skipped for Add.".into()),
        ),
        (RestoreMode::Update, Some(_), None) => (
            RestoreItemStatus::Unsupported,
            Some("Live content is unavailable. Update skipped.".into()),
        ),
    };

    RestorePlanItem {
        assignment_review,
        retry_step: None,
        key: payload.key(),
        kind: payload.kind_label().to_string(),
        display_name: payload.display_name().to_string(),
        status,
        live_id: match_live,
        message: comparison.or(message),
    }
}

async fn compare_payload_to_live(
    access_token: &str,
    payload: &RestorePayload,
    live_id: &str,
    review: Option<&mut Option<String>>,
    assignments: Option<&mut AssignmentReview>,
) -> Result<bool, PackRestoreError> {
    let record_targets = |detail: &crate::object_detail::GraphObjectDetail| {
        if let Some(review) = assignments {
            if !detail.warnings.iter().any(|w| w.starts_with("Assignments:"))
                && detail.object.get("assignments@odata.nextLink").is_none()
                && detail.object.get("assignments@odata.count").is_none_or(|n| n.as_u64() == Some(detail.assignments.len() as u64))
            {
                review.live = crate::policy_facts::scope(payload.assignment_graph_kind(), payload.assignment_odata_type(), &detail.assignments);
            }
        }
    };
    match payload {
        RestorePayload::Catalog { settings, .. } => {
            let detail =
                fetch_graph_object_detail(access_token, "configurationPolicy", live_id).await?;
            record_targets(&detail);
            let live_settings = detail.settings.ok_or_else(|| PackRestoreError::Message(
                format!("Could not read live settings. {}", detail.warnings.join(" "))
            ))?;
            crate::settings_catalog::validate_setting_collection(&live_settings)?;
            if detail.object["settingCount"].as_u64().is_some_and(|count| count != live_settings.len() as u64) {
                return Err(PackRestoreError::Message("Incomplete live settings collection.".into()));
            }
            if let Some(summary) = review {
                crate::settings_catalog::validate_setting_collection(settings)?;
                let proposed = settings_map_for_compare(settings);
                let current = settings_map_for_compare(&live_settings);
                let shared = proposed.keys().filter(|key| current.contains_key(*key)).count();
                if shared == 0 && proposed != current {
                    return Err(PackRestoreError::Message(format!(
                        "Policy {} ({live_id}) has no settings in common with the pack. Review separately.", detail.title)));
                }
                let changed = proposed.iter().filter(|(key, value)| current.get(*key).is_some_and(|v| v != *value)).count();
                *summary = Some(format!("{} · {} shared, {} changed, {} added, {} removed", detail.title,
                    shared, changed, proposed.len() - shared, current.len() - shared));
                return Ok(proposed == current);
            }
            Ok(catalog_settings_equivalent(settings, &live_settings))
        }
        RestorePayload::Script {
            kind,
            script_text,
            detection_script_text,
            remediation_script_text,
            ..
        } => {
            // Object detail keys script kinds as `script:<kind>`; the bare form is only for matching.
            let detail_kind = format!("script:{}", normalize_script_kind(kind));
            let detail = fetch_graph_object_detail(access_token, &detail_kind, live_id).await?;
            record_targets(&detail);
            if detail.warnings.iter().any(|warning| warning.starts_with("Script:"))
                || (script_text.is_some() && detail.script_text.is_none())
                || (detection_script_text.is_some() && detail.detection_script_text.is_none())
            {
                return Err(PackRestoreError::Message("Could not read the full live script.".into()));
            }
            Ok(script_content_equivalent(
                script_text.as_deref(),
                detection_script_text.as_deref(),
                remediation_script_text.as_deref(),
                detail.script_text.as_deref(),
                detail.detection_script_text.as_deref(),
                detail.remediation_script_text.as_deref(),
            ))
        }
        RestorePayload::Named { graph_kind, object, .. } if graph_kind == "assignmentFilter" => {
            let path = format!("{}/{}", crate::assignment_filters::FILTERS_PATH, urlencoding::encode(live_id));
            let live: Value = GraphClient::new().fetch(access_token, &path, "beta").await?;
            Ok(crate::assignment_filters::filters_equivalent(object, &live))
        }
        RestorePayload::Named { graph_kind, object, .. } if graph_kind == "policySet" => {
            let live = crate::policy_sets::fetch_policy_set(access_token, live_id).await?;
            Ok(crate::policy_sets::sets_equivalent(object, &live))
        }
        RestorePayload::Named {
            graph_kind, object, ..
        } => {
            let detail = fetch_graph_object_detail(access_token, graph_kind, live_id).await?;
            record_targets(&detail);
            if graph_kind == "compliancePolicy" {
                // The compliance settings PATCH cannot change scheduled actions.
                if let Some(actions) = object.get("scheduledActionsForRule") {
                    let live_actions = detail.extras.as_ref().and_then(|extras| extras.get("scheduledActions"));
                    if !actions.is_array() || live_actions.is_none_or(|live| {
                        strip_for_graph_create(live) != strip_for_graph_create(actions)
                    }) {
                        return Err(PackRestoreError::Message(
                            "Scheduled compliance actions differ or could not be verified. Restore can update policy settings only.".into(),
                        ));
                    }
                }
                let settings = |value: &Value| {
                    let mut cleaned = strip_for_graph_create(&strip_keys(value, NAMED_STRIP_KEYS));
                    if let Some(map) = cleaned.as_object_mut() {
                        for field in ["scheduledActionsForRule", "displayName", "description", "roleScopeTagIds"] {
                            map.remove(field);
                        }
                    }
                    cleaned
                };
                return Ok(settings(object) == settings(&detail.object));
            }
            Ok(named_object_equivalent(object, &detail.object))
        }
        RestorePayload::EndpointSecurity { .. } | RestorePayload::Defender { .. } => Ok(false),
    }
}

fn normalize_script_body(value: Option<&str>) -> String {
    value.unwrap_or("").replace("\r\n", "\n").trim().to_string()
}

fn script_content_equivalent(
    pack_script: Option<&str>,
    pack_detect: Option<&str>,
    pack_remediate: Option<&str>,
    live_script: Option<&str>,
    live_detect: Option<&str>,
    live_remediate: Option<&str>,
) -> bool {
    normalize_script_body(pack_script) == normalize_script_body(live_script)
        && normalize_script_body(pack_detect) == normalize_script_body(live_detect)
        && normalize_script_body(pack_remediate) == normalize_script_body(live_remediate)
}

fn setting_instance_for_compare(row: &Value) -> Value {
    let instance = row
        .get("settingInstance")
        .cloned()
        .unwrap_or_else(|| row.clone());
    strip_keys(&instance, COMPARE_STRIP_KEYS)
}

fn catalog_settings_equivalent(pack: &[Value], live: &[Value]) -> bool {
    let pack_map = settings_map_for_compare(pack);
    let live_map = settings_map_for_compare(live);
    pack_map == live_map
}

fn settings_map_for_compare(rows: &[Value]) -> BTreeMap<String, Value> {
    let mut map = BTreeMap::new();
    for (index, row) in rows.iter().enumerate() {
        let cleaned = setting_instance_for_compare(row);
        let id = cleaned
            .get("settingDefinitionId")
            .and_then(Value::as_str)
            .map(str::to_string)
            .unwrap_or_else(|| format!("#{index}"));
        map.insert(id, cleaned);
    }
    map
}


fn normalize_script_kind(kind: &str) -> String {
    kind.trim()
        .trim_start_matches("script:")
        .to_ascii_lowercase()
}

pub(crate) fn named_collection_path(graph_kind: &str) -> Result<&'static str, PackRestoreError> {
    Ok(match graph_kind {
        "autopilotProfile" => "/deviceManagement/windowsAutopilotDeploymentProfiles",
        "enrollmentConfiguration" => "/deviceManagement/deviceEnrollmentConfigurations",
        "compliancePolicy" => "/deviceManagement/deviceCompliancePolicies",
        "groupPolicyConfiguration" => "/deviceManagement/groupPolicyConfigurations",
        "deviceConfiguration" | "windowsUpdate:rings" => "/deviceManagement/deviceConfigurations",
        "windowsUpdate:feature" => "/deviceManagement/windowsFeatureUpdateProfiles",
        "windowsUpdate:quality" => "/deviceManagement/windowsQualityUpdateProfiles",
        "windowsUpdate:drivers" => "/deviceManagement/windowsDriverUpdateProfiles",
        "assignmentFilter" => crate::assignment_filters::FILTERS_PATH,
        "policySet" => crate::policy_sets::POLICY_SETS_PATH,
        other => {
            return Err(PackRestoreError::Message(format!(
                "Restore does not create {other} objects yet."
            )));
        }
    })
}

fn named_object_path(graph_kind: &str, id: &str) -> Result<String, PackRestoreError> {
    let enc = urlencoding::encode(id);
    Ok(format!("{}/{enc}", named_collection_path(graph_kind)?))
}

// Pausing, resuming and uninstalling updates are separate operator actions.
// A snapshot can record their status, but restoring policy settings must never replay them.
pub(crate) fn remove_ring_actions(value: &mut Value) {
    if let Some(map) = value.as_object_mut() {
        for key in [
            "qualityUpdatesPaused", "featureUpdatesPaused",
            "qualityUpdatesPauseStartDate", "featureUpdatesPauseStartDate",
            "qualityUpdatesPauseExpiryDateTime", "featureUpdatesPauseExpiryDateTime",
            "qualityUpdatesWillBeRolledBack", "featureUpdatesWillBeRolledBack",
        ] {
            map.remove(key);
        }
    }
}

fn named_settings(object: &Value) -> Value {
    let mut body = strip_for_graph_create(&strip_keys(object, NAMED_STRIP_KEYS));
    remove_ring_actions(&mut body);
    body
}

fn named_create_body(object: &Value, display_name: &str, description: Option<&str>) -> Value {
    let mut body = named_settings(object);
    if let Some(map) = body.as_object_mut() {
        map.insert("displayName".into(), Value::String(display_name.to_string()));
        if let Some(description) = description {
            map.insert("description".into(), Value::String(description.to_string()));
        }
    }
    body
}

fn named_object_equivalent(pack: &Value, live: &Value) -> bool {
    let mut current = named_settings(live);
    if pack.get("roleScopeTagIds").is_none() {
        if let Some(map) = current.as_object_mut() {
            map.remove("roleScopeTagIds");
        }
    }
    named_settings(pack) == current
}

async fn apply_add(
    access_token: &str,
    payload: &RestorePayload,
    exchange: Option<&ExchangeLive>,
) -> Result<String, PackRestoreError> {
    match payload {
        RestorePayload::Catalog {
            name,
            description,
            platform,
            platforms_raw,
            technologies_raw,
            template_id,
            template_family,
            settings,
            ..
        } => {
            let created = if let Some(template_id) = template_id.as_deref().map(str::trim).filter(|v| !v.is_empty())
            {
                create_policy_with_template(
                    access_token,
                    name,
                    description.as_deref(),
                    *platform,
                    template_id,
                    template_family.as_deref(),
                    settings,
                    platforms_raw.as_deref(),
                    technologies_raw.as_deref(),
                )
                .await?
            } else {
                create_policy_with_settings(
                    access_token,
                    name,
                    description.as_deref(),
                    *platform,
                    settings,
                )
                .await?
            };
            Ok(created.id)
        }
        RestorePayload::Script {
            kind,
            display_name,
            description,
            publisher,
            run_as_account,
            run_as_32_bit,
            enforce_signature_check,
            script_text,
            detection_script_text,
            remediation_script_text,
            ..
        } => {
            let created = create_tenant_script(
                access_token,
                CreateTenantScriptInput {
                    kind: normalize_script_kind(kind),
                    display_name: display_name.clone(),
                    description: description.clone(),
                    publisher: publisher.clone(),
                    run_as_account: run_as_account.clone(),
                    file_name: None,
                    script_text: script_text.clone(),
                    detection_script_text: detection_script_text.clone(),
                    remediation_script_text: remediation_script_text.clone(),
                    run_as_32_bit: *run_as_32_bit,
                    enforce_signature_check: *enforce_signature_check,
                },
            )
            .await?;
            Ok(created.id)
        }
        RestorePayload::Named { graph_kind, display_name, description, object, .. }
            if graph_kind == "assignmentFilter" =>
        {
            let mut body = crate::assignment_filters::filter_object(object);
            body["displayName"] = serde_json::json!(display_name);
            body["description"] = serde_json::json!(description.clone().unwrap_or_default());
            let created: Value = GraphClient::new()
                .post(access_token, crate::assignment_filters::FILTERS_PATH, "beta", &body)
                .await?;
            created["id"]
                .as_str()
                .map(str::to_string)
                .ok_or_else(|| PackRestoreError::Message("Graph created the filter but returned no id.".into()))
        }
        RestorePayload::Named { graph_kind, display_name, description, object, .. } if graph_kind == "policySet" => {
            let items = crate::policy_sets::remap_items(access_token, object).await.map_err(PackRestoreError::Message)?;
            let input = crate::policy_sets::PolicySetInput {
                id: None,
                expected_last_modified_date_time: None,
                display_name: display_name.clone(),
                description: description.clone().unwrap_or_default(),
                role_scope_tags: Vec::new(),
                items,
            };
            Ok(crate::policy_sets::save_policy_set(access_token, input).await?)
        }
        RestorePayload::Named {
            graph_kind,
            display_name,
            description,
            object,
            settings,
            ..
        } => {
            let body = if graph_kind == "groupPolicyConfiguration" {
                // Validate all definitions before creating the parent.
                crate::object_duplicate::definition_bodies(settings)?;
                let mut lean = serde_json::Map::new();
                lean.insert(
                    "displayName".into(),
                    Value::String(display_name.clone()),
                );
                if let Some(description) = description.as_deref() {
                    lean.insert("description".into(), Value::String(description.to_string()));
                }
                if let Some(tags) = object.get("roleScopeTagIds").cloned() {
                    lean.insert("roleScopeTagIds".into(), tags);
                }
                Value::Object(lean)
            } else if graph_kind == "autopilotProfile" {
                let created = crate::autopilot_profiles::create_autopilot_profile_from_export(
                    access_token,
                    object,
                    display_name,
                    description.as_deref(),
                )
                .await?;
                return Ok(created.id);
            } else {
                named_create_body(object, display_name, description.as_deref())
            };
            let created: Value = GraphClient::new()
                .post(
                    access_token,
                    named_collection_path(graph_kind)?,
                    "beta",
                    &body,
                )
                .await?;
            let id = created
                .get("id")
                .and_then(Value::as_str)
                .map(str::to_string)
                .ok_or_else(|| {
                    PackRestoreError::Message(format!(
                        "Graph create for {display_name} returned no id."
                    ))
                })?;
            if graph_kind == "groupPolicyConfiguration" && !settings.is_empty() {
                copy_gpo_definition_values(access_token, &id, settings).await
                    .map_err(|source| PackRestoreError::Definitions { live_id: id.clone(), source })?;
            }
            Ok(id)
        }
        RestorePayload::EndpointSecurity {
            display_name,
            description,
            template_id,
            settings,
            ..
        } => {
            let template_id = template_id.trim();
            if template_id.is_empty() {
                return Err(PackRestoreError::Message(
                    "Endpoint security intent is missing templateId.".into(),
                ));
            }
            let mut settings_delta = settings.clone();
            for row in &mut settings_delta {
                strip_setting_definitions(row);
            }
            let mut body = serde_json::Map::new();
            body.insert(
                "displayName".into(),
                Value::String(display_name.clone()),
            );
            if let Some(description) = description.as_deref() {
                body.insert("description".into(), Value::String(description.to_string()));
            }
            body.insert("settingsDelta".into(), Value::Array(settings_delta));
            let path = format!(
                "/deviceManagement/templates/{}/createInstance",
                urlencoding::encode(template_id)
            );
            let created: Value = GraphClient::new()
                .post(access_token, &path, "beta", &Value::Object(body))
                .await?;
            created
                .get("id")
                .and_then(Value::as_str)
                .map(str::to_string)
                .ok_or_else(|| {
                    PackRestoreError::Message(format!(
                        "Graph createInstance for {display_name} returned no id."
                    ))
                })
        }
        RestorePayload::Defender { kind, object, .. } => {
            let exchange = exchange.ok_or_else(|| PackRestoreError::Message(admin_required(kind)))?;
            let (token, tenant_id) = exchange.auth(kind)?;
            let result = crate::exchange_write::exchange_create(token, tenant_id, kind, object, false).await;
            Ok(exchange_outcome(result)?.id.unwrap_or_default())
        }
    }
}

async fn apply_update(
    access_token: &str,
    payload: &RestorePayload,
    live_id: &str,
    exchange: Option<&ExchangeLive>,
) -> Result<(), PackRestoreError> {
    match payload {
        RestorePayload::Catalog { settings, .. } => {
            replace_catalog_policy_settings(access_token, live_id, settings).await?;
            Ok(())
        }
        RestorePayload::Script {
            kind,
            display_name,
            description,
            publisher,
            run_as_account,
            run_as_32_bit,
            enforce_signature_check,
            script_text,
            detection_script_text,
            remediation_script_text,
            ..
        } => {
            update_script_content(
                access_token,
                &UpdateScriptContentInput {
                    kind: normalize_script_kind(kind),
                    id: live_id.to_string(),
                    display_name: Some(display_name.clone()),
                    description: description.clone(),
                    publisher: publisher.clone(),
                    run_as_account: run_as_account.clone(),
                    run_as_32_bit: *run_as_32_bit,
                    enforce_signature_check: *enforce_signature_check,
                    script_text: script_text.clone(),
                    detection_script_text: detection_script_text.clone(),
                    remediation_script_text: remediation_script_text.clone(),
                },
            )
            .await?;
            Ok(())
        }
        RestorePayload::Named { graph_kind, object, .. } if graph_kind == "assignmentFilter" => {
            let path = format!("{}/{}", crate::assignment_filters::FILTERS_PATH, urlencoding::encode(live_id));
            let client = GraphClient::new();
            let live: Value = client.fetch(access_token, &path, "beta").await?;
            let body = crate::assignment_filters::filter_update_body(object, &live).map_err(PackRestoreError::Message)?;
            client.patch_no_content(access_token, &path, "beta", &body).await?;
            Ok(())
        }
        RestorePayload::Named { graph_kind, display_name, description, object, .. } if graph_kind == "policySet" => {
            let items = crate::policy_sets::remap_items(access_token, object).await.map_err(PackRestoreError::Message)?;
            let input = crate::policy_sets::PolicySetInput {
                id: Some(live_id.to_string()),
                expected_last_modified_date_time: None,
                display_name: display_name.clone(),
                description: description.clone().unwrap_or_default(),
                role_scope_tags: Vec::new(),
                items,
            };
            crate::policy_sets::save_policy_set(access_token, input).await?;
            Ok(())
        }
        RestorePayload::Named { graph_kind, object, .. } if graph_kind == "compliancePolicy" => {
            crate::compliance_policy::update_compliance_policy(
                access_token,
                crate::compliance_policy::UpdateCompliancePolicyInput {
                    id: live_id.into(),
                    odata_type: object["@odata.type"].as_str().unwrap_or_default().into(),
                    settings: strip_for_graph_create(&strip_keys(object, NAMED_STRIP_KEYS))
                        .as_object().cloned().unwrap_or_default(),
                },
            ).await?;
            Ok(())
        }
        RestorePayload::Named {
            graph_kind,
            display_name,
            description,
            object,
            ..
        } => {
            let body = named_create_body(object, display_name, description.as_deref());
            GraphClient::new()
                .patch_no_content(
                    access_token,
                    &named_object_path(graph_kind, live_id)?,
                    "beta",
                    &body,
                )
                .await?;
            Ok(())
        }
        RestorePayload::EndpointSecurity { .. } => Err(PackRestoreError::Message(
            "Endpoint security intents cannot be updated in place from restore.".into(),
        )),
        RestorePayload::Defender { kind, object, .. } => {
            let exchange = exchange.ok_or_else(|| PackRestoreError::Message(admin_required(kind)))?;
            let (token, tenant_id) = exchange.auth(kind)?;
            let mut live = exchange.row(kind, live_id).cloned().ok_or_else(|| {
                PackRestoreError::Message(format!("{live_id} was not found in {}.", admin_service(kind)))
            })?;
            // Label policy locations read back as display names; removing one needs its address.
            if kind == "purview:labelPolicy" {
                crate::purview::resolve_label_policy_names(access_token, &mut live, object)
                    .await
                    .map_err(PackRestoreError::Message)?;
            }
            let result = crate::exchange_write::exchange_update(token, tenant_id, kind, &live, &defender_settings(object), false).await;
            exchange_outcome(result).map(|_| ())
        }
    }
}

fn load_restore_payloads(pack_root: &Path) -> Result<Vec<RestorePayload>, PackRestoreError> {
    if !pack_root.is_dir() {
        return Err(PackRestoreError::Message(format!(
            "Pack folder missing: {}",
            pack_root.display()
        )));
    }
    let mut files = Vec::new();
    collect_files(pack_root, pack_root, &mut files)?;

    let mut catalog = Vec::new();
    let mut script_pieces: BTreeMap<String, ScriptPieces> = BTreeMap::new();

    for path in files {
        let rel = rel_path(pack_root, &path);
        let ext = path
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        if ext == "json" {
            let text = fs::read_to_string(&path)?;
            let value: Value = serde_json::from_str(text.trim_start_matches('\u{FEFF}'))?;
            if let Some(payload) = defender_payload_from_value(&value, &rel)? {
                catalog.push(payload);
            } else if let Some(payload) = catalog_payload_from_value(&value, &path, &rel)? {
                catalog.push(payload);
            } else if let Some(payload) = endpoint_security_payload_from_value(&value, &path, &rel)? {
                catalog.push(payload);
            } else if let Some(payload) = named_payload_from_value(&value, &path, &rel)? {
                catalog.push(payload);
            }
            continue;
        }
        if matches!(ext.as_str(), "ps1" | "sh") {
            if let Some((group_key, piece)) = load_script_piece(&path, &rel)? {
                script_pieces.entry(group_key).or_default().push(piece);
            }
        }
    }

    let mut out = catalog;
    for (key, pieces) in script_pieces {
        let mut roles = BTreeSet::new();
        for piece in &pieces.pieces {
            if piece.assignments != pieces.pieces[0].assignments {
                return Err(PackRestoreError::Message(format!("Conflicting assignment records for {key}. Export the script pair again.")));
            }
            let role = match piece.role {
                ScriptRole::Detect => "detect",
                ScriptRole::Remediate => "remediate",
                ScriptRole::Body => "body",
            };
            if !roles.insert(role) {
                return Err(PackRestoreError::Message(format!("Duplicate script {role} for {key}.")));
            }
        }
        let payload = merge_script_pieces(pieces).ok_or_else(|| PackRestoreError::Message(
            format!("Incomplete script {key}. Check the detection script and content before restoring.")
        ))?;
        out.push(payload);
    }
    out.sort_by(|a, b| {
        a.kind_label()
            .cmp(b.kind_label())
            .then_with(|| a.display_name().to_ascii_lowercase().cmp(&b.display_name().to_ascii_lowercase()))
    });
    Ok(out)
}

fn collect_files(root: &Path, dir: &Path, out: &mut Vec<PathBuf>) -> Result<(), PackRestoreError> {
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_ascii_lowercase();
        if name.starts_with('.') {
            continue;
        }
        if path.is_dir() {
            if name == "baselines" || name == "kits" || name == "third-party" || name == ".git" {
                continue;
            }
            collect_files(root, &path, out)?;
            continue;
        }
        out.push(path);
    }
    Ok(())
}

fn rel_path(root: &Path, path: &Path) -> String {
    path.strip_prefix(root)
        .unwrap_or(path)
        .to_string_lossy()
        .replace('\\', "/")
}

fn checked_settings<'a>(value: &'a Value, rel: &str) -> Result<&'a [Value], PackRestoreError> {
    let settings = value["settings"].as_array().ok_or_else(|| PackRestoreError::Message(
        format!("{rel} has no complete settings collection. Export the object again.")
    ))?;
    let legacy_limit = settings.len() == 1000 && value["axisExport"]["completeCollections"] != true;
    if legacy_limit || value.get("settings@odata.nextLink").is_some()
        || [value.get("settingCount"), value.get("settings@odata.count"), value.pointer("/object/settingCount")]
            .into_iter().flatten().any(|count| count.as_u64() != Some(settings.len() as u64))
        || settings.iter().any(|row| !row.is_object())
    {
        return Err(PackRestoreError::Message(format!(
            "{rel} may contain an incomplete settings collection. Export the object again."
        )));
    }
    Ok(settings)
}

fn catalog_payload_from_value(
    value: &Value,
    path: &Path,
    rel: &str,
) -> Result<Option<RestorePayload>, PackRestoreError> {
    let axis_kind = value
        .pointer("/axisExport/kind")
        .and_then(Value::as_str)
        .unwrap_or("");
    if !axis_kind.is_empty() && axis_kind != "catalogPolicy" {
        // Other JSON types (compliance / ES / GPO etc.) — handled elsewhere.
        return Ok(None);
    }
    if !rel.to_ascii_lowercase().contains("/policies/") && axis_kind != "catalogPolicy" {
        return Ok(None);
    }
    if axis_kind.is_empty() && (value.get("settings").is_none()
        || value["@odata.type"].as_str().and_then(named_kinds_from_odata_type).is_some())
    {
        return Ok(None);
    }
    let settings = checked_settings(value, rel)?.to_vec();
    if settings.is_empty() {
        return Err(PackRestoreError::Message(format!("{rel} has no Settings Catalog instances.")));
    }
    crate::settings_catalog::validate_setting_collection(&settings)?;

    let name = value
        .get("name")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| {
            path.file_stem()
                .map(|s| s.to_string_lossy().into_owned())
                .unwrap_or_else(|| "Imported policy".into())
        });
    let description = value
        .get("description")
        .and_then(Value::as_str)
        .map(str::to_string);
    let platforms_raw = value
        .get("platforms")
        .and_then(Value::as_str)
        .map(str::to_string);
    let technologies_raw = value
        .get("technologies")
        .and_then(Value::as_str)
        .map(str::to_string);
    let platform = SettingsCatalogPlatform::parse(platforms_raw.as_deref().unwrap_or("windows"));
    let template_id = value
        .pointer("/templateReference/templateId")
        .and_then(Value::as_str)
        .map(str::to_string);
    let template_family = value
        .pointer("/templateReference/templateFamily")
        .and_then(Value::as_str)
        .map(str::to_string);
    let source_id = value
        .pointer("/axisExport/sourceId")
        .and_then(Value::as_str)
        .or_else(|| if axis_kind.is_empty() { value["id"].as_str() } else { None })
        .map(str::to_string);

    Ok(Some(RestorePayload::Catalog {
        name,
        description,
        platform,
        platforms_raw,
        technologies_raw,
        template_id,
        template_family,
        settings,
        source_id,
        rel_paths: vec![rel.to_string()],
        assignments: captured_assignments(value),
    }))
}

fn named_graph_kind_for_axis(axis_kind: &str) -> Option<&'static str> {
    match axis_kind {
        "enrollment-autopilot" | "autopilotProfile" => Some("autopilotProfile"),
        "enrollmentConfiguration" => Some("enrollmentConfiguration"),
        "compliancePolicy" => Some("compliancePolicy"),
        "group-policy" | "groupPolicyConfiguration" => Some("groupPolicyConfiguration"),
        "windowsUpdate:rings" => Some("windowsUpdate:rings"),
        "windowsUpdate:feature" => Some("windowsUpdate:feature"),
        "windowsUpdate:quality" => Some("windowsUpdate:quality"),
        "windowsUpdate:drivers" => Some("windowsUpdate:drivers"),
        "assignmentFilter" => Some("assignmentFilter"),
        "policySet" => Some("policySet"),
        _ => None,
    }
}

/// Map a live Graph `@odata.type` (Axis Export / inspector JSON) to pack restore kinds.
fn named_kinds_from_odata_type(odata: &str) -> Option<(&'static str, &'static str)> {
    let lower = odata.trim().trim_start_matches('#').to_ascii_lowercase();
    if lower.contains("windowsautopilotdeploymentprofile") {
        return Some(("autopilotProfile", "enrollment-autopilot"));
    }
    if lower.contains("grouppolicyconfiguration") {
        return Some(("groupPolicyConfiguration", "group-policy"));
    }
    if lower.contains("compliancepolicy") {
        return Some(("compliancePolicy", "compliancePolicy"));
    }
    if lower.contains("windowsupdateforbusinessconfiguration") {
        return Some(("windowsUpdate:rings", "windowsUpdate:rings"));
    }
    if lower.contains("windowsfeatureupdateprofile") {
        return Some(("windowsUpdate:feature", "windowsUpdate:feature"));
    }
    if lower.contains("windowsqualityupdateprofile") {
        return Some(("windowsUpdate:quality", "windowsUpdate:quality"));
    }
    if lower.contains("windowsdriverupdateprofile") {
        return Some(("windowsUpdate:drivers", "windowsUpdate:drivers"));
    }
    if lower.ends_with("assignmentfilter") {
        return Some(("assignmentFilter", "assignmentFilter"));
    }
    if lower.ends_with(".policyset") {
        return Some(("policySet", "policySet"));
    }
    if lower.contains("deviceenrollment") && lower.contains("configuration") {
        return Some(("enrollmentConfiguration", "enrollmentConfiguration"));
    }
    None
}


fn endpoint_security_payload_from_value(
    value: &Value,
    path: &Path,
    rel: &str,
) -> Result<Option<RestorePayload>, PackRestoreError> {
    let axis_kind = value
        .pointer("/axisExport/kind")
        .and_then(Value::as_str)
        .map(str::trim)
        .unwrap_or("");
    if axis_kind != "endpointSecurityIntent" {
        return Ok(None);
    }
    let template_id = value
        .get("templateId")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(str::to_string)
        .unwrap_or_default();
    if template_id.is_empty() {
        return Ok(None);
    }
    let display_name = value
        .get("displayName")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| {
            path.file_stem()
                .map(|s| s.to_string_lossy().into_owned())
                .unwrap_or_else(|| "Imported intent".into())
        });
    let description = value
        .get("description")
        .and_then(Value::as_str)
        .map(str::to_string);
    let settings = checked_settings(value, rel)?.to_vec();
    let source_id = value
        .pointer("/axisExport/sourceId")
        .and_then(Value::as_str)
        .map(str::to_string);

    Ok(Some(RestorePayload::EndpointSecurity {
        display_name,
        description,
        template_id,
        settings,
        source_id,
        rel_paths: vec![rel.to_string()],
        assignments: captured_assignments(value),
    }))
}

/// `{axisExport: {kind: "mdo:…"}, object}` written by the tenant pack export.
fn defender_payload_from_value(value: &Value, rel: &str) -> Result<Option<RestorePayload>, PackRestoreError> {
    let Some(kind) = value
        .pointer("/axisExport/kind")
        .and_then(Value::as_str)
        .filter(|kind| kind.starts_with("mdo:") || kind.starts_with("purview:"))
    else {
        return Ok(None);
    };
    let Some(object) = value.get("object").filter(|object| object.is_object()) else {
        return Ok(None);
    };
    Ok(Some(RestorePayload::Defender {
        kind: kind.to_string(),
        name: crate::exchange_write::pack_name(kind, object),
        object: object.clone(),
        source_id: value
            .pointer("/axisExport/sourceId")
            .and_then(Value::as_str)
            .filter(|id| !id.is_empty())
            .map(str::to_string),
        rel_paths: vec![rel.to_string()],
    }))
}


fn named_payload_from_value(
    value: &Value,
    path: &Path,
    rel: &str,
) -> Result<Option<RestorePayload>, PackRestoreError> {
    if let Some(payload) = named_payload_from_pack_document(value, path, rel)? {
        return Ok(Some(payload));
    }
    let result = named_payload_from_graph_export(value, path, rel);
    if matches!(&result, Some(RestorePayload::Named { graph_kind, .. }) if graph_kind == "groupPolicyConfiguration") {
        checked_settings(value, rel)?;
    }
    Ok(result)
}

fn named_payload_from_pack_document(
    value: &Value,
    path: &Path,
    rel: &str,
) -> Result<Option<RestorePayload>, PackRestoreError> {
    let Some(object) = value.get("object").filter(|v| v.is_object()).cloned() else {
        return Ok(None);
    };
    let axis = value.get("axisExport");
    let axis_kind = axis
        .and_then(|a| a.get("kind"))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .unwrap_or("")
        .to_string();
    if axis_kind.is_empty() {
        return Ok(None);
    }
    let Some(graph_kind) = named_graph_kind_for_axis(&axis_kind) else {
        return Ok(None);
    };
    if graph_kind == "groupPolicyConfiguration" {
        checked_settings(value, rel)?;
    }
    Ok(Some(named_payload_parts(
        graph_kind,
        &axis_kind,
        object,
        value.get("settings"),
        axis.and_then(|a| a.get("sourceId")).and_then(Value::as_str),
        path,
        rel,
        captured_assignments(value),
    )))
}

/// Axis inspector **Export** copies the live Graph object (+ optional settings/extras),
/// not an `axisExport` pack wrapper. Accept that shape for one-off import.
pub(crate) fn named_graph_export_kinds(value: &Value) -> Option<(&'static str, &'static str)> {
    // Graph rows for filters and policy sets carry no @odata.type; `roleScopeTags` (not
    // `roleScopeTagIds`) is only on policy sets.
    let odata = value.get("@odata.type").and_then(Value::as_str).or_else(|| {
        value
            .get("assignmentFilterManagementType")
            .map(|_| "#microsoft.graph.deviceAndAppManagementAssignmentFilter")
            .or_else(|| value.pointer("/items/0/@odata.type").or_else(|| value.pointer("/extras/items/0/@odata.type"))
                .and_then(Value::as_str).filter(|t| t.ends_with("PolicySetItem")).map(|_| "#microsoft.graph.policySet"))
            .or_else(|| value.get("roleScopeTags").map(|_| "#microsoft.graph.policySet"))
    })?;
    named_kinds_from_odata_type(odata)
}

fn named_payload_from_graph_export(
    value: &Value,
    path: &Path,
    rel: &str,
) -> Option<RestorePayload> {
    let (graph_kind, axis_kind) = named_graph_export_kinds(value)?;
    let mut object = value.clone();
    let settings = object
        .as_object_mut()
        .and_then(|map| map.remove("settings"));
    if let Some(map) = object.as_object_mut() {
        map.remove("extras");
        map.remove("scriptText");
        map.remove("detectionScriptText");
        map.remove("remediationScriptText");
        map.remove("assignments");
    }
    // Policy set: the inspector export keeps items under extras.
    if graph_kind == "policySet" && object.get("items").is_none() {
        if let (Some(items), Some(map)) = (value.pointer("/extras/items"), object.as_object_mut()) {
            map.insert("items".into(), items.clone());
        }
    }
    // Compliance: inspector stores scheduled actions under extras.
    if graph_kind == "compliancePolicy" {
        if let Some(actions) = value.pointer("/extras/scheduledActions") {
            if let Some(map) = object.as_object_mut() {
                map.insert("scheduledActionsForRule".into(), actions.clone());
            }
        }
    }
    Some(named_payload_parts(
        graph_kind,
        axis_kind,
        object,
        settings.as_ref(),
        value.get("id").and_then(Value::as_str),
        path,
        rel,
        None,
    ))
}

fn named_payload_parts(
    graph_kind: &str,
    axis_kind: &str,
    object: Value,
    settings: Option<&Value>,
    source_id: Option<&str>,
    path: &Path,
    rel: &str,
    assignments: Option<Value>,
) -> RestorePayload {
    let display_name = object
        .get("displayName")
        .or_else(|| object.get("name"))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| {
            path.file_stem()
                .map(|s| s.to_string_lossy().into_owned())
                .unwrap_or_else(|| "Imported object".into())
        });
    let description = object
        .get("description")
        .and_then(Value::as_str)
        .map(str::to_string);
    let settings = settings
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    RestorePayload::Named {
        graph_kind: graph_kind.to_string(),
        axis_kind: axis_kind.to_string(),
        display_name,
        description,
        source_id: source_id.map(str::to_string),
        object,
        settings,
        rel_paths: vec![rel.to_string()],
        assignments,
    }
}

fn restore_payload_from_json_document(
    document: &Value,
) -> Result<RestorePayload, PackRestoreError> {
    let path = Path::new("import.json");
    // Prefer a policies-shaped rel so catalog detection matches pack-folder heuristics.
    if let Some(payload) = catalog_payload_from_value(document, path, "windows/policies/import.json")?
    {
        return Ok(payload);
    }
    if let Some(payload) = endpoint_security_payload_from_value(document, path, "import.json")? {
        return Ok(payload);
    }
    if let Some(payload) = named_payload_from_value(document, path, "import.json")? {
        return Ok(payload);
    }
    Err(PackRestoreError::Message(
        "Document is not a supported pack export or Graph Export JSON (catalog, endpoint security, Autopilot, compliance, GPO, Windows Update, assignment filter, or policy set)."
            .into(),
    ))
}

fn restore_payload_from_script_text(text: &str) -> Result<RestorePayload, PackRestoreError> {
    let path = Path::new("import.ps1");
    let rel = "import.ps1";
    let Some((_group_key, piece)) = parse_script_piece_text(text, path, rel)? else {
        return Err(PackRestoreError::Message(
            "Script text could not be parsed as an @axis-pack script.".into(),
        ));
    };
    merge_script_pieces(ScriptPieces {
        pieces: vec![piece],
    })
    .ok_or_else(|| {
        PackRestoreError::Message("Script text is empty or incomplete for create.".into())
    })
}

pub async fn preview_policy_set_import(access_token: &str, document: &Value) -> Result<usize, String> {
    match restore_payload_from_json_document(document).map_err(|error| error.to_string())? {
        RestorePayload::Named { graph_kind, object, .. } if graph_kind == "policySet" => {
            crate::policy_sets::remap_items(access_token, &object).await.map(|items| items.len())
        }
        _ => Err("Choose a policy set export with its items.".into()),
    }
}

/// Create a tenant object from an in-memory pack JSON export document.
pub async fn import_pack_json_document(
    access_token: &str,
    document: &Value,
    display_name: Option<&str>,
    description: Option<&str>,
) -> Result<PackImportResult, PackRestoreError> {
    let payload =
        restore_payload_from_json_document(document)?.with_display_overrides(display_name, description);
    let id = apply_add(access_token, &payload, None).await?;
    Ok(PackImportResult {
        id,
        kind: payload.kind_label().to_string(),
        display_name: payload.display_name().to_string(),
    })
}

/// Create a tenant script from in-memory `@axis-pack` script text.
pub async fn import_pack_script_text(
    access_token: &str,
    text: &str,
    display_name: Option<&str>,
    description: Option<&str>,
) -> Result<PackImportResult, PackRestoreError> {
    let payload =
        restore_payload_from_script_text(text)?.with_display_overrides(display_name, description);
    let id = apply_add(access_token, &payload, None).await?;
    Ok(PackImportResult {
        id,
        kind: payload.kind_label().to_string(),
        display_name: payload.display_name().to_string(),
    })
}

#[derive(Default)]
struct ScriptPieces {
    pieces: Vec<ScriptPiece>,
}

impl ScriptPieces {
    fn push(&mut self, piece: ScriptPiece) {
        self.pieces.push(piece);
    }
}

struct ScriptPiece {
    kind: String,
    role: ScriptRole,
    has_remediation: Option<bool>,
    display_name: String,
    description: Option<String>,
    publisher: Option<String>,
    run_as_account: Option<String>,
    run_as_32_bit: Option<bool>,
    enforce_signature_check: Option<bool>,
    body: String,
    source_id: Option<String>,
    rel_path: String,
    assignments: Option<Value>,
}

#[derive(Clone, Copy)]
pub(crate) enum ScriptRole {
    Body,
    Detect,
    Remediate,
}

fn load_script_piece(
    path: &Path,
    rel: &str,
) -> Result<Option<(String, ScriptPiece)>, PackRestoreError> {
    let text = fs::read_to_string(path)?;
    parse_script_piece_text(&text, path, rel)
}

pub(crate) fn script_identity(
    meta: Option<&Value>,
    path: &Path,
    rel: &str,
) -> (&'static str, Option<String>, String, ScriptRole) {
    let kind_raw = meta
        .and_then(|m| m.get("kind"))
        .and_then(Value::as_str)
        .unwrap_or("");
    let kind = if kind_raw.is_empty() {
        if rel.contains("/scripts/remediation/") {
            "script:remediation"
        } else if rel.contains("/scripts/compliance/") {
            "script:compliance"
        } else if path.extension().and_then(|e| e.to_str()) == Some("sh") {
            "script:platform-shell"
        } else {
            "script:platform-powershell"
        }
    } else {
        kind_raw
    };
    let stem = path.file_stem().and_then(|s| s.to_str()).unwrap_or("Imported script");
    let role = match kind {
        "script:remediation-remediate" => ScriptRole::Remediate,
        "script:remediation-detect" => ScriptRole::Detect,
        "script:remediation" | "remediation" if stem.ends_with("-remediate") => ScriptRole::Remediate,
        "script:remediation" | "remediation" => ScriptRole::Detect,
        _ => ScriptRole::Body,
    };

    let display_name = meta
        .and_then(|m| m.get("displayName"))
        .and_then(Value::as_str)
        .map(str::to_string)
        .unwrap_or_else(|| match role {
            ScriptRole::Detect => stem.strip_suffix("-detect").unwrap_or(stem).to_string(),
            ScriptRole::Remediate => stem.strip_suffix("-remediate").unwrap_or(stem).to_string(),
            ScriptRole::Body => stem.to_string(),
        });
    let source_id = meta
        .and_then(|m| m.get("sourceId"))
        .and_then(Value::as_str)
        .map(str::to_string);
    let group_kind = if kind.contains("remediation") {
        "script:remediation"
    } else if kind.contains("compliance") {
        "script:compliance"
    } else if kind.contains("shell") {
        "script:platform-shell"
    } else {
        "script:platform-powershell"
    };
    (group_kind, source_id, display_name, role)
}

fn parse_script_piece_text(
    text: &str,
    path: &Path,
    rel: &str,
) -> Result<Option<(String, ScriptPiece)>, PackRestoreError> {
    let (meta, body) = split_axis_pack_script(text)
        .map_err(|reason| PackRestoreError::Message(format!("{rel}: {reason}")))?;
    let (group_kind, source_id, display_name, role) = script_identity(meta.as_ref(), path, rel);
    let group_key = identity_key(group_kind, source_id.as_deref(), &display_name);

    Ok(Some((
        group_key,
        ScriptPiece {
            kind: group_kind.to_string(),
            role,
            has_remediation: meta.as_ref().and_then(|m| m["hasRemediation"].as_bool()),
            display_name,
            description: meta
                .as_ref()
                .and_then(|m| m.get("description"))
                .and_then(Value::as_str)
                .map(str::to_string),
            publisher: meta
                .as_ref()
                .and_then(|m| m.get("publisher"))
                .and_then(Value::as_str)
                .map(str::to_string),
            run_as_account: meta
                .as_ref()
                .and_then(|m| m.get("runAsAccount"))
                .and_then(Value::as_str)
                .map(str::to_string),
            run_as_32_bit: meta.as_ref().and_then(|m| m.get("runAs32Bit")).and_then(Value::as_bool),
            enforce_signature_check: meta
                .as_ref()
                .and_then(|m| m.get("enforceSignatureCheck"))
                .and_then(Value::as_bool),
            body: body.replace("\r\n", "\n").trim().to_string(),
            source_id,
            rel_path: rel.to_string(),
            assignments: meta.as_ref().and_then(captured_assignments),
        },
    )))
}

fn merge_script_pieces(pieces: ScriptPieces) -> Option<RestorePayload> {
    if pieces.pieces.is_empty() {
        return None;
    }
    let first = &pieces.pieces[0];
    let kind = first.kind.clone();
    let display_name = first.display_name.clone();
    let source_id = pieces
        .pieces
        .iter()
        .find_map(|p| p.source_id.clone())
        .or_else(|| first.source_id.clone());
    let mut detection = None;
    let mut remediation = None;
    let mut body = None;
    let mut rel_paths = Vec::new();
    let assignments = pieces
        .pieces
        .iter()
        .find_map(|piece| piece.assignments.clone());
    for piece in &pieces.pieces {
        rel_paths.push(piece.rel_path.clone());
        match piece.role {
            ScriptRole::Detect => detection = Some(piece.body.clone()),
            ScriptRole::Remediate => remediation = Some(piece.body.clone()),
            ScriptRole::Body => body = Some(piece.body.clone()),
        }
    }
    if kind.contains("remediation") {
        let has_body = remediation.as_deref().is_some_and(|text| !text.trim().is_empty());
        if pieces.pieces.iter().any(|piece| piece.has_remediation.is_some_and(|expected| expected != has_body)) {
            return None;
        }
        let detection = detection.or(body.clone()).unwrap_or_default();
        if detection.trim().is_empty() {
            return None;
        }
        Some(RestorePayload::Script {
            kind,
            display_name,
            description: first.description.clone(),
            publisher: first.publisher.clone(),
            run_as_account: first.run_as_account.clone(),
            run_as_32_bit: first.run_as_32_bit,
            enforce_signature_check: first.enforce_signature_check,
            script_text: None,
            detection_script_text: Some(detection),
            remediation_script_text: Some(remediation.unwrap_or_default()),
            source_id,
            rel_paths,
            assignments: assignments.clone(),
        })
    } else if kind.contains("compliance") {
        let detection = detection.or(body).unwrap_or_default();
        if detection.trim().is_empty() {
            return None;
        }
        Some(RestorePayload::Script {
            kind,
            display_name,
            description: first.description.clone(),
            publisher: first.publisher.clone(),
            run_as_account: first.run_as_account.clone(),
            run_as_32_bit: first.run_as_32_bit,
            enforce_signature_check: first.enforce_signature_check,
            script_text: None,
            detection_script_text: Some(detection),
            remediation_script_text: None,
            source_id,
            rel_paths,
            assignments: assignments.clone(),
        })
    } else {
        let script_text = body.or(detection).unwrap_or_default();
        if script_text.trim().is_empty() {
            return None;
        }
        Some(RestorePayload::Script {
            kind,
            display_name,
            description: first.description.clone(),
            publisher: first.publisher.clone(),
            run_as_account: first.run_as_account.clone(),
            run_as_32_bit: first.run_as_32_bit,
            enforce_signature_check: first.enforce_signature_check,
            script_text: Some(script_text),
            detection_script_text: None,
            remediation_script_text: None,
            source_id,
            rel_paths,
            assignments,
        })
    }
}

pub(crate) fn split_axis_pack_script(text: &str) -> Result<(Option<Value>, &str), String> {
    let text = text.trim_start_matches('\u{FEFF}');
    let first = text.trim_start();
    let Some(header) = first.strip_prefix("# @axis-pack") else {
        return Ok((None, text));
    };
    let (metadata, body) = header.split_once('\n').unwrap_or((header, ""));
    let meta: Value = serde_json::from_str(metadata.trim())
        .map_err(|error| format!("Unreadable Axis script header. {error}"))?;
    let kind = meta["kind"].as_str().ok_or_else(|| "Axis script header has no kind.".to_string())?;
    if !matches!(canonical_kind(kind), "script:remediation" | "script:compliance" | "script:platform-powershell" | "script:platform-shell") {
        return Err(format!("Unknown script kind {kind}."));
    }
    Ok((Some(meta), body))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use uuid::Uuid;

    fn write_file(root: &Path, rel: &str, contents: &str) {
        let path = join_pack_rel(root, rel);
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).unwrap();
        }
        fs::write(path, contents).unwrap();
    }

    #[test]
    fn kit_apply_preview_splits_supported_and_unsupported() {
        let root = std::env::temp_dir().join(format!("axis-kit-apply-{}", Uuid::new_v4()));
        fs::create_dir_all(&root).unwrap();
        write_file(
            &root,
            "windows/policies/demo.json",
            &json!({
                "name": "Demo Catalog",
                "platforms": "windows10",
                "technologies": "mdm",
                "settings": [{
                    "@odata.type": "#microsoft.graph.deviceManagementConfigurationSetting",
                    "settingInstance": {
                        "@odata.type": "#microsoft.graph.deviceManagementConfigurationChoiceSettingInstance",
                        "settingDefinitionId": "device_vendor_msft_demo",
                        "choiceSettingValue": { "value": "device_vendor_msft_demo_1", "children": [] }
                    }
                }],
                "axisExport": { "kind": "catalogPolicy" }
            })
            .to_string(),
        );
        write_file(
            &root,
            "windows/scripts/platform/Hello.ps1",
            "# @axis-pack {\"displayName\":\"Hello\",\"kind\":\"platform-powershell\"}\nWrite-Host hi\n",
        );
        write_file(
            &root,
            "windows/compliance/placeholder.json",
            &json!({ "name": "Compliance placeholder", "axisExport": { "kind": "compliancePolicy" } }).to_string(),
        );
        write_file(
            &root,
            "kits/basic.json",
            &json!({
                "id": "basic",
                "name": "Basic",
                "includes": [
                    "windows/policies/demo.json",
                    "windows/scripts/platform/Hello.ps1",
                    "windows/compliance/placeholder.json",
                    "windows/missing/nope.json"
                ]
            })
            .to_string(),
        );

        let (keys, unsupported) = kit_apply_selection_preview(&root, "kits/basic.json").unwrap();
        assert_eq!(keys.len(), 2, "expected catalog + script payloads, got {keys:?}");
        assert_eq!(unsupported.len(), 2);
        assert!(unsupported.iter().any(|row| row.display_name.contains("compliance")));
        assert!(unsupported.iter().any(|row| {
            row.display_name.contains("missing")
                && row
                    .message
                    .as_deref()
                    .unwrap_or("")
                    .contains("missing")
        }));
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn kit_apply_preview_empty_includes() {
        let root = std::env::temp_dir().join(format!("axis-kit-apply-empty-{}", Uuid::new_v4()));
        fs::create_dir_all(&root).unwrap();
        write_file(
            &root,
            "kits/empty.json",
            &json!({ "id": "empty", "name": "Empty", "includes": [] }).to_string(),
        );
        let (keys, unsupported) = kit_apply_selection_preview(&root, "kits/empty.json").unwrap();
        assert!(keys.is_empty());
        assert!(unsupported.is_empty());
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn catalog_settings_compare_ignores_odata_noise() {
        let pack = vec![json!({
            "settingInstance": {
                "@odata.type": "#microsoft.graph.deviceManagementConfigurationChoiceSettingInstance",
                "settingDefinitionId": "device_vendor_msft_demo",
                "choiceSettingValue": {
                    "value": "device_vendor_msft_demo_1",
                    "children": []
                }
            }
        })];
        let live = vec![json!({
            "id": "0",
            "@odata.id": "noise",
            "settingInstance": {
                "@odata.type": "#microsoft.graph.deviceManagementConfigurationChoiceSettingInstance",
                "settingDefinitionId": "device_vendor_msft_demo",
                "settingInstanceTemplateReference": { "settingInstanceTemplateId": "tpl" },
                "choiceSettingValue": {
                    "value": "device_vendor_msft_demo_1",
                    "settingValueTemplateReference": { "settingValueTemplateId": "v" },
                    "children": []
                }
            },
            "settingDefinitions": []
        })];
        assert!(catalog_settings_equivalent(&pack, &live));

        let live_diff = vec![json!({
            "settingInstance": {
                "settingDefinitionId": "device_vendor_msft_demo",
                "choiceSettingValue": {
                    "value": "device_vendor_msft_demo_0",
                    "children": []
                }
            }
        })];
        assert!(!catalog_settings_equivalent(&pack, &live_diff));
    }

    #[test]
    fn named_graph_kind_maps_export_axis_kinds() {
        assert_eq!(
            named_graph_kind_for_axis("compliancePolicy"),
            Some("compliancePolicy")
        );
        assert_eq!(
            named_graph_kind_for_axis("group-policy"),
            Some("groupPolicyConfiguration")
        );
        assert_eq!(
            named_graph_kind_for_axis("groupPolicyConfiguration"),
            Some("groupPolicyConfiguration")
        );
        assert_eq!(
            named_graph_kind_for_axis("windowsUpdate:rings"),
            Some("windowsUpdate:rings")
        );
        assert_eq!(
            named_graph_kind_for_axis("windowsUpdate:feature"),
            Some("windowsUpdate:feature")
        );
        assert_eq!(
            named_graph_kind_for_axis("enrollment-autopilot"),
            Some("autopilotProfile")
        );
        assert_eq!(named_graph_kind_for_axis("endpointSecurityIntent"), None);
        assert_eq!(
            named_kinds_from_odata_type(
                "#microsoft.graph.azureADWindowsAutopilotDeploymentProfile"
            ),
            Some(("autopilotProfile", "enrollment-autopilot"))
        );
        assert_eq!(
            named_collection_path("compliancePolicy").unwrap(),
            "/deviceManagement/deviceCompliancePolicies"
        );
        assert_eq!(
            named_collection_path("groupPolicyConfiguration").unwrap(),
            "/deviceManagement/groupPolicyConfigurations"
        );
    }

    #[test]
    fn named_create_body_strips_scheduled_action_odata_annotations() {
        let object = json!({
            "@odata.type": "#microsoft.graph.windows10CompliancePolicy",
            "displayName": "Defender",
            "passwordRequired": true,
            "scheduledActionsForRule@odata.context": "https://graph.microsoft.com/beta/$metadata#…",
            "scheduledActionsForRule": [{
                "@odata.type": "#microsoft.graph.deviceComplianceScheduledActionForRule",
                "id": "rule-id",
                "ruleName": "PasswordRequired",
                "scheduledActionConfigurations@odata.context": "https://graph.microsoft.com/beta/$metadata#…",
                "scheduledActionConfigurations": [{
                    "@odata.type": "#microsoft.graph.deviceComplianceActionItem",
                    "id": "action-id",
                    "actionType": "block",
                    "gracePeriodHours": 12
                }]
            }]
        });
        let body = named_create_body(&object, "Defender imported", Some("desc"));
        assert_eq!(body["displayName"], "Defender imported");
        assert_eq!(body["description"], "desc");
        assert!(body.get("scheduledActionsForRule@odata.context").is_none());
        let rule = &body["scheduledActionsForRule"][0];
        assert!(rule.get("scheduledActionConfigurations@odata.context").is_none());
        assert!(rule.get("id").is_none());
        assert_eq!(rule["scheduledActionConfigurations"][0]["gracePeriodHours"], 12);
        assert!(rule["scheduledActionConfigurations"][0].get("id").is_none());
    }

    #[test]
    fn accepts_axis_inspector_export_json_for_autopilot() {
        let document = json!({
            "@odata.type": "#microsoft.graph.azureADWindowsAutopilotDeploymentProfile",
            "id": "live-id",
            "displayName": "Windows Test Provisioning Profile - abcd",
            "description": "",
            "locale": "os-default",
            "deviceType": "windowsPc",
            "preprovisioningAllowed": false,
            "hardwareHashExtractionEnabled": false,
            "outOfBoxExperienceSettings": {
                "deviceUsageType": "singleUser",
                "hideEULA": true,
                "hideEscapeLink": true,
                "hidePrivacySettings": true,
                "skipKeyboardSelectionPage": true,
                "userType": "standard"
            },
            "roleScopeTagIds": ["0"],
            "extras": {}
        });
        let loaded = restore_payload_from_json_document(&document).unwrap();
        assert_eq!(loaded.kind_label(), "enrollment-autopilot");
        assert_eq!(loaded.display_name(), "Windows Test Provisioning Profile - abcd");
        match &loaded {
            RestorePayload::Named { graph_kind, object, .. } => {
                assert_eq!(graph_kind, "autopilotProfile");
                assert!(object.get("extras").is_none());
                assert!(object.get("outOfBoxExperienceSettings").is_some());
            }
            other => panic!("expected Named, got {other:?}"),
        }
    }

    #[test]
    fn detects_compliance_gpo_and_endpoint_security_payloads() {
        let path = Path::new("sample.json");
        let compliance = json!({
            "axisExport": { "kind": "compliancePolicy", "sourceId": "c1" },
            "object": {
                "displayName": "BitLocker",
                "description": "Require BitLocker",
                "@odata.type": "#microsoft.graph.windows10CompliancePolicy",
                "passwordRequired": true,
                "scheduledActionsForRule": []
            }
        });
        let loaded = named_payload_from_value(&compliance, path, "windows/compliance/bitlocker.json")
            .unwrap()
            .expect("compliance");
        assert_eq!(loaded.kind_label(), "compliancePolicy");
        assert_eq!(loaded.display_name(), "BitLocker");
        match &loaded {
            RestorePayload::Named { graph_kind, .. } => {
                assert_eq!(graph_kind, "compliancePolicy");
            }
            other => panic!("expected Named, got {other:?}"),
        }

        let gpo = json!({
            "axisExport": { "kind": "group-policy", "sourceId": "g1" },
            "object": { "displayName": "Chrome ADMX", "description": "" },
            "settings": [{
                "enabled": true,
                "definition": { "id": "def-1" }
            }]
        });
        let loaded = named_payload_from_value(&gpo, path, "windows/group-policy/chrome.json")
            .unwrap()
            .expect("gpo");
        match &loaded {
            RestorePayload::Named {
                graph_kind,
                settings,
                ..
            } => {
                assert_eq!(graph_kind, "groupPolicyConfiguration");
                assert_eq!(settings.len(), 1);
            }
            other => panic!("expected Named GPO, got {other:?}"),
        }

        let es = json!({
            "axisExport": { "kind": "endpointSecurityIntent", "sourceId": "e1" },
            "displayName": "ASR",
            "description": "Attack surface",
            "templateId": "template-asr",
            "intent": { "displayName": "ASR", "templateId": "template-asr" },
            "settings": [{ "id": "s1", "definitionId": "d1", "valueJson": "{}" }]
        });
        let loaded =
            endpoint_security_payload_from_value(&es, path, "windows/endpoint-security/asr.json")
                .unwrap()
                .expect("es");
        assert_eq!(loaded.kind_label(), "endpointSecurityIntent");
        assert_eq!(loaded.display_name(), "ASR");
        match &loaded {
            RestorePayload::EndpointSecurity {
                template_id,
                settings,
                ..
            } => {
                assert_eq!(template_id, "template-asr");
                assert_eq!(settings.len(), 1);
            }
            other => panic!("expected EndpointSecurity, got {other:?}"),
        }

        let from_doc = restore_payload_from_json_document(&es).unwrap();
        assert_eq!(from_doc.kind_label(), "endpointSecurityIntent");
        let from_compliance = restore_payload_from_json_document(&compliance).unwrap();
        assert_eq!(from_compliance.kind_label(), "compliancePolicy");
    }

    #[test]
    fn catalog_payload_captures_assignments_only_when_recorded() {
        let with_rows = json!({
            "name": "Demo",
            "platforms": "windows10",
            "settings": [{ "settingInstance": { "settingDefinitionId": "x" } }],
            "axisExport": { "kind": "catalogPolicy" },
            "assignments": [{
                "target": {
                    "@odata.type": "#microsoft.graph.groupAssignmentTarget",
                    "groupId": "g1"
                }
            }]
        });
        let loaded = catalog_payload_from_value(
            &with_rows,
            Path::new("demo.json"),
            "windows/policies/demo.json",
        )
        .unwrap()
        .expect("catalog");
        assert_eq!(loaded.captured_assignments().unwrap().len(), 1);

        let legacy = json!({
            "name": "Demo",
            "platforms": "windows10",
            "settings": [{ "settingInstance": { "settingDefinitionId": "x" } }],
            "axisExport": { "kind": "catalogPolicy" }
        });
        let loaded = catalog_payload_from_value(
            &legacy,
            Path::new("demo.json"),
            "windows/policies/demo.json",
        )
        .unwrap()
        .expect("catalog");
        assert!(loaded.captured_assignments().is_none());
    }

    #[test]
    fn unchanged_settings_still_allow_assignment_restore() {
        assert!(assignments_apply_without_content_change(
            RestoreItemStatus::Identical
        ));
        assert!(assignments_apply_without_content_change(
            RestoreItemStatus::SkipExists
        ));
        assert!(!assignments_apply_without_content_change(
            RestoreItemStatus::SkipMissing
        ));
        assert!(!assignments_apply_without_content_change(
            RestoreItemStatus::Unsupported
        ));
    }
}

