//! Intune assignment filters (`/deviceManagement/assignmentFilters`, Graph beta): create, edit and
//! the shape packs keep. Platform and management type are fixed once a filter exists; name,
//! description and rule can change.

use serde::Deserialize;
use serde_json::{json, Map, Value};

use crate::graph::{GraphClient, GraphError};

pub(crate) const FILTERS_PATH: &str = "/deviceManagement/assignmentFilters";

/// `devicePlatformType` values the portal offers for each management type.
const DEVICE_PLATFORMS: &[&str] = &["androidForWork", "android", "androidAOSP", "iOS", "macOS", "windows10AndLater"];
const APP_PLATFORMS: &[&str] = &[
    "androidMobileApplicationManagement",
    "iOSMobileApplicationManagement",
    "windowsMobileApplicationManagement",
];

/// What a filter is made of. Everything else Graph returns is read-only or tenant-bound.
const FILTER_FIELDS: &[&str] = &["displayName", "description", "platform", "assignmentFilterManagementType", "rule"];

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AssignmentFilterInput {
    /// Empty to create.
    #[serde(default)]
    pub id: Option<String>,
    pub display_name: String,
    #[serde(default)]
    pub description: String,
    pub platform: String,
    pub management_type: String,
    pub rule: String,
}

fn invalid(message: impl Into<String>) -> GraphError {
    GraphError::Request { status: 400, code: None, message: message.into(), permission_related: false }
}

/// The filter fields of a Graph object or pack file, in the form Graph's create takes.
pub(crate) fn filter_object(object: &Value) -> Value {
    Value::Object(FILTER_FIELDS.iter().filter_map(|key| Some((key.to_string(), object.get(*key)?.clone()))).collect::<Map<_, _>>())
}

fn text<'a>(object: &'a Value, key: &str) -> &'a str {
    object[key].as_str().unwrap_or("").trim()
}

/// True when a pack filter and a live one would assign the same way.
pub(crate) fn filters_equivalent(pack: &Value, live: &Value) -> bool {
    FILTER_FIELDS.iter().all(|key| text(pack, key) == text(live, key))
}

/// PATCH body that makes `live` match `pack`, or why it can't: platform and management type
/// can't change on an existing filter.
pub(crate) fn filter_update_body(pack: &Value, live: &Value) -> Result<Value, String> {
    for key in ["platform", "assignmentFilterManagementType"] {
        if !text(pack, key).eq_ignore_ascii_case(text(live, key)) {
            return Err(format!(
                "The live filter's {key} is {}, the pack's is {}. Intune can't change it on an existing filter; delete or rename one of them.",
                text(live, key),
                text(pack, key)
            ));
        }
    }
    Ok(json!({ "displayName": text(pack, "displayName"), "description": text(pack, "description"), "rule": text(pack, "rule") }))
}

/// Creates a filter, or updates an existing one's name, description and rule. Graph checks the
/// rule and its error is returned as it is.
pub async fn save_assignment_filter(access_token: &str, input: AssignmentFilterInput) -> Result<String, GraphError> {
    let name = input.display_name.trim();
    let rule = input.rule.trim();
    if name.is_empty() {
        return Err(invalid("A filter needs a name."));
    }
    if rule.is_empty() {
        return Err(invalid("A filter needs a rule."));
    }
    let platforms = match input.management_type.as_str() {
        "devices" => DEVICE_PLATFORMS,
        "apps" => APP_PLATFORMS,
        other => return Err(invalid(format!("{other} isn't a filter management type (devices or apps)."))),
    };
    if !platforms.contains(&input.platform.as_str()) {
        return Err(invalid(format!("{} isn't a platform for {} filters.", input.platform, input.management_type)));
    }
    let client = GraphClient::new();
    let body = json!({ "displayName": name, "description": input.description.trim(), "rule": rule });
    if let Some(id) = input.id.as_deref().map(str::trim).filter(|id| !id.is_empty()) {
        let path = format!("{FILTERS_PATH}/{}", urlencoding::encode(id));
        client.patch_no_content(access_token, &path, "beta", &body).await?;
        return Ok(id.to_string());
    }
    let mut body = body;
    body["platform"] = json!(input.platform);
    body["assignmentFilterManagementType"] = json!(input.management_type);
    let created: Value = client.post(access_token, FILTERS_PATH, "beta", &body).await?;
    created["id"].as_str().map(str::to_string).ok_or_else(|| invalid("Graph created the filter but returned no id."))
}

/// Every filter in the tenant, as Graph lists them.
pub(crate) async fn fetch_filters(access_token: &str) -> Result<Vec<Value>, GraphError> {
    GraphClient::new().fetch_all_pages(access_token, FILTERS_PATH, "beta", usize::MAX).await
}
