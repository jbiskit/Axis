use serde_json::Value;
use crate::graph::GraphClient;

const COLLECTION: &str = "/deviceManagement/deviceConfigurations";

fn validate_fields(value: &Value) -> Result<(), String> {
    match value {
        Value::Object(fields) => for (key, field) in fields {
            if key.contains('@') && key != "@odata.type" || key == "_axisTruncated"
                || (key == "isEncrypted" && field.as_bool() == Some(true))
            {
                return Err(format!("Cannot write protected or incomplete field {key}."));
            }
            validate_fields(field)?;
        },
        Value::Array(rows) => for row in rows { validate_fields(row)?; },
        Value::String(s) if s == "[redacted]" || s == "********" => return Err("Replace redacted values before saving.".into()),
        _ => {}
    }
    Ok(())
}

/// A profile edit sends only changed properties. Assignments and scope tags have separate editors.
pub async fn save_device_configuration(
    token: &str, id: Option<&str>, last_modified: Option<&str>, body: Value,
) -> Result<String, String> {
    let fields = body.as_object().ok_or("Expected a device configuration.")?;
    let kind = body["@odata.type"].as_str().and_then(|s| s.strip_prefix("#microsoft.graph."))
        .filter(|s| !s.is_empty() && s.chars().all(|c| c.is_ascii_alphanumeric()))
        .ok_or("Missing device configuration type.")?;
    if kind == "windowsUpdateForBusinessConfiguration" {
        return Err("Use the update ring editor for this profile.".into());
    }
    validate_fields(&body)?;
    for key in ["id", "version", "createdDateTime", "lastModifiedDateTime", "roleScopeTagIds", "supportsScopeTags",
        "assignments", "isAssigned", "deviceStatuses", "userStatuses", "deviceStatusOverview", "userStatusOverview"] {
        if fields.contains_key(key) { return Err(format!("Cannot edit {key} here.")); }
    }
    if fields.len() < 2 || ((id.is_none() || fields.contains_key("displayName"))
        && body["displayName"].as_str().is_none_or(|name| name.trim().is_empty())) {
        return Err("Enter a profile name and review your changes.".into());
    }
    let client = GraphClient::new();
    let existing = if let Some(id) = id {
        uuid::Uuid::parse_str(id).map_err(|_| "Invalid device configuration ID.")?;
        let path = format!("{COLLECTION}/{id}");
        let current: Value = client.fetch_plain(token, &path, "beta").await.map_err(|e| format!("GET {path}: {e}"))?;
        if current["@odata.type"] != body["@odata.type"] || last_modified.is_none()
            || current["lastModifiedDateTime"].as_str() != last_modified {
            return Err("This profile changed in Intune. Refresh and review it before saving.".into());
        }
        Some((id, path, current))
    } else { None };
    if kind == "windowsDomainJoinConfiguration" {
        let field = |key: &str| body.get(key).or_else(|| existing.as_ref()?.2.get(key)).and_then(Value::as_str).unwrap_or("").to_string();
        crate::create_domain_join_body(&crate::CreateDomainJoinInput {
            display_name: field("displayName"), description: None,
            domain_name: field("activeDirectoryDomainName"),
            computer_name_prefix: field("computerNameStaticPrefix"),
            organizational_unit: Some(field("organizationalUnit")),
        }).map_err(|e| e.to_string())?;
    }
    if let Some((id, path, _)) = existing {
        client.patch_no_content(token, &path, "beta", &body).await.map_err(|e| format!("PATCH {path}: {e}"))?;
        return Ok(id.to_string());
    }
    let created: Value = client.post(token, COLLECTION, "beta", &body).await.map_err(|e| format!("POST {COLLECTION}: {e}"))?;
    created["id"].as_str().map(String::from).ok_or_else(|| "Graph returned no profile ID. Refresh before retrying.".into())
}
