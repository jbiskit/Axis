use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};

use crate::graph::{GraphClient, GraphError};
use crate::object_detail::{
    create_tenant_script, fetch_graph_object_detail, CreateTenantScriptInput, GraphObjectDetail,
};
use crate::{assign_object_assignments, assignment_capabilities};

const STRIP_KEYS: &[&str] = &[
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
    "settingCount",
    "supportsScopeTags",
    "lastModifiedBy",
    "createdBy",
    "priority",
    "deviceStatusOverview",
    "userStatusOverview",
    "deviceStatuses",
    "userStatuses",
    "deviceSettingStateSummaries",
    "scheduledActionsForRule",
    "definitionValues",
    "settings",
    "installSummary",
];

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DuplicatedObject {
    pub id: String,
    pub kind: String,
    pub title: String,
}

#[derive(Debug, thiserror::Error)]
pub enum DuplicateError {
    #[error(transparent)]
    Graph(#[from] GraphError),
    #[error("{source}")]
    Definitions { object: DuplicatedObject, source: GraphError },
}

pub fn can_duplicate_kind(kind: &str) -> bool {
    if matches!(kind, "mobileApp" | "autopilotDevice") {
        return false;
    }
    kind.starts_with("script:") || create_collection(kind).is_ok()
}

pub fn copy_display_name(title: &str) -> String {
    let trimmed = title.trim();
    if trimmed.is_empty() {
        return "Copy".into();
    }
    if let Some(rest) = trimmed.strip_suffix(" (copy)") {
        return format!("{rest} (copy 2)");
    }
    if let Some(prefix) = trimmed.strip_suffix(')') {
        if let Some((head, n)) = prefix.rsplit_once(" (copy ") {
            if n.parse::<u32>().is_ok() {
                let next = n.parse::<u32>().unwrap_or(2).saturating_add(1);
                return format!("{head} (copy {next})");
            }
        }
    }
    format!("{trimmed} (copy)")
}

fn create_collection(kind: &str) -> Result<&'static str, GraphError> {
    Ok(match kind {
        "configurationPolicy" => "/deviceManagement/configurationPolicies",
        "compliancePolicy" => "/deviceManagement/deviceCompliancePolicies",
        "groupPolicyConfiguration" => "/deviceManagement/groupPolicyConfigurations",
        "deviceConfiguration" | "windowsUpdate:rings" => "/deviceManagement/deviceConfigurations",
        "enrollmentConfiguration" => "/deviceManagement/deviceEnrollmentConfigurations",
        "appProtection" => "/deviceAppManagement/managedAppPolicies",
        "autopilotProfile" => "/deviceManagement/windowsAutopilotDeploymentProfiles",
        "windowsUpdate:feature" => "/deviceManagement/windowsFeatureUpdateProfiles",
        "windowsUpdate:quality" => "/deviceManagement/windowsQualityUpdateProfiles",
        "windowsUpdate:drivers" => "/deviceManagement/windowsDriverUpdateProfiles",
        k if k.starts_with("script:") => {
            return Err(GraphError::Request {
                status: 400,
                code: None,
                message: "Scripts use the script create path.".into(),
                permission_related: false,
            });
        }
        other => {
            return Err(GraphError::Request {
                status: 400,
                code: None,
                message: format!("Duplicate is not available for {other}."),
                permission_related: false,
            });
        }
    })
}

fn string_field(object: &Value, key: &str) -> Option<String> {
    object
        .get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_string)
}

pub fn strip_keys(value: &Value, keys: &[&str]) -> Value {
    match value {
        Value::Object(map) => {
            let mut next = Map::new();
            for (key, child) in map {
                if keys.iter().any(|strip| *strip == key) {
                    continue;
                }
                next.insert(key.clone(), strip_keys(child, keys));
            }
            Value::Object(next)
        }
        Value::Array(rows) => Value::Array(rows.iter().map(|row| strip_keys(row, keys)).collect()),
        other => other.clone(),
    }
}

fn keep_odata_annotation(key: &str) -> bool {
    key == "@odata.type" || key.ends_with("@odata.bind")
}

