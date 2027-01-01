//! Intune policy sets (`/deviceAppManagement/policySets`, Graph beta): create, edit, the tenant
//! objects a set can hold, and the shape packs keep. Items and assignments change through the
//! bound `update` action; Intune answers "No OData route" for GET or DELETE on `/items`.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::graph::{GraphClient, GraphError};

pub(crate) const POLICY_SETS_PATH: &str = "/deviceAppManagement/policySets";

/// One kind of object a set can hold: Learn's name for it ("Use policy sets to group collections
/// of management objects"), the item's `@odata.type`, and where Graph lists the objects.
struct Source {
    section: &'static str,
    item_type: &'static str,
    path: &'static str,
    keep: fn(&Value) -> bool,
}

fn any(_: &Value) -> bool {
    true
}

fn odata_ends(row: &Value, suffix: &str) -> bool {
    row["@odata.type"].as_str().unwrap_or("").to_ascii_lowercase().ends_with(suffix)
}

/// Learn: "The default restrictions and ESP can't be added to a policy set." Defaults have priority 0.
fn not_default(row: &Value) -> bool {
    row["priority"].as_i64().unwrap_or(0) != 0
}

/// In Learn's order. Device type restrictions are left out: Learn says they can't be added since September 2021.
const SOURCES: &[Source] = &[
    Source { section: "Apps", item_type: "mobileAppPolicySetItem", path: "/deviceAppManagement/mobileApps?$select=id,displayName", keep: any },
    Source {
        section: "App configuration policies",
        item_type: "managedDeviceMobileAppConfigurationPolicySetItem",
        path: "/deviceAppManagement/mobileAppConfigurations?$select=id,displayName",
        keep: any,
    },
    Source {
        section: "App configuration policies",
        item_type: "targetedManagedAppConfigurationPolicySetItem",
        path: "/deviceAppManagement/targetedManagedAppConfigurations?$select=id,displayName",
        keep: any,
    },
    Source {
        section: "App protection policies",
        item_type: "managedAppProtectionPolicySetItem",
        path: "/deviceAppManagement/managedAppPolicies?$select=id,displayName",
        keep: |row| odata_ends(row, "managedappprotection"),
    },
    Source {
        section: "Device configuration profiles",
        item_type: "deviceConfigurationPolicySetItem",
        path: "/deviceManagement/deviceConfigurations?$select=id,displayName",
        keep: any,
    },
    Source {
        section: "Device compliance policies",
        item_type: "deviceCompliancePolicyPolicySetItem",
        path: "/deviceManagement/deviceCompliancePolicies?$select=id,displayName",
        keep: any,
    },
    Source {
        section: "Device limit restrictions",
        item_type: "enrollmentRestrictionsConfigurationPolicySetItem",
        path: "/deviceManagement/deviceEnrollmentConfigurations",
        keep: |row| odata_ends(row, "deviceenrollmentlimitconfiguration") && not_default(row),
    },
    Source {
        section: "Windows autopilot deployment profiles",
        item_type: "windowsAutopilotDeploymentProfilePolicySetItem",
        path: "/deviceManagement/windowsAutopilotDeploymentProfiles?$select=id,displayName",
        keep: any,
    },
    Source {
        section: "Enrollment status page",
        item_type: "windows10EnrollmentCompletionPageConfigurationPolicySetItem",
        path: "/deviceManagement/deviceEnrollmentConfigurations",
        keep: |row| odata_ends(row, "windows10enrollmentcompletionpageconfiguration") && not_default(row),
    },
    // Endpoint security policies share the collection; only plain Settings catalog policies qualify.
    Source {
        section: "Settings catalog policies",
        item_type: "deviceManagementConfigurationPolicyPolicySetItem",
        path: "/deviceManagement/configurationPolicies?$select=id,name,templateReference",
        keep: |row| matches!(row.pointer("/templateReference/templateFamily").and_then(Value::as_str), None | Some("none")),
    },
];

