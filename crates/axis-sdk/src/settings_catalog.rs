use std::collections::{HashMap, HashSet};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::graph::{GraphClient, GraphError};
use crate::inventory::CatalogPolicySummary;
use crate::{strip_keys, strip_setting_definitions};

pub const NIL_CATEGORY_PARENT_ID: &str = "00000000-0000-0000-0000-000000000000";
pub const ADMINISTRATIVE_TEMPLATES_CATEGORY_ID: &str = "48be5f9d-4941-4189-8015-dd78f87aacd5";
pub const MACOS_MICROSOFT_EDGE_CATEGORY_ID: &str = "9d14bbed-327d-4c38-ac02-6b916909bdd9";
pub const WINDOWS_MICROSOFT_EDGE_CATEGORY_ID: &str = "a25a7a02-4bac-411b-9d02-10cb3297cb17";

const PINNED_ROOT_CATEGORY_IDS: &[&str] = &[
    ADMINISTRATIVE_TEMPLATES_CATEGORY_ID,
    "0a1347d2-90c0-407a-baa0-e4859260532a",
    "e8400c82-34c8-4d6e-bbf9-85220f3205ea",
    WINDOWS_MICROSOFT_EDGE_CATEGORY_ID,
    MACOS_MICROSOFT_EDGE_CATEGORY_ID,
    "f62e0f2a-4363-4246-8057-1dc811fe4360",
];

const CATALOG_PAGE_MAX: usize = 20_000;
const CATALOG_SEARCH_MAX: usize = 40;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SettingsCatalogPlatform {
    Windows,
    Macos,
}

impl SettingsCatalogPlatform {
    pub fn parse(value: &str) -> Self {
        match value.trim().to_ascii_lowercase().as_str() {
            "macos" | "mac" => Self::Macos,
            _ => Self::Windows,
        }
    }

    pub fn graph_platforms(self) -> &'static str {
        match self {
            Self::Macos => "macOS",
            Self::Windows => "windows10",
        }
    }

    pub fn technologies(self) -> &'static [&'static str] {
        match self {
            Self::Macos => &["mdm", "appleRemoteManagement"],
            Self::Windows => &["mdm"],
        }
    }

    pub fn technologies_csv(self) -> String {
        self.technologies().join(",")
    }
}

pub fn settings_catalog_platform_from_graph(platform: &str) -> SettingsCatalogPlatform {
    SettingsCatalogPlatform::parse(platform)
}

fn odata_has_any(field: &str, values: &[&str]) -> String {
    if values.len() == 1 {
        return format!("({field} has '{}')", values[0]);
    }
    let inner = values
        .iter()
        .map(|value| format!("{field} has '{value}'"))
        .collect::<Vec<_>>()
        .join(" or ");
    format!("({inner})")
}

pub fn settings_catalog_category_graph_filter(platform: SettingsCatalogPlatform) -> String {
    format!(
        "(platforms has '{}') and {}",
        platform.graph_platforms(),
        odata_has_any("technologies", platform.technologies())
    )
}

pub fn settings_catalog_settings_applicability_graph_filter(
    platform: SettingsCatalogPlatform,
) -> String {
    format!(
        "visibility has 'settingsCatalog' and (applicability/platform has '{}') and {}",
        platform.graph_platforms(),
        odata_has_any("applicability/technologies", platform.technologies())
    )
}

