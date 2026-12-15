//! Defender for Office 365 writes through Exchange Online PowerShell REST: create, edit, delete and
//! turn on or off. Every source (an editor draft, Standard/Strict values, a copy, a JSON import, a
//! pack) is the row Axis reads: the policy's properties with its rule under `rule`. Planners turn a
//! row into cmdlet calls, and a dry run returns those calls so the user reviews exactly what is sent.
//!
//! Only parameters in `mdo_catalog.json` are sent, so read-only properties in imports are ignored.
//! A key the row leaves out is left alone; an explicit `null`, `""` or `[]` clears the value.

use std::collections::BTreeSet;
use std::sync::OnceLock;
use std::time::Duration;

use reqwest::Method;
use serde::Serialize;
use serde_json::{json, Map, Value};

use crate::exchange_admin::{
    fetch_exchange_review_object, fetch_exchange_review_objects, invoke, is_compliance_review_kind, spec_for, text,
    ADMIN_API_BASE, COMPLIANCE_API_BASE,
};
use crate::purview;
use crate::graph::GraphError;
use crate::write_log::{self, WriteRecord};

/// The catalog as written. Its order is the Defender portal's, which `Value` loses (serde_json sorts keys).
pub const MDO_CATALOG_JSON: &str = include_str!("mdo_catalog.json");

/// Settable parameters per kind with control types, options, and Microsoft's Standard/Strict values.
/// Names, types and options were read from the service itself.
pub fn mdo_catalog() -> &'static Value {
    static CATALOG: OnceLock<Value> = OnceLock::new();
    CATALOG.get_or_init(|| serde_json::from_str(MDO_CATALOG_JSON).expect("mdo_catalog.json is valid JSON"))
}

#[derive(Clone, Debug, Serialize)]
pub struct ExchangeCall {
    pub cmdlet: String,
    pub parameters: Value,
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExchangeWriteResult {
    /// The row id this result is about (bulk runs).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    /// Every planned call, in order. A dry run stops here.
    pub calls: Vec<ExchangeCall>,
    /// How many of `calls` ran.
    pub done: usize,
    pub warnings: Vec<String>,
    pub error: Option<String>,
    /// The row as Exchange has it after the write.
    pub object: Option<Value>,
}

const PRESET_NOUNS: [&str; 2] = ["EOPProtectionPolicyRule", "ATPProtectionPolicyRule"];
const BUILT_IN_QUARANTINE: [&str; 3] =
    ["AdminOnlyAccessPolicy", "DefaultFullAccessPolicy", "DefaultFullAccessWithNotificationPolicy"];

/// Policy and rule nouns (`AntiPhishPolicy`, `AntiPhishRule`) and the rule parameter naming its policy.
fn nouns(kind: &str) -> Option<(&'static str, Option<(&'static str, &'static str)>)> {
    let spec = spec_for(kind)?;
    let noun = |cmdlet: &'static str| cmdlet.trim_start_matches("Get-");
    Some((noun(spec.policy), spec.rule.map(|(rule, link)| (noun(rule), link))))
}

/// Every cmdlet a kind may run. Planners only build these; `invoke_write` checks again.
fn write_cmdlets(kind: &str) -> Vec<String> {
    if is_compliance_review_kind(kind) {
        return purview::write_cmdlets(kind);
    }
    let verbs = |noun: &str, verbs: &[&str]| verbs.iter().map(|verb| format!("{verb}-{noun}")).collect::<Vec<_>>();
    match kind {
        "mdo:presetPolicies" => PRESET_NOUNS.iter().flat_map(|noun| verbs(noun, &["Set", "Enable", "Disable"])).collect(),
        "mdo:allowBlock" => verbs("TenantAllowBlockListItems", &["New", "Set", "Remove"]),
        "mdo:atpGlobal" => verbs("AtpPolicyForO365", &["Set"]),
        "mdo:dkim" => verbs("DkimSigningConfig", &["New", "Set", "Rotate"]),
        "mdo:quarantine" => verbs("QuarantinePolicy", &["New", "Set", "Remove"]),
        _ => match nouns(kind) {
            Some((policy, Some((rule, _)))) => {
                [verbs(policy, &["New", "Set", "Remove"]), verbs(rule, &["New", "Set", "Remove", "Enable", "Disable"])].concat()
            }
            _ => Vec::new(),
        },
    }
}

/// Why a row can't be changed from Axis, if it can't. The UI mirrors this in `mdoCatalog.ts`.
pub fn mdo_read_only_reason(kind: &str, row: &Value) -> Option<&'static str> {
    if kind != "mdo:presetPolicies" && matches!(row["RecommendedPolicyType"].as_str(), Some("Standard" | "Strict")) {
        return Some("This policy belongs to a preset security policy. Change who it applies to under Preset policies.");
    }
    if row["IsBuiltInProtection"].as_bool() == Some(true) {
        return Some("Built-in protection is managed by Microsoft.");
    }
    if kind == "mdo:quarantine" && text(row, "Name").is_some_and(|name| BUILT_IN_QUARANTINE.contains(&name.as_str())) {
        return Some("Built-in quarantine policies can't be changed.");
    }
    None
}

