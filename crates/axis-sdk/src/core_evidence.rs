//! Extra read-only evidence for Axis Core. Keep raw policy payloads and recipient lists out of reports.
use crate::{AdminTokens, GraphClient, ReportSource};
use serde_json::{json, Value};

mod identity;
mod intune;
mod mail;
mod dns;
pub(crate) use mail::project_protection;

pub(crate) async fn read(source: ReportSource, token: &str, graph: &GraphClient, admin: &AdminTokens) -> Result<Vec<Value>, String> {
    use ReportSource::*;
    match source {
        BaselineSettings => intune::microsoft_baselines(token).await,
        DeviceHardware => intune::device_hardware(token, graph).await,
        CoreMethods | AppRestrictions | DomainPolicy | EligibleRoles | RoleRules | RoleIdentities | AgentAccess |
        EnrollmentPolicies | ApprovalPolicies =>
            identity::read(source, token, graph).await.map_err(|e| e.to_string()),
        _ => {
            let kind = source.admin_kind().ok_or("Unsupported evidence source")?;
            let (access, tenant) = admin.for_kind(kind).ok_or("This connection lacks the required workload access.")?;
            mail::read(source, access, tenant).await.map_err(|e| format!("Administrative read failed (HTTP {}).", e.status().unwrap_or(0)))
        }
    }
}

fn count(value: &Value) -> Value {
    match value {
        Value::Array(items) => json!(items.len()),
        Value::String(text) => json!(usize::from(!text.trim().is_empty())),
        _ => Value::Null,
    }
}