pub fn settings_catalog_settings_by_category_graph_filter(
    platform: SettingsCatalogPlatform,
    category_id: &str,
) -> String {
    let escaped = category_id.replace('\'', "''");
    format!(
        "categoryId eq '{escaped}' and {}",
        settings_catalog_settings_applicability_graph_filter(platform)
    )
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogCategory {
    pub id: String,
    pub display_name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    pub child_category_ids: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub parent_category_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub root_category_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub platforms: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub technologies: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub setting_usage: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogDependentRef {
    pub setting_definition_id: String,
    pub required: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogSettingOption {
    pub item_id: String,
    pub display_name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub is_default: Option<bool>,
    /// Short Graph type of this option's `optionValue` (e.g. `IntegerSettingValue`).
    /// Lets the editor tell a multi-select checkbox list from a single-value
    /// dropdown when the definition is a choice collection.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub value_type: Option<String>,
    pub depended_on_by: Vec<CatalogDependentRef>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogSettingSummary {
    pub id: String,
    pub display_name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub help_text: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub category_id: Option<String>,
    pub keywords: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub platform: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub technologies: Option<String>,
    pub kind: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub visibility: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub root_definition_id: Option<String>,
    pub is_root: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogSettingDetail {
    #[serde(flatten)]
    pub summary: CatalogSettingSummary,
    pub options: Vec<CatalogSettingOption>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub default_option_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub value_type: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub string_format: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub default_string: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub min_value: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_value: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub maximum_length: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub minimum_length: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub minimum_count: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub maximum_count: Option<i64>,
    #[serde(rename = "@odata.type", skip_serializing_if = "Option::is_none")]
    pub odata_type: Option<String>,
    pub raw: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CategorySettingsLoad {
    pub category_id: String,
    pub roots: Vec<CatalogSettingDetail>,
    pub by_id: HashMap<String, CatalogSettingDetail>,
    pub setting_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogSearchResult {
    pub settings: Vec<CatalogSettingSummary>,
    pub mode: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreatedCatalogPolicy {
    pub id: String,
    pub name: String,
}

fn as_object(value: &Value) -> Option<&serde_json::Map<String, Value>> {
    value.as_object()
}

fn string_field(map: &serde_json::Map<String, Value>, key: &str) -> Option<String> {
    map.get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_string)
}

fn short_odata_type(value: Option<&str>) -> String {
    value
        .unwrap_or("settingDefinition")
        .replace("#microsoft.graph.deviceManagementConfiguration", "")
        .replace("microsoft.graph.deviceManagementConfiguration", "")
}

pub fn is_synthetic_top_level_group_id(id: &str) -> bool {
    let Some(separator) = id.find('_') else {
        return false;
    };
    if separator == 0 {
        return false;
    }
    let domain = &id[..separator];
    let rest = &id[separator + 1..];
    rest == domain || rest.starts_with(&format!("{domain}-"))
}

fn flag_tokens(value: Option<&str>) -> Vec<String> {
    value
        .unwrap_or_default()
        .split(|ch: char| ch == ',' || ch.is_whitespace())
        .map(str::trim)
        .filter(|token| !token.is_empty())
        .map(|token| token.to_ascii_lowercase())
        .collect()
}

pub fn category_applies_to_catalog_platform(
    category: &CatalogCategory,
    platform: SettingsCatalogPlatform,
) -> bool {
    if platform != SettingsCatalogPlatform::Macos {
        return true;
    }
    let technologies = flag_tokens(category.technologies.as_deref());
    if technologies.is_empty() {
        return true;
    }
    if technologies
        .iter()
        .any(|token| token == "appleremotemanagement")
    {
        return true;
    }
    !technologies
        .iter()
        .any(|token| token == "mobileapplicationmanagement")
}

fn is_root_category(category: &CatalogCategory) -> bool {
    match category.parent_category_id.as_deref().map(str::trim) {
        None | Some("") => true,
        Some(parent) if parent == NIL_CATEGORY_PARENT_ID => true,
        Some(parent) if parent == category.id => true,
        Some(_) => false,
    }
}

fn compare_root_categories(a: &CatalogCategory, b: &CatalogCategory) -> std::cmp::Ordering {
    let pin = |id: &str| {
        PINNED_ROOT_CATEGORY_IDS
            .iter()
            .position(|pinned| *pinned == id)
            .unwrap_or(usize::MAX)
    };
    pin(&a.id).cmp(&pin(&b.id)).then_with(|| {
        a.display_name
            .to_lowercase()
            .cmp(&b.display_name.to_lowercase())
    })
}

pub fn root_catalog_categories(categories: &[CatalogCategory]) -> Vec<CatalogCategory> {
    let by_id: HashSet<&str> = categories
        .iter()
        .map(|category| category.id.as_str())
        .collect();
    let mut roots: Vec<CatalogCategory> = categories
        .iter()
        .filter(|category| is_root_category(category))
        .cloned()
        .collect();

    if roots.is_empty() {
        roots = categories
            .iter()
            .filter(|category| {
                let parent = category.parent_category_id.as_deref().map(str::trim);
                match parent {
                    None | Some("") | Some(NIL_CATEGORY_PARENT_ID) => true,
                    Some(parent) => !by_id.contains(parent),
                }
            })
            .cloned()
            .collect();
    }

    if roots.is_empty() {
        let mentioned: HashSet<&str> = categories
            .iter()
            .flat_map(|category| category.child_category_ids.iter().map(String::as_str))
            .collect();
        roots = categories
            .iter()
            .filter(|category| !mentioned.contains(category.id.as_str()))
            .cloned()
            .collect();
    }

    roots.sort_by(compare_root_categories);
    roots
}

pub fn child_catalog_categories(
    categories: &[CatalogCategory],
    parent_id: &str,
) -> Vec<CatalogCategory> {
    let by_id: HashMap<&str, &CatalogCategory> = categories
        .iter()
        .map(|category| (category.id.as_str(), category))
        .collect();
    if let Some(parent) = by_id.get(parent_id) {
        if !parent.child_category_ids.is_empty() {
            let mut children: Vec<CatalogCategory> = parent
                .child_category_ids
                .iter()
                .filter_map(|id| by_id.get(id.as_str()).copied())
                .filter(|category| category.id != parent_id)
                .cloned()
                .collect();
            children.sort_by(|a, b| {
                a.display_name
                    .to_lowercase()
                    .cmp(&b.display_name.to_lowercase())
            });
            return children;
        }
    }

    let mut children: Vec<CatalogCategory> = categories
        .iter()
        .filter(|category| {
            category.parent_category_id.as_deref() == Some(parent_id) && category.id != parent_id
        })
        .cloned()
        .collect();
    children.sort_by(|a, b| {
        a.display_name
            .to_lowercase()
            .cmp(&b.display_name.to_lowercase())
    });
    children
}

fn map_catalog_category(item: &Value) -> Option<CatalogCategory> {
    let map = as_object(item)?;
    let id = string_field(map, "id")?;
    let display_name = string_field(map, "displayName")
        .or_else(|| string_field(map, "name"))
        .unwrap_or_else(|| id.clone());
    let child_category_ids = map
        .get("childCategoryIds")
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter_map(Value::as_str)
                .map(str::to_string)
                .collect()
        })
        .unwrap_or_default();
    Some(CatalogCategory {
        id,
        display_name,
        description: string_field(map, "description"),
        child_category_ids,
        parent_category_id: string_field(map, "parentCategoryId"),
        root_category_id: string_field(map, "rootCategoryId"),
        platforms: string_field(map, "platforms"),
        technologies: string_field(map, "technologies"),
        setting_usage: string_field(map, "settingUsage"),
    })
}

fn merge_categories_by_id(batches: Vec<Vec<CatalogCategory>>) -> Vec<CatalogCategory> {
    let mut by_id: HashMap<String, CatalogCategory> = HashMap::new();
    for batch in batches {
        for category in batch {
            if category.id.is_empty() {
                continue;
            }
            by_id
                .entry(category.id.clone())
                .and_modify(|existing| {
                    if !category.display_name.is_empty() {
                        existing.display_name = category.display_name.clone();
                    }
                    if category.description.is_some() {
                        existing.description = category.description.clone();
                    }
                    if !category.child_category_ids.is_empty() {
                        existing.child_category_ids = category.child_category_ids.clone();
                    }
                    existing.parent_category_id = category
                        .parent_category_id
                        .clone()
                        .or(existing.parent_category_id.clone());
                    existing.root_category_id = category
                        .root_category_id
                        .clone()
                        .or(existing.root_category_id.clone());
                    existing.platforms = category.platforms.clone().or(existing.platforms.clone());
                    existing.technologies = category
                        .technologies
                        .clone()
                        .or(existing.technologies.clone());
                })
                .or_insert(category);
        }
    }
    let mut categories: Vec<CatalogCategory> = by_id.into_values().collect();
    categories.sort_by(|a, b| {
        a.display_name
            .to_lowercase()
            .cmp(&b.display_name.to_lowercase())
    });
    categories
}

pub(crate) fn map_setting_summary(raw: &Value) -> Option<CatalogSettingSummary> {
    let map = as_object(raw)?;
    let id = string_field(map, "id")?;
    let root_definition_id = string_field(map, "rootDefinitionId");
    let applicability = map.get("applicability").and_then(as_object);
    let keywords = map
        .get("keywords")
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter_map(Value::as_str)
                .map(str::to_string)
                .collect()
        })
        .unwrap_or_default();
    let is_root = root_definition_id
        .as_deref()
        .map(|root| root == id)
        .unwrap_or(true);
    Some(CatalogSettingSummary {
        display_name: string_field(map, "displayName")
            .or_else(|| string_field(map, "name"))
            .unwrap_or_else(|| id.clone()),
        description: string_field(map, "description"),
        help_text: string_field(map, "helpText"),
        category_id: string_field(map, "categoryId"),
        keywords,
        platform: applicability.and_then(|app| string_field(app, "platform")),
        technologies: applicability.and_then(|app| string_field(app, "technologies")),
        kind: short_odata_type(map.get("@odata.type").and_then(Value::as_str)),
        visibility: string_field(map, "visibility"),
        root_definition_id,
        is_root,
        id,
    })
}

fn map_setting_detail(raw: &Value) -> Option<CatalogSettingDetail> {
    let map = as_object(raw)?;
    let summary = map_setting_summary(raw)?;
    let mut options = Vec::new();
    if let Some(items) = map.get("options").and_then(Value::as_array) {
        for option in items {
            let Some(rec) = as_object(option) else {
                continue;
            };
            let Some(item_id) = string_field(rec, "itemId").or_else(|| string_field(rec, "name"))
            else {
                continue;
            };
            let mut depended_on_by = Vec::new();
            if let Some(deps) = rec.get("dependedOnBy").and_then(Value::as_array) {
                for dep in deps {
                    let Some(dep_rec) = as_object(dep) else {
                        continue;
                    };
                    let Some(setting_definition_id) = string_field(dep_rec, "dependedOnBy")
                        .or_else(|| string_field(dep_rec, "settingDefinitionId"))
                    else {
                        continue;
                    };
                    depended_on_by.push(CatalogDependentRef {
                        setting_definition_id,
                        // Only Graph `required: true` is mandatory. Missing/false
                        // keeps optional dependents (ASR per-rule exclusions).
                        required: dep_rec
                            .get("required")
                            .and_then(Value::as_bool)
                            .unwrap_or(false),
                    });
                }
            }
            options.push(CatalogSettingOption {
                item_id: item_id.clone(),
                display_name: string_field(rec, "displayName")
                    .or_else(|| string_field(rec, "name"))
                    .unwrap_or(item_id),
                description: string_field(rec, "description"),
                is_default: rec.get("isDefault").and_then(Value::as_bool),
                value_type: rec
                    .get("optionValue")
                    .and_then(as_object)
                    .map(|value| short_odata_type(value.get("@odata.type").and_then(Value::as_str))),
                depended_on_by,
            });
        }
    }

    let value_definition = map.get("valueDefinition").and_then(as_object);
    let default_value = map.get("defaultValue").and_then(as_object);
    let mut value_type = None;
    let mut string_format = None;
    let mut min_value = None;
    let mut max_value = None;
    let mut maximum_length = None;
    let mut minimum_length = None;
    if let Some(def) = value_definition {
        value_type = Some(short_odata_type(
            def.get("@odata.type").and_then(Value::as_str),
        ));
        string_format = string_field(def, "format").or_else(|| string_field(map, "format"));
        min_value = def.get("minimumValue").and_then(Value::as_f64);
        max_value = def.get("maximumValue").and_then(Value::as_f64);
        maximum_length = def.get("maximumLength").and_then(Value::as_i64);
        minimum_length = def.get("minimumLength").and_then(Value::as_i64);
    }

    let default_string = default_value.and_then(|value| {
        value.get("value").and_then(|inner| match inner {
            Value::Null => None,
            other => Some(other.to_string().trim_matches('"').to_string()),
        })
    });

    Some(CatalogSettingDetail {
        summary,
        options,
        default_option_id: string_field(map, "defaultOptionId"),
        value_type,
        string_format,
        default_string,
        min_value,
        max_value,
        maximum_length,
        minimum_length,
        minimum_count: map.get("minimumCount").and_then(Value::as_i64),
        maximum_count: map.get("maximumCount").and_then(Value::as_i64),
        odata_type: string_field(map, "@odata.type"),
        raw: raw.clone(),
    })
}

pub fn declared_child_setting_ids(detail: &CatalogSettingDetail) -> Vec<String> {
    detail
        .raw
        .get("dependedOnBy")
        .and_then(Value::as_array)
        .map(|entries| {
            entries
                .iter()
                .filter_map(as_object)
                .filter_map(|record| {
                    string_field(record, "dependedOnBy")
                        .or_else(|| string_field(record, "settingDefinitionId"))
                })
                .collect()
        })
        .unwrap_or_default()
}

fn is_synthetic_top_level_group(detail: &CatalogSettingDetail) -> bool {
    detail
        .summary
        .kind
        .to_ascii_lowercase()
        .contains("settinggroup")
        && is_synthetic_top_level_group_id(&detail.summary.id)
}

fn unwrap_synthetic_group(
    wrapper: &CatalogSettingDetail,
    loaded: &[CatalogSettingDetail],
    by_id: &HashMap<String, CatalogSettingDetail>,
) -> Vec<CatalogSettingDetail> {
    let declared: Vec<CatalogSettingDetail> = declared_child_setting_ids(wrapper)
        .into_iter()
        .filter_map(|id| by_id.get(&id).cloned())
        .collect();
    if !declared.is_empty() {
        return declared;
    }

    let mut claimed = HashSet::new();
    for detail in loaded {
        if detail.summary.id == wrapper.summary.id {
            continue;
        }
        for id in declared_child_setting_ids(detail) {
            claimed.insert(id);
        }
    }
    loaded
        .iter()
        .filter(|detail| {
            detail.summary.id != wrapper.summary.id
                && detail.summary.root_definition_id.as_deref() == Some(wrapper.summary.id.as_str())
                && !claimed.contains(&detail.summary.id)
        })
        .cloned()
        .collect()
}

fn category_settings_from_rows(category_id: &str, raw: Vec<Value>) -> CategorySettingsLoad {
    let mut by_id = HashMap::new();
    let mut loaded = Vec::new();
    for row in raw {
        let Some(detail) = map_setting_detail(&row) else {
            continue;
        };
        if detail.summary.id.is_empty() {
            continue;
        }
        by_id.insert(detail.summary.id.clone(), detail.clone());
        loaded.push(detail);
    }

    let top_level: Vec<CatalogSettingDetail> = loaded
        .iter()
        .filter(
            |detail| match detail.summary.root_definition_id.as_deref() {
                None => true,
                Some(root) if root == detail.summary.id => true,
                Some(root) => !by_id.contains_key(root),
            },
        )
        .cloned()
        .collect();

    let mut roots = Vec::new();
    let mut wrappers = 0usize;
    for detail in top_level {
        if is_synthetic_top_level_group(&detail) {
            let children = unwrap_synthetic_group(&detail, &loaded, &by_id);
            if !children.is_empty() {
                wrappers += 1;
                roots.extend(children);
                continue;
            }
        }
        roots.push(detail);
    }
    roots.sort_by(|a, b| {
        a.summary
            .display_name
            .to_lowercase()
            .cmp(&b.summary.display_name.to_lowercase())
    });
    let setting_count = loaded.len().saturating_sub(wrappers);
    CategorySettingsLoad {
        category_id: category_id.to_string(),
        roots,
        by_id,
        setting_count,
    }
}

async fn list_values(
    client: &GraphClient,
    access_token: &str,
    path: &str,
) -> Result<Vec<Value>, GraphError> {
    client
        .fetch_all_pages::<Value>(access_token, path, "beta", CATALOG_PAGE_MAX)
        .await
}

pub async fn list_catalog_categories(
    access_token: &str,
    platform: SettingsCatalogPlatform,
) -> Result<Vec<CatalogCategory>, GraphError> {
    let client = GraphClient::new();
    let base_filter = settings_catalog_category_graph_filter(platform);
    let encoded = urlencoding::encode(&base_filter);
    let root_unquoted = format!("(parentCategoryId eq {NIL_CATEGORY_PARENT_ID}) and {base_filter}");
    let root_quoted = format!("(parentCategoryId eq '{NIL_CATEGORY_PARENT_ID}') and {base_filter}");

    let all_path = format!("/deviceManagement/configurationCategories?$filter={encoded}");
    let roots_unquoted_path = format!(
        "/deviceManagement/configurationCategories?$filter={}",
        urlencoding::encode(&root_unquoted)
    );
    let roots_quoted_path = format!(
        "/deviceManagement/configurationCategories?$filter={}",
        urlencoding::encode(&root_quoted)
    );

    let all_raw = list_values(&client, access_token, &all_path).await?;
    let roots_unquoted = list_values(&client, access_token, &roots_unquoted_path)
        .await
        .unwrap_or_default();
    let roots_quoted = list_values(&client, access_token, &roots_quoted_path)
        .await
        .unwrap_or_default();
    let admin_raw = if platform == SettingsCatalogPlatform::Windows {
        client
            .fetch_plain::<Value>(
                access_token,
                &format!(
                    "/deviceManagement/configurationCategories/{ADMINISTRATIVE_TEMPLATES_CATEGORY_ID}"
                ),
                "beta",
            )
            .await
            .ok()
    } else {
        None
    };

    Ok(merge_categories_by_id(vec![
        all_raw.iter().filter_map(map_catalog_category).collect(),
        roots_unquoted
            .iter()
            .filter_map(map_catalog_category)
            .collect(),
        roots_quoted
            .iter()
            .filter_map(map_catalog_category)
            .collect(),
        admin_raw
            .as_ref()
            .and_then(map_catalog_category)
            .map(|category| vec![category])
            .unwrap_or_default(),
    ])
    .into_iter()
    .filter(|category| category_applies_to_catalog_platform(category, platform))
    .collect())
}

pub async fn load_category_settings(
    access_token: &str,
    category_id: &str,
    platform: SettingsCatalogPlatform,
) -> Result<CategorySettingsLoad, GraphError> {
    let filter = settings_catalog_settings_by_category_graph_filter(platform, category_id);
    let path = format!(
        "/deviceManagement/configurationSettings?$filter={}",
        urlencoding::encode(&filter)
    );
    let raw = list_values(&GraphClient::new(), access_token, &path).await?;
    Ok(category_settings_from_rows(category_id, raw))
}

pub async fn search_catalog_settings(
    access_token: &str,
    query: &str,
    platform: SettingsCatalogPlatform,
) -> Result<CatalogSearchResult, GraphError> {
    let query = query.trim();
    if query.len() < 2 {
        return Ok(CatalogSearchResult {
            settings: vec![],
            mode: "empty".into(),
        });
    }

    let escaped = query.replace('\'', "''").to_lowercase();
    let applicability = settings_catalog_settings_applicability_graph_filter(platform);
    let select = "$select=id,displayName,name,description,helpText,categoryId,keywords,applicability,visibility,rootDefinitionId";
    let candidates = [
        (
            "displayName",
            format!("contains(tolower(displayName),'{escaped}') and {applicability}"),
        ),
        (
            "keywords",
            format!("keywords/any(k:contains(tolower(k),'{escaped}')) and {applicability}"),
        ),
        (
            "id",
            format!("contains(tolower(id),'{escaped}') and {applicability}"),
        ),
    ];

    let client = GraphClient::new();
    let mut by_id: HashMap<String, CatalogSettingSummary> = HashMap::new();
    let mut mode = "none".to_string();

    for (candidate_mode, filter) in candidates {
        let path = format!(
            "/deviceManagement/configurationSettings?{select}&$top={CATALOG_SEARCH_MAX}&$filter={}",
            urlencoding::encode(&filter)
        );
        match client
            .fetch_all_pages::<Value>(access_token, &path, "beta", CATALOG_SEARCH_MAX)
            .await
        {
            Ok(raw) => {
                let mut hits = 0usize;
                for row in raw {
                    if let Some(summary) = map_setting_summary(&row) {
                        if !summary.is_root {
                            continue;
                        }
                        if !by_id.contains_key(&summary.id) {
                            by_id.insert(summary.id.clone(), summary);
                            hits += 1;
                        }
                    }
                }
                if hits > 0 && mode == "none" {
                    mode = candidate_mode.to_string();
                }
                if candidate_mode == "displayName" && hits > 0 {
                    break;
                }
            }
            Err(_) => continue,
        }
    }

    let q = query.to_lowercase();
    let mut settings: Vec<CatalogSettingSummary> = by_id.into_values().collect();
    settings.sort_by(|a, b| {
        let rank = |name: &str| {
            let name = name.to_lowercase();
            if name == q {
                0
            } else if name.starts_with(&q) {
                1
            } else if name.contains(&q) {
                2
            } else {
                3
            }
        };
        rank(&a.display_name)
            .cmp(&rank(&b.display_name))
            .then_with(|| {
                a.display_name
                    .to_lowercase()
                    .cmp(&b.display_name.to_lowercase())
            })
    });
    settings.truncate(40);
    Ok(CatalogSearchResult {
        mode: if settings.is_empty() {
            "unsupported".into()
        } else {
            mode
        },
        settings,
    })
}

fn map_created_policy(
    value: &Value,
    fallback_name: &str,
) -> Result<CreatedCatalogPolicy, GraphError> {
    let id = value
        .get("id")
        .and_then(Value::as_str)
        .filter(|id| !id.is_empty())
        .ok_or_else(|| GraphError::Request {
            status: 200,
            code: None,
            message: "Create succeeded but returned no policy id".into(),
            permission_related: false,
        })?;
    Ok(CreatedCatalogPolicy {
        id: id.to_string(),
        name: value
            .get("name")
            .and_then(Value::as_str)
            .unwrap_or(fallback_name)
            .to_string(),
    })
}

fn setting_envelope(instance: &Value) -> Value {
    let mut row = if instance.get("settingInstance").is_some() {
        instance.clone()
    } else {
        json!({
            "@odata.type": "#microsoft.graph.deviceManagementConfigurationSetting",
            "settingInstance": instance
        })
    };
    // Exports fetched with $expand carry settingDefinitions (and ids) that Graph
    // rejects in create/replace payloads — navigation links may only use odata.bind.
    strip_setting_definitions(&mut row);
    if row.get("@odata.type").is_none() {
        row["@odata.type"] = json!("#microsoft.graph.deviceManagementConfigurationSetting");
    }
    row
}

fn is_group_setting_instance(instance: &Value) -> bool {
    instance.get("groupSettingCollectionValue").is_some()
        || instance.get("groupSettingValue").is_some()
}

fn group_instance_children(instance: &Value) -> Vec<Value> {
    let children = if let Some(entries) = instance
        .get("groupSettingCollectionValue")
        .and_then(Value::as_array)
    {
        entries
            .iter()
            .flat_map(|entry| {
                entry
                    .get("children")
                    .and_then(Value::as_array)
                    .cloned()
                    .unwrap_or_default()
            })
            .collect()
    } else {
        instance
            .get("groupSettingValue")
            .and_then(|group| group.get("children"))
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default()
    };
    // Graph wraps group children in `settingInstance`; unwrap so
    // setting_definition_id can key them during merges.
    children
        .iter()
        .map(|child| child.get("settingInstance").cloned().unwrap_or(child.clone()))
        .collect()
}

fn merge_group_value(base: &Value, next: &Value) -> Value {
    let mut merged = base.clone();
    if let (Some(row), Some(edits)) = (merged.as_object_mut(), next.as_object()) {
        row.extend(edits.clone());
    }
    merged["children"] = Value::Array(merge_children_by_id(base, next));
    merged
}

fn merge_setting_instances(existing: Option<Value>, mut incoming: Value) -> Value {
    let Some(mut existing) = existing else { return incoming };
    if incoming["settingInstanceTemplateReference"].is_null() {
        if let Some(reference) = existing.get("settingInstanceTemplateReference") {
            incoming["settingInstanceTemplateReference"] = reference.clone();
        }
    }
    if !is_group_setting_instance(&existing) || !is_group_setting_instance(&incoming) {
        return incoming;
    }

    // Repeating rows share definition IDs. Merge within each row and preserve
    // the row's template references, metadata and untouched trailing rows.
    if let (Some(rows), Some(edits)) = (
        existing.get_mut("groupSettingCollectionValue").and_then(Value::as_array_mut),
        incoming.get("groupSettingCollectionValue").and_then(Value::as_array),
    ) {
        for (index, edit) in edits.iter().enumerate() {
            if let Some(row) = rows.get_mut(index) {
                *row = merge_group_value(row, edit);
            } else {
                rows.push(edit.clone());
            }
        }
        incoming["groupSettingCollectionValue"] = existing["groupSettingCollectionValue"].take();
    } else if let (Some(row), Some(edit)) = (existing.get("groupSettingValue"), incoming.get("groupSettingValue")) {
        incoming["groupSettingValue"] = merge_group_value(row, edit);
    }
    if let (Some(base), Some(edits)) = (existing.as_object_mut(), incoming.as_object()) {
        base.extend(edits.clone());
    }
    existing
}

/// Merge two instances' children by definition id: incoming wins, existing order
/// is preserved, and new children are appended.
fn merge_children_by_id(existing: &Value, incoming: &Value) -> Vec<Value> {
    let mut by_id: HashMap<String, Value> = HashMap::new();
    let mut order = Vec::new();
    for child in row_children(existing)
        .into_iter()
        .chain(row_children(incoming))
    {
        let Some(id) = setting_definition_id(&child) else {
            continue;
        };
        if !by_id.contains_key(&id) {
            order.push(id.clone());
        }
        let previous = by_id.remove(&id);
        by_id.insert(id, merge_setting_instances(previous, child));
    }
    order
        .into_iter()
        .filter_map(|id| by_id.remove(&id))
        .collect()
}

/// Children of a group instance or of a single `groupSettingCollectionValue` row,
/// unwrapped from Graph's `settingInstance` envelope.
fn row_children(value: &Value) -> Vec<Value> {
    let raw = if let Some(children) = value.get("children").and_then(Value::as_array) {
        children.clone()
    } else {
        group_instance_children(value)
    };
    raw.iter()
        .map(|child| child.get("settingInstance").cloned().unwrap_or(child.clone()))
        .collect()
}

fn setting_definition_id(instance: &Value) -> Option<String> {
    instance
        .get("settingDefinitionId")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|id| !id.is_empty())
        .map(str::to_string)
}

pub fn is_freeform_settings_catalog_policy(policy: &CatalogPolicySummary) -> bool {
    if policy
        .template_id
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .is_some()
    {
        return false;
    }
    match policy.template_family.as_deref().map(str::trim) {
        None | Some("") | Some("none") => true,
        Some(_) => false,
    }
}

pub fn policy_matches_catalog_platform(
    policy: &CatalogPolicySummary,
    platform: SettingsCatalogPlatform,
) -> bool {
    let normalized = policy
        .platforms
        .as_deref()
        .unwrap_or_default()
        .to_ascii_lowercase();
    match platform {
        SettingsCatalogPlatform::Macos => normalized.contains("macos") || normalized == "mac",
        SettingsCatalogPlatform::Windows => normalized.contains("windows"),
    }
}

pub async fn create_policy_with_settings(
    access_token: &str,
    name: &str,
    description: Option<&str>,
    platform: SettingsCatalogPlatform,
    settings: &[Value],
) -> Result<CreatedCatalogPolicy, GraphError> {
    let name = name.trim();
    if name.is_empty() {
        return Err(GraphError::Request {
            status: 400,
            code: None,
            message: "Policy name is required".into(),
            permission_related: false,
        });
    }
    if settings.is_empty() {
        return Err(GraphError::Request {
            status: 400,
            code: None,
            message: "Intune requires at least one setting (1–5000) on a Settings Catalog policy."
                .into(),
            permission_related: false,
        });
    }

    let payload = json!({
        "name": name,
        "description": description.map(str::trim).filter(|value| !value.is_empty()),
        "platforms": platform.graph_platforms(),
        "technologies": platform.technologies_csv(),
        "roleScopeTagIds": ["0"],
        "settings": settings.iter().map(setting_envelope).collect::<Vec<_>>(),
    });

    let created: Value = GraphClient::new()
        .post(
            access_token,
            "/deviceManagement/configurationPolicies",
            "beta",
            &payload,
        )
        .await?;
    map_created_policy(&created, name)
}

/// Create a template-backed Settings Catalog policy (Endpoint Security etc.)
/// from its template, carrying templateReference so Graph treats it as
/// template-backed from the start.
pub async fn create_policy_with_template(
    access_token: &str,
    name: &str,
    description: Option<&str>,
    platform: SettingsCatalogPlatform,
    template_id: &str,
    template_family: Option<&str>,
    settings: &[Value],
    platforms: Option<&str>,
    technologies: Option<&str>,
) -> Result<CreatedCatalogPolicy, GraphError> {
    let name = name.trim();
    if name.is_empty() {
        return Err(GraphError::Request {
            status: 400,
            code: None,
            message: "Policy name is required".into(),
            permission_related: false,
        });
    }
    if template_id.trim().is_empty() {
        return Err(GraphError::Request {
            status: 400,
            code: None,
            message: "A template id is required for this policy.".into(),
            permission_related: false,
        });
    }
    if settings.is_empty() {
        return Err(GraphError::Request {
            status: 400,
            code: None,
            message: "Intune requires at least one setting (1–5000) on a Settings Catalog policy."
                .into(),
            permission_related: false,
        });
    }

    let platforms = platforms
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| platform.graph_platforms());
    let technologies = technologies
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| platform.technologies_csv());

    let payload = json!({
        "name": name,
        "description": description.map(str::trim).filter(|value| !value.is_empty()),
        "platforms": platforms,
        "technologies": technologies,
        "roleScopeTagIds": ["0"],
        "templateReference": {
            "templateId": template_id,
            "templateFamily": template_family,
        },
        "settings": settings.iter().map(setting_envelope).collect::<Vec<_>>(),
    });

    let created: Value = GraphClient::new()
        .post(
            access_token,
            "/deviceManagement/configurationPolicies",
            "beta",
            &payload,
        )
        .await?;
    map_created_policy(&created, name)
}

