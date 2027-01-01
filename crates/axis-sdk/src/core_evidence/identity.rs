use crate::{GraphClient, GraphError, ReportSource};
use serde_json::{json, Value};

fn feature(value: &Value) -> Value {
    json!({
        "state": value["state"],
        "all": value["includeTarget"]["id"] == "all_users",
        "excluded": value["excludeTarget"]["id"].as_str().is_some_and(|id| !id.is_empty() && id != "00000000-0000-0000-0000-000000000000"),
    })
}

fn restrictions(scope: &Value) -> Value {
    let mut result = json!({});
    for key in ["passwordCredentials", "keyCredentials"] {
        if let Some(items) = scope[key].as_array() {
            result[key] = Value::Array(items.iter().map(|r| json!({
                "type": r["restrictionType"], "state": r["state"], "lifetime": r["maxLifetime"],
                "since": r["restrictForAppsCreatedAfterDateTime"],
            })).collect());
        }
    }
    result
}

// Keep app identities out of the evidence. An unreadable exception cannot confirm a tenant-wide restriction.
async fn overrides(graph: &GraphClient, token: &str) -> Result<Vec<Value>, GraphError> {
    let policies = graph.fetch_all_pages::<Value>(token, "/policies/appManagementPolicies", "v1.0", usize::MAX).await?;
    let mut result = Vec::new();
    for p in policies.iter().filter(|p| p["isEnabled"] != false) {
        let id = p["id"].as_str().and_then(|v| uuid::Uuid::parse_str(v).ok())
            .ok_or_else(||crate::exchange_admin::request_error(502, "Invalid app restriction ID"))?;
        let path = format!("/policies/appManagementPolicies/{id}/appliesTo?$select=id");
        let rows = graph.fetch_all_pages::<Value>(token, &path, "v1.0", usize::MAX).await?;
        if rows.is_empty() { continue; }
        result.push(json!({ "targets": rows.len(), "enabled": p["isEnabled"], "rules": restrictions(&p["restrictions"]) }));
    }
    Ok(result)
}

fn agent_access(policy: &Value) -> Value {
    let c = &policy["conditions"];
    let client = &c["clientApplications"];
    let apps = &c["applications"];
    let contains = |field: &Value, name: &str| field.as_str().is_some_and(|s| s.split(',').any(|v| v.trim() == name)) ||
        field.as_array().is_some_and(|v| v.iter().any(|s| s == name));
    let empty = |v: &Value| v.as_array().is_some_and(Vec::is_empty);
    let broad = contains(&client["includeAgentIdServicePrincipals"], "All")
        && empty(&client["excludeAgentIdServicePrincipals"]) && client["agentIdServicePrincipalFilter"].is_null()
        && (contains(&apps["includeApplications"], "All") || contains(&apps["includeApplications"], "AllAgentIdResources"))
        && empty(&apps["excludeApplications"]) && apps["applicationFilter"].is_null()
        && contains(&c["clientAppTypes"], "all") && c.as_object().is_some_and(|fields| fields.iter().all(|(k,v)|
            matches!(k.as_str(), "clientApplications"|"applications"|"clientAppTypes"|"agentIdRiskLevels") ||
            k.starts_with("@odata.") || v.is_null() || empty(v)));
    json!({ "enabled": policy["state"] == "enabled", "high": contains(&c["agentIdRiskLevels"], "high"),
        "block": contains(&policy["grantControls"]["builtInControls"], "block"), "broad": broad })
}

fn role_rules(row: Value) -> Value {
    let rules = row["policy"]["rules"].as_array().filter(|_| row["policy"]["rules@odata.nextLink"].is_null());
    let summary = rules.map(|rules| rules.iter().filter_map(|rule| {
        let name = rule["id"].as_str()?;
        match name {
            "Approval_EndUser_Assignment" => Some(json!({ "id": name, "approved": rule["setting"]["isApprovalRequired"] })),
            "Notification_Admin_Admin_Assignment" | "Notification_Admin_Admin_Eligibility" |
            "Notification_Admin_EndUser_Assignment" => Some(json!({
                "id": name, "level": rule["notificationLevel"], "channel": rule["notificationType"],
                "recipients": super::count(&rule["notificationRecipients"]),
            })),
            _ => None,
        }
    }).collect::<Vec<_>>());
    json!({ "role": row["roleDefinitionId"], "rules": summary })
}

