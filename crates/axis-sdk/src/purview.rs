//! Microsoft Purview objects through Security & Compliance PowerShell REST: DLP policies with their
//! rules, sensitivity labels, label policies, adaptive scopes, insider risk policies and DSPM
//! collection policies. Same InvokeCommand protocol and planner shape as Defender for Office
//! (`exchange_write.rs`); the parameters come from `purview_catalog.json`, built from Microsoft Learn.
//!
//! What the service does, from the live check: New- returns the object and Set- nothing; removed
//! objects stay listed as `Mode: PendingDeletion` for a while; a single hashtable parameter binds only
//! as JSON text; Set- changes workload locations through `Add…` and `Remove…`.

use std::collections::HashMap;
use std::sync::OnceLock;

use serde_json::{json, Map, Value};

use crate::exchange_admin::{invoke_get, request_error, text, COMPLIANCE_API_BASE};
use crate::exchange_write::{blank, call, checked, required_name, same_value, ExchangeCall};
use crate::graph::{GraphClient, GraphError};

/// The catalog as written, in the order the editor shows it (`Value` sorts keys).
pub const PURVIEW_CATALOG_JSON: &str = include_str!("purview_catalog.json");

pub fn purview_catalog() -> &'static Value {
    static CATALOG: OnceLock<Value> = OnceLock::new();
    CATALOG.get_or_init(|| serde_json::from_str(PURVIEW_CATALOG_JSON).expect("purview_catalog.json is valid JSON"))
}

fn entry(kind: &str) -> &'static Value {
    &purview_catalog()[kind]
}

fn get_call(kind: &str) -> Option<(&'static str, Value)> {
    Some(match kind {
        // shortcut: lists read locations as display names (extended properties made the list slow); the inspector reads addresses.
        "purview:dlp" => ("Get-DlpCompliancePolicy", json!({})),
        // Detailed label actions are the parameter-shaped properties the editor reads (EncryptionEnabled, ApplyContentMarking…).
        "purview:label" => ("Get-Label", json!({ "IncludeDetailedLabelActions": true })),
        "purview:labelPolicy" => ("Get-LabelPolicy", json!({})),
        "purview:adaptiveScope" => ("Get-AdaptiveScope", json!({})),
        "purview:insiderRisk" => ("Get-InsiderRiskPolicy", json!({})),
        "purview:collection" => ("Get-FeatureConfiguration", json!({ "FeatureScenario": "KnowYourData" })),
        _ => return None,
    })
}

/// Rows a list shows: not ones being deleted, and not the insider risk tenant settings row, whose name holds the tenant id.
fn listed(row: &Value) -> bool {
    row["Mode"].as_str() != Some("PendingDeletion") && row["InsiderRiskScenario"].as_str() != Some("TenantSetting")
}

pub(crate) async fn fetch_rows(access_token: &str, tenant_id: &str, kind: &str) -> Result<Vec<Value>, GraphError> {
    let (cmdlet, parameters) = get_call(kind).ok_or_else(|| request_error(400, format!("Unknown review kind: {kind}")))?;
    let list = invoke_get(COMPLIANCE_API_BASE, access_token, tenant_id, cmdlet, parameters);
    // DLP rules are read alongside their policies rather than after them.
    let (rows, rules) = if kind == "purview:dlp" {
        let rules = invoke_get(COMPLIANCE_API_BASE, access_token, tenant_id, "Get-DlpComplianceRule", json!({}));
        let (rows, rules) = futures::future::try_join(list, rules).await?;
        (rows, Some(rules))
    } else {
        (list.await?, None)
    };
    let params = &entry(kind)["params"];
    let mut rows: Vec<Value> = rows.into_iter().map(|row| normalize(kind, params, row)).filter(listed).collect();
    match kind {
        "purview:dlp" => join_rules(&mut rows, rules.unwrap_or_default()),
        "purview:label" => with_parent_names(&mut rows),
        _ => {}
    }
    Ok(rows)
}

