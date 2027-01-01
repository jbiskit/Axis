use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::HashMap;

use crate::graph::{GraphClient, GraphError};

#[derive(Debug, Clone, Default, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PolicyHealth {
    pub policy_id: String,
    pub policy_name: String,
    pub platform: Option<String>,
    pub compliant: u32,
    pub noncompliant: u32,
    pub error: u32,
    pub conflict: u32,
    pub not_applicable: u32,
}

impl PolicyHealth {
    pub fn targeted_devices(&self) -> u32 {
        self.compliant
            .saturating_add(self.noncompliant)
            .saturating_add(self.error)
            .saturating_add(self.conflict)
    }

    pub fn has_conflict(&self) -> bool {
        self.conflict > 0
    }
}

#[derive(Debug, Deserialize)]
struct IntuneReportPayload {
    #[serde(default, rename = "Schema", alias = "schema")]
    schema: Vec<ReportColumn>,
    #[serde(rename = "Values", alias = "values")]
    values: Vec<Value>,
    #[serde(default, rename = "TotalRowCount", alias = "totalRowCount")]
    total_row_count: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
struct ReportColumn {
    #[serde(default, rename = "Column", alias = "column")]
    column: Option<String>,
    #[serde(default, rename = "Property", alias = "property")]
    property: Option<String>,
}

const REPORT_PATHS: &[&str] = &[
    "/deviceManagement/reports/getConfigurationPolicyNoncomplianceSummaryReport",
    "/deviceManagement/reports/getConfigurationPolicyNonComplianceSummaryReport",
];

const POLICY_COUNTS: &[&str] = &[
    "NumberOfCompliantDevices",
    "NumberOfNonCompliantDevices",
    "NumberOfErrorDevices",
    "NumberOfConflictDevices",
    "NumberOfNotApplicableDevices",
];

pub async fn fetch_configuration_policy_health(
    access_token: &str,
) -> Result<Vec<PolicyHealth>, GraphError> {
    fetch_policy_health(
        access_token,
        REPORT_PATHS,
        &["PolicyId", "PolicyName", "PolicyPlatformType", "UnifiedPolicyPlatformType"],
    ).await
}

pub async fn fetch_compliance_policy_health(access_token: &str) -> Result<Vec<PolicyHealth>, GraphError> {
    fetch_policy_health(
        access_token,
        &["/deviceManagement/reports/getCompliancePolicyNonComplianceSummaryReport"],
        &["PolicyId", "PolicyName", "PolicyPlatformType"],
    ).await
}

async fn fetch_policy_health(
    access_token: &str,
    paths: &[&str],
    metadata: &[&str],
) -> Result<Vec<PolicyHealth>, GraphError> {
    let client = GraphClient::new();
    let select = [metadata, POLICY_COUNTS].concat();
    let mut last_error = None;
    for path in paths {
        match fetch_report_pages(&client, access_token, path, &select, "").await {
            Ok(rows) => {
                return rows.into_iter().map(|row| {
                    validate_report_counts(path, &row, POLICY_COUNTS)?;
                    map_health(row).ok_or_else(|| incomplete_report(path, "A row is missing its identity"))
                }).collect();
            }
            Err(error) if error.can_try_alternate_query() => last_error = Some(error),
            Err(error) => return Err(error),
        }
    }
    Err(last_error.unwrap_or_else(|| GraphError::Request {
        status: 500,
        code: None,
        message: "Policy noncompliance report was not available.".into(),
        permission_related: false,
    }))
}

pub fn index_policy_health(rows: &[PolicyHealth]) -> HashMap<String, PolicyHealth> {
    let mut map = HashMap::new();
    for row in rows {
        if !row.policy_id.is_empty() {
            map.insert(row.policy_id.to_ascii_lowercase(), row.clone());
        }
        if !row.policy_name.is_empty() {
            map.entry(format!("name:{}", row.policy_name.to_ascii_lowercase()))
                .or_insert_with(|| row.clone());
        }
    }
    map
}

pub fn lookup_policy_health<'a>(
    index: &'a HashMap<String, PolicyHealth>,
    id: &str,
    name: &str,
) -> Option<&'a PolicyHealth> {
    let id = id.trim();
    if !id.is_empty() {
        if let Some(row) = index.get(&id.to_ascii_lowercase()) {
            return Some(row);
        }
    }
    let name = name.trim();
    if !name.is_empty() {
        return index.get(&format!("name:{}", name.to_ascii_lowercase()));
    }
    None
}