pub(super) async fn read(source: ReportSource, token: &str, graph: &GraphClient) -> Result<Vec<Value>, GraphError> {
    use ReportSource::*;
    let (path, version) = match source {
        CoreMethods => {
            let policy: Value = graph.fetch_plain(token, "/policies/authenticationMethodsPolicy", "v1.0").await?;
            let methods = policy["authenticationMethodConfigurations"].as_array()
                .filter(|_| policy["authenticationMethodConfigurations@odata.nextLink"].is_null())
                .map(|rows| rows.iter().map(|m| json!({
                    "id": m["id"], "state": m["state"], "softwareOath": m["isSoftwareOathEnabled"],
                    "app": feature(&m["featureSettings"]["displayAppInformationRequiredState"]),
                    "location": feature(&m["featureSettings"]["displayLocationInformationRequiredState"]),
                })).collect::<Vec<_>>());
            return Ok(vec![json!({ "migration": policy["policyMigrationState"], "methods": methods })]);
        }
        AppRestrictions => {
            let policy: Value = graph.fetch_plain(token, "/policies/defaultAppManagementPolicy", "v1.0").await?;
            let exceptions = overrides(graph, token).await;
            let error = exceptions.as_ref().err().map(|e| e.status().unwrap_or(0));
            return Ok(vec![json!({
                "enabled": policy["isEnabled"], "apps": restrictions(&policy["applicationRestrictions"]),
                "principals": restrictions(&policy["servicePrincipalRestrictions"]),
                "overrides": exceptions.ok(), "overrideError": error,
            })]);
        }
        RoleIdentities => ("/users?$select=id,onPremisesImmutableId,onPremisesSyncEnabled&$top=999", "v1.0"),
        AgentAccess => ("/identity/conditionalAccess/policies?$select=state,conditions,grantControls", "beta"),
        DomainPolicy => ("/domains?$select=authenticationType,isVerified,isRoot,passwordValidityPeriodInDays", "v1.0"),
        EligibleRoles => ("/roleManagement/directory/roleEligibilityScheduleInstances?$select=roleDefinitionId,principalId,memberType", "v1.0"),
        RoleRules => ("/policies/roleManagementPolicyAssignments?$filter=scopeId%20eq%20'/'%20and%20scopeType%20eq%20'DirectoryRole'&$expand=policy($expand=rules)", "v1.0"),
        EnrollmentPolicies => ("/deviceManagement/deviceEnrollmentConfigurations?$expand=assignments", "beta"),
        ApprovalPolicies => ("/deviceManagement/operationApprovalPolicies", "beta"),
        _ => return Err(crate::exchange_admin::request_error(400, "Unsupported identity source")),
    };
    let rows = graph.fetch_all_pages::<Value>(token, path, version, usize::MAX).await?;
    Ok(match source {
        AgentAccess => rows.iter().filter(|r| !r["conditions"]["agentIdRiskLevels"].is_null() ||
            r["conditions"]["clientApplications"]["includeAgentIdServicePrincipals"].as_array().is_some_and(|a| !a.is_empty()))
            .map(agent_access).collect(),
        RoleIdentities => rows.iter().map(|r| json!({ "id": r["id"],
            "linked": r["onPremisesSyncEnabled"] == true || r["onPremisesImmutableId"].as_str().is_some_and(|s| !s.is_empty()),
            "reported": r.get("onPremisesImmutableId").is_some() && r.get("onPremisesSyncEnabled").is_some(),
        })).collect(),
        RoleRules => rows.into_iter().map(role_rules).collect(),
        ApprovalPolicies => rows.iter().map(|row| json!({
            "kind": row["policyType"], "approvers": super::count(&row["approverGroupIds"]),
        })).collect(),
        EnrollmentPolicies => rows.iter().filter_map(|row| {
            let kind = row["@odata.type"].as_str()?;
            let kind = match kind.split('.').next_back()? {
                "deviceEnrollmentLimitConfiguration" => "limit",
                "deviceEnrollmentNotificationConfiguration" => "notification",
                _ => return None,
            };
            let assignments = row["assignments"].as_array().filter(|_| row["assignments@odata.nextLink"].is_null());
            Some(json!({
                "kind":kind, "priority": row["priority"], "limit": row["limit"], "targets": assignments.map(Vec::len),
                "all": assignments.map(|a| a.len()==1 && a[0]["target"]["@odata.type"]=="#microsoft.graph.allLicensedUsersAssignmentTarget"
                    && a[0]["target"]["deviceAndAppManagementAssignmentFilterId"].is_null()),
                "channels": row["notificationTemplates"].as_array().map(Vec::len),
            }))
        }).collect(),
        DomainPolicy => rows.iter().map(|d| json!({
            "type": d["authenticationType"], "verified": d["isVerified"], "root": d["isRoot"],
            "days": d["passwordValidityPeriodInDays"], "reported": d.get("passwordValidityPeriodInDays").is_some(),
        })).collect(),
        _ => rows,
    })
}