/// One object for the inspector and the planners. A DLP policy is read on its own with its location
/// bindings, which give the address behind each display name; other kinds come from their list.
pub(crate) async fn fetch_row(access_token: &str, tenant_id: &str, kind: &str, id: &str) -> Result<Value, GraphError> {
    let found = |row: &Value| ["Guid", "ExchangeObjectId", "Name"].iter().any(|key| text(row, key).is_some_and(|value| value.eq_ignore_ascii_case(id)));
    let missing = || request_error(404, format!("{id} was not found."));
    if kind != "purview:dlp" {
        return fetch_rows(access_token, tenant_id, kind).await?.into_iter().find(|row| found(row)).ok_or_else(missing);
    }
    let parameters = json!({ "Identity": id, "IncludeExtendedProperties": true });
    let policies = invoke_get(COMPLIANCE_API_BASE, access_token, tenant_id, "Get-DlpCompliancePolicy", parameters).await?;
    // Learn: an Identity that matches nothing returns every policy, so the row is picked by id.
    let params = &entry(kind)["params"];
    let mut row = policies
        .into_iter()
        .map(|row| normalize(kind, params, row))
        .find(|row| listed(row) && found(row))
        .ok_or_else(missing)?;
    with_addresses(&mut row);
    let policy = text(&row, "Guid").unwrap_or_else(|| id.to_string());
    let rules = invoke_get(COMPLIANCE_API_BASE, access_token, tenant_id, "Get-DlpComplianceRule", json!({ "Policy": policy })).await?;
    let mut rows = vec![row];
    join_rules(&mut rows, rules);
    Ok(rows.remove(0))
}

/// Sensitive information types for the DLP condition picker. The full rows are about 3.7 MB, so only
/// what the picker shows is kept.
pub async fn fetch_sensitive_types(access_token: &str, tenant_id: &str) -> Result<Vec<Value>, GraphError> {
    let rows = invoke_get(COMPLIANCE_API_BASE, access_token, tenant_id, "Get-DlpSensitiveInformationType", json!({})).await?;
    let keep = ["Name", "Id", "Description", "Type", "RecommendedConfidenceLevel", "Publisher"];
    Ok(rows
        .iter()
        .map(|row| Value::Object(keep.iter().filter_map(|key| Some((key.to_string(), row.get(*key)?.clone()))).collect()))
        .collect())
}

/// Hashtables read back as lists of `{_key, _value}` entries (`#Exchange.GenericHashTable`), nested.
fn unpack(value: Value) -> Value {
    match value {
        Value::Array(items) if !items.is_empty() && items.iter().all(|item| item.get("_key").is_some()) => Value::Object(
            items
                .into_iter()
                .filter_map(|item| {
                    let key = item.get("_key")?.as_str()?.to_string();
                    Some((key, unpack(item.get("_value").cloned().unwrap_or(Value::Null))))
                })
                .collect(),
        ),
        Value::Array(items) => Value::Array(items.into_iter().map(unpack).collect()),
        Value::Object(map) => {
            Value::Object(map.into_iter().filter(|(key, _)| !key.contains("@odata.type")).map(|(key, value)| (key, unpack(value))).collect())
        }
        other => other,
    }
}

/// `ExchangeSender*` and similar recipients read back as JSON text; Set- takes the address.
fn recipient_address(text: &str) -> Option<String> {
    let parsed: Value = serde_json::from_str(text).ok().filter(|_| text.trim_start().starts_with('{'))?;
    parsed["PrimarySmtpAddress"].as_str().filter(|address| !address.is_empty()).map(str::to_string)
}

/// Key/Value objects, or the "[key, value]" text labels and label policies return, as one object.
fn settings_object(list: &Value) -> Map<String, Value> {
    list.as_array()
        .into_iter()
        .flatten()
        .filter_map(|entry| match entry {
            Value::String(pair) => {
                let (key, value) = pair.trim().trim_start_matches('[').trim_end_matches(']').split_once(", ")?;
                Some((key.trim().to_string(), Value::String(value.trim().to_string())))
            }
            other => Some((text(other, "Key")?, other.get("Value").cloned().unwrap_or(Value::Null))),
        })
        .collect()
}

