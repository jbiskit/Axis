use super::count;
use crate::{exchange_admin::{fetch_exchange_rows, invoke_get, request_error, ADMIN_API_BASE, COMPLIANCE_API_BASE}, GraphError, ReportSource};
use serde_json::{json, Value};
use std::sync::OnceLock;

// Arrays in protection.json are [Standard, Strict]. Other settings share one target.
// Only project supported flags and counts. Never expose sender, URL, rule or notification contents.
pub(crate) fn project_protection(source: ReportSource, rows: &mut [Value]) {
    use ReportSource::*;
    let key = match source {
        Forwarding => "forwarding", AntiPhish => "antiPhish", SafeAttachments => "safeAttachments",
        SafeLinks => "safeLinks", MalwareFiltering => "malwareFiltering", InboundSpam => "inboundSpam",
        MailThreats => "mailThreats", TeamsThreats => "teamsThreats", _ => return,
    };
    static RECOMMENDED: OnceLock<Value> = OnceLock::new();
    let targets = RECOMMENDED.get_or_init(|| serde_json::from_str(include_str!("protection.json")).expect("invalid Microsoft protection settings"));
    for row in rows {
        let strict = row["RecommendedPolicyType"] == "Strict";
        let mut settings = json!({});
        for (param, values) in targets[key].as_object().expect("unknown policy type") {
            let standard = values.get(0).unwrap_or(values);
            let stronger = values.get(1).unwrap_or(standard);
            // PowerShell parameter names are case-insensitive. The admin API uses e.g. DisableUrlRewrite.
            let field = row.get(param).or_else(||row.as_object()?.iter()
                .find(|(key,_)| key.eq_ignore_ascii_case(param)).map(|(_,v)|v));
            let value = field.unwrap_or(&Value::Null);
            let actual = if field.is_none() {
                Value::Null
            } else if standard == "empty" || standard == "configured" {
                if value.is_null() { json!(0) } else { count(value) }
            } else if value.is_boolean() || value.is_number() || value == standard || value == stronger ||
                matches!(value.as_str(), Some("On" | "Off" | "Automatic" | "Quarantine" | "MoveToJmf" | "Redirect" | "Delete" |
                "Reject" | "Block" | "Monitor" | "DynamicDelivery" | "Allow" | "NoAction" | "None" | "Test" | "NotSet")) {
                value.clone()
            } else if value.is_string() { json!("Other") } else { Value::Null };
            settings[param] = json!({ "standard": standard, "strict": stronger, "actual": actual });
        }
        let types = row["FileTypes"].as_array().map(|a| ["exe", "cmd", "vbe"].iter().all(|ext|
            a.iter().any(|v| v.as_str().is_some_and(|s| s.trim_start_matches('.').eq_ignore_ascii_case(ext)))));
        let exceptions = ["ExceptIfSentTo", "ExceptIfSentToMemberOf", "ExceptIfRecipientDomainIs"]
            .iter().filter_map(|key| row["rule"][*key].as_array()).map(Vec::len).sum::<usize>();
        row["protection"] = json!({
            "settings": settings, "fileTypes": types, "strict": strict,
            "default": row["IsDefault"], "preset": row["RecommendedPolicyType"], "builtIn": row["IsBuiltInProtection"],
            "rule": row["rule"]["State"], "enabled": row["Enabled"], "exceptions": exceptions,
        });
    }
}

fn dlp(row: Value) -> Value {
    let mut locations = json!({});
    let mut all = Vec::new();
    for field in ["ExchangeLocation", "SharePointLocation", "OneDriveLocation", "TeamsLocation", "EndpointDlpLocation"] {
        locations[field] = count(&row[field]);
        let entries = &row[field];
        if (entries == "All" || entries.as_array().is_some_and(|a| a.iter().any(|s| s == "All"))) &&
            !row[format!("{field}Exception")].as_array().is_some_and(|a| !a.is_empty()) {
            all.push(field);
        }
    }
    let types = ["Credit Card Number", "U.S. Individual Taxpayer Identification Number (ITIN)", "U.S. Social Security Number (SSN)"];
    let rules = row["rules"].as_array().map(|a| a.iter().map(|r| json!({
        "disabled": r["Disabled"], "advanced": r["IsAdvancedRule"], "block": r["BlockAccess"],
        "scope": r["BlockAccessScope"], "notifications": count(&r["NotifyUser"]),
        "sensitiveTypes": count(&r["ContentContainsSensitiveInformation"]),
        "requiredTypes": r["ContentContainsSensitiveInformation"].as_array().map(|items|
            types.iter().enumerate().filter(|(_, name)| items.iter().any(|item|
                item["Name"].as_str().or_else(||item["name"].as_str()).is_some_and(|n| n.eq_ignore_ascii_case(name))))
                .map(|(i,_)| i).collect::<Vec<_>>()),
    })).collect::<Vec<_>>());
    json!({ "mode": row["Mode"], "enabled": row["Enabled"], "distribution": row["DistributionStatus"],
        "locations": locations, "all": all, "rules": rules })
}

