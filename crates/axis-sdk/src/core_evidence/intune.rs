//! Read-only Intune evidence for published baselines and custom device checks.
use crate::policy_facts::{catalog, scope, Facts};
use futures::{stream, StreamExt};
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet};

// Graph's collection response defaults physicalMemoryInBytes to zero. Only hardware
// checks request the individual device reads, bounded across the whole tenant.
pub(super) async fn device_hardware(token: &str, graph: &crate::GraphClient) -> Result<Vec<Value>, String> {
    let path = "/deviceManagement/managedDevices?$select=id,deviceName,operatingSystem,osVersion,complianceState,isEncrypted,lastSyncDateTime,managedDeviceOwnerType";
    let devices = graph.fetch_all_pages::<Value>(token, path, "v1.0", usize::MAX)
        .await.map_err(|e| e.to_string())?;
    let reads = stream::iter(devices).map(|mut device| async move {
        let id = device["id"].as_str().and_then(|id| uuid::Uuid::parse_str(id).ok());
        if let Some(id) = id {
            let path = format!("/deviceManagement/managedDevices/{id}?$select=id,physicalMemoryInBytes,freeStorageSpaceInBytes,totalStorageSpaceInBytes");
            match graph.fetch_plain::<Value>(token, &path, "v1.0").await {
                Ok(details) if details["id"].as_str().and_then(|v| uuid::Uuid::parse_str(v).ok()) == Some(id) => {
                    for key in ["physicalMemoryInBytes", "freeStorageSpaceInBytes", "totalStorageSpaceInBytes"] {
                        device[key] = details[key].clone();
                    }
                }
                Err(e) if matches!(e.status(), Some(401 | 403)) => return Err(e.to_string()),
                _ => {} // A missing detail is unknown for this device. Keep the inventory row.
            }
        }
        Ok(device)
    }).buffered(4);
    futures::TryStreamExt::try_collect(reads).await
}

struct Configured {
    all: bool,
    assigned: bool,
    facts: Facts,
}

fn compare(expected: &Facts, live: &[Configured], id: &str) -> (&'static str, String) {
    let (mut matches, mut differs, mut unknown) = (0, 0, 0);
    let (mut inactive_match, mut inactive_difference, mut inactive_unknown) = (0, 0, 0);
    let (mut broad_match, mut broad_difference) = (false, false);
    for policy in live.iter().filter(|p| p.facts.contains_key(id)) {
        let resolution = if expected.keys().any(|key| policy.facts.get(key).is_some_and(Value::is_null)) {
            None
        } else if expected.iter().all(|(key, value)| policy.facts.get(key) == Some(value)) {
            Some(true)
        } else if expected.iter().any(|(key, value)| policy.facts.get(key).is_some_and(|v| v != value)) {
            Some(false)
        } else { None };
        match (policy.assigned, resolution) {
            (true, Some(true)) => { matches += 1; broad_match |= policy.all; }
            (true, Some(false)) => { differs += 1; broad_difference |= policy.all; }
            (true, None) => unknown += 1,
            (false, Some(true)) => inactive_match += 1,
            (false, Some(false)) => inactive_difference += 1,
            (false, None) => inactive_unknown += 1,
        }
    }
    let status = if broad_match && broad_difference { "Conflict" }
        else if unknown > 0 || (matches > 0 && differs > 0) { "Verify scope" }
        else if broad_difference { "Different" }
        else if broad_match { "Matched" }
        else if matches + differs > 0 { "Verify scope" }
        else if inactive_match + inactive_difference + inactive_unknown > 0 { "Unassigned" }
        else { "Not found" };
    let observed = [(matches, "matching"), (differs, "different"), (unknown, "incomplete"),
        (inactive_match, "unassigned matching"), (inactive_difference, "unassigned different"), (inactive_unknown, "unassigned incomplete")]
        .into_iter().filter(|(n, _)| *n > 0).map(|(n, label)| format!("{n} {label}")).collect::<Vec<_>>().join(" · ");
    (status, observed)
}

pub(crate) async fn microsoft_baselines(token: &str) -> Result<Vec<Value>, String> {
    let mut inventory = Vec::new();
    let index = crate::setting_usage::read_usage(token, None, Some(&mut inventory)).await.map_err(|e| e.to_string())?;
    if index.truncated || !index.warnings.is_empty() {
        return Err("Intune returned an incomplete policy inventory. Refresh Settings comparison to inspect collection warnings.".into());
    }
    let mut live = Vec::new();
    let mut templates = BTreeSet::new();
    for row in &inventory {
        let platforms = row["platforms"].as_str().ok_or("Missing policy platform")?;
        if !platforms.to_ascii_lowercase().contains("windows") { continue; }
        let assignments = row["assignments"].as_array().and_then(|v| scope("configurationPolicy", None, v));
        let mut facts = Facts::new();
        let settings = row["settings"].as_array().ok_or("Missing policy settings")?;
        crate::settings_catalog::validate_setting_collection(settings).map_err(|_| "Invalid Intune setting collection")?;
        catalog(settings, "", &mut facts)?;
        if let Some(id) = row["templateReference"]["templateId"].as_str() { templates.insert(id); }
        live.push(Configured {
            all: assignments.as_ref().is_some_and(|a| a.contains("allDevices") || a.contains("allUsers")),
            assigned: assignments.as_ref().is_none_or(|a| !a.is_empty()),
            facts,
        });
    }

    // Match parent choices and children together. No tenant setting payload is sent to the webview.
    let release: Value = serde_json::from_str(include_str!("microsoft-baselines.json")).map_err(|e| e.to_string())?;
    let mut results: BTreeMap<&str, Vec<Value>> = BTreeMap::new();
    for setting in release["settings"].as_array().ok_or("Missing Microsoft settings")? {
        let instance = &setting["instance"];
        let id = instance["settingDefinitionId"].as_str().ok_or("Missing Microsoft definition")?;
        let mut expected = Facts::new();
        catalog(std::slice::from_ref(instance), "", &mut expected)?;
        if expected.is_empty() || expected.values().any(Value::is_null) { return Err("Invalid Microsoft expectation".into()); }
        let (status, observed) = compare(&expected, &live, id);
        for profile in setting["profiles"].as_array().ok_or("Missing Microsoft profile")? {
            let key = profile.as_str().ok_or("Invalid profile ID")?;
            results.entry(key).or_default().push(json!({
                "id": id, "name": setting["label"], "expected": setting["expected"], "status": status, "observed": observed,
            }));
        }
    }
    let mut output = Vec::new();
    for profile in release["profiles"].as_array().ok_or("Missing Microsoft profile list")? {
        let id = profile["id"].as_str().ok_or("Missing Microsoft profile ID")?;
        let settings = results.remove(id).ok_or("No pinned settings")?;
        if profile["count"].as_u64() != Some(settings.len() as u64) { return Err("Baseline count mismatch".into()); }
        let template = profile["template"].as_str().ok_or("Missing Microsoft template ID")?;
        output.push(json!({ "id": id, "version": profile["version"], "template": template,
            "direct": templates.contains(template), "policies": live.len(), "settings": settings }));
    }
    Ok(output)
}