pub(crate) fn blank(value: Option<&Value>) -> bool {
    match value {
        None | Some(Value::Null) => true,
        Some(Value::String(text)) => text.trim().is_empty(),
        Some(Value::Array(items)) => items.is_empty(),
        _ => false,
    }
}

fn scalar(value: &Value) -> String {
    match value {
        Value::String(text) => text.trim().to_lowercase(),
        other => other.to_string().to_lowercase(),
    }
}

/// Exchange compares case-insensitively and lists are unordered. Null, `""`, `[]` and missing all mean "not set".
pub(crate) fn same_value(live: Option<&Value>, wanted: Option<&Value>) -> bool {
    let set = |value: &Value| -> BTreeSet<String> {
        match value {
            Value::Array(items) => items.iter().map(scalar).collect(),
            other => BTreeSet::from([scalar(other)]),
        }
    };
    match (live, wanted) {
        _ if blank(live) || blank(wanted) => blank(live) && blank(wanted),
        (Some(live), Some(wanted)) => set(live) == set(wanted),
        _ => false,
    }
}

/// A read-only "never set" value, such as `IntraOrgFilterState: Default`. The service refuses it as
/// input, so it's never sent: the setting is left as it is.
fn unset(param: &Value, value: Option<&Value>) -> bool {
    matches!((param["unset"].as_str(), value.and_then(Value::as_str)), (Some(unset), Some(value)) if unset == value)
}

/// Catalog parameters the row sets to something other than the live value.
fn changes(params: &Value, live: &Value, wanted: &Value) -> Map<String, Value> {
    params
        .as_object()
        .into_iter()
        .flatten()
        .filter(|(name, param)| wanted.get(name.as_str()).is_some() && !unset(param, wanted.get(name.as_str())))
        .map(|(name, _)| name)
        .filter(|name| !same_value(live.get(name.as_str()), wanted.get(name.as_str())))
        .map(|name| {
            let value = &wanted[name.as_str()];
            (name.clone(), if blank(Some(value)) { Value::Null } else { value.clone() })
        })
        .collect()
}

/// Catalog parameters the row gives a value, for New- calls.
fn values(params: &Value, row: &Value) -> Map<String, Value> {
    params
        .as_object()
        .into_iter()
        .flatten()
        .filter(|(name, param)| !blank(row.get(name.as_str())) && !unset(param, row.get(name.as_str())))
        .map(|(name, _)| (name.clone(), row[name.as_str()].clone()))
        .collect()
}

fn identity(row: &Value) -> Result<String, String> {
    text(row, "Identity").or_else(|| text(row, "Name")).ok_or_else(|| "The object has no Identity.".to_string())
}

pub(crate) fn call(cmdlet: impl Into<String>, parameters: Map<String, Value>) -> ExchangeCall {
    ExchangeCall { cmdlet: cmdlet.into(), parameters: Value::Object(parameters) }
}

fn target(live: &Value) -> Result<Map<String, Value>, String> {
    Ok(Map::from_iter([("Identity".to_string(), Value::String(identity(live)?))]))
}

fn push_set(calls: &mut Vec<ExchangeCall>, cmdlet: String, live: &Value, changed: Map<String, Value>) -> Result<(), String> {
    if !changed.is_empty() {
        let mut parameters = target(live)?;
        parameters.extend(changed);
        calls.push(call(cmdlet, parameters));
    }
    Ok(())
}

/// Enable-/Disable- when the row's `State` differs from the live one.
fn state_call(noun: &str, live: &Value, wanted: &Value) -> Result<Option<ExchangeCall>, String> {
    let Some(state) = wanted.get("State").and_then(Value::as_str) else {
        return Ok(None);
    };
    if live["State"].as_str().is_some_and(|current| current.eq_ignore_ascii_case(state)) {
        return Ok(None);
    }
    let verb = match state.to_ascii_lowercase().as_str() {
        "enabled" => "Enable",
        "disabled" => "Disable",
        _ => return Err(format!("Unknown state {state}.")),
    };
    Ok(Some(call(format!("{verb}-{noun}"), target(live)?)))
}

fn preset_noun(live: &Value) -> Result<&'static str, String> {
    match live["ProtectionLayer"].as_str() {
        Some("Exchange Online Protection") => Ok(PRESET_NOUNS[0]),
        Some("Defender for Office 365") => Ok(PRESET_NOUNS[1]),
        _ => Err("Unknown preset policy layer.".into()),
    }
}

