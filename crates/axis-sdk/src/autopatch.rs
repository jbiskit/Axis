use crate::GraphClient;
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::HashSet;
use uuid::Uuid;

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "camelCase")]
pub enum Request {
    List {
        parent: Option<String>,
    },
    Save {
        parent: Option<String>,
        id: Option<String>,
        draft: Draft,
    },
    Delete {
        parent: Option<String>,
        id: String,
    },
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
enum Family {
    Quality,
    Feature,
    Driver,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Draft {
    family: Family,
    display_name: String,
    description: String,
    replace_approval_rules: Option<bool>,
    approval_delay: Option<u8>,
    ring: Option<Ring>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Ring {
    included: Vec<String>,
    excluded: Vec<String>,
    deferral_in_days: u8,
    is_paused: bool,
    is_hotpatch_enabled: Option<bool>,
    is_offer_optional: Option<bool>,
    offer_interval_in_days: Option<u32>,
    offer_duration_in_days: Option<u32>,
}

fn guid(input: &str) -> Result<String, String> {
    Uuid::parse_str(input)
        .map(|id| id.to_string())
        .map_err(|_| format!("Invalid object ID: {input}"))
}

impl Draft {
    fn body(self, is_ring: bool, creating: bool) -> Result<Value, String> {
        let name = self.display_name.trim();
        if name.is_empty()
            || name.chars().count() > 200
            || self.description.chars().count() > 1500
            || (creating && self.description.trim().is_empty())
        {
            return Err(
                "Supply a name (up to 200 characters) and description (up to 1,500).".into(),
            );
        }
        let family = match self.family {
            Family::Quality => "quality",
            Family::Feature => "feature",
            Family::Driver => "driver",
        };
        let kind = if is_ring { "Ring" } else { "Policy" };
        let mut body = json!({
            "@odata.type": format!("#microsoft.graph.windowsUpdates.{family}Update{kind}"),
            "displayName": name,
            "description": self.description,
        });
        if !is_ring {
            if !creating && self.replace_approval_rules != Some(true) {
                return Ok(body);
            }
            if let Some(days) = self.approval_delay {
                if days > 30 || matches!(self.family, Family::Feature) {
                    return Err("Invalid automatic approval rule.".into());
                }
                let mut rule = json!({
                    "@odata.type": format!("#microsoft.graph.windowsUpdates.{family}UpdateApprovalRule"),
                    "deferralInDays": days,
                });
                if matches!(self.family, Family::Quality) {
                    rule["cadence"] = json!("monthly");
                    rule["classification"] = json!("security");
                }
                body["approvalRules"] = json!([rule]);
            } else {
                body["approvalRules"] = json!([]);
            }
            return Ok(body);
        }
        let ring = self.ring.ok_or("Ring settings required.")?;
        if ring.deferral_in_days > 30 || ring.included.is_empty() {
            return Err("Include a device group and defer updates by 0–30 days.".into());
        }
        let mut seen = HashSet::new();
        for (key, ids) in [
            ("includedGroupAssignment", ring.included),
            ("excludedGroupAssignment", ring.excluded),
        ] {
            let mut assignments = Vec::new();
            for id in ids {
                let id = guid(&id)?;
                if !seen.insert(id.clone()) {
                    return Err(format!("Group {id} appears more than once."));
                }
                assignments.push(json!({ "groupId": id }));
            }
            body[key] = json!({ "assignments": assignments });
        }
        body["deferralInDays"] = json!(ring.deferral_in_days);
        body["isPaused"] = json!(ring.is_paused);
        match self.family {
            Family::Quality => {
                body["isHotpatchEnabled"] =
                    json!(ring.is_hotpatch_enabled.ok_or("Choose hotpatch status.")?)
            }
            Family::Feature => {
                let interval = ring.offer_interval_in_days.unwrap_or(0);
                let duration = ring.offer_duration_in_days.unwrap_or(0);
                if interval > duration || duration > i32::MAX as u32 {
                    return Err("Offer interval must fit within the rollout duration.".into());
                }
                body["isOfferOptional"] =
                    json!(ring.is_offer_optional.ok_or("Choose offer type.")?);
                body["offerIntervalInDays"] = json!(interval);
                body["offerDurationInDays"] = json!(duration);
            }
            Family::Driver => {}
        }
        Ok(body)
    }
}

impl Request {
    pub async fn execute(self, token: &str) -> Result<Value, String> {
        let client = GraphClient::new();
        let (parent, id) = match &self {
            Self::List { parent } => (parent, None),
            Self::Save { parent, id, .. } => (parent, id.as_ref()),
            Self::Delete { parent, id } => (parent, Some(id)),
        };
        let is_ring = parent.is_some();
        let mut path = "/admin/windows/updates/policies".to_owned();
        if let Some(parent) = parent {
            path.push_str(&format!("/{}/rings", guid(parent)?));
        }
        if let Some(id) = id {
            path.push_str(&format!("/{}", guid(id)?));
        }
        let error =
            |method: &str, e: crate::GraphError| format!("{method} /beta{path}\n{e}\n{e:?}");
        match self {
            Self::List { .. } => client
                .fetch_all_pages::<Value>(token, &path, "beta", usize::MAX)
                .await
                .map(Value::Array)
                .map_err(|e| error("GET", e)),
            Self::Delete { .. } => client
                .delete(token, &path, "beta")
                .await
                .map(|_| Value::Null)
                .map_err(|e| error("DELETE", e)),
            Self::Save { draft, id, .. } => {
                let body = draft.body(is_ring, id.is_none())?;
                if id.is_some() {
                    client
                        .patch_no_content(token, &path, "beta", &body)
                        .await
                        .map(|_| Value::Null)
                        .map_err(|e| error("PATCH", e))
                } else {
                    client
                        .post(token, &path, "beta", &body)
                        .await
                        .map_err(|e| error("POST", e))
                }
            }
        }
    }
}