#[derive(Debug, Clone, Default, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInstallHealth {
    pub app_id: String,
    pub app_name: String,
    pub installed: u32,
    pub failed: u32,
    pub not_installed: u32,
    pub pending: u32,
    pub not_applicable: u32,
}

const APP_REPORT_PATHS: &[&str] = &[
    "/deviceManagement/reports/getAppsInstallSummaryReport",
];

const APP_SELECT: &[&str] = &[
    "ApplicationId",
    "DisplayName",
    "InstalledDeviceCount",
    "FailedDeviceCount",
    "NotInstalledDeviceCount",
    "PendingInstallDeviceCount",
    "NotApplicableDeviceCount",
];

pub async fn fetch_app_install_health(
    access_token: &str,
) -> Result<Vec<AppInstallHealth>, GraphError> {
    let client = GraphClient::new();
    let mut last_error = None;
    for path in APP_REPORT_PATHS {
        match fetch_report_pages(&client, access_token, path, APP_SELECT, "").await {
            Ok(rows) => {
                let mut ids = std::collections::HashSet::new();
                return rows.into_iter().map(|row| {
                    validate_report_counts(path, &row, &APP_SELECT[2..])?;
                    let app = map_app_install(row).ok_or_else(|| incomplete_report(path, "A row is missing its identity"))?;
                    if !app.app_id.is_empty() && !ids.insert(app.app_id.to_ascii_lowercase()) {
                        return Err(incomplete_report(path, "A repeated application ID may hide a missing app. Refresh the report"));
                    }
                    Ok(app)
                }).collect();
            }
            Err(error) if error.can_try_alternate_query() => last_error = Some(error),
            Err(error) => return Err(error),
        }
    }
    Err(last_error.unwrap_or_else(|| GraphError::Request {
        status: 500,
        code: None,
        message: "App install summary report was not available.".into(),
        permission_related: false,
    }))
}

pub fn index_app_install(rows: &[AppInstallHealth]) -> HashMap<String, AppInstallHealth> {
    let mut map = HashMap::new();
    for row in rows {
        if !row.app_id.is_empty() {
            map.insert(row.app_id.to_ascii_lowercase(), row.clone());
        }
        if !row.app_name.is_empty() {
            map.entry(format!("name:{}", row.app_name.to_ascii_lowercase()))
                .or_insert_with(|| row.clone());
        }
    }
    map
}

pub fn lookup_app_install<'a>(
    index: &'a HashMap<String, AppInstallHealth>,
    id: &str,
    name: &str,
) -> Option<&'a AppInstallHealth> {
    let id = id.trim();
    if !id.is_empty() {
        // Different app packages can share a display name.
        return index.get(&id.to_ascii_lowercase());
    }
    let name = name.trim();
    if !name.is_empty() {
        return index.get(&format!("name:{}", name.to_ascii_lowercase()));
    }
    None
}

fn map_app_install(row: Value) -> Option<AppInstallHealth> {
    let app_id = report_string(&row, "ApplicationId");
    let app_name = report_string(&row, "DisplayName");
    if app_id.is_empty() && app_name.is_empty() {
        return None;
    }
    Some(AppInstallHealth {
        app_id,
        app_name,
        installed: report_u32(&row, "InstalledDeviceCount"),
        failed: report_u32(&row, "FailedDeviceCount"),
        not_installed: report_u32(&row, "NotInstalledDeviceCount"),
        pending: report_u32(&row, "PendingInstallDeviceCount"),
        not_applicable: report_u32(&row, "NotApplicableDeviceCount"),
    })
}