fn rule_of(row: &Value) -> Option<&Value> {
    row.get("rule").filter(|rule| rule.is_object())
}

/// Reads return quarantine permissions as text; writes take `EndUserQuarantinePermissionsValue`.
pub(crate) fn with_permissions_value(mut row: Value) -> Value {
    if row.get("EndUserQuarantinePermissionsValue").is_some() {
        return row;
    }
    let Some(listed) = row["EndUserQuarantinePermissions"].as_str().map(str::to_string) else {
        return row;
    };
    let bits = &mdo_catalog()["mdo:quarantine"]["params"]["EndUserQuarantinePermissionsValue"]["bits"];
    let bit = |name: &str| bits.as_array()?.iter().find(|bit| bit["name"].as_str() == Some(name))?["bit"].as_u64();
    let value: u64 = listed
        .trim_matches(|c| c == '[' || c == ']')
        .lines()
        .filter_map(|line| line.split_once(':'))
        .filter(|(_, on)| on.trim().eq_ignore_ascii_case("true"))
        .filter_map(|(name, _)| bit(name.trim()))
        .sum();
    if let Some(object) = row.as_object_mut() {
        object.insert("EndUserQuarantinePermissionsValue".into(), value.into());
    }
    row
}

fn is_domain(text: &str) -> bool {
    text.len() <= 253
        && text.contains('.')
        && text.split('.').all(|label| !label.is_empty() && label.chars().all(|c| c.is_alphanumeric() || c == '-'))
}

fn is_email(text: &str) -> bool {
    text.rsplit_once('@')
        .is_some_and(|(local, domain)| !local.is_empty() && !local.contains(char::is_whitespace) && is_domain(domain))
}

/// Why `text` doesn't fit the syntax Microsoft Learn gives for the parameter (`format`, `maxLength`).
fn syntax_problem(param: &Value, text: &str) -> Option<String> {
    if let Some(max) = param["maxLength"].as_u64() {
        if text.chars().count() as u64 > max {
            return Some(format!("is longer than {max} characters"));
        }
    }
    let (ok, problem) = match param["format"].as_str() {
        Some("email") => (is_email(text), "isn't an email address"),
        Some("domain") => (is_domain(text), "isn't a domain name"),
        Some("nameEmail") => (
            text.rsplit_once(';').is_some_and(|(name, mail)| !name.trim().is_empty() && is_email(mail.trim())),
            "needs a display name and an email address, written as Display name;email",
        ),
        Some("fileType") => (
            !text.is_empty() && text.chars().all(char::is_alphanumeric),
            "isn't a file type: use the extension alone, such as exe",
        ),
        Some("xheader") => (!text.contains(|c: char| c.is_whitespace() || c == ':'), "can't contain spaces or colons"),
        _ => (true, ""),
    };
    (!ok).then(|| problem.to_string())
}

/// Checks the values about to be sent against Microsoft Learn's syntax for each parameter, and spells
/// `allowed` values as Learn lists them. Exchange's own answer to a bad value can be a bare exception
/// type, which doesn't say which value or why.
pub(crate) fn checked(params: &Value, mut sent: Map<String, Value>) -> Result<Map<String, Value>, String> {
    let mut problems = Vec::new();
    for (name, value) in sent.iter_mut() {
        let param = &params[name.as_str()];
        let entries: Vec<&mut Value> = match value {
            Value::Array(items) => items.iter_mut().collect(),
            other => vec![other],
        };
        for entry in entries {
            let Some(text) = entry.as_str().map(|text| text.trim().to_string()) else {
                continue;
            };
            let problem = match param["allowed"].as_array() {
                Some(allowed) => match allowed.iter().filter_map(Value::as_str).find(|item| item.eq_ignore_ascii_case(&text)) {
                    Some(item) => {
                        *entry = Value::String(item.to_string());
                        None
                    }
                    None => Some("isn't a value Microsoft Learn lists for this setting".to_string()),
                },
                None => syntax_problem(param, &text),
            };
            if let Some(problem) = problem {
                problems.push(format!("{name}: \"{text}\" {problem}."));
            }
        }
    }
    if problems.is_empty() {
        Ok(sent)
    } else {
        Err(problems.join(" "))
    }
}