const ALERTS: [&str; 7] = [
    "Suspicious email sending patterns detected", "Suspicious connector activity", "Suspicious Email Forwarding Activity",
    "Messages have been delayed", "Tenant restricted from sending unprovisioned email", "Tenant restricted from sending email",
    "A potentially malicious URL click was detected",
];

pub(super) async fn read(source: ReportSource, token: &str, tenant: &str) -> Result<Vec<Value>, GraphError> {
    use ReportSource::*;
    let kind = match source {
        InboundSpam => Some("mdo:antiSpam"), MalwareFiltering => Some("mdo:antiMalware"),
        MailPresets => Some("mdo:presetPolicies"), CoreDlp => Some("purview:dlp"), _ => None,
    };
    let mut rows = if let Some(kind) = kind {
        fetch_exchange_rows(token, tenant, kind).await?
    } else {
        let cmd = match source {
            OrgSecurity => "Get-OrganizationConfig", TransportSecurity => "Get-TransportConfig",
            RemoteForwarding => "Get-RemoteDomain", MailSharing => "Get-SharingPolicy",
            ExternalSender => "Get-ExternalInOutlook", MailWarnings => "Get-TransportRule",
            AuditIngestion => "Get-AdminAuditLogConfig", ConnectionFiltering => "Get-HostedConnectionFilterPolicy",
            MailThreats => "Get-AtpPolicyForO365", TeamsThreats => "Get-TeamsProtectionPolicy",
            ProtectionAlerts => "Get-ProtectionAlert", DomainAuthentication => "Get-AcceptedDomain",
            _ => return Err(request_error(400, "Unsupported mail assessment source")),
        };
        let base = if source == ProtectionAlerts { COMPLIANCE_API_BASE } else { ADMIN_API_BASE };
        invoke_get(base, token, tenant, cmd, json!({})).await?
    };
    if !rows.iter().all(Value::is_object) { return Err(request_error(502, "Invalid policy response")); }
    if source == DomainAuthentication { return super::dns::domain_authentication(rows).await; }
    if source == CoreDlp {
        crate::tenant_reports::distribution_details(Dlp, &mut rows, token, tenant).await;
    }
    if source == ProtectionAlerts {
        return Ok(ALERTS.iter().enumerate().map(|(index, title)| {
            let rule = rows.iter().find(|row| row["Name"].as_str().is_some_and(|s|s.eq_ignore_ascii_case(title)));
            json!({ "name": title, "required": index < 6 || rule.is_some(), "present": rule.is_some(),
                "disabled": rule.map(|r| &r["Disabled"]), "recipients": rule.map(|r|count(&r["NotifyUser"])) })
        }).collect());
    }
    project_protection(source, &mut rows);
    Ok(rows.into_iter().map(|r| match source {
        OrgSecurity => json!({ "auditDisabled": r["AuditDisabled"], "ewsEnabled": r["EwsEnabled"] }),
        TransportSecurity => json!({ "smtpDisabled": r["SmtpClientAuthenticationDisabled"] }),
        RemoteForwarding => json!({ "wildcard": r["DomainName"] == "*", "forward": r["AutoForwardEnabled"] }),
        MailSharing => {
            let shares = |kind: &str| r["Domains"].as_array().map(|domains| domains.iter().any(|d|
                d.as_str().is_some_and(|s|s.contains('*') && s.contains(kind))));
            json!({ "contacts": shares("Contacts"), "calendar": shares("Calendar") })
        }
        ExternalSender => json!({ "enabled": r["Enabled"], "exceptions": count(&r["AllowList"]) }),
        MailWarnings => json!({ "active": r["State"] == "Enabled" && r["Mode"] == "Enforce", "scope": r["FromScope"],
            "prefix": r["PrependSubject"].as_str().is_some_and(|s|!s.is_empty()) }),
        AuditIngestion => json!({ "enabled": r["UnifiedAuditLogIngestionEnabled"] }),
        ConnectionFiltering => json!({ "allowed": count(&r["IPAllowList"]), "safe": r["EnableSafeList"] }),
        MailPresets => json!({ "layer": r["ProtectionLayer"], "state": r["State"],
            "strict": r["RecommendedPolicyType"] == "Strict", "domains": count(&r["RecipientDomainIs"]),
            "exceptions": (["ExceptIfSentTo", "ExceptIfSentToMemberOf", "ExceptIfRecipientDomainIs"].iter()
                .filter_map(|k|r[*k].as_array()).map(Vec::len).sum::<usize>()) }),
        CoreDlp => dlp(r),
        _ => json!({ "protection": r["protection"] }),
    }).collect())
}