fn settings_error(message: impl Into<String>) -> GraphError {
    GraphError::Request { status: 400, code: None, message: message.into(), permission_related: false }
}

/// Validate before indexing. Siblings must be unambiguous within one row,
/// but definition IDs can repeat in separate collection rows.
pub(crate) fn validate_setting_collection(rows: &[Value]) -> Result<(), GraphError> {
    let mut seen = HashSet::new();
    for row in rows {
        let instance = row.get("settingInstance").unwrap_or(row);
        let id = setting_definition_id(instance)
            .ok_or_else(|| settings_error("Incomplete setting. Refresh the policy before saving."))?;
        if !seen.insert(id.clone()) {
            return Err(settings_error(format!("Duplicate setting {id}. Cannot safely replace this policy.")));
        }
        for (field, collection) in [
            ("choiceSettingValue", "choiceSettingCollectionValue"),
            ("groupSettingValue", "groupSettingCollectionValue"),
            ("simpleSettingValue", "simpleSettingCollectionValue"),
        ] {
            let one = instance.get(field);
            let many = instance.get(collection);
            if (one.is_some() && many.is_some())
                || instance.get(format!("{collection}@odata.nextLink")).is_some()
                || many.is_some_and(|values| !values.is_array())
            {
                return Err(settings_error(format!("Incomplete setting collection {id}.")));
            }
            let values = many.and_then(Value::as_array).map(Vec::as_slice).unwrap_or_default();
            if instance.get(format!("{collection}@odata.count"))
                .is_some_and(|count| count.as_u64() != Some(values.len() as u64))
            {
                return Err(settings_error(format!("Incomplete setting collection {id}.")));
            }
            for value in one.into_iter().chain(values.iter()) {
                if !value.is_object() || value.get("children@odata.nextLink").is_some() {
                    return Err(settings_error(format!("Incomplete setting value {id}.")));
                }
                if field == "groupSettingValue" || value.get("children").is_some()
                    || value.get("children@odata.count").is_some()
                {
                    let children = value["children"].as_array()
                        .ok_or_else(|| settings_error(format!("Incomplete children for {id}.")))?;
                    if value.get("children@odata.count")
                        .is_some_and(|count| count.as_u64() != Some(children.len() as u64))
                    {
                        return Err(settings_error(format!("Incomplete children for {id}.")));
                    }
                    validate_setting_collection(children)?;
                }
            }
        }
    }
    Ok(())
}

