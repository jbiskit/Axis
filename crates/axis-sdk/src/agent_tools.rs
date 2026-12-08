//! Read-only tenant tools shared by the in-app chat and the local `axis-mcp` binary.

use crate::{decode_access_token_claims, AuthManager, GraphClient, GraphError};
use serde_json::{json, Value};

pub const REVIEW_KINDS: &[&str] = &[
    "androidEnrollmentProfile", "appConfig", "appCredential", "appleEnrollmentProfile", "assignmentFailure",
    "assignmentFilter", "authMethodConfig", "authRegistration", "authStrength", "brandingProfile", "caTemplate",
    "conditionalAccessPolicy", "customRole", "defenderDevice", "deviceCategory", "endpointSecurityPolicy",
    "intuneConnector", "intuneRole", "namedLocation", "notificationTemplate", "pimRoleSetting", "retentionLabel",
    "roleAssignment", "secureScoreControl", "sensitivityLabel", "tenantSetting", "termsAndConditions", "updateAlert",
    "user", "entraDevice", "servicePlan",
    // Exchange and Security & Compliance admin API (need Exchange.Manage on your own app registration).
    "purview:label", "mdo:antiPhish", "mdo:antiSpam", "mdo:outboundSpam", "mdo:antiMalware", "mdo:safeLinks",
    "mdo:safeAttachments", "mdo:atpGlobal", "mdo:quarantine", "mdo:dkim", "mdo:presetPolicies", "mdo:allowBlock",
];
// shortcut: large results are cut at this many characters; add paging/filters if models need whole tenants.
pub const MAX_TOOL_TEXT: usize = 200_000;

/// Tool specs as `(name, description, JSON schema)`; MCP and Anthropic each wrap them in their own shape.
pub fn read_tool_specs() -> Vec<(&'static str, &'static str, Value)> {
    let none = json!({ "type": "object", "properties": {} });
    vec![
        ("whoami", "Signed-in account, tenant id and granted Graph scopes.", none.clone()),
        ("graph_get", "GET a Microsoft Graph path, e.g. /beta/deviceManagement/deviceConfigurations?$select=id,displayName. Prefer /beta. A collection returns one page; when the result has @odata.nextLink and you need more, pass that full URL as `path`. Null and empty properties are left out of results.",
            json!({ "type": "object", "properties": { "path": { "type": "string" } }, "required": ["path"] })),
        ("hunt", "Run a Defender advanced hunting KQL query (read-only).",
            json!({ "type": "object", "properties": { "query": { "type": "string" } }, "required": ["query"] })),
        ("intune_report", "Run an Intune reports get* action, e.g. getConfigurationPolicyNonComplianceReport, with an optional JSON body.",
            json!({ "type": "object", "properties": { "name": { "type": "string" }, "body": { "type": "object" } }, "required": ["name"] })),
        ("list_review", "List the objects behind an Axis review page (Entra, Purview, Defender, Intune admin).",
            json!({ "type": "object", "properties": { "kind": { "type": "string", "enum": REVIEW_KINDS } }, "required": ["kind"] })),
        ("conditional_access_coverage", "Enabled users each Conditional Access policy reaches, and users no enabled (MFA) policy covers.", none),
    ]
}