fn normalize(kind: &str, params: &Value, row: Value) -> Value {
    let mut row = unpack(row);
    let Some(object) = row.as_object_mut() else {
        return row;
    };
    for value in object.values_mut() {
        if let Value::Array(items) = value {
            for item in items.iter_mut() {
                if let Some(address) = item.as_str().and_then(recipient_address) {
                    *item = Value::String(address);
                }
            }
        }
    }
    // Some lists read back as one comma-joined string (IncidentReportContent, ContentType).
    for (name, param) in params.as_object().into_iter().flatten() {
        if param["split"].as_bool() != Some(true) {
            continue;
        }
        if let Some(joined) = object.get(name).and_then(Value::as_str).map(str::to_string) {
            let parts = joined.split(',').map(str::trim).filter(|part| !part.is_empty() && *part != "None").map(Value::from).collect();
            object.insert(name.clone(), Value::Array(parts));
        }
    }
    if matches!(kind, "purview:label" | "purview:labelPolicy") {
        if let Some(settings) = object.get("Settings").map(settings_object) {
            // The documented keys are the AdvancedSettings parameter the editor changes.
            let advanced: Map<String, Value> = params["AdvancedSettings"]["keys"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(Value::as_str)
                .filter_map(|key| settings.iter().find(|(name, _)| name.eq_ignore_ascii_case(key)).map(|(_, value)| (key.to_string(), value.clone())))
                .collect();
            object.insert("AdvancedSettings".into(), Value::Object(advanced));
            object.insert("Settings".into(), Value::Object(settings));
        }
    }
    if kind == "purview:label" {
        // Label actions arrive as JSON text with Key/Value settings.
        if let Some(actions) = object.get("LabelActions").and_then(Value::as_array).cloned() {
            let parsed = actions
                .iter()
                .map(|action| {
                    let mut action = action.as_str().and_then(|raw| serde_json::from_str::<Value>(raw).ok()).unwrap_or_else(|| action.clone());
                    if let Some(settings) = action.get("Settings").map(settings_object) {
                        action["Settings"] = Value::Object(settings);
                    }
                    action
                })
                .collect();
            object.insert("LabelActions".into(), Value::Array(parsed));
        }
    }
    row
}

/// Sublabels name their parent by Guid; the parent's name is what another tenant can match on.
fn with_parent_names(rows: &mut [Value]) {
    let names: HashMap<String, String> = rows.iter().filter_map(|row| Some((text(row, "Guid")?.to_lowercase(), text(row, "Name")?))).collect();
    for row in rows.iter_mut() {
        if let Some(parent) = text(row, "ParentId").and_then(|id| names.get(&id.to_lowercase()).cloned()) {
            row["ParentName"] = Value::String(parent);
        }
    }
}

/// Puts each DLP policy's rules under `rules`, in priority order. A rule names its policy by Guid.
fn join_rules(policies: &mut [Value], rules: Vec<Value>) {
    let params = &entry("purview:dlp")["rules"]["params"];
    let mut by_policy: HashMap<String, Vec<Value>> = HashMap::new();
    for rule in rules.into_iter().map(|rule| normalize("rule", params, rule)).filter(listed) {
        if let Some(policy) = text(&rule, "Policy") {
            by_policy.entry(policy.to_lowercase()).or_default().push(rule);
        }
    }
    for policy in policies.iter_mut() {
        let mut rules = text(policy, "Guid").and_then(|guid| by_policy.remove(&guid.to_lowercase())).unwrap_or_default();
        rules.sort_by_key(|rule| rule["Priority"].as_i64().unwrap_or(i64::MAX));
        policy["rules"] = Value::Array(rules);
    }
}

/// DLP workload locations read back as display names, but Remove… needs the address. The extended
/// properties list every binding with both; they're dropped afterwards, since they carry tenant ids.
fn with_addresses(row: &mut Value) {
    let Some(extended) = row.as_object_mut().and_then(|object| object.remove("ExtendedProperties")) else {
        return;
    };
    let parse = |value: &Value| match value {
        Value::String(raw) => serde_json::from_str(raw).unwrap_or(Value::Null),
        other => other.clone(),
    };
    let bindings = parse(&parse(&extended)["DlpBindings"]);
    let mut addresses = HashMap::new();
    for side in ["Inclusions", "Exclusions"] {
        for binding in bindings[side].as_array().into_iter().flatten() {
            if let (Some(display), Some(address)) = (text(binding, "DisplayName"), text(binding, "Name")) {
                addresses.insert(display.to_lowercase(), address);
            }
        }
    }
    for (name, _) in entry("purview:dlp")["params"].as_object().into_iter().flatten().filter(|(_, param)| param.get("add").is_some()) {
        if let Some(Value::Array(items)) = row.get_mut(name.as_str()) {
            for item in items.iter_mut() {
                if let Some(address) = item.as_str().and_then(|display| addresses.get(&display.to_lowercase())) {
                    *item = Value::String(address.clone());
                }
            }
        }
    }
}

/// What a pack keeps of a row: its name, the parameters Axis sends, a label's group flag and parent,
/// and DLP rules. Ids, distinguished names and the tenant's domain stay out.
pub(crate) fn pack_object(kind: &str, row: &Value) -> Value {
    let keep = |from: &Value, params: &Value, extra: &[&str]| -> Value {
        let names = params.as_object().into_iter().flat_map(|params| params.keys().map(String::as_str));
        Value::Object(extra.iter().copied().chain(names).filter_map(|name| Some((name.to_string(), from.get(name)?.clone()))).collect())
    };
    let entry = entry(kind);
    let mut object = keep(row, &entry["params"], &["Name", "IsLabelGroup", "ParentName"]);
    if let Some(rules) = row["rules"].as_array() {
        object["rules"] = rules.iter().map(|rule| keep(rule, &entry["rules"]["params"], &["Name", "IsAdvancedRule"])).collect();
    }
    object
}

/// Every cmdlet a Purview kind may run. Planners only build these; `invoke_write` checks again.
pub(crate) fn write_cmdlets(kind: &str) -> Vec<String> {
    let entry = entry(kind);
    [entry, &entry["rules"]]
        .iter()
        .flat_map(|section| ["cmdlet", "createCmdlet", "removeCmdlet"].map(|key| section[key].as_str().map(str::to_string)))
        .flatten()
        .collect()
}

fn empty(value: &Value) -> bool {
    blank(Some(value)) || value.as_object().is_some_and(Map::is_empty)
}

fn strings(value: Option<&Value>) -> Vec<String> {
    match value {
        Some(Value::Array(items)) => items.iter().filter_map(Value::as_str).map(str::to_string).collect(),
        Some(Value::String(one)) if !one.trim().is_empty() => vec![one.clone()],
        _ => Vec::new(),
    }
}

fn parsed(value: Option<&Value>) -> Option<Value> {
    match value {
        Some(Value::String(raw)) if !raw.trim().is_empty() => serde_json::from_str(raw).ok().or_else(|| Some(Value::String(raw.clone()))),
        Some(other) if !empty(other) => Some(other.clone()),
        _ => None,
    }
}

/// Sensitive information types as Learn writes them: name, counts and confidence level. Reads add
/// id, min/max confidence (deprecated: sending them draws a warning) and the default classifier type.
fn sensitive_info(value: &Value) -> Value {
    match value {
        Value::Array(items) => Value::Array(items.iter().map(sensitive_info).collect()),
        Value::Object(map) => {
            let is_type = map.keys().any(|key| key.eq_ignore_ascii_case("mincount") || key.eq_ignore_ascii_case("confidencelevel"));
            Value::Object(
                map.iter()
                    .filter(|(key, value)| {
                        let key = key.to_ascii_lowercase();
                        !is_type
                            || !(matches!(key.as_str(), "id" | "minconfidence" | "maxconfidence")
                                || (key == "classifiertype" && value.as_str().is_some_and(|kind| kind.eq_ignore_ascii_case("Content"))))
                    })
                    .map(|(key, value)| (key.clone(), sensitive_info(value)))
                    .collect(),
            )
        }
        other => other.clone(),
    }
}

fn encode(param: &Value, value: &Value) -> Value {
    match (param["type"].as_str(), value) {
        // A single hashtable binds only as JSON text, and JSON-typed parameters are text.
        (Some("keyValues" | "json"), Value::Object(_) | Value::Array(_)) => Value::String(value.to_string()),
        (Some("multi"), Value::Array(items)) => Value::String(
            items.iter().filter_map(Value::as_str).collect::<Vec<_>>().join(param["join"].as_str().unwrap_or(", ")),
        ),
        (Some("sensitiveInfo"), _) => sensitive_info(value),
        _ => value.clone(),
    }
}

/// Catalog parameters the row gives a value, for New- calls. Locations go in as they are.
fn create_values(params: &Value, row: &Value) -> Map<String, Value> {
    params
        .as_object()
        .into_iter()
        .flatten()
        .filter(|(name, param)| param["setOnly"].as_bool() != Some(true) && row.get(name.as_str()).is_some_and(|value| !empty(value)))
        .map(|(name, param)| (name.clone(), encode(param, &row[name.as_str()])))
        .collect()
}

/// Changed and added keys with their values; removed keys as "" (Learn: a null string removes a setting).
fn key_values_diff(live: Option<&Value>, wanted: &Value) -> Option<Map<String, Value>> {
    let object = |value: Option<Value>| value.and_then(|value| value.as_object().cloned()).unwrap_or_default();
    let (have, want) = (object(parsed(live)), object(parsed(Some(wanted))));
    let find = |map: &Map<String, Value>, key: &str| map.iter().find(|(name, _)| name.eq_ignore_ascii_case(key)).map(|(_, value)| value.clone());
    let mut diff: Map<String, Value> =
        want.iter().filter(|(key, value)| !same_value(find(&have, key).as_ref(), Some(value))).map(|(key, value)| (key.clone(), value.clone())).collect();
    for key in have.keys().filter(|key| find(&want, key).is_none()) {
        diff.insert(key.clone(), Value::String(String::new()));
    }
    (!diff.is_empty()).then_some(diff)
}

/// Set- parameters that make `live` match `wanted`. Keys the row leaves out are left alone; locations
/// and published labels change through their `Add…`/`Remove…` parameters.
fn update_values(params: &Value, live: &Value, wanted: &Value) -> Map<String, Value> {
    let mut sent = Map::new();
    for (name, param) in params.as_object().into_iter().flatten() {
        let Some(want) = wanted.get(name.as_str()) else { continue };
        if param["createOnly"].as_bool() == Some(true) {
            continue;
        }
        let have = live.get(name.as_str());
        if let (Some(add), Some(remove)) = (param["add"].as_str(), param["remove"].as_str()) {
            let (have, want) = (strings(have), strings(Some(want)));
            let missing = |from: &[String], other: &[String]| -> Vec<Value> {
                from.iter().filter(|item| !other.iter().any(|kept| kept.eq_ignore_ascii_case(item))).map(|item| Value::String(item.clone())).collect()
            };
            let (added, removed) = (missing(&want, &have), missing(&have, &want));
            if !added.is_empty() {
                sent.insert(add.into(), Value::Array(added));
            }
            if !removed.is_empty() {
                sent.insert(remove.into(), Value::Array(removed));
            }
            continue;
        }
        let changed = match param["type"].as_str() {
            Some("keyValues") => {
                if let Some(diff) = key_values_diff(have, want) {
                    sent.insert(name.clone(), Value::String(Value::Object(diff).to_string()));
                }
                continue;
            }
            Some("json") => parsed(have) != parsed(Some(want)),
            _ => !same_value(have, Some(want)),
        };
        if changed {
            sent.insert(name.clone(), if empty(want) { Value::Null } else { encode(param, want) });
        }
    }
    // Parameters the service only takes together (insider risk Triggers and TriggerInsightGroups).
    let partners: Vec<String> = sent
        .keys()
        .flat_map(|name| params[name.as_str()]["with"].as_array().cloned().unwrap_or_default())
        .filter_map(|partner| partner.as_str().map(str::to_string))
        .collect();
    for partner in partners {
        if let (false, Some(value)) = (sent.contains_key(&partner), wanted.get(&partner)) {
            sent.insert(partner.clone(), encode(&params[partner.as_str()], value));
        }
    }
    sent
}

fn ident(row: &Value) -> Result<Map<String, Value>, String> {
    let id = text(row, "Guid").or_else(|| text(row, "Name")).ok_or("The object has no Guid or name.")?;
    Ok(Map::from_iter([("Identity".to_string(), Value::String(id))]))
}

fn rules_of(row: &Value) -> Vec<&Value> {
    row["rules"].as_array().map(|rules| rules.iter().collect()).unwrap_or_default()
}

/// A rule's parameters. Conditions kept in `AdvancedRule` are sent there, not as the parameters it mirrors.
fn rule_params(rule: &Value) -> Value {
    let mut params = entry("purview:dlp")["rules"]["params"].clone();
    if let Some(map) = params.as_object_mut() {
        if rule["IsAdvancedRule"].as_bool() == Some(true) {
            map.remove("ContentContainsSensitiveInformation");
            map.remove("ExceptIfContentContainsSensitiveInformation");
        } else {
            map.remove("AdvancedRule");
        }
    }
    params
}

fn new_rule(policy: &str, rule: &Value) -> Result<ExchangeCall, String> {
    let section = &entry("purview:dlp")["rules"];
    let name = required_name(rule).map_err(|_| "Every rule needs a name.".to_string())?;
    let params = rule_params(rule);
    let mut parameters = checked(&params, create_values(&params, rule))?;
    parameters.insert("Name".into(), name.into());
    parameters.insert(section["link"].as_str().unwrap_or("Policy").into(), policy.into());
    Ok(call(section["createCmdlet"].as_str().unwrap_or_default(), parameters))
}

pub(crate) fn plan_create(kind: &str, row: &Value) -> Result<Vec<ExchangeCall>, String> {
    let entry = entry(kind);
    let params = &entry["params"];
    let create = entry["createCmdlet"].as_str().ok_or("This can't be created.")?;
    let name = required_name(row)?;
    if let Some(max) = entry["nameMaxLength"].as_u64() {
        if name.chars().count() as u64 > max {
            return Err(format!("The name is longer than {max} characters."));
        }
    }
    let mut parameters = Map::from_iter([("Name".to_string(), Value::String(name.clone()))]);
    parameters.extend(entry["createWith"].as_object().cloned().unwrap_or_default());
    let values = checked(params, create_values(params, row))?;
    if kind == "purview:insiderRisk" {
        // New- takes only the name and scenario and creates an enabled policy with no locations, so the
        // copy's settings follow in Set- calls (locations last) and it starts turned off.
        let scenario = values.get("InsiderRiskScenario").cloned().ok_or("The policy has no InsiderRiskScenario to copy.")?;
        parameters.insert("InsiderRiskScenario".into(), scenario);
        let (locations, settings): (Map<String, Value>, Map<String, Value>) =
            values.into_iter().filter(|(key, _)| params[key.as_str()]["createOnly"].as_bool() != Some(true)).partition(|(key, _)| params[key.as_str()].get("add").is_some());
        let target = Map::from_iter([("Identity".to_string(), Value::String(name.clone()))]);
        let mut set = target.clone();
        set.insert("Enabled".into(), Value::Bool(false));
        set.extend(settings);
        let mut calls = vec![call(create, parameters), call(entry["cmdlet"].as_str().unwrap_or_default(), set)];
        if !locations.is_empty() {
            let mut place = target;
            place.extend(locations.into_iter().map(|(key, value)| (params[key.as_str()]["add"].as_str().unwrap_or(&key).to_string(), value)));
            calls.push(call(entry["cmdlet"].as_str().unwrap_or_default(), place));
        }
        return Ok(calls);
    }
    let mut values = values;
    match kind {
        "purview:label" => {
            let display = values.get("DisplayName").cloned().unwrap_or_else(|| Value::String(name.clone()));
            values.insert("DisplayName".into(), display.clone());
            values.entry("Tooltip").or_insert(display);
            if row["IsLabelGroup"].as_bool() == Some(true) {
                values.insert("IsLabelGroup".into(), Value::Bool(true));
            }
            // A sublabel names its parent by name across tenants (`ParentName`), else by this tenant's Guid.
            if let Some(parent) = text(row, "ParentName").or_else(|| text(row, "ParentId")) {
                values.insert("ParentId".into(), parent.into());
            }
        }
        "purview:labelPolicy" if !values.contains_key("ExchangeLocation") && !values.contains_key("ModernGroupLocation") => {
            return Err("Publish the policy to someone: add users, groups or All.".into());
        }
        "purview:adaptiveScope" if !values.contains_key("LocationType") => {
            return Err("Choose what the scope covers: users, groups or sites.".into());
        }
        "purview:adaptiveScope" if !values.contains_key("RawQuery") && !values.contains_key("FilterConditions") => {
            return Err("Enter a query or filter conditions.".into());
        }
        "purview:collection" if !values.contains_key("ScenarioConfig") => {
            return Err("Enter the collection settings (ScenarioConfig).".into());
        }
        _ => {}
    }
    parameters.extend(values);
    let mut calls = vec![call(create, parameters)];
    if kind == "purview:dlp" {
        for rule in rules_of(row) {
            calls.push(new_rule(&name, rule)?);
        }
    }
    Ok(calls)
}

/// Set- calls that make `live` match `wanted`; DLP rules are matched by name, so a new rule is
/// created, a missing one removed and a changed one set. Empty when they already match.
pub(crate) fn plan_update(kind: &str, live: &Value, wanted: &Value) -> Result<Vec<ExchangeCall>, String> {
    let entry = entry(kind);
    let params = &entry["params"];
    let mut calls = Vec::new();
    let changed = checked(params, update_values(params, live, wanted))?;
    if !changed.is_empty() {
        let mut parameters = ident(live)?;
        parameters.extend(changed);
        calls.push(call(entry["cmdlet"].as_str().unwrap_or_default(), parameters));
    }
    if kind == "purview:dlp" && wanted.get("rules").is_some() {
        let section = &entry["rules"];
        let (live_rules, wanted_rules) = (rules_of(live), rules_of(wanted));
        let named = |rules: &[&Value], rule: &Value| -> Option<Value> {
            let name = text(rule, "Name")?;
            rules.iter().find(|other| text(other, "Name").is_some_and(|other| other.eq_ignore_ascii_case(&name))).map(|rule| (*rule).clone())
        };
        for live_rule in &live_rules {
            if named(&wanted_rules, live_rule).is_none() {
                let mut parameters = ident(live_rule)?;
                parameters.insert("Confirm".into(), Value::Bool(false));
                calls.push(call(section["removeCmdlet"].as_str().unwrap_or_default(), parameters));
            }
        }
        let policy = text(live, "Name").ok_or("The policy has no name.")?;
        for wanted_rule in &wanted_rules {
            match named(&live_rules, wanted_rule) {
                Some(live_rule) => {
                    let params = rule_params(wanted_rule);
                    let changed = checked(&params, update_values(&params, &live_rule, wanted_rule))?;
                    if !changed.is_empty() {
                        let mut parameters = ident(&live_rule)?;
                        parameters.extend(changed);
                        calls.push(call(section["cmdlet"].as_str().unwrap_or_default(), parameters));
                    }
                }
                None => calls.push(new_rule(&policy, wanted_rule)?),
            }
        }
    }
    Ok(calls)
}

pub(crate) fn plan_delete(kind: &str, live: &Value) -> Result<Vec<ExchangeCall>, String> {
    let remove = entry(kind)["removeCmdlet"].as_str().ok_or("This can't be deleted.")?;
    let mut parameters = ident(live)?;
    parameters.insert("Confirm".into(), Value::Bool(false));
    Ok(vec![call(remove, parameters)])
}

/// On/off through the kind's `state` parameter (DLP and collection `Mode`, insider risk `Enabled`).
pub(crate) fn plan_set_enabled(kind: &str, live: &Value, enabled: bool) -> Result<Vec<ExchangeCall>, String> {
    let entry = entry(kind);
    let param = entry["state"]["param"].as_str().ok_or("This has no on/off switch.")?;
    let value = entry["state"][if enabled { "on" } else { "off" }].clone();
    if same_value(live.get(param), Some(&value)) {
        return Ok(Vec::new());
    }
    let mut parameters = ident(live)?;
    parameters.insert(param.into(), value);
    Ok(vec![call(entry["cmdlet"].as_str().unwrap_or_default(), parameters)])
}

/// Label policy locations read back as display names, and Remove… only takes an address. Before a save
/// removes one, its address is looked up in Entra: users for mailboxes, groups for Microsoft 365 groups.
/// A name without exactly one match is refused rather than guessed.
pub(crate) async fn resolve_label_policy_names(graph_token: &str, live: &mut Value, wanted: &Value) -> Result<(), String> {
    let client = GraphClient::new();
    for (name, collection, noun) in [
        ("ExchangeLocation", "users", "user"),
        ("ExchangeLocationException", "users", "user"),
        ("ModernGroupLocation", "groups", "group"),
    ] {
        let Some(want) = wanted.get(name).map(|value| strings(Some(value))) else { continue };
        let Some(Value::Array(items)) = live.get_mut(name) else { continue };
        for item in items.iter_mut() {
            let Some(display) = item.as_str().map(str::to_string) else { continue };
            if display.contains('@') || display.eq_ignore_ascii_case("All") || want.iter().any(|kept| kept.eq_ignore_ascii_case(&display)) {
                continue;
            }
            let filter = format!("displayName eq '{}'", display.replace('\'', "''"));
            let path = format!("/{collection}?$filter={}&$select=mail,userPrincipalName&$top=2", urlencoding::encode(&filter));
            let found: Value = client.fetch(graph_token, &path, "beta").await.map_err(|error| error.to_string())?;
            let address = match found["value"].as_array().map(Vec::as_slice) {
                Some([only]) => text(only, "mail").or_else(|| text(only, "userPrincipalName")),
                _ => None,
            };
            let address = address.ok_or_else(|| {
                format!("{display}: Axis couldn't find exactly one {noun} with this display name, so it can't remove it by name. Remove it in the Purview portal.")
            })?;
            *item = Value::String(address);
        }
    }
    Ok(())
}