fn remove_group_children(instance: &mut Value, remove: &HashSet<String>, removed: &mut HashSet<String>) {
    fn prune(group: &mut Value, remove: &HashSet<String>, removed: &mut HashSet<String>) {
        let Some(children) = group.get_mut("children").and_then(Value::as_array_mut) else { return };
        children.retain_mut(|row| {
            let child = if row.get("settingInstance").is_some() { &mut row["settingInstance"] } else { row };
            let id = setting_definition_id(child).expect("validated group child");
            if remove.contains(&id) {
                removed.insert(id);
                return false;
            }
            remove_group_children(child, remove, removed);
            true
        });
    }
    if let Some(group) = instance.get_mut("groupSettingValue") {
        prune(group, remove, removed);
    }
    if let Some(groups) = instance.get_mut("groupSettingCollectionValue").and_then(Value::as_array_mut) {
        for group in groups { prune(group, remove, removed); }
    }
}

async fn policy_for_replacement(
    client: &GraphClient,
    access_token: &str,
    policy_id: &str,
) -> Result<Value, GraphError> {
    let policy: Value = client.fetch_plain(
        access_token,
        &format!("/deviceManagement/configurationPolicies/{policy_id}?$select=id,name,description,platforms,technologies,roleScopeTagIds,templateReference,settingCount"),
        "beta",
    ).await?;
    if policy["id"].as_str() != Some(policy_id)
        || !policy["name"].is_string() || !policy["platforms"].is_string()
        || !policy["technologies"].is_string() || !policy["roleScopeTagIds"].is_array()
    {
        return Err(settings_error("Incomplete policy metadata. Refresh the policy before saving."));
    }
    Ok(policy)
}