/// Learn's entry syntax per Tenant Allow/Block List type.
fn check_entries(list_type: &str, entries: &[Value]) -> Result<(), String> {
    let problems: Vec<String> = entries
        .iter()
        .filter_map(Value::as_str)
        .filter_map(|entry| {
            let problem = match list_type.to_ascii_lowercase().as_str() {
                "sender" if !(is_email(entry) || is_domain(entry)) => "isn't an email address or a domain",
                "url" if entry.chars().count() > 250 || entry.contains(char::is_whitespace) => {
                    "isn't a URL entry: at most 250 characters, without spaces"
                }
                "filehash" if entry.len() != 64 || !entry.chars().all(|c| c.is_ascii_hexdigit()) => {
                    "isn't a SHA256 hash: 64 hexadecimal characters"
                }
                _ => return None,
            };
            Some(format!("\"{entry}\" {problem}."))
        })
        .collect();
    if problems.is_empty() {
        Ok(())
    } else {
        Err(problems.join(" "))
    }
}

pub(crate) fn required_name(row: &Value) -> Result<String, String> {
    text(row, "Name").map(|name| name.trim().to_string()).ok_or_else(|| "Enter a name.".to_string())
}

/// New- calls for a row. Policies with rules need someone to apply to.
pub fn plan_create(kind: &str, row: &Value) -> Result<Vec<ExchangeCall>, String> {
    if is_compliance_review_kind(kind) {
        return purview::plan_create(kind, row);
    }
    let entry = &mdo_catalog()[kind];
    let params = &entry["params"];
    match kind {
        "mdo:atpGlobal" | "mdo:presetPolicies" => Err("This can't be created. Change the existing one instead.".into()),
        "mdo:dkim" => {
            let domain = text(row, "DomainName").or_else(|| text(row, "Domain")).ok_or("Enter the domain to sign.")?;
            let mut parameters = checked(params, values(params, row))?;
            let mut create_only = values(&entry["createOnly"], row);
            create_only.insert("DomainName".into(), domain.into());
            parameters.extend(checked(&entry["createOnly"], create_only)?);
            parameters.entry("Enabled").or_insert(Value::Bool(false));
            Ok(vec![call("New-DkimSigningConfig", parameters)])
        }
        "mdo:allowBlock" => {
            let list_type = text(row, "ListType").ok_or("Choose a list type.")?;
            let entries: Vec<Value> = match row.get("Entries") {
                Some(Value::Array(items)) if !items.is_empty() => items.clone(),
                _ => text(row, "Value").map(Value::from).into_iter().collect(),
            };
            if entries.is_empty() {
                return Err("Add at least one entry.".into());
            }
            check_entries(&list_type, &entries)?;
            let block = !text(row, "Action").is_some_and(|action| action.eq_ignore_ascii_case("Allow"));
            let mut parameters = checked(params, values(params, row))?;
            parameters.insert("ListType".into(), list_type.into());
            parameters.insert("Entries".into(), entries.into());
            parameters.insert(if block { "Block" } else { "Allow" }.into(), Value::Bool(true));
            // The service needs an end: a date, never (block entries), or 45 days after last use (allow entries).
            if !parameters.contains_key("ExpirationDate") {
                let (key, value) = if block { ("NoExpiration", json!(true)) } else { ("RemoveAfter", json!(45)) };
                parameters.insert(key.into(), value);
            }
            Ok(vec![call("New-TenantAllowBlockListItems", parameters)])
        }
        "mdo:quarantine" => {
            let mut parameters = checked(params, values(params, &with_permissions_value(row.clone())))?;
            parameters.insert("Name".into(), required_name(row)?.into());
            Ok(vec![call("New-QuarantinePolicy", parameters)])
        }
        _ => {
            let Some((policy, Some((rule, link)))) = nouns(kind) else {
                return Err(format!("Unknown kind {kind}."));
            };
            let name = required_name(row)?;
            let mut parameters = checked(params, values(params, row))?;
            parameters.insert("Name".into(), name.clone().into());
            let wanted_rule = rule_of(row).cloned().unwrap_or(Value::Null);
            let mut scope = checked(&entry["ruleParams"], values(&entry["ruleParams"], &wanted_rule))?;
            if !scope.keys().any(|key| key != "Priority" && key != "Comments") {
                return Err("Choose who this policy applies to: at least one user, group or domain.".into());
            }
            scope.insert("Name".into(), name.clone().into());
            scope.insert(link.into(), name.into());
            if wanted_rule["State"].as_str().is_some_and(|state| state.eq_ignore_ascii_case("Disabled")) {
                scope.insert("Enabled".into(), Value::Bool(false));
            }
            Ok(vec![call(format!("New-{policy}"), parameters), call(format!("New-{rule}"), scope)])
        }
    }
}