/// Drop Graph read-only fields and OData noise that break POST create.
/// Keeps `@odata.type` and `*@odata.bind`; strips `*@odata.context` and nested `id`s.
pub fn strip_for_graph_create(value: &Value) -> Value {
    const EXACT: &[&str] = &[
        "id",
        "createdDateTime",
        "lastModifiedDateTime",
        "modifiedDateTime",
        "version",
        "assignments",
        "isAssigned",
        "settingCount",
        "supportsScopeTags",
        "lastModifiedBy",
        "createdBy",
        "priority",
        "deviceStatusOverview",
        "userStatusOverview",
        "deviceStatuses",
        "userStatuses",
        "deviceSettingStateSummaries",
        "definitionValues",
        "installSummary",
    ];
    match value {
        Value::Object(map) => {
            let mut next = Map::new();
            for (key, child) in map {
                if EXACT.iter().any(|strip| *strip == key) {
                    continue;
                }
                if key.contains("@odata.") && !keep_odata_annotation(key) {
                    continue;
                }
                next.insert(key.clone(), strip_for_graph_create(child));
            }
            Value::Object(next)
        }
        Value::Array(rows) => {
            Value::Array(rows.iter().map(strip_for_graph_create).collect())
        }
        other => other.clone(),
    }
}

pub fn strip_setting_definitions(value: &mut Value) {
    match value {
        Value::Object(map) => {
            map.remove("settingDefinitions");
            map.remove("settingDefinition");
            map.remove("id");
            for child in map.values_mut() {
                strip_setting_definitions(child);
            }
        }
        Value::Array(rows) => {
            for row in rows {
                strip_setting_definitions(row);
            }
        }
        _ => {}
    }
}

fn apply_copy_name(body: &mut Value, name: &str) {
    let Some(map) = body.as_object_mut() else {
        return;
    };
    if map.contains_key("displayName") {
        map.insert("displayName".into(), json!(name));
    }
    if map.contains_key("name") {
        map.insert("name".into(), json!(name));
    }
    if !map.contains_key("displayName") && !map.contains_key("name") {
        map.insert("displayName".into(), json!(name));
    }
}

fn catalog_create_body(
    detail: &GraphObjectDetail,
    name: &str,
    description: Option<&str>,
) -> Result<Value, GraphError> {
    let object = &detail.object;
    let mut settings = detail.settings.clone().ok_or_else(|| {
        definition_error("Cannot duplicate a policy without all its settings.".into())
    })?;
    if settings.iter().any(|row| !row["settingInstance"].is_object())
        || object["settingCount"].as_u64().is_some_and(|count| count != settings.len() as u64)
    {
        return Err(definition_error("Incomplete settings. Refresh before duplicating this policy.".into()));
    }
    crate::settings_catalog::validate_setting_collection(&settings)?;
    for row in &mut settings {
        strip_setting_definitions(row);
        if let Some(map) = row.as_object_mut() {
            map.entry("@odata.type".to_string()).or_insert_with(|| {
                json!("#microsoft.graph.deviceManagementConfigurationSetting")
            });
        }
    }
    let mut payload = json!({
        "name": name,
        "platforms": object.get("platforms").cloned().unwrap_or(json!("windows10")),
        "technologies": object.get("technologies").cloned().unwrap_or(json!("mdm")),
        "roleScopeTagIds": object.get("roleScopeTagIds").cloned().unwrap_or(json!(["0"])),
        "settings": settings,
    });
    if let Some(description) =
        description.map(str::to_string).or_else(|| string_field(object, "description"))
    {
        payload
            .as_object_mut()
            .expect("object")
            .insert("description".into(), json!(description));
    }
    if let Some(reference) = object.get("templateReference").cloned() {
        if !reference.is_null() {
            let mut cleaned = strip_keys(&reference, &["id"]);
            strip_setting_definitions(&mut cleaned);
            payload
                .as_object_mut()
                .expect("object")
                .insert("templateReference".into(), cleaned);
        }
    }
    Ok(payload)
}

fn generic_create_body(
    detail: &GraphObjectDetail,
    name: &str,
    description: Option<&str>,
) -> Value {
    let mut body = strip_for_graph_create(&strip_keys(&detail.object, STRIP_KEYS));
    apply_copy_name(&mut body, name);
    if let Some(description) = description {
        if let Some(map) = body.as_object_mut() {
            map.insert("description".into(), json!(description));
        }
    }
    if detail.kind == "compliancePolicy" {
        if let Some(actions) = detail
            .extras
            .as_ref()
            .and_then(|extras| extras.get("scheduledActions"))
        {
            let cleaned = strip_for_graph_create(actions);
            if let Some(map) = body.as_object_mut() {
                map.insert("scheduledActionsForRule".into(), cleaned);
            }
        }
    }
    body
}