pub async fn add_settings_to_policy(
    access_token: &str,
    policy_id: &str,
    settings: &[Value],
) -> Result<(), GraphError> {
    edit_policy_settings(access_token, policy_id, settings, &[], &[]).await
}

pub async fn remove_settings_from_policy(
    access_token: &str,
    policy_id: &str,
    definition_ids: &[String],
) -> Result<(), GraphError> {
    if definition_ids.is_empty() {
        return Err(settings_error("Select at least one setting to remove."));
    }
    edit_policy_settings(access_token, policy_id, &[], definition_ids, &[]).await
}

/// Repeated group rows share definition IDs. Keep the original row index
/// so removing the first row does not merge the second into the first.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingGroupRows {
    pub definition_id: String,
    pub original_count: usize,
    pub sources: Vec<Option<usize>>,
}

fn align_group_rows(
    previous: &mut Value,
    incoming: &Value,
    edit: &SettingGroupRows,
) -> Result<(), GraphError> {
    let invalid = || settings_error(format!(
        "Cannot match every row of {}. Refresh the policy before saving.", edit.definition_id
    ));
    let rows = previous.get_mut("groupSettingCollectionValue")
        .and_then(Value::as_array_mut).ok_or_else(invalid)?;
    let next = incoming["groupSettingCollectionValue"].as_array().ok_or_else(invalid)?;
    if rows.len() != edit.original_count || next.len() != edit.sources.len() {
        return Err(invalid());
    }
    let mut used = HashSet::new();
    let mut aligned = Vec::with_capacity(next.len());
    for source in &edit.sources {
        match *source {
            Some(index) if index < rows.len() && used.insert(index) => aligned.push(rows[index].take()),
            None => aligned.push(json!({ "children": [] })),
            _ => return Err(invalid()),
        }
    }
    *rows = aligned;
    Ok(())
}