/// Set-, Enable- and Disable- calls that make `live` match `wanted`. Empty when they already match,
/// which is also how pack compare decides "Identical".
pub fn plan_update(kind: &str, live: &Value, wanted: &Value) -> Result<Vec<ExchangeCall>, String> {
    if is_compliance_review_kind(kind) {
        return purview::plan_update(kind, live, wanted);
    }
    if let Some(reason) = mdo_read_only_reason(kind, live) {
        return Err(reason.into());
    }
    let entry = &mdo_catalog()[kind];
    let wanted = &with_permissions_value(wanted.clone());
    // Only changed values are checked, so a value the service already holds never blocks a save.
    let changed = |section: &str, live: &Value, wanted: &Value| checked(&entry[section], changes(&entry[section], live, wanted));
    let mut calls = Vec::new();
    match kind {
        "mdo:presetPolicies" => {
            let noun = preset_noun(live)?;
            push_set(&mut calls, format!("Set-{noun}"), live, changed("params", live, wanted)?)?;
            calls.extend(state_call(noun, live, wanted)?);
        }
        "mdo:allowBlock" => {
            let mut changed = changed("params", live, wanted)?;
            if changed.get("ExpirationDate").is_some_and(Value::is_null) {
                changed.remove("ExpirationDate");
                changed.insert("NoExpiration".into(), Value::Bool(true));
            }
            if !changed.is_empty() {
                changed.insert("Ids".into(), json!([identity(live)?]));
                changed.insert("ListType".into(), live["ListType"].clone());
                calls.push(call("Set-TenantAllowBlockListItems", changed));
            }
        }
        _ => {
            let (policy, rule) = nouns(kind).ok_or_else(|| format!("Unknown kind {kind}."))?;
            push_set(&mut calls, format!("Set-{policy}"), live, changed("params", live, wanted)?)?;
            // A policy without a rule (the default) applies to everyone and has no scope to change.
            if let (Some((rule, _)), Some(live_rule), Some(wanted_rule)) = (rule, rule_of(live), rule_of(wanted)) {
                push_set(&mut calls, format!("Set-{rule}"), live_rule, changed("ruleParams", live_rule, wanted_rule)?)?;
                calls.extend(state_call(rule, live_rule, wanted_rule)?);
            }
        }
    }
    Ok(calls)
}

pub fn plan_delete(kind: &str, live: &Value) -> Result<Vec<ExchangeCall>, String> {
    if is_compliance_review_kind(kind) {
        return purview::plan_delete(kind, live);
    }
    if let Some(reason) = mdo_read_only_reason(kind, live) {
        return Err(reason.into());
    }
    if live["IsDefault"].as_bool() == Some(true) {
        return Err("The default policy can't be deleted.".into());
    }
    match kind {
        "mdo:allowBlock" => {
            let parameters = json!({ "Ids": [identity(live)?], "ListType": live["ListType"] });
            Ok(vec![call("Remove-TenantAllowBlockListItems", parameters.as_object().cloned().unwrap_or_default())])
        }
        "mdo:quarantine" => Ok(vec![call("Remove-QuarantinePolicy", target(live)?)]),
        _ => match nouns(kind) {
            Some((policy, Some((rule, _)))) => {
                let mut calls = Vec::new();
                if let Some(live_rule) = rule_of(live) {
                    calls.push(call(format!("Remove-{rule}"), target(live_rule)?));
                }
                calls.push(call(format!("Remove-{policy}"), target(live)?));
                Ok(calls)
            }
            _ => Err("This can't be deleted.".into()),
        },
    }
}

pub fn plan_set_enabled(kind: &str, live: &Value, enabled: bool) -> Result<Vec<ExchangeCall>, String> {
    if is_compliance_review_kind(kind) {
        return purview::plan_set_enabled(kind, live, enabled);
    }
    if let Some(reason) = mdo_read_only_reason(kind, live) {
        return Err(reason.into());
    }
    let state = json!({ "State": if enabled { "Enabled" } else { "Disabled" } });
    if kind == "mdo:presetPolicies" {
        return Ok(state_call(preset_noun(live)?, live, &state)?.into_iter().collect());
    }
    let Some((_, Some((rule, _)))) = nouns(kind) else {
        return Err("This has no on/off switch.".into());
    };
    let live_rule = rule_of(live).ok_or("The default policy is always on.")?;
    Ok(state_call(rule, live_rule, &state)?.into_iter().collect())
}

