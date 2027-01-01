//! Local policy pack preview. No tenant connection is needed.
use super::*;
use crate::policy_facts::{catalog, Facts};
use serde_json::json;

fn extract(kind: &str, object: &Value, settings: &[Value]) -> Result<Facts, String> {
    let mut facts = Facts::new();
    match kind {
        "configurationPolicy" => {
            crate::settings_catalog::validate_setting_collection(settings).map_err(|e| e.to_string())?;
            catalog(settings, "", &mut facts)?;
        }
        "endpointSecurityIntent" => for row in settings {
            let id = row["definitionId"].as_str().or_else(|| row["settingDefinitionId"].as_str())
                .ok_or("Missing intent definition")?;
            let value = match &row["valueJson"] {
                Value::String(raw) => serde_json::from_str(raw).unwrap_or(Value::Null),
                Value::Null => row["value"].clone(),
                other => other.clone(),
            };
            if facts.insert(id.into(), value).is_some() { return Err(format!("Duplicate intent setting {id}")); }
        },
        "groupPolicyConfiguration" => for row in settings {
            let id = row["definition"]["id"].as_str().ok_or("Missing administrative template definition")?;
            let enabled = row["enabled"].as_bool().ok_or("Missing administrative template state")?;
            let mut values = Facts::new();
            for v in row["presentationValues"].as_array().ok_or("Missing presentation values")? {
                let key = v["presentation"]["id"].as_str().ok_or("Missing presentation definition")?;
                let data = v.get("value").or_else(|| v.get("values")).ok_or("Missing presentation value")?;
                if values.insert(key.into(), data.clone()).is_some() { return Err("Duplicate presentation".into()); }
            }
            if row.get("presentationValues@odata.nextLink").is_some() ||
                row.get("presentationValues@odata.count").is_some_and(|count| count.as_u64() != Some(values.len() as u64)) {
                return Err(format!("Incomplete presentations for {id}"));
            }
            if facts.insert(id.into(), json!({ "enabled": enabled, "configurationType": row["configurationType"].as_str().unwrap_or("policy"),
                "values": values })).is_some() {
                return Err(format!("Duplicate template definition {id}"));
            }
        },
        _ => {
            let mut config = object.clone();
            remove_ring_actions(&mut config);
            for (key, value) in config.as_object().ok_or("Missing policy properties")? {
                if NAMED_STRIP_KEYS.contains(&key.as_str()) || key.contains('@') || matches!(key.as_str(),
                    "displayName" | "description" | "name" | "roleScopeTagIds" | "supportsScopeTags" |
                    "scheduledActionsForRule" | "creationSource" | "deviceStatuses" | "userStatuses" |
                    "deviceStatusOverview" | "userStatusOverview" | "settingCount" | "isDefault" |
                    "lastModifiedBy" | "createdBy" | "deviceSettingStateSummaries") { continue; }
                if kind == "compliancePolicy" && (value == false || value.as_str().is_some_and(|s|
                    matches!(s.trim(), "" | "deviceDefault" | "unavailable" | "notSet"))) { continue; }
                if !value.is_null() && value != "notConfigured" && value.as_array().is_none_or(|a| !a.is_empty()) {
                    let field = key.to_ascii_lowercase();
                    let sensitive = field.ends_with("password") || ["secret", "privatekey", "presharedkey", "encodedvalue"]
                        .iter().any(|word| field.contains(*word));
                    facts.insert(key.clone(), if sensitive { Value::Null } else { value.clone() });
                }
            }
        }
    }
    Ok(facts)
}

fn template_labels(settings: &[Value], labels: &mut BTreeMap<String, Value>) {
    for row in settings {
        let definition = &row["definition"];
        if let (Some(id), Some(title)) = (definition["id"].as_str(), definition["displayName"].as_str()) {
            labels.entry(id.into()).or_insert_with(|| json!({ "title": title, "choices": {},
                "description": definition.get("explainText").or_else(|| definition.get("description")).or_else(|| definition.get("helpText")) }));
        }
    }
}