async fn settings_for_edit(client: &GraphClient, access_token: &str, policy_id: &str) -> Result<(Value, Vec<Value>), GraphError> {
    let policy = policy_for_replacement(client, access_token, policy_id).await?;
    let count = policy["settingCount"].as_u64()
        .ok_or_else(|| settings_error("Missing policy setting count. Refresh before saving."))?;
    let rows = client.fetch_policy_settings(access_token, policy_id, count).await?;
    if rows.iter().any(|row| !row["settingInstance"].is_object()) {
        return Err(settings_error("Incomplete or changed settings collection. Refresh before saving."));
    }
    validate_setting_collection(&rows)?;
    Ok((policy, rows))
}

/// Apply all staged changes to one complete live collection and issue one PUT.
pub async fn edit_policy_settings(
    access_token: &str,
    policy_id: &str,
    settings: &[Value],
    definition_ids: &[String],
    group_rows: &[SettingGroupRows],
) -> Result<(), GraphError> {
    if settings.is_empty() && definition_ids.is_empty() {
        return Ok(());
    }
    validate_setting_collection(settings)?;
    let remove: HashSet<String> = definition_ids.iter().map(|id| id.trim().to_string()).collect();
    if remove.contains("") {
        return Err(settings_error("Missing setting definition ID for removal."));
    }
    let client = GraphClient::new();
    let (policy, existing) = settings_for_edit(&client, access_token, policy_id).await?;
    let mut removed = HashSet::new();
    for row in &existing {
        let id = setting_definition_id(&row["settingInstance"]).expect("validated setting");
        if remove.contains(&id) { removed.insert(id); }
    }
    let (mut merged, _) = instances_without_definitions(&existing, &remove);
    let positions: HashMap<_, _> = merged.iter().enumerate()
        .map(|(index, row)| (setting_definition_id(row).expect("validated setting"), index))
        .collect();
    let mut group_edits: HashMap<_, _> = group_rows.iter()
        .map(|edit| (edit.definition_id.as_str(), edit)).collect();
    if group_edits.len() != group_rows.len() {
        return Err(settings_error("Duplicate group edits. Refresh before saving."));
    }
    for setting in settings {
        let instance = setting.get("settingInstance").unwrap_or(setting);
        let id = setting_definition_id(instance).expect("validated draft");
        if remove.contains(&id) {
            return Err(settings_error(format!("Cannot both edit and remove {id}.")));
        }
        if let Some(&index) = positions.get(&id) {
            let mut previous = merged[index].take();
            if let Some(edit) = group_edits.remove(id.as_str()) {
                align_group_rows(&mut previous, instance, edit)?;
            }
            if ["groupSettingValue", "groupSettingCollectionValue"].iter().any(|key| {
                previous.get(*key).is_some() != instance.get(*key).is_some()
            }) {
                return Err(settings_error(format!("The setting group {id} changed shape. Refresh before saving.")));
            }
            merged[index] = merge_setting_instances(Some(previous), instance.clone());
        } else {
            merged.push(instance.clone());
        }
    }
    if !group_edits.is_empty() {
        return Err(settings_error("A group selected for editing could not be matched. Refresh before saving."));
    }
    if removed.len() < remove.len() {
        for instance in &mut merged {
            remove_group_children(instance, &remove, &mut removed);
        }
        if let Some(missing) = remove.difference(&removed).next() {
            return Err(settings_error(format!("Setting {missing} is no longer on this policy. Refresh before saving.")));
        }
    }
    replace_configuration_policy_settings(&client, access_token, policy_id, &policy, merged).await
}

fn instances_without_definitions(
    existing: &[Value],
    remove: &HashSet<String>,
) -> (Vec<Value>, usize) {
    let mut kept = Vec::new();
    let mut removed = 0;
    for row in existing {
        let Some(instance) = row.get("settingInstance") else {
            continue;
        };
        let Some(id) = setting_definition_id(instance) else {
            continue;
        };
        if remove.contains(&id) {
            removed += 1;
            continue;
        }
        kept.push(instance.clone());
    }
    (kept, removed)
}