/// Runs one planned call and journals it. 429s are retried, and Security & Compliance's passing 503s
/// for calls other than New-: a New- that failed with a 5xx may still have created the object.
async fn invoke_write(
    access_token: &str,
    tenant_id: &str,
    kind: &str,
    call: &ExchangeCall,
    before: Option<&Value>,
) -> Result<Vec<String>, String> {
    if !write_cmdlets(kind).contains(&call.cmdlet) {
        return Err(format!("{} isn't allowed for {kind}.", call.cmdlet));
    }
    let compliance = is_compliance_review_kind(kind);
    let (base, area) = if compliance { (COMPLIANCE_API_BASE, "compliance") } else { (ADMIN_API_BASE, "exchange") };
    let retry = |status: u16| status == 429 || (status == 503 && !call.cmdlet.starts_with("New-"));
    let mut waited = 0;
    let outcome = loop {
        match invoke(base, access_token, tenant_id, &call.cmdlet, call.parameters.clone(), false).await {
            Err(GraphError::Request { status, .. }) if retry(status) && waited < 3 => {
                waited += 1;
                tokio::time::sleep(Duration::from_secs(5 * waited)).await;
            }
            outcome => break outcome,
        }
    };
    let method = match call.cmdlet.split_once('-').unwrap_or_default().0 {
        "New" => Method::POST,
        "Remove" => Method::DELETE,
        _ => Method::PATCH,
    };
    let parameters = &call.parameters;
    let object = ["Identity", "Name", "DomainName"]
        .iter()
        .find_map(|key| parameters[*key].as_str())
        .or_else(|| parameters["Ids"][0].as_str())
        .or_else(|| parameters["Entries"][0].as_str())
        .unwrap_or_default();
    write_log::record(WriteRecord {
        access_token,
        method: &method,
        path: &format!("/{area}/{}/{}", call.cmdlet, urlencoding::encode(object)),
        version: area,
        body: Some(parameters),
        before: before.cloned(),
        after: None,
        created_id: None,
        state_tracked: false,
        status: match &outcome {
            Ok(_) => Some(200),
            Err(GraphError::Request { status, .. }) => Some(*status),
            Err(_) => None,
        },
        error: outcome.as_ref().err().map(ToString::to_string),
    });
    let pages = outcome.map_err(|error| error.to_string())?;
    Ok(pages
        .iter()
        .filter_map(|page| page["@adminapi.warnings"].as_array())
        .flatten()
        .filter_map(|warning| warning.as_str().map(str::to_string))
        .collect())
}

/// Runs `result.calls` in order and stops at the first failure.
async fn run(access_token: &str, tenant_id: &str, kind: &str, result: &mut ExchangeWriteResult, before: Option<&Value>) {
    for call in result.calls.clone() {
        match invoke_write(access_token, tenant_id, kind, &call, before).await {
            Ok(warnings) => {
                result.done += 1;
                result.warnings.extend(warnings);
            }
            Err(error) => {
                result.error = Some(error);
                return;
            }
        }
    }
}

async fn reread(access_token: &str, tenant_id: &str, kind: &str, matches: impl Fn(&Value) -> bool) -> Option<Value> {
    fetch_exchange_review_objects(access_token, tenant_id, kind).await.ok()?.items.into_iter().find(|row| matches(row))
}

fn same_text(row: &Value, key: &str, wanted: &Value) -> bool {
    match (row[key].as_str(), wanted.as_str()) {
        (Some(have), Some(wanted)) => have.eq_ignore_ascii_case(wanted),
        _ => false,
    }
}

/// Creates one object from a row (`plan_create`). If a later call fails (a rule, or a Purview copy's
/// settings), the new object is removed again rather than left half made.
pub async fn exchange_create(access_token: &str, tenant_id: &str, kind: &str, row: &Value, dry_run: bool) -> ExchangeWriteResult {
    let calls = match plan_create(kind, row) {
        Ok(calls) => calls,
        Err(error) => return ExchangeWriteResult { error: Some(error), ..Default::default() },
    };
    let mut result = ExchangeWriteResult { calls, ..Default::default() };
    if dry_run {
        return result;
    }
    run(access_token, tenant_id, kind, &mut result, None).await;
    let first = result.calls[0].clone();
    if result.error.is_some() && result.done >= 1 && first.cmdlet.starts_with("New-") {
        let mut parameters = target(&first.parameters).unwrap_or_default();
        if is_compliance_review_kind(kind) {
            parameters.insert("Confirm".into(), Value::Bool(false));
        }
        let remove = call(first.cmdlet.replacen("New-", "Remove-", 1), parameters);
        let note = match invoke_write(access_token, tenant_id, kind, &remove, None).await {
            Ok(_) => "The new object was removed again because a later step failed.".to_string(),
            Err(error) => format!("The object was created but a later step failed, and removing it failed: {error}"),
        };
        result.warnings.push(note);
    }
    if result.error.is_none() {
        let parameters = &first.parameters;
        result.object = reread(access_token, tenant_id, kind, |found| match kind {
            "mdo:dkim" => same_text(found, "Domain", &parameters["DomainName"]),
            "mdo:allowBlock" => same_text(found, "Value", &parameters["Entries"][0]) && same_text(found, "ListType", &parameters["ListType"]),
            _ => same_text(found, "Name", &parameters["Name"]),
        })
        .await;
        result.id = result.object.as_ref().and_then(|object| text(object, "id"));
    }
    result
}