/// Every row of an Intune `get*` report as an object keyed by column (all columns, `_loc` labels included).
/// `filter` is the report's own filter, e.g. `(PolicyId eq '…')`; empty for every row.
pub(crate) async fn fetch_report_rows(access_token: &str, path: &str, filter: &str) -> Result<Vec<Value>, GraphError> {
    fetch_report_pages(&GraphClient::new(), access_token, path, &[], filter).await
}

const DEVICE_INSTALL_SELECT: &[&str] = &[
    "AppInstallState",
    "AppInstallStateDetails",
    "ApplicationId",
    "AppVersion",
    "AssignmentFilterIdsExist",
    "AssignmentFilterIdsList",
    "DeviceId",
    "DeviceName",
    "ErrorCode",
    "HexErrorCode",
    "InstallState",
    "InstallStateDetail",
    "LastModifiedDateTime",
    "Platform",
    "UserName",
    "UserId",
    "UserPrincipalName",
];

const USER_INSTALL_SELECT: &[&str] = &[
    "UserName",
    "UserPrincipalName",
    "FailedCount",
    "InstalledCount",
    "PendingInstallCount",
    "NotInstalledCount",
    "NotApplicableCount",
    "UserId",
    "ApplicationId",
];

/// The portal's per-device reports, including rings whose deviceStatusOverview stays at zero.
pub async fn fetch_deployment_status(access_token: &str, kind: &str, id: &str) -> Result<Vec<Value>, GraphError> {
    let invalid = |message| GraphError::Request {
        status: 400, code: None, message, permission_related: false,
    };
    if !is_guid(id) {
        return Err(invalid(format!("Not a deployment id: {id}")));
    }
    let (path, field, rows) = if matches!(kind, "mobileApp" | "mobileAppUsers") {
        let (path, select) = if kind == "mobileApp" {
            ("/deviceManagement/reports/retrieveDeviceAppInstallationStatusReport", DEVICE_INSTALL_SELECT)
        } else {
            ("/deviceManagement/reports/getUserInstallStatusReport", USER_INSTALL_SELECT)
        };
        let filter = format!("(ApplicationId eq '{id}')");
        let rows = match fetch_report_pages(&GraphClient::new(), access_token, path, select, &filter).await {
            Err(error) if error.status() == Some(400) => fetch_report_rows(access_token, path, &filter).await?,
            result => result?,
        };
        (path, "ApplicationId", rows)
    } else {
        let base_type = match kind {
            "deviceConfiguration" | "windowsUpdate:rings" => "DeviceConfiguration",
            "configurationPolicy" => "DeviceManagementConfigurationPolicy",
            "groupPolicyConfiguration" => "DeviceConfigurationAdmxPolicy",
            _ => return Err(invalid(format!("No deployment report for {kind}"))),
        };
        let path = "/deviceManagement/reports/getConfigurationPolicyDevicesReport";
        let filter = |base: &str| format!("(PolicyId eq '{id}') and (PolicyBaseTypeName eq '{base}')");
        let result = fetch_report_rows(access_token, path, &filter(base_type)).await;
        // Classic profiles can use the fully qualified type used by the device's policy report.
        let rows = if base_type == "DeviceConfiguration" && (result.as_ref().is_ok_and(Vec::is_empty)
            || result.as_ref().is_err_and(|error| error.status() == Some(400)))
        {
            let qualified = filter("Microsoft.Management.Services.Api.DeviceConfiguration");
            match fetch_report_rows(access_token, path, &qualified).await {
                Err(error) if error.status() == Some(400) => result?,
                alternate => alternate?,
            }
        } else {
            result?
        };
        (path, "PolicyId", rows)
    };
    for row in &rows {
        let reported_id = report_string(row, field);
        if !reported_id.is_empty() && !reported_id.eq_ignore_ascii_case(id) {
            return Err(incomplete_report(path, "A row belongs to a different object"));
        }
    }
    Ok(rows)
}