pub(crate) fn policy_settings_body(policy: &Value, instances: &[Value]) -> Result<Value, GraphError> {
    if instances.is_empty() {
        return Err(GraphError::Request {
            status: 400,
            code: None,
            message: "Intune requires at least one setting on a Settings Catalog policy.".into(),
            permission_related: false,
        });
    }

    validate_setting_collection(instances)?;
    let mut payload = json!({
        "name": policy["name"],
        "description": policy.get("description").and_then(Value::as_str).unwrap_or(""),
        "platforms": policy["platforms"],
        "technologies": policy["technologies"],
        "roleScopeTagIds": policy["roleScopeTagIds"],
        "settings": instances.iter().map(setting_envelope).collect::<Vec<_>>(),
    });
    // PUT replaces the whole policy — carry the template reference back so a
    // template-backed policy (Endpoint Security etc.) keeps its template and
    // does not silently become freeform (which drops it from template blades).
    if let Some(reference) = policy.get("templateReference").cloned() {
        if !reference.is_null() {
            let cleaned = strip_keys(&reference, &["id"]);
            payload
                .as_object_mut()
                .expect("object")
                .insert("templateReference".into(), cleaned);
        }
    }

    Ok(payload)
}

async fn replace_configuration_policy_settings(
    client: &GraphClient,
    access_token: &str,
    policy_id: &str,
    policy: &Value,
    instances: Vec<Value>,
) -> Result<(), GraphError> {
    let payload = policy_settings_body(policy, &instances)?;
    client
        .put_empty(
            access_token,
            &format!("/deviceManagement/configurationPolicies/{policy_id}"),
            "beta",
            &payload,
        )
        .await
}

/// Merge only removed rows into the live policy. Validation rejects any reintroduced definition.
pub(crate) async fn restore_removed_settings(
    access_token: &str,
    policy_id: &str,
    removed: Vec<Value>,
) -> Result<(), GraphError> {
    let client = GraphClient::new();
    let (policy, mut rows) = settings_for_edit(&client, access_token, policy_id).await?;
    rows.extend(removed);
    replace_configuration_policy_settings(&client, access_token, policy_id, &policy, rows).await
}