/// Makes `live` match `row` (`plan_update`) and returns the re-read row.
pub async fn exchange_update(
    access_token: &str,
    tenant_id: &str,
    kind: &str,
    live: &Value,
    row: &Value,
    dry_run: bool,
) -> ExchangeWriteResult {
    let mut result = ExchangeWriteResult { id: text(live, "id"), ..Default::default() };
    match plan_update(kind, live, row) {
        Ok(calls) => result.calls = calls,
        Err(error) => {
            result.error = Some(error);
            return result;
        }
    }
    if dry_run || result.calls.is_empty() {
        return result;
    }
    run(access_token, tenant_id, kind, &mut result, Some(live)).await;
    if let Some(id) = text(live, "id") {
        result.object = fetch_exchange_review_object(access_token, tenant_id, kind, &id).await.ok();
    }
    result
}

/// Creates (`id` None) or updates the object with `id` from a row. `graph_token` looks up the addresses
/// a label policy save removes by display name.
pub async fn exchange_save(
    access_token: &str,
    tenant_id: &str,
    graph_token: Option<&str>,
    kind: &str,
    id: Option<&str>,
    row: &Value,
    dry_run: bool,
) -> Result<ExchangeWriteResult, GraphError> {
    let Some(id) = id else {
        return Ok(exchange_create(access_token, tenant_id, kind, row, dry_run).await);
    };
    let mut live = fetch_exchange_review_object(access_token, tenant_id, kind, id).await?;
    if let (Some(graph_token), "purview:labelPolicy") = (graph_token, kind) {
        if let Err(error) = purview::resolve_label_policy_names(graph_token, &mut live, row).await {
            return Ok(ExchangeWriteResult { id: Some(id.to_string()), error: Some(error), ..Default::default() });
        }
    }
    Ok(exchange_update(access_token, tenant_id, kind, &live, row, dry_run).await)
}

/// Plans and runs one operation per id against a single read of the list.
async fn bulk(
    access_token: &str,
    tenant_id: &str,
    kind: &str,
    ids: &[String],
    plan: impl Fn(&Value) -> Result<Vec<ExchangeCall>, String>,
) -> Result<Vec<ExchangeWriteResult>, GraphError> {
    let rows = fetch_exchange_review_objects(access_token, tenant_id, kind).await?.items;
    let mut ids = ids.to_vec();
    if kind == "purview:label" {
        // Sublabels go first: a label group can't be removed while it has any.
        let has_parent = |id: &String| rows.iter().any(|row| row["id"].as_str() == Some(id.as_str()) && text(row, "ParentId").is_some());
        ids.sort_by_key(|id| !has_parent(id));
    }
    let mut results = Vec::new();
    for id in &ids {
        let mut result = ExchangeWriteResult { id: Some(id.clone()), ..Default::default() };
        let live = rows.iter().find(|row| row["id"].as_str() == Some(id.as_str()));
        match live.ok_or_else(|| format!("{id} was not found.")).and_then(|live| Ok((live, plan(live)?))) {
            Ok((live, calls)) => {
                result.calls = calls;
                run(access_token, tenant_id, kind, &mut result, Some(live)).await;
            }
            Err(error) => result.error = Some(error),
        }
        results.push(result);
    }
    Ok(results)
}

pub async fn exchange_delete(
    access_token: &str,
    tenant_id: &str,
    kind: &str,
    ids: &[String],
) -> Result<Vec<ExchangeWriteResult>, GraphError> {
    bulk(access_token, tenant_id, kind, ids, |live| plan_delete(kind, live)).await
}

pub async fn exchange_set_enabled(
    access_token: &str,
    tenant_id: &str,
    kind: &str,
    ids: &[String],
    enabled: bool,
) -> Result<Vec<ExchangeWriteResult>, GraphError> {
    bulk(access_token, tenant_id, kind, ids, |live| plan_set_enabled(kind, live, enabled)).await
}

/// Starts signing with the other DKIM key; the new key is used after the CNAMEs are checked.
pub async fn exchange_rotate_dkim(access_token: &str, tenant_id: &str, id: &str) -> Result<ExchangeWriteResult, GraphError> {
    let plan = |live: &Value| Ok(vec![call("Rotate-DkimSigningConfig", target(live)?)]);
    let mut results = bulk(access_token, tenant_id, "mdo:dkim", &[id.to_string()], plan).await?;
    Ok(results.remove(0))
}

