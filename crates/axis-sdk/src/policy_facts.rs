//! Read policy values and assignment targets for both live inventory and local previews.
use crate::assignments::{checked_assignment_targets, AssignmentTargetKind};
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet};

pub(crate) type Facts = BTreeMap<String, Value>;

pub(crate) fn scope(kind: &str, ty: Option<&str>, rows: &[Value]) -> Option<BTreeSet<String>> {
    let mut targets = BTreeSet::new();
    for draft in checked_assignment_targets(kind, ty, rows).ok()? {
        if draft.filter_id.is_some() { return None; }
        targets.insert(match draft.target_kind {
            AssignmentTargetKind::AllUsers => "allUsers".to_string(),
            AssignmentTargetKind::AllDevices => "allDevices".to_string(),
            AssignmentTargetKind::Group => draft.group_id?,
            AssignmentTargetKind::ExclusionGroup => return None,
        });
    }
    Some(targets)
}

// Keep repeated groups atomic. Flattening their children independently can
// incorrectly pair a rule's identifier with a different rule's action.
pub(crate) fn catalog(rows: &[Value], path: &str, facts: &mut Facts) -> Result<(), String> {
    for row in rows {
        let instance = row.get("settingInstance").unwrap_or(row);
        let id = instance["settingDefinitionId"].as_str().ok_or("Missing setting definition")?;
        let key = format!("{path}{id}");
        let mut found = false;
        for field in ["simpleSettingValue", "choiceSettingValue", "groupSettingValue",
            "simpleSettingCollectionValue", "choiceSettingCollectionValue", "groupSettingCollectionValue"] {
            let Some(raw) = instance.get(field) else { continue };
            if found { return Err(format!("Ambiguous setting {id}")); }
            found = true;
            let collection = field.contains("Collection");
            let items = if collection { raw.as_array().ok_or("Incomplete collection")?.as_slice() }
                else { std::slice::from_ref(raw) };
            let mut values = Vec::new();
            for item in items {
                let value = &item["value"];
                if !field.starts_with("group") && (value.is_null() || item.get("valueState").and_then(Value::as_str)
                    .is_some_and(|s| s != "notEncrypted")) {
                    facts.insert(key.clone(), Value::Null);
                    break;
                }
                let children = item["children"].as_array().map(Vec::as_slice).unwrap_or_default();
                if collection {
                    let mut nested = Facts::new();
                    catalog(children, "", &mut nested)?;
                    if nested.values().any(Value::is_null) {
                        facts.insert(key.clone(), Value::Null);
                        break;
                    }
                    values.push(json!([value, nested]));
                } else {
                    catalog(children, &format!("{key}={value}/"), facts)?;
                    values.push(value.clone());
                }
            }
            if facts.get(&key).is_some_and(Value::is_null) { continue; }
            values.sort_by_cached_key(Value::to_string);
            facts.insert(key.clone(), json!({ "type": field, "values": values }));
        }
        if !found { return Err(format!("Unsupported value for {id}")); }
    }
    Ok(())
}