/// Replace every setting on an existing Settings Catalog policy with the given instances.
/// Used by client-container restore (Replace mode).
pub async fn replace_catalog_policy_settings(
    access_token: &str,
    policy_id: &str,
    settings: &[Value],
) -> Result<(), GraphError> {
    let client = GraphClient::new();
    let policy = policy_for_replacement(&client, access_token, policy_id).await?;
    let instances: Vec<Value> = settings
        .iter()
        .map(|setting| {
            setting
                .get("settingInstance")
                .cloned()
                .unwrap_or_else(|| setting.clone())
        })
        .collect();
    replace_configuration_policy_settings(&client, access_token, policy_id, &policy, instances)
        .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn drops_removed_setting_instances() {
        let existing = vec![
            json!({ "settingInstance": { "settingDefinitionId": "keep" } }),
            json!({ "settingInstance": { "settingDefinitionId": "drop" } }),
            json!({ "id": "orphan" }),
        ];
        let remove = HashSet::from(["drop".into()]);
        let (kept, removed) = instances_without_definitions(&existing, &remove);
        assert_eq!(removed, 1);
        assert_eq!(kept.len(), 1);
        assert_eq!(kept[0]["settingDefinitionId"], "keep");
    }

    #[test]
    fn envelope_strips_nested_setting_definitions() {
        let row = json!({
            "settingInstance": {
                "settingDefinitionId": "asr_rule",
                "simpleSettingValue": { "value": "1" },
                "settingDefinitions": [{ "id": "asr_rule" }],
            },
            "settingDefinitions": [{ "id": "asr_rule" }],
        });
        let envelope = setting_envelope(&row);
        assert!(envelope.get("settingDefinitions").is_none());
        let instance = envelope.get("settingInstance").expect("instance");
        assert!(instance.get("settingDefinitions").is_none());
        assert_eq!(
            envelope["@odata.type"],
            "#microsoft.graph.deviceManagementConfigurationSetting"
        );
    }

    #[test]
    fn group_merge_keeps_wrapped_existing_children() {
        let existing = json!({
            "@odata.type": "#microsoft.graph.deviceManagementConfigurationGroupSettingCollectionInstance",
            "settingDefinitionId": "group",
            "groupSettingCollectionValue": [{
                "children": [
                    {
                        "settingInstance": {
                            "settingDefinitionId": "rule-a",
                            "choiceSettingValue": { "value": "a" }
                        }
                    },
                    {
                        "settingInstance": {
                            "settingDefinitionId": "rule-b",
                            "choiceSettingValue": { "value": "b" }
                        }
                    }
                ]
            }],
        });
        let incoming = json!({
            "@odata.type": "#microsoft.graph.deviceManagementConfigurationGroupSettingCollectionInstance",
            "settingDefinitionId": "group",
            "settingInstanceTemplateReference": { "settingInstanceTemplateId": "tpl-1" },
            "groupSettingCollectionValue": [{
                "children": [
                    {
                        "settingDefinitionId": "rule-b",
                        "choiceSettingValue": { "value": "b-edited", "children": [] }
                    }
                ]
            }],
        });
        let merged = merge_setting_instances(Some(existing), incoming);
        assert_eq!(
            merged["settingInstanceTemplateReference"]["settingInstanceTemplateId"],
            "tpl-1"
        );
        let children = group_instance_children(&merged);
        let mut ids: Vec<String> = Vec::new();
        for child in children.clone() {
            if let Some(id) = setting_definition_id(&child) {
                ids.push(id);
            }
        }
        ids.sort();
        assert_eq!(ids, vec!["rule-a".to_string(), "rule-b".to_string()]);
        let b = children
            .iter()
            .find(|child| setting_definition_id(child) == Some("rule-b".to_string()))
            .expect("rule-b");
        assert_eq!(b["choiceSettingValue"]["value"], "b-edited");
    }

    #[test]
    fn group_collection_keeps_distinct_rows() {
        // Rows in a group collection share child definition ids (here `$type`).
        // Merging must keep both rows, not collapse them into one.
        let existing = json!({
            "@odata.type": "#microsoft.graph.deviceManagementConfigurationGroupSettingCollectionInstance",
            "settingDefinitionId": "exclusions",
            "groupSettingCollectionValue": [{
                "children": [{
                    "settingDefinitionId": "exclusions_item_$type",
                    "choiceSettingValue": { "value": "path" }
                }]
            }],
        });
        let incoming = json!({
            "@odata.type": "#microsoft.graph.deviceManagementConfigurationGroupSettingCollectionInstance",
            "settingDefinitionId": "exclusions",
            "groupSettingCollectionValue": [
                {
                    "children": [{
                        "settingDefinitionId": "exclusions_item_$type",
                        "choiceSettingValue": { "value": "path" }
                    }]
                },
                {
                    "children": [{
                        "settingDefinitionId": "exclusions_item_$type",
                        "choiceSettingValue": { "value": "extension" }
                    }]
                }
            ],
        });
        let merged = merge_setting_instances(Some(existing), incoming);
        let rows = merged["groupSettingCollectionValue"]
            .as_array()
            .expect("rows");
        assert_eq!(rows.len(), 2, "both rows must survive the merge");
        let values: Vec<String> = rows
            .iter()
            .map(|row| {
                row["children"][0]["choiceSettingValue"]["value"]
                    .as_str()
                    .unwrap_or("<missing>")
                    .to_string()
            })
            .collect();
        assert_eq!(values, vec!["path".to_string(), "extension".to_string()]);
    }

    fn windows_root(id: &str, name: &str, children: Vec<&str>) -> CatalogCategory {
        CatalogCategory {
            id: id.into(),
            display_name: name.into(),
            description: None,
            child_category_ids: children.into_iter().map(str::to_string).collect(),
            parent_category_id: Some(NIL_CATEGORY_PARENT_ID.into()),
            root_category_id: Some(id.into()),
            platforms: Some("windows10".into()),
            technologies: Some("mdm".into()),
            setting_usage: None,
        }
    }

    #[test]
    fn macos_filters_match_portal() {
        let macos_edge = settings_catalog_settings_by_category_graph_filter(
            SettingsCatalogPlatform::Macos,
            MACOS_MICROSOFT_EDGE_CATEGORY_ID,
        );
        assert_eq!(
            macos_edge,
            format!(
                "categoryId eq '{MACOS_MICROSOFT_EDGE_CATEGORY_ID}' and visibility has 'settingsCatalog' and (applicability/platform has 'macOS') and (applicability/technologies has 'mdm' or applicability/technologies has 'appleRemoteManagement')"
            )
        );
        assert_eq!(
            settings_catalog_category_graph_filter(SettingsCatalogPlatform::Macos),
            "(platforms has 'macOS') and (technologies has 'mdm' or technologies has 'appleRemoteManagement')"
        );
        assert_eq!(
            SettingsCatalogPlatform::Macos.technologies_csv(),
            "mdm,appleRemoteManagement"
        );
    }

    #[test]
    fn windows_filters_match_portal() {
        let windows_laps = settings_catalog_settings_by_category_graph_filter(
            SettingsCatalogPlatform::Windows,
            "b3b2fc04-4b88-4a1c-8370-04573019eebe",
        );
        assert_eq!(
            windows_laps,
            "categoryId eq 'b3b2fc04-4b88-4a1c-8370-04573019eebe' and visibility has 'settingsCatalog' and (applicability/platform has 'windows10') and (applicability/technologies has 'mdm')"
        );
        assert_eq!(SettingsCatalogPlatform::Windows.technologies_csv(), "mdm");
    }

    #[test]
    fn synthetic_group_ids() {
        assert!(is_synthetic_top_level_group_id(
            "com.apple.airplay_com.apple.airplay"
        ));
        assert!(is_synthetic_top_level_group_id(
            "com.apple.mcx_com.apple.mcx-accounts"
        ));
        assert!(!is_synthetic_top_level_group_id(
            "com.apple.airplay_allowlist"
        ));
    }

    #[test]
    fn merges_apple_group_children() {
        let existing = json!({
            "@odata.type": "#microsoft.graph.deviceManagementConfigurationGroupSettingCollectionInstance",
            "settingDefinitionId": "com.apple.mcx_com.apple.mcx-accounts",
            "groupSettingCollectionValue": [{
                "@odata.type": "#microsoft.graph.deviceManagementConfigurationGroupSettingValue",
                "children": [{
                    "settingDefinitionId": "com.apple.mcx_enableguestaccount",
                    "simpleSettingValue": { "value": true }
                }]
            }]
        });
        let incoming = json!({
            "@odata.type": "#microsoft.graph.deviceManagementConfigurationGroupSettingCollectionInstance",
            "settingDefinitionId": "com.apple.mcx_com.apple.mcx-accounts",
            "groupSettingCollectionValue": [{
                "@odata.type": "#microsoft.graph.deviceManagementConfigurationGroupSettingValue",
                "children": [{
                    "settingDefinitionId": "com.apple.mcx_autologinclient",
                    "simpleSettingValue": { "value": false }
                }]
            }]
        });
        let merged = merge_setting_instances(Some(existing), incoming);
        let children = group_instance_children(&merged);
        assert_eq!(children.len(), 2);
        let ids: Vec<_> = children
            .iter()
            .filter_map(setting_definition_id)
            .collect();
        assert!(ids.contains(&"com.apple.mcx_enableguestaccount".to_string()));
        assert!(ids.contains(&"com.apple.mcx_autologinclient".to_string()));
    }

    #[test]
    fn drops_mam_edge_on_macos() {
        let mam = CatalogCategory {
            id: "mam-edge".into(),
            display_name: "Microsoft Edge".into(),
            description: None,
            child_category_ids: vec!["cast".into()],
            parent_category_id: Some(NIL_CATEGORY_PARENT_ID.into()),
            root_category_id: None,
            platforms: Some("macOS".into()),
            technologies: Some("mdm,mobileApplicationManagement".into()),
            setting_usage: None,
        };
        assert!(!category_applies_to_catalog_platform(
            &mam,
            SettingsCatalogPlatform::Macos
        ));
        assert!(category_applies_to_catalog_platform(
            &mam,
            SettingsCatalogPlatform::Windows
        ));
    }

    #[test]
    fn unwraps_synthetic_wrapper() {
        let wrapper_id = "com.apple.applicationaccess_com.apple.applicationaccess";
        let camera_id = "com.apple.applicationaccess_allowcamera";
        let safari_id = "com.apple.applicationaccess_allowsafari";
        let loaded = category_settings_from_rows(
            "macos-restrictions",
            vec![
                json!({
                    "id": wrapper_id,
                    "displayName": "Top Level Setting Group Collection",
                    "categoryId": "macos-restrictions",
                    "rootDefinitionId": wrapper_id,
                    "@odata.type": "#microsoft.graph.deviceManagementConfigurationSettingGroupCollectionDefinition",
                    "applicability": {
                        "platform": "macOS",
                        "technologies": "mdm,appleRemoteManagement"
                    },
                    "dependedOnBy": [
                        { "dependedOnBy": camera_id },
                        { "dependedOnBy": safari_id }
                    ]
                }),
                json!({
                    "id": camera_id,
                    "displayName": "Allow Camera",
                    "categoryId": "macos-restrictions",
                    "rootDefinitionId": wrapper_id,
                    "@odata.type": "#microsoft.graph.deviceManagementConfigurationChoiceSettingDefinition",
                    "applicability": {
                        "platform": "macOS",
                        "technologies": "mdm,appleRemoteManagement"
                    }
                }),
                json!({
                    "id": safari_id,
                    "displayName": "Allow Safari",
                    "categoryId": "macos-restrictions",
                    "rootDefinitionId": wrapper_id,
                    "@odata.type": "#microsoft.graph.deviceManagementConfigurationChoiceSettingDefinition",
                    "applicability": {
                        "platform": "macOS",
                        "technologies": "mdm,appleRemoteManagement"
                    }
                }),
            ],
        );
        assert!(loaded.roots.iter().all(|row| row.summary.id != wrapper_id));
        assert_eq!(loaded.roots.len(), 2);
        assert!(loaded
            .roots
            .iter()
            .any(|row| row.summary.display_name == "Allow Camera"));
    }

    #[test]
    fn parent_categories_are_roots() {
        let categories = vec![
            windows_root(WINDOWS_MICROSOFT_EDGE_CATEGORY_ID, "Microsoft Edge", vec![]),
            windows_root(
                ADMINISTRATIVE_TEMPLATES_CATEGORY_ID,
                "Administrative Templates",
                vec!["child"],
            ),
            CatalogCategory {
                id: "child".into(),
                display_name: "Logon".into(),
                description: None,
                child_category_ids: vec![],
                parent_category_id: Some(ADMINISTRATIVE_TEMPLATES_CATEGORY_ID.into()),
                root_category_id: Some(ADMINISTRATIVE_TEMPLATES_CATEGORY_ID.into()),
                platforms: Some("windows10".into()),
                technologies: Some("mdm".into()),
                setting_usage: None,
            },
        ];
        let roots = root_catalog_categories(&categories);
        assert!(roots
            .iter()
            .any(|category| category.id == WINDOWS_MICROSOFT_EDGE_CATEGORY_ID));
        assert!(roots
            .iter()
            .any(|category| category.id == ADMINISTRATIVE_TEMPLATES_CATEGORY_ID));
        assert!(roots.iter().all(|category| category.id != "child"));
    }
}