/// Graph `installIntent` values.
const INTENTS: &[&str] = &["available", "required", "uninstall", "availableWithoutEnrollment"];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PolicySetCandidate {
    pub section: String,
    pub item_type: String,
    pub id: String,
    pub name: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PolicySetSection {
    pub name: String,
    pub item_type: String,
}

#[derive(Debug, Clone, Default, Serialize)]
pub struct PolicySetCandidates {
    /// What a set can hold, in Learn's order.
    pub sections: Vec<PolicySetSection>,
    pub items: Vec<PolicySetCandidate>,
    /// One line per collection Graph wouldn't list.
    pub warnings: Vec<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PolicySetItemInput {
    /// `@odata.type` without the `#microsoft.graph.` prefix, e.g. `mobileAppPolicySetItem`.
    pub item_type: String,
    pub payload_id: String,
    /// Apps only.
    #[serde(default)]
    pub intent: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PolicySetInput {
    /// Empty to create.
    #[serde(default)]
    pub id: Option<String>,
    #[serde(default)]
    pub expected_last_modified_date_time: Option<String>,
    pub display_name: String,
    #[serde(default)]
    pub description: String,
    /// Create only; empty leaves Intune's default.
    #[serde(default)]
    pub role_scope_tags: Vec<String>,
    /// Every item the set should hold.
    pub items: Vec<PolicySetItemInput>,
}

fn invalid(message: impl Into<String>) -> GraphError {
    GraphError::Request { status: 400, code: None, message: message.into(), permission_related: false }
}

/// Graph's error with the request it answered and its code, so the write review shows both.
fn at<'a>(method: &'a str, path: &'a str) -> impl FnOnce(GraphError) -> GraphError + 'a {
    move |error| match error {
        GraphError::Request { status, code, message, permission_related } => GraphError::Request {
            message: format!("{method} {path}: {}{message}", code.as_deref().map(|code| format!("{code}: ")).unwrap_or_default()),
            status,
            code,
            permission_related,
        },
        other => other,
    }
}

fn short_type(odata: &str) -> &str {
    odata.trim_start_matches('#').trim_start_matches("microsoft.graph.")
}

fn text<'a>(object: &'a Value, key: &str) -> &'a str {
    object[key].as_str().unwrap_or("").trim()
}

/// Every object in the tenant a set can hold, in Learn's order.
pub async fn policy_set_candidates(access_token: &str) -> PolicySetCandidates {
    load_candidates(access_token, SOURCES.iter()).await
}

async fn load_candidates(access_token: &str, sources: impl Iterator<Item = &'static Source>) -> PolicySetCandidates {
    let client = GraphClient::new();
    let lists = futures::future::join_all(sources.map(|source| {
        let client = &client;
        async move { (source, client.fetch_all_pages::<Value>(access_token, source.path, "beta", usize::MAX).await) }
    }))
    .await;
    let mut out = PolicySetCandidates {
        sections: SOURCES.iter().map(|s| PolicySetSection { name: s.section.into(), item_type: s.item_type.into() }).collect(),
        ..Default::default()
    };
    for (source, rows) in lists {
        match rows {
            Ok(rows) => out.items.extend(rows.iter().filter(|row| (source.keep)(*row)).filter_map(|row| {
                let name = row["displayName"].as_str().or_else(|| row["name"].as_str()).unwrap_or("");
                Some(PolicySetCandidate {
                    section: source.section.into(),
                    item_type: source.item_type.into(),
                    id: row["id"].as_str()?.to_string(),
                    name: name.to_string(),
                })
            })),
            Err(error) => out.warnings.push(format!("{}: {error}", source.section)),
        }
    }
    out
}

fn item_body(item: &PolicySetItemInput) -> Value {
    let mut body = json!({ "@odata.type": format!("#microsoft.graph.{}", item.item_type), "payloadId": item.payload_id });
    if item.item_type == "mobileAppPolicySetItem" {
        body["intent"] = json!(item.intent.as_deref().unwrap_or("required"));
    }
    body
}

fn validate(input: &PolicySetInput) -> Result<(), GraphError> {
    if input.display_name.trim().is_empty() {
        return Err(invalid("A policy set needs a name."));
    }
    for item in &input.items {
        // Sets made in the portal may hold types Axis doesn't offer (scripts); those are kept as they are.
        if !item.item_type.ends_with("PolicySetItem") || !item.item_type.chars().all(|c| c.is_ascii_alphanumeric()) {
            return Err(invalid(format!("{} isn't a policy set item type.", item.item_type)));
        }
        if item.payload_id.trim().is_empty() {
            return Err(invalid("A policy set item has no object id."));
        }
        if let Some(intent) = item.intent.as_deref().filter(|intent| !INTENTS.contains(intent)) {
            return Err(invalid(format!("{intent} isn't an app assignment intent.")));
        }
    }
    Ok(())
}

async fn post_update(client: &GraphClient, access_token: &str, id: &str, added: Vec<Value>, updated: Vec<Value>, deleted: Vec<String>, assignments: &Value) -> Result<(), GraphError> {
    if added.is_empty() && updated.is_empty() && deleted.is_empty() {
        return Ok(());
    }
    let targets = assignments.as_array().ok_or_else(|| invalid("Cannot verify existing assignments. Refresh the set before editing items."))?;
    let assignments = targets.iter().map(|row| {
        let target = row["target"].as_object().filter(|t| t.contains_key("@odata.type"))
            .ok_or_else(|| invalid("Incomplete policy set assignment. No items were changed."))?;
        Ok(json!({ "@odata.type": "#microsoft.graph.policySetAssignment", "target": target }))
    }).collect::<Result<Vec<_>, GraphError>>()?;
    let path = format!("{POLICY_SETS_PATH}/{}/update", urlencoding::encode(id));
    let body = json!({ "addedPolicySetItems": added, "updatedPolicySetItems": updated, "deletedPolicySetItems": deleted, "assignments": assignments });
    client.post_no_content(access_token, &path, "beta", &body).await.map_err(at("POST", &path))
}

/// A set with its items and assignments. Intune rejects the combined `$expand` on some tenants.
pub(crate) async fn fetch_policy_set(access_token: &str, id: &str) -> Result<Value, GraphError> {
    let client = GraphClient::new();
    let base = format!("{POLICY_SETS_PATH}/{}", urlencoding::encode(id));
    let mut set: Value = match client.fetch_plain(access_token, &format!("{base}?$expand=items,assignments"), "beta").await {
        Ok(value) => value,
        Err(error) if error.can_try_alternate_query() => {
            let mut value: Value = client.fetch_plain(access_token, &format!("{base}?$expand=items"), "beta").await?;
            // Packs can still export the members if assignment access is unavailable.
            if let Ok(mut targets) = client.fetch_plain::<Value>(access_token, &format!("{base}?$expand=assignments"), "beta").await {
                client.complete_expansion(access_token, &mut targets, "assignments").await?;
                value["assignments"] = targets["assignments"].take();
            }
            value
        }
        Err(error) => return Err(error),
    };
    client.complete_expansion(access_token, &mut set, "items").await?;
    client.complete_expansion(access_token, &mut set, "assignments").await?;
    if !set["items"].is_array() {
        return Err(invalid("Graph did not return the policy set's items."));
    }
    Ok(set)
}

/// Remove exactly the reviewed membership, leaving other members and group targets in place.
pub async fn remove_policy_set_member(
    access_token: &str,
    set_id: &str,
    payload_id: &str,
    item_id: &str,
    last_modified: &str,
    targets: &[Value],
) -> Result<(), GraphError> {
    let live = fetch_policy_set(access_token, set_id).await?;
    let assignments = live["assignments"].as_array().ok_or_else(|| invalid("Cannot verify policy set assignments."))?;
    if last_modified.is_empty() || text(&live, "lastModifiedDateTime") != last_modified
        || assignments.len() != targets.len()
        || !assignments.iter().map(|row| &row["target"]).eq(targets.iter())
    {
        return Err(invalid("Policy set or targets changed. Refresh and review the removal again."));
    }
    let mut matches = live["items"].as_array().into_iter().flatten()
        .filter(|row| text(row, "payloadId").eq_ignore_ascii_case(payload_id));
    if item_id.is_empty() || payload_id.is_empty() || matches.next().is_none_or(|row| text(row, "id") != item_id)
        || matches.next().is_some()
    {
        return Err(invalid("The policy set membership changed. Refresh before removing this item."));
    }
    post_update(&GraphClient::new(), access_token, set_id, vec![], vec![], vec![item_id.to_string()], &live["assignments"]).await
}

/// Creates a set, or saves an existing one's name, description and items. Items not in `input`
/// are removed, new ones added, and app intents that changed are updated. Returns the set's id.
pub async fn save_policy_set(access_token: &str, input: PolicySetInput) -> Result<String, GraphError> {
    validate(&input)?;
    let client = GraphClient::new();
    let name = input.display_name.trim();
    let basics = json!({ "displayName": name, "description": input.description.trim() });
    if let Some(id) = input.id.as_deref().map(str::trim).filter(|id| !id.is_empty()) {
        let path = format!("{POLICY_SETS_PATH}/{}", urlencoding::encode(id));
        let live = fetch_policy_set(access_token, id).await?;
        if input.expected_last_modified_date_time.as_deref().is_some_and(|date| date != text(&live, "lastModifiedDateTime")) {
            return Err(invalid("This policy set changed in Intune. Refresh and review it before saving."));
        }
        let rename = text(&live, "displayName") != name || text(&live, "description") != input.description.trim();
        let live_items = live["items"].as_array().cloned().unwrap_or_default();
        let live_of = |item: &PolicySetItemInput| {
            live_items.iter().find(|row| text(row, "payloadId").eq_ignore_ascii_case(item.payload_id.trim()))
        };
        let added: Vec<_> = input.items.iter().filter(|item| live_of(*item).is_none()).map(item_body).collect();
        let updated: Vec<_> = input
            .items
            .iter()
            .filter_map(|item| {
                let row = live_of(item)?;
                let intent = item.intent.as_deref()?;
                (item.item_type == "mobileAppPolicySetItem" && text(row, "intent") != intent).then(|| {
                    let mut body = item_body(item);
                    body["id"] = row["id"].clone();
                    body
                })
            })
            .collect();
        let deleted: Vec<_> = live_items
            .iter()
            .filter(|row| !input.items.iter().any(|item| text(row, "payloadId").eq_ignore_ascii_case(item.payload_id.trim())))
            .filter_map(|row| row["id"].as_str().map(str::to_string))
            .collect();
        let changing_items = !added.is_empty() || !updated.is_empty() || !deleted.is_empty();
        post_update(&client, access_token, id, added, updated, deleted, &live["assignments"]).await?;
        if rename {
            client.patch_no_content(access_token, &path, "beta", &basics).await.map_err(at("PATCH", &path))
                .map_err(|error| if changing_items { invalid(format!("Items saved. Refresh before retrying the name or description. {error}")) } else { error })?;
        }
        return Ok(id.to_string());
    }
    let mut body = basics;
    body["@odata.type"] = json!("#microsoft.graph.policySet");
    if !input.role_scope_tags.is_empty() {
        body["roleScopeTags"] = json!(input.role_scope_tags);
    }
    let created: Value = client.post(access_token, POLICY_SETS_PATH, "beta", &body).await.map_err(at("POST", POLICY_SETS_PATH))?;
    let id = created["id"].as_str().map(str::to_string).ok_or_else(|| invalid("Graph created the policy set but returned no id."))?;
    let added = input.items.iter().map(item_body).collect();
    post_update(&client, access_token, &id, added, Vec::new(), Vec::new(), &json!([]))
        .await
        .map_err(|error| invalid(format!("Created {name} ({id}), but Intune didn't add its items. Refresh and edit this set instead of creating another copy. {error}")))?;
    Ok(id)
}

// Packs

/// What a set is made of, in the form packs keep: items by type, object id and name, so restore
/// can find the same objects in another tenant by name. Scope tags are tenant-bound and left out.
pub(crate) fn pack_object(set: &Value) -> Value {
    let items: Vec<Value> = set["items"]
        .as_array()
        .map(|rows| {
            rows.iter()
                .map(|row| {
                    let mut item = json!({
                        "@odata.type": row["@odata.type"],
                        "payloadId": row["payloadId"],
                        "displayName": row["displayName"],
                    });
                    if row.get("intent").is_some() {
                        item["intent"] = row["intent"].clone();
                    }
                    item
                })
                .collect()
        })
        .unwrap_or_default();
    json!({ "displayName": set["displayName"], "description": set["description"], "items": items })
}

fn item_key(item: &Value) -> (String, String, String) {
    (
        short_type(text(item, "@odata.type")).to_ascii_lowercase(),
        text(item, "displayName").to_lowercase(),
        text(item, "intent").to_string(),
    )
}

/// True when a pack set and a live one hold the same items under the same name and description.
pub(crate) fn sets_equivalent(pack: &Value, live: &Value) -> bool {
    let keys = |set: &Value| {
        let mut keys: Vec<_> = set["items"].as_array().map(|rows| rows.iter().map(item_key).collect()).unwrap_or_default();
        keys.sort();
        keys
    };
    text(pack, "displayName") == text(live, "displayName") && text(pack, "description") == text(live, "description") && keys(pack) == keys(live)
}

/// Pack items as items of this tenant: the same id when it exists here, else the object of the
/// same type and name. Errors name every item with no match, so nothing is half-restored.
pub(crate) async fn remap_items(access_token: &str, pack: &Value) -> Result<Vec<PolicySetItemInput>, String> {
    let rows = pack["items"].as_array().filter(|rows| {
        pack.get("items@odata.nextLink").is_none()
            && pack.get("items@odata.count").is_none_or(|count| count.as_u64() == Some(rows.len() as u64))
    })
        .ok_or_else(|| "Incomplete policy set. Export all items before restoring.".to_string())?;
    if rows.is_empty() {
        return Ok(Vec::new());
    }
    let sources = SOURCES.iter().filter(|source| {
        rows.iter().any(|row| source.item_type.eq_ignore_ascii_case(short_type(text(row, "@odata.type"))))
    });
    let candidates = load_candidates(access_token, sources).await;
    let mut items = Vec::new();
    let mut issues = Vec::new();
    let mut seen = std::collections::HashSet::new();
    for (index, row) in rows.iter().enumerate() {
        let item_type = short_type(text(row, "@odata.type"));
        let name = text(row, "displayName");
        let label = if name.is_empty() { text(row, "payloadId") } else { name };
        if label.is_empty() {
            issues.push(format!("Item {} has no name or payload ID.", index + 1));
            continue;
        }
        let Some(source) = SOURCES.iter().find(|s| s.item_type.eq_ignore_ascii_case(item_type)) else {
            issues.push(format!("Unsupported item type {item_type:?} — {label}"));
            continue;
        };
        let label = format!("{} — {label}", source.section);
        let same_type = || candidates.items.iter().filter(|c| c.item_type.eq_ignore_ascii_case(item_type));
        let mut found = same_type().find(|c| c.id.eq_ignore_ascii_case(text(row, "payloadId")));
        if found.is_none() && !name.is_empty() {
            let mut matches = same_type().filter(|c| c.name.trim().eq_ignore_ascii_case(name.trim()));
            found = matches.next();
            if matches.next().is_some() {
                issues.push(format!("Multiple matches: {label}"));
                continue;
            }
        }
        match found {
            Some(candidate) if !seen.insert(candidate.id.to_ascii_lowercase()) => issues.push(format!("Duplicate member: {label}")),
            Some(_) if row["intent"].as_str().is_some_and(|v| !INTENTS.contains(&v)) => issues.push(format!("Invalid intent: {label}")),
            Some(candidate) => items.push(PolicySetItemInput {
                item_type: candidate.item_type.clone(),
                payload_id: candidate.id.clone(),
                intent: row["intent"].as_str().map(str::to_string),
            }),
            None if candidates.warnings.iter().any(|w| w.starts_with(source.section)) => issues.push(format!("Could not verify: {label}")),
            None => issues.push(format!("Missing: {label}")),
        }
    }
    if issues.is_empty() {
        return Ok(items);
    }
    issues.extend(candidates.warnings);
    Err(format!("Matched {} of {} items. Create missing objects or resolve duplicates, then check again.\n{}", items.len(), rows.len(), issues.join("\n")))
}

/// Every set in the tenant, as Graph lists them.
pub(crate) async fn fetch_policy_sets(access_token: &str) -> Result<Vec<Value>, GraphError> {
    GraphClient::new().fetch_all_pages(access_token, POLICY_SETS_PATH, "beta", usize::MAX).await
}