fn requirements(payload: &RestorePayload) -> Result<(String, Facts), String> {
    match payload {
        RestorePayload::Catalog { platforms_raw, platform, settings, .. } => {
            let platform = platforms_raw.as_deref().unwrap_or_else(|| platform.graph_platforms());
            Ok((platform.to_ascii_lowercase(), extract("configurationPolicy", &Value::Null, settings)?))
        }
        RestorePayload::EndpointSecurity { template_id, settings, .. } =>
            Ok((template_id.to_ascii_lowercase(), extract("endpointSecurityIntent", &Value::Null, settings)?)),
        RestorePayload::Named { graph_kind, object, settings, .. } if matches!(graph_kind.as_str(),
            "compliancePolicy" | "deviceConfiguration" | "windowsUpdate:rings" | "groupPolicyConfiguration" |
            "windowsUpdate:feature" | "windowsUpdate:quality" | "windowsUpdate:drivers") => {
            let platform = if graph_kind == "groupPolicyConfiguration" { "windows" }
                else if graph_kind.starts_with("windowsUpdate:") && graph_kind != "windowsUpdate:rings" { graph_kind.as_str() }
                else { object["@odata.type"].as_str().ok_or("Pack has no platform type")? };
            Ok((platform.trim_start_matches('#').to_ascii_lowercase(), extract(graph_kind, object, settings)?))
        }
        _ => Err(format!("No settings preview for {}.", payload.kind_label())),
    }
}

fn enabled(facts: &Facts, deps: &Value) -> bool {
    deps.as_array().into_iter().flatten().all(|dep| {
        let Some(value) = dep["key"].as_str().and_then(|key| facts.get(key)) else { return false };
        match dep["values"].as_array() {
            Some(choices) => choices.contains(value),
            None => value.as_bool() == Some(true),
        }
    })
}

fn condition_operator(payload: &RestorePayload, key: &str, expected: &Value) -> &'static str {
    match (payload.kind_label(), key, expected.as_u64()) {
        ("compliancePolicy", "passwordMinimumLength" | "passcodeMinimumLength" | "passwordMinimumCharacterSetCount" |
            "passcodeMinimumCharacterSetCount" | "passwordPreviousPasswordBlockCount" | "passcodePreviousPasscodeBlockCount", Some(1..)) => ">=",
        ("compliancePolicy", "passwordMinutesOfInactivityBeforeLock" | "passcodeMinutesOfInactivityBeforeLock", Some(1..)) => "<=",
        _ => "=",
    }
}

fn pack_labels(payload: &RestorePayload, labels: &mut Facts) {
    match payload {
        RestorePayload::Catalog { settings, .. } => crate::environment_report::add_setting_labels(settings, labels),
        RestorePayload::Named { settings, .. } if payload.assignment_graph_kind() == "groupPolicyConfiguration" =>
            template_labels(settings, labels),
        RestorePayload::EndpointSecurity { settings, .. } => {
            crate::environment_report::add_setting_labels(settings, labels);
            template_labels(settings, labels);
        }
        _ => {}
    }
}

fn rules_for<'a>(kind: &str, platform: &str, dependencies: &'a Value) -> &'a Value {
    if kind != "compliancePolicy" { return &Value::Null; }
    let family = ["macos", "android", "aosp", "ios"].into_iter().find(|p| platform.contains(*p)).unwrap_or("windows");
    &dependencies[family]
}

pub fn preview_pack_policy(root: &Path, key: String, dependencies: &Value) -> Result<Value, PackRestoreError> {
    let selected = select_payloads(load_restore_payloads(root)?, &[key])?;
    let payload = selected.first().ok_or_else(|| PackRestoreError::Message("Policy no longer available.".into()))?;
    let (platform, facts) = requirements(payload).map_err(PackRestoreError::Message)?;
    let rules = rules_for(payload.assignment_graph_kind(), &platform, dependencies);
    let mut labels = Facts::new();
    pack_labels(payload, &mut labels);
    let mut rows = Vec::new();
    for (key, expected) in &facts {
        if !enabled(&facts, &rules[key.as_str()]) { continue; }
        let id = key.rsplit('/').next().unwrap_or(key);
        rows.push(json!({ "condition": key, "expected": expected, "label": labels.get(id),
            "operator": condition_operator(payload, key, expected) }));
    }
    Ok(json!({ "kind": payload.kind_label(), "platform": platform, "odataType": payload.assignment_odata_type(), "rows": rows }))
}