fn definition_bind(definition_id: &str) -> String {
    format!(
        "https://graph.microsoft.com/beta/deviceManagement/groupPolicyDefinitions/{definition_id}"
    )
}

fn presentation_bind(definition_id: &str, presentation_id: &str) -> String {
    format!(
        "https://graph.microsoft.com/beta/deviceManagement/groupPolicyDefinitions/{definition_id}/presentations/{presentation_id}"
    )
}

fn gpo_definition_value_body(row: &Value) -> Option<Value> {
    let definition_id = row
        .get("definition")
        .and_then(|definition| definition.get("id"))
        .and_then(Value::as_str)
        .filter(|value| !value.trim().is_empty())?;
    let mut payload = json!({
        "@odata.type": "#microsoft.graph.groupPolicyDefinitionValue",
        "enabled": row.get("enabled")?.as_bool()?,
        "definition@odata.bind": definition_bind(definition_id),
    });
    if row.get("configurationType").is_some_and(|v| !matches!(v.as_str(), Some("policy" | "preference"))) {
        return None;
    }
    if let Some(configuration_type) = string_field(row, "configurationType") {
        payload.as_object_mut()?.insert(
            "configurationType".into(),
            json!(configuration_type),
        );
    }
    let presentations = row.get("presentationValues")?.as_array()?;
    if row.get("presentationValues@odata.nextLink").is_some()
        || row.get("presentationValues@odata.count").is_some_and(|count| count.as_u64() != Some(presentations.len() as u64))
    {
        return None;
    }
    if !presentations.is_empty() {
        let copied: Vec<Value> = presentations
            .iter()
            .map(|item| {
                item.as_object()?;
                let presentation_id = item
                    .get("presentation")
                    .and_then(|presentation| presentation.get("id"))
                    .and_then(Value::as_str)
                    .filter(|value| !value.trim().is_empty())?;
                let mut next = strip_keys(
                    item,
                    &[
                        "id",
                        "lastModifiedDateTime",
                        "createdDateTime",
                        "presentation",
                        "@odata.context",
                    ],
                );
                next.as_object_mut()?.insert(
                    "presentation@odata.bind".into(),
                    json!(presentation_bind(definition_id, presentation_id)),
                );
                Some(next)
            })
            .collect::<Option<_>>()?;
        payload
            .as_object_mut()?
            .insert("presentationValues".into(), Value::Array(copied));
    }
    Some(payload)
}

fn definition_error(message: String) -> GraphError {
    GraphError::Request { status: 502, code: None, message, permission_related: false }
}

pub(crate) fn definition_bodies(settings: &[Value]) -> Result<Vec<Value>, GraphError> {
    let mut seen = std::collections::HashSet::new();
    settings.iter().enumerate().map(|(index, row)| {
        let body = gpo_definition_value_body(row).ok_or_else(|| {
            definition_error(format!("Group Policy definition {} is incomplete.", index + 1))
        })?;
        if !seen.insert(body["definition@odata.bind"].as_str().unwrap_or_default().to_string()) {
            return Err(definition_error(format!("Group Policy definition {} is duplicated.", index + 1)));
        }
        Ok(body)
    }).collect()
}

pub(crate) async fn copy_gpo_definition_values(
    access_token: &str,
    configuration_id: &str,
    settings: &[Value],
) -> Result<(), GraphError> {
    write_definitions(access_token, configuration_id, definition_bodies(settings)?, &[]).await
}

/// A POST can succeed even if the response is lost. Verify every committed value
/// against the snapshot before resuming, then send just the missing definitions.
pub(crate) async fn resume_gpo_definition_values(
    access_token: &str,
    configuration_id: &str,
    settings: &[Value],
    expected_name: &str,
) -> Result<(), GraphError> {
    let detail = fetch_graph_object_detail(access_token, "groupPolicyConfiguration", configuration_id).await?;
    if detail.id != configuration_id || detail.title.trim() != expected_name.trim() {
        return Err(definition_error("The Group Policy copy changed. Compare again before retrying.".into()));
    }
    let current = detail.settings.as_deref().ok_or_else(|| {
        definition_error(format!("Could not verify definitions for Group Policy {configuration_id}."))
    })?;
    let existing = definition_bodies(current)?;
    let requested = definition_bodies(settings)?;
    let wanted: std::collections::HashMap<_, _> = requested.iter().map(|body| {
        (body["definition@odata.bind"].as_str().expect("validated definition"), body)
    }).collect();
    if existing.iter().any(|body| {
        wanted.get(body["definition@odata.bind"].as_str().unwrap_or_default()).copied() != Some(body)
    }) {
        return Err(definition_error(format!(
            "Group Policy {configuration_id} has changed. Compare again before retrying."
        )));
    }
    write_definitions(access_token, configuration_id, requested, &existing).await
}