fn is_guid(value: &str) -> bool {
    let parts: Vec<&str> = value.split('-').collect();
    parts.iter().map(|part| part.len()).eq([8, 4, 4, 4, 12])
        && parts.iter().all(|part| part.chars().all(|c| c.is_ascii_hexdigit()))
}

fn incomplete_report(path: &str, reason: &str) -> GraphError {
    GraphError::Request {
        status: 502,
        code: None,
        message: format!("Incomplete Intune report {path}. {reason}. Refresh to try again."),
        permission_related: false,
    }
}

async fn fetch_report_pages(
    client: &GraphClient,
    access_token: &str,
    path: &str,
    select: &[&str],
    filter: &str,
) -> Result<Vec<Value>, GraphError> {
    use sha2::{Digest, Sha256};
    let mut rows = Vec::new();
    let mut schema: Vec<ReportColumn> = Vec::new();
    let mut total = None;
    let mut seen = std::collections::HashSet::new();
    let mut body = json!({ "select": select, "filter": filter, "top": 50 });
    if APP_REPORT_PATHS.contains(&path) {
        // Display names are not unique. Unordered Intune pages can overlap despite a valid total.
        body["orderBy"] = json!(["ApplicationId asc"]);
        body["top"] = json!(100);
    }
    loop {
        body["skip"] = json!(rows.len());
        let mut page: IntuneReportPayload = client.post_intune_report(access_token, path, &body).await
            .map_err(|mut error| {
                if let GraphError::Request { message, .. } = &mut error {
                    *message = format!("POST {path}: {message}");
                }
                error
            })?;
        if let Some(count) = page.total_row_count.filter(|count| *count >= 0) {
            if total.is_some_and(|previous| previous != count) {
                return Err(incomplete_report(path, "The reported total changed while reading pages"));
            }
            total = Some(count);
        }
        if page.values.is_empty() {
            if total.is_some_and(|count| rows.len() as i64 != count) {
                return Err(incomplete_report(path, "The report ended before its declared total"));
            }
            break;
        }
        if page.schema.is_empty() {
            page.schema.clone_from(&schema);
        } else if schema.is_empty() {
            schema.clone_from(&page.schema);
        } else if schema != page.schema {
            return Err(incomplete_report(path, "Column order changed while reading pages"));
        }
        if page.values.iter().any(|row| !row.is_object()
            && !row.as_array().is_some_and(|cells| !schema.is_empty() && cells.len() == schema.len()))
        {
            return Err(incomplete_report(path, "The report returned an unreadable row"));
        }
        if !seen.insert(Sha256::digest(serde_json::to_vec(&page.values)?)) {
            return Err(incomplete_report(path, "The report repeated a page"));
        }
        rows.extend(rows_from_report(&page));
        if let Some(count) = total {
            if rows.len() as i64 > count {
                return Err(incomplete_report(path, "The report exceeded its declared total"));
            }
            if rows.len() as i64 == count { break; }
        }
    }
    Ok(rows)
}

fn rows_from_report(payload: &IntuneReportPayload) -> Vec<Value> {
    payload
        .values
        .iter()
        .map(|row| {
            if row.is_object() {
                return row.clone();
            }
            let cells = row.as_array().cloned().unwrap_or_default();
            let mut record = serde_json::Map::new();
            for (index, column) in payload.schema.iter().enumerate() {
                let key = column
                    .column
                    .clone()
                    .or_else(|| column.property.clone())
                    .unwrap_or_else(|| format!("col{index}"));
                record.insert(key, cells.get(index).cloned().unwrap_or(Value::Null));
            }
            Value::Object(record)
        })
        .collect()
}