/// Exchange Online and Security & Compliance tokens, each with the tenant id. Packs read and write
/// Defender for Office objects with the first and Purview objects with the second; kinds whose token
/// is missing are left out.
#[derive(Clone, Debug, Default)]
pub struct AdminTokens {
    pub exchange: Option<(String, String)>,
    pub compliance: Option<(String, String)>,
}

impl AdminTokens {
    pub(crate) fn for_kind(&self, kind: &str) -> Option<&(String, String)> {
        if is_compliance_review_kind(kind) {
            self.compliance.as_ref()
        } else {
            self.exchange.as_ref()
        }
    }
}

/// Defender for Office kinds that travel in policy packs: (kind, pack folder, label). DKIM is bound
/// to one domain and preset policies can't be created, so neither is packed.
pub(crate) const PACK_KINDS: &[(&str, &str, &str)] = &[
    ("mdo:antiPhish", "anti-phishing", "Anti-phishing"),
    ("mdo:antiSpam", "anti-spam", "Anti-spam (inbound)"),
    ("mdo:outboundSpam", "outbound-spam", "Anti-spam (outbound)"),
    ("mdo:antiMalware", "anti-malware", "Anti-malware"),
    ("mdo:safeLinks", "safe-links", "Safe Links"),
    ("mdo:safeAttachments", "safe-attachments", "Safe Attachments"),
    ("mdo:atpGlobal", "global-settings", "Global settings"),
    ("mdo:quarantine", "quarantine", "Quarantine policies"),
    ("mdo:allowBlock", "allow-block", "Tenant Allow/Block List"),
];

/// Purview kinds in packs, in the order a restore creates them: scopes and labels come before the
/// policies that name them.
pub(crate) const PURVIEW_PACK_KINDS: &[(&str, &str, &str)] = &[
    ("purview:adaptiveScope", "adaptive-scopes", "Adaptive scopes"),
    ("purview:label", "sensitivity-labels", "Sensitivity labels"),
    ("purview:labelPolicy", "label-policies", "Label policies"),
    ("purview:dlp", "dlp-policies", "DLP policies"),
    ("purview:insiderRisk", "insider-risk", "Insider risk policies"),
    ("purview:collection", "collection-policies", "Collection policies"),
];

/// The name a pack shows and matches on. Allow/Block entries have none, so the entry and its list stand in.
pub(crate) fn pack_name(kind: &str, row: &Value) -> String {
    if kind == "mdo:allowBlock" {
        format!("{} ({})", text(row, "Value").unwrap_or_default(), text(row, "ListType").unwrap_or_default())
    } else {
        text(row, "Name").unwrap_or_default()
    }
}

/// What a pack keeps of a row: its name and the parameters Axis can send back. Read-only
/// properties (server and organisation names, timestamps) stay out of packs.
pub(crate) fn pack_object(kind: &str, row: &Value) -> Value {
    if is_compliance_review_kind(kind) {
        return purview::pack_object(kind, row);
    }
    let entry = &mdo_catalog()[kind];
    let names = |sections: &[&str], extra: &[&str]| -> Vec<String> {
        let catalog = sections.iter().filter_map(|section| entry[*section].as_object()).flat_map(|params| params.keys().cloned());
        extra.iter().map(|name| name.to_string()).chain(catalog).collect()
    };
    let keep = |from: &Value, names: Vec<String>| -> Map<String, Value> {
        names.into_iter().filter_map(|name| from.get(&name).cloned().map(|value| (name, value))).collect()
    };
    let mut object = keep(row, names(&["params", "createOnly"], &["Name", "Value"]));
    if let Some(rule) = rule_of(row) {
        object.insert("rule".into(), Value::Object(keep(rule, names(&["ruleParams"], &["Name", "State"]))));
    }
    Value::Object(object)
}

/// Rows for a policy pack, read three kinds at a time. Rows Axis can't change (preset-owned,
/// built-in) are left out.
pub(crate) async fn pack_rows(
    access_token: &str,
    tenant_id: &str,
    kinds: &'static [(&'static str, &'static str, &'static str)],
) -> Vec<((&'static str, &'static str, &'static str), Result<Vec<Value>, GraphError>)> {
    use futures::stream::{self, StreamExt};
    // Indexes and owned strings: borrowed closure arguments make the command future fail the Send check.
    let (token, tenant) = (access_token.to_string(), tenant_id.to_string());
    stream::iter(0..kinds.len())
        .map(|index| {
            let (token, tenant) = (token.clone(), tenant.clone());
            async move {
                let entry = kinds[index];
                let rows = crate::exchange_admin::fetch_exchange_rows(&token, &tenant, entry.0).await.map(|rows| {
                    rows.into_iter().filter(|row| mdo_read_only_reason(entry.0, row).is_none()).collect::<Vec<_>>()
                });
                (entry, rows)
            }
        })
        .buffered(3)
        .collect()
        .await
}