async fn write_definitions(
    access_token: &str,
    configuration_id: &str,
    bodies: Vec<Value>,
    existing: &[Value],
) -> Result<(), GraphError> {
    let client = GraphClient::new();
    let path = format!(
        "/deviceManagement/groupPolicyConfigurations/{}/definitionValues",
        urlencoding::encode(configuration_id)
    );
    let committed: std::collections::HashSet<_> = existing.iter()
        .filter_map(|body| body["definition@odata.bind"].as_str()).collect();
    let mut written = committed.len();
    for (index, body) in bodies.iter().enumerate() {
        if committed.contains(body["definition@odata.bind"].as_str().unwrap_or_default()) {
            continue;
        }
        client.post::<Value>(access_token, &path, "beta", body).await.map_err(|error| {
            definition_error(format!(
                "Group Policy {configuration_id} was created. Confirmed {written} of {} settings. Definition {} failed. {error}. Assignments were not applied.",
                bodies.len(), index + 1
            ))
        })?;
        written += 1;
    }
    Ok(())
}

fn created_title(created: &Value, fallback: &str) -> String {
    string_field(created, "displayName")
        .or_else(|| string_field(created, "name"))
        .unwrap_or_else(|| fallback.to_string())
}

fn created_id(created: &Value) -> Result<String, GraphError> {
    created
        .get("id")
        .and_then(Value::as_str)
        .filter(|value| !value.is_empty())
        .map(str::to_string)
        .ok_or_else(|| GraphError::Request {
            status: 502,
            code: None,
            message: "Duplicate succeeded but Graph returned no id.".into(),
            permission_related: false,
        })
}

async fn duplicate_script(
    access_token: &str,
    kind: &str,
    detail: GraphObjectDetail,
    name: String,
    description: Option<&str>,
    copy_assignments: bool,
) -> Result<DuplicatedObject, GraphError> {
    let object = &detail.object;
    let created = create_tenant_script(
        access_token,
        CreateTenantScriptInput {
            kind: kind.to_string(),
            display_name: name.clone(),
            description: description
                .map(str::to_string)
                .or_else(|| string_field(object, "description")),
            run_as_account: string_field(object, "runAsAccount"),
            file_name: None,
            script_text: detail.script_text.clone(),
            detection_script_text: detail.detection_script_text.clone(),
            remediation_script_text: detail.remediation_script_text.clone(),
            run_as_32_bit: object.get("runAs32Bit").and_then(Value::as_bool),
            enforce_signature_check: object.get("enforceSignatureCheck").and_then(Value::as_bool),
            publisher: string_field(object, "publisher"),
        },
    )
    .await?;
    if copy_assignments {
        copy_object_assignments(access_token, kind, &created.id, &detail).await?;
    }
    Ok(DuplicatedObject {
        id: created.id,
        kind: kind.to_string(),
        title: created.display_name,
    })
}

async fn copy_object_assignments(
    access_token: &str,
    kind: &str,
    created_id: &str,
    detail: &GraphObjectDetail,
) -> Result<(), GraphError> {
    if detail.assignments.is_empty() || !assignment_capabilities(kind).writable {
        return Ok(());
    }
    let odata_type = detail
        .object
        .get("@odata.type")
        .and_then(Value::as_str);
    let drafts = crate::assignments::checked_assignment_drafts(kind, odata_type, &detail.assignments)?;
    assign_object_assignments(access_token, kind, created_id, &drafts, odata_type).await
        .map_err(|error| definition_error(format!(
            "Created {created_id}, but assignments failed. Retry assignments on the copy. {error}"
        )))
}

pub async fn duplicate_graph_object(
    access_token: &str,
    kind: &str,
    id: &str,
    display_name: Option<&str>,
    description: Option<&str>,
    copy_assignments: bool,
) -> Result<DuplicatedObject, GraphError> {
    duplicate_graph_object_step(access_token, kind, id, display_name, description, copy_assignments, None)
        .await.map_err(|error| match error {
            DuplicateError::Graph(source) | DuplicateError::Definitions { source, .. } => source,
        })
}