fn map_health(row: Value) -> Option<PolicyHealth> {
    let policy_id = report_string(&row, "PolicyId");
    let policy_name = report_string(&row, "PolicyName");
    if policy_id.is_empty() && policy_name.is_empty() {
        return None;
    }
    let platform = [
        report_string(&row, "UnifiedPolicyPlatformType"),
        report_string(&row, "PolicyPlatformType"),
    ]
    .into_iter()
    .find(|value| !value.is_empty());
    Some(PolicyHealth {
        policy_id,
        policy_name,
        platform,
        compliant: report_u32(&row, "NumberOfCompliantDevices"),
        noncompliant: report_u32(&row, "NumberOfNonCompliantDevices"),
        error: report_u32(&row, "NumberOfErrorDevices"),
        conflict: report_u32(&row, "NumberOfConflictDevices"),
        not_applicable: report_u32(&row, "NumberOfNotApplicableDevices"),
    })
}

fn report_field<'a>(row: &'a Value, key: &str) -> Option<&'a Value> {
    if let Some(value) = row.get(key) {
        return Some(value);
    }
    let wanted = key.to_ascii_lowercase();
    row.as_object().and_then(|map| {
        map.iter()
            .find(|(name, _)| name.eq_ignore_ascii_case(&wanted))
            .map(|(_, value)| value)
    })
}

fn report_string(row: &Value, key: &str) -> String {
    match report_field(row, key) {
        Some(Value::String(value)) => value.trim().to_string(),
        Some(Value::Number(value)) => value.to_string(),
        Some(Value::Bool(value)) => value.to_string(),
        _ => String::new(),
    }
}

fn report_count(row: &Value, key: &str) -> Option<u32> {
    let number = match report_field(row, key)? {
        Value::Number(value) => value.as_f64()?,
        Value::String(value) => value.trim().parse::<f64>().ok()?,
        _ => return None,
    };
    (number.fract() == 0.0 && (0.0..=u32::MAX as f64).contains(&number)).then_some(number as u32)
}

fn validate_report_counts(path: &str, row: &Value, columns: &[&str]) -> Result<(), GraphError> {
    for column in columns {
        if report_count(row, column).is_none() {
            return Err(incomplete_report(path, &format!("Missing or invalid count for {column}")));
        }
    }
    Ok(())
}

fn report_u32(row: &Value, key: &str) -> u32 {
    report_count(row, key).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_array_rows_from_schema() {
        let payload = IntuneReportPayload {
            schema: vec![
                ReportColumn {
                    column: Some("PolicyId".into()),
                    property: None,
                },
                ReportColumn {
                    column: Some("PolicyName".into()),
                    property: None,
                },
                ReportColumn {
                    column: Some("NumberOfConflictDevices".into()),
                    property: None,
                },
                ReportColumn {
                    column: Some("NumberOfCompliantDevices".into()),
                    property: None,
                },
            ],
            values: vec![json!(["pol-1", "BitLocker", 12, 80])],
            total_row_count: Some(1),
        };
        let rows = rows_from_report(&payload);
        let health = map_health(rows[0].clone()).unwrap();
        assert_eq!(health.policy_id, "pol-1");
        assert_eq!(health.conflict, 12);
        assert_eq!(health.compliant, 80);
        assert_eq!(health.targeted_devices(), 92);
    }

    #[test]
    fn maps_app_install_rows() {
        let payload = IntuneReportPayload {
            schema: vec![
                ReportColumn {
                    column: Some("ApplicationId".into()),
                    property: None,
                },
                ReportColumn {
                    column: Some("DisplayName".into()),
                    property: None,
                },
                ReportColumn {
                    column: Some("InstalledDeviceCount".into()),
                    property: None,
                },
                ReportColumn {
                    column: Some("FailedDeviceCount".into()),
                    property: None,
                },
                ReportColumn {
                    column: Some("PendingInstallDeviceCount".into()),
                    property: None,
                },
            ],
            values: vec![json!(["app-1", "Company Portal", 40, 2, 3])],
            total_row_count: Some(1),
        };
        let rows = rows_from_report(&payload);
        let health = map_app_install(rows[0].clone()).unwrap();
        assert_eq!(health.app_id, "app-1");
        assert_eq!(health.installed, 40);
        assert_eq!(health.failed, 2);
        assert_eq!(health.pending, 3);
    }
}
