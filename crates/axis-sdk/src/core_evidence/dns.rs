//! Check published Exchange domain records through the local Windows resolver.
//! Return flags only, never TXT contents, reporting addresses or keys.
use crate::GraphError;
use serde_json::{json, Value};

#[cfg(windows)]
fn records(domain: &str) -> Option<Value> {
    use std::os::windows::process::CommandExt;
    // A fixed command and a validated data argument keep tenant values out of PowerShell code.
    let script = r#"
$ErrorActionPreference = 'Stop'
Import-Module "$PSHOME\Modules\DnsClient\DnsClient.psd1"
function Read-AxisTxt([string]$Prefix) {
    try {
        $records = Resolve-DnsName -Type TXT -Name ($Prefix + $env:AXIS_ACCEPTED_DOMAIN + '.') -DnsOnly -NoHostsFile -QuickTimeout -ErrorAction Stop
        return ,@($records | Where-Object { $_.Type -eq 'TXT' } | ForEach-Object { $_.Strings -join '' })
    } catch {
        if ($_.FullyQualifiedErrorId -match '^(DNS_ERROR_RCODE_NAME_ERROR|DNS_INFO_NO_RECORDS),') { return ,@() }
        return $null
    }
}
@{ spf = Read-AxisTxt ''; dmarc = Read-AxisTxt '_dmarc.'; first = Read-AxisTxt 'selector1._domainkey.'; second = Read-AxisTxt 'selector2._domainkey.' } | ConvertTo-Json -Compress
"#;
    let path = std::path::PathBuf::from(std::env::var_os("SystemRoot")?).join(r"System32\WindowsPowerShell\v1.0\powershell.exe");
    let result = std::process::Command::new(path).args(["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", script])
        .env("AXIS_ACCEPTED_DOMAIN", domain).creation_flags(0x08000000).output().ok()?;
    if !result.status.success() { return None; }
    serde_json::from_slice(&result.stdout).ok()
}

#[cfg(not(windows))]
fn records(_: &str) -> Option<Value> { None }

fn policy(data: &Value, kind: &str, prefix: &str) -> Option<Vec<String>> {
    Some(data[kind].as_array()?.iter().filter_map(Value::as_str)
        .map(|s| s.trim().to_ascii_lowercase()).filter(|s| s.starts_with(prefix)).collect())
}

fn flags(domain: &str, data: Value) -> Value {
    let spf = policy(&data, "spf", "v=spf1").and_then(|records| {
        if records.len() != 1 { return Some(false); }
        let tokens: Vec<_> = records[0].split_ascii_whitespace().collect();
        // A published redirect needs separate validation. Do not follow arbitrary DNS targets from TXT data.
        if tokens.iter().any(|s|s.starts_with("redirect=")) { return None; }
        Some(tokens.first() == Some(&"v=spf1") && matches!(tokens.last(), Some(&"-all" | &"~all")) &&
            tokens[..tokens.len()-1].iter().all(|t| !matches!(*t, "all" | "+all" | "~all" | "?all" | "-all")))
    });
    let dmarc = policy(&data, "dmarc", "v=dmarc1;").filter(|r| !r.is_empty() || domain.split('.').count() == 2);
    let tags = dmarc.as_ref().filter(|r| r.len()==1).map(|r|
        r[0].split(';').filter_map(|tag|tag.trim().split_once('=')).collect::<Vec<_>>());
    let valid = dmarc.as_ref().map(|_| tags.as_ref().is_some_and(|t| {
        t.iter().filter(|(k,_)| *k=="p").count()==1 &&
        t.iter().any(|(k,v)| *k=="p" && matches!(*v,"none" | "quarantine" | "reject"))
    }));
    let reject = tags.as_ref().filter(|_|valid == Some(true)).map(|t|t.contains(&("p","reject")) && !t.iter().any(|(k,v)|*k=="pct" && *v!="100"));
    let contacts = tags.as_ref().filter(|_|valid == Some(true)).map(|t| ["rua", "ruf"].iter().all(|key| t.iter().any(|(k,v)|
        k == key && v.split(',').any(|m|m.trim().starts_with("mailto:") && m.contains('@') && !m.contains("@dmarc.cyber.dhs.gov")))));
    let has_key = |key| data[key].as_array().map(|rows|rows.iter().filter_map(Value::as_str).any(|s|
        s.trim_start().to_ascii_lowercase().starts_with("v=dkim1;") &&
        s.split(';').filter_map(|tag|tag.trim().strip_prefix("p=")).any(|v|!v.trim().is_empty())));
    let dkim = match (has_key("first"),has_key("second")) {
        (Some(true),_) | (_,Some(true)) => Some(true),
        (Some(false),Some(false)) => Some(false),
        _ => None,
    };
    json!({ "domain": domain, "spf": spf, "dmarc": valid, "reject": reject, "contacts": contacts, "dkim": dkim })
}

pub(super) async fn domain_authentication(rows: Vec<Value>) -> Result<Vec<Value>, GraphError> {
    use futures::stream::{self, StreamExt};
    let domains = rows.into_iter().map(|r|r["DomainName"].as_str().unwrap_or_default().to_ascii_lowercase())
        .filter(|d|!d.ends_with(".mail.onmicrosoft.com")).collect::<Vec<_>>();
    // Bound OS lookups on large tenants. Keep every unqueried domain explicitly unresolved.
    let result = stream::iter(domains.into_iter().enumerate()).map(|(i, domain)| async move {
        let valid = domain.len() <= 228 && domain.contains('.') && domain.split('.').all(|part| !part.is_empty() &&
            part.len() <= 63 && !part.starts_with('-') && !part.ends_with('-') &&
            part.bytes().all(|b| b.is_ascii_alphanumeric() || b==b'-'));
        if i >= 50 || !valid { return flags(&domain, Value::Null); }
        let lookup = domain.clone();
        let data = tokio::task::spawn_blocking(move || records(&lookup)).await.ok().flatten().unwrap_or(Value::Null);
        flags(&domain, data)
    }).buffered(3).collect().await;
    Ok(result)
}