/// Runs one read tool with the manager's active sign-in. Never writes.
pub async fn run_read_tool(auth: &AuthManager, name: &str, args: &Value) -> Result<Value, String> {
    let arg = |key: &str| args[key].as_str().map(str::trim).filter(|value| !value.is_empty()).ok_or(format!("Missing `{key}`."));
    if name == "list_review" {
        let kind = arg("kind")?;
        if crate::is_exchange_review_kind(kind) || crate::is_compliance_review_kind(kind) {
            return admin_review(auth, kind).await;
        }
    }
    let token = match auth.get_session_token().await {
        Ok(Some(tokens)) => tokens.access_token,
        Ok(None) => return Err("Not signed in. Sign in with Axis first.".into()),
        Err(error) => return Err(error.to_string()),
    };
    let client = GraphClient::new();
    match name {
        "whoami" => {
            let claims = decode_access_token_claims(&token);
            Ok(json!({ "name": claims.name, "upn": claims.upn, "tid": claims.tid, "scp": claims.scp }))
        }
        "graph_get" => {
            // Also takes a full @odata.nextLink URL.
            let target = arg("path")?.trim_start_matches("https://graph.microsoft.com").trim_start_matches('/');
            let (version, path) = target.split_once('/').unwrap_or((target, ""));
            if version != "beta" && version != "v1.0" {
                return Err("Path must start with /beta/ or /v1.0/.".into());
            }
            client.fetch_plain::<Value>(&token, &format!("/{path}"), version).await.map_err(describe)
        }
        "hunt" => client
            .post::<Value>(&token, "/security/runHuntingQuery", "v1.0", &json!({ "Query": arg("query")? }))
            .await
            .map_err(describe),
        // Only get* report reads, never export jobs or writes.
        "intune_report" => {
            let report = arg("name")?;
            if !(report.starts_with("get") || report == "cachedReportConfigurations") || !report.chars().all(|c| c.is_ascii_alphanumeric()) {
                return Err("Only get<Name> report actions are allowed.".into());
            }
            let body = if args["body"].is_object() { args["body"].clone() } else { json!({}) };
            client.post::<Value>(&token, &format!("/deviceManagement/reports/{report}"), "beta", &body).await.map_err(describe)
        }
        "list_review" => crate::fetch_review_objects(&token, arg("kind")?)
            .await
            .map(|list| json!(list))
            .map_err(describe),
        "conditional_access_coverage" => crate::fetch_conditional_access_coverage(&token)
            .await
            .map(|coverage| json!(coverage))
            .map_err(describe),
        other => Err(format!("Unknown tool: {other}")),
    }
}

/// Compact JSON for a model without nulls, empty values or `@odata.context`, cut at `max` characters.
pub fn tool_text(value: &Value, max: usize) -> String {
    let mut value = value.clone();
    prune(&mut value);
    let mut text = serde_json::to_string(&value).unwrap_or_default();
    if text.len() > max {
        let cut = (0..=max).rev().find(|i| text.is_char_boundary(*i)).unwrap_or(0);
        text.truncate(cut);
        text.push_str("\n… truncated; narrow the request ($select, $filter, $top).");
    }
    text
}

/// Drops what costs tokens and says nothing: nulls, empty strings, arrays and objects, and `@odata.context`.
fn prune(value: &mut Value) {
    let empty = |v: &Value| match v {
        Value::Null => true,
        Value::String(s) => s.is_empty(),
        Value::Array(a) => a.is_empty(),
        Value::Object(o) => o.is_empty(),
        _ => false,
    };
    match value {
        Value::Object(map) => {
            map.remove("@odata.context");
            map.values_mut().for_each(prune);
            map.retain(|_, v| !empty(v));
        }
        Value::Array(items) => items.iter_mut().for_each(prune),
        _ => {}
    }
}

/// `mdo:` kinds read Exchange Online, `purview:` kinds Security & Compliance, each with its own token.
async fn admin_review(auth: &AuthManager, kind: &str) -> Result<Value, String> {
    let pair = if crate::is_compliance_review_kind(kind) {
        auth.get_compliance_token().await
    } else {
        auth.get_exchange_token().await
    };
    let (token, tenant_id) = pair
        .map_err(|error| error.to_string())?
        .ok_or("This sign-in has no Exchange.Manage consent, so it can't reach Exchange or Security & Compliance.")?;
    crate::fetch_exchange_review_objects(&token, &tenant_id, kind)
        .await
        .map(|list| json!(list))
        .map_err(describe)
}

fn describe(error: GraphError) -> String {
    match &error {
        GraphError::Request { code: Some(code), .. } => format!("{error} [code: {code}]"),
        _ => error.to_string(),
    }
}