/// A definition retry must never issue another create, even if reading the copy fails.
pub async fn duplicate_graph_object_step(
    access_token: &str,
    kind: &str,
    id: &str,
    display_name: Option<&str>,
    description: Option<&str>,
    copy_assignments: bool,
    resume_id: Option<&str>,
) -> Result<DuplicatedObject, DuplicateError> {
    if resume_id.is_some_and(|copy| kind != "groupPolicyConfiguration" || copy.trim().is_empty() || copy == id) {
        return Err(definition_error("Cannot verify the Group Policy copy.".into()).into());
    }
    if matches!(kind, "mobileApp" | "autopilotDevice") {
        return Err(GraphError::Request {
            status: 400,
            code: None,
            message: if kind == "mobileApp" {
                "Apps cannot be duplicated from Axis.".into()
            } else {
                "Autopilot devices cannot be duplicated.".into()
            },
            permission_related: false,
        }.into());
    }
    if !can_duplicate_kind(kind) {
        return Err(GraphError::Request {
            status: 400,
            code: None,
            message: format!("Duplicate is not available for {kind}."),
            permission_related: false,
        }.into());
    }
    let detail = fetch_graph_object_detail(access_token, kind, id).await?;
    if let Some(warning) = detail.warnings.iter().find(|warning| {
        warning.starts_with("Settings:") || warning.starts_with("Script:")
            || (copy_assignments && warning.starts_with("Assignments:"))
    }) {
        return Err(GraphError::Request {
            status: 502,
            code: None,
            message: format!("Cannot duplicate an incomplete object. {warning}"),
            permission_related: false,
        }.into());
    }
    if copy_assignments && assignment_capabilities(kind).writable {
        crate::assignments::checked_assignment_drafts(kind, detail.object["@odata.type"].as_str(), &detail.assignments)?;
    }
    let name = display_name
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| copy_display_name(&detail.title));

    if kind.starts_with("script:") {
        return duplicate_script(
            access_token,
            kind,
            detail,
            name,
            description,
            copy_assignments,
        )
        .await.map_err(DuplicateError::from);
    }

    if kind == "groupPolicyConfiguration" {
        let settings = detail.settings.as_deref().ok_or_else(|| {
            definition_error("Cannot duplicate Group Policy without its definitions.".into())
        })?;
        definition_bodies(settings)?;
        if let Some(created_id) = resume_id {
            let object = DuplicatedObject { id: created_id.into(), kind: kind.into(), title: name };
            resume_gpo_definition_values(access_token, created_id, settings, &object.title).await
                .map_err(|source| DuplicateError::Definitions { object: object.clone(), source })?;
            if copy_assignments {
                copy_object_assignments(access_token, kind, created_id, &detail).await?;
            }
            return Ok(object);
        }
    }
    let path = create_collection(kind)?;
    let body = if kind == "configurationPolicy" {
        catalog_create_body(&detail, &name, description)?
    } else if kind == "autopilotProfile" {
        // Prefer the dedicated create path (retry with safe licensing flags on 400).
        let created = crate::autopilot_profiles::create_autopilot_profile_from_export(
            access_token,
            &detail.object,
            &name,
            description,
        )
        .await?;
        if copy_assignments {
            copy_object_assignments(access_token, kind, &created.id, &detail).await?;
        }
        return Ok(DuplicatedObject {
            id: created.id,
            kind: kind.to_string(),
            title: created.display_name,
        });
    } else {
        generic_create_body(&detail, &name, description)
    };
    let created: Value = GraphClient::new()
        .post(access_token, path, "beta", &body)
        .await?;
    let id = created_id(&created)?;
    let object = DuplicatedObject {
        title: created_title(&created, &name),
        kind: kind.to_string(),
        id,
    };
    if kind == "groupPolicyConfiguration" {
        let settings = detail.settings.as_deref().expect("validated definitions");
        copy_gpo_definition_values(access_token, &object.id, settings).await
            .map_err(|source| DuplicateError::Definitions { object: object.clone(), source })?;
    }
    if copy_assignments {
        copy_object_assignments(access_token, kind, &object.id, &detail).await?;
    }
    Ok(object)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn copy_name_appends_suffix() {
        assert_eq!(copy_display_name("Baseline"), "Baseline (copy)");
        assert_eq!(copy_display_name("Baseline (copy)"), "Baseline (copy 2)");
        assert_eq!(copy_display_name("Baseline (copy 2)"), "Baseline (copy 3)");
    }

    #[test]
    fn apps_are_not_duplicatable() {
        assert!(!can_duplicate_kind("mobileApp"));
        assert!(!can_duplicate_kind("autopilotDevice"));
        assert!(can_duplicate_kind("configurationPolicy"));
        assert!(can_duplicate_kind("compliancePolicy"));
        assert!(can_duplicate_kind("script:remediation"));
        assert!(can_duplicate_kind("autopilotProfile"));
    }

    #[test]
    fn catalog_body_strips_setting_ids() {
        let detail = GraphObjectDetail {
            id: "src".into(),
            kind: "configurationPolicy".into(),
            title: "Source".into(),
            object: json!({
                "name": "Source",
                "platforms": "windows10",
                "technologies": "mdm"
            }),
            assignments: vec![],
            settings: Some(vec![json!({
                "id": "should-drop",
                "settingDefinitions": [{"id": "def"}],
                "settingInstance": {
                    "@odata.type": "#microsoft.graph.deviceManagementConfigurationSimpleSettingInstance",
                    "settingDefinitionId": "def",
                    "simpleSettingValue": { "value": "1" }
                }
            })]),
            script_text: None,
            detection_script_text: None,
            remediation_script_text: None,
            extras: None,
            warnings: vec![],
        };
        let body = catalog_create_body(&detail, "Source (copy)", None).unwrap();
        assert_eq!(body["name"], "Source (copy)");
        assert!(body["settings"][0].get("id").is_none());
        assert!(body["settings"][0].get("settingDefinitions").is_none());
        assert_eq!(
            body["settings"][0]["settingInstance"]["settingDefinitionId"],
            "def"
        );
    }

    #[test]
    fn strip_for_graph_create_drops_nav_property_annotations() {
        let input = json!({
            "@odata.type": "#microsoft.graph.windows10CompliancePolicy",
            "@odata.context": "https://graph.microsoft.com/beta/$metadata#…",
            "id": "live-id",
            "displayName": "Defender",
            "scheduledActionsForRule@odata.context": "https://graph.microsoft.com/beta/$metadata#…/scheduledActionsForRule",
            "scheduledActionsForRule": [{
                "@odata.type": "#microsoft.graph.deviceComplianceScheduledActionForRule",
                "id": "rule-id",
                "ruleName": "PasswordRequired",
                "scheduledActionConfigurations@odata.context": "https://graph.microsoft.com/beta/$metadata#…/scheduledActionConfigurations",
                "scheduledActionConfigurations": [{
                    "@odata.type": "#microsoft.graph.deviceComplianceActionItem",
                    "id": "action-id",
                    "actionType": "block",
                    "gracePeriodHours": 0
                }]
            }],
            "deviceStatuses": [{ "id": "noise" }]
        });
        let cleaned = strip_for_graph_create(&input);
        assert_eq!(
            cleaned["@odata.type"],
            "#microsoft.graph.windows10CompliancePolicy"
        );
        assert!(cleaned.get("@odata.context").is_none());
        assert!(cleaned.get("id").is_none());
        assert!(cleaned.get("scheduledActionsForRule@odata.context").is_none());
        assert!(cleaned.get("deviceStatuses").is_none());
        let rule = &cleaned["scheduledActionsForRule"][0];
        assert!(rule.get("id").is_none());
        assert!(rule.get("scheduledActionConfigurations@odata.context").is_none());
        assert_eq!(rule["ruleName"], "PasswordRequired");
        assert_eq!(
            rule["scheduledActionConfigurations"][0]["actionType"],
            "block"
        );
        assert!(rule["scheduledActionConfigurations"][0].get("id").is_none());
    }

    #[test]
    fn strip_for_graph_create_keeps_bind_annotations() {
        let input = json!({
            "@odata.type": "#microsoft.graph.groupPolicyDefinitionValue",
            "definition@odata.bind": "https://graph.microsoft.com/beta/deviceManagement/groupPolicyDefinitions/abc",
            "definition@odata.context": "noise"
        });
        let cleaned = strip_for_graph_create(&input);
        assert!(cleaned.get("definition@odata.bind").is_some());
        assert!(cleaned.get("definition@odata.context").is_none());
    }
}
