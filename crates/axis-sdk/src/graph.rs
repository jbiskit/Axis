use reqwest::{Method, StatusCode};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::hash::BuildHasher;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};
use thiserror::Error;
use tokio::sync::{Semaphore, SemaphorePermit};

use crate::write_log;

const GRAPH_BASE: &str = "https://graph.microsoft.com";
pub(crate) const APP_ASSIGNMENTS_PATH: &str =
    "/deviceAppManagement/mobileApps?$select=id,isAssigned&$expand=assignments($select=intent,target)&$top=100";

/// Retries after the first throttled response. Graph asks clients to honour
/// `Retry-After`; without one, back off 2s, 4s, 8s … up to `MAX_BACKOFF_SECS`.
const MAX_RETRIES: u32 = 5;
const MAX_BACKOFF_SECS: u64 = 30;
/// Return a retry-later error for long pauses instead of shortening Graph's delay.
const MAX_INLINE_WAIT: Duration = Duration::from_secs(120);

/// Shared by the dashboard, the title bar inventories, exports and inspectors.
/// A permit lasts through body consumption, never through a backoff sleep.
static REQUESTS: Semaphore = Semaphore::const_new(12);
pub(crate) const READ_CONCURRENCY: usize = 6;
static COOLDOWNS: Mutex<Vec<(u64, Instant)>> = Mutex::new(Vec::new());

/// Sent each time a request is throttled and is about to be retried.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ThrottleNotice {
    pub status: u16,
    pub path: String,
    /// 1 for the first retry.
    pub attempt: u32,
    pub max_attempts: u32,
    pub wait_ms: u64,
}

/// Start the next independent read as soon as any slot becomes free. Build
/// the futures before polling so callers can borrow the client and input rows.
pub(crate) async fn read_in_order<F: std::future::Future>(reads: Vec<F>) -> Vec<F::Output> {
    use futures::StreamExt;
    let mut results: Vec<_> = futures::stream::iter(reads.into_iter().enumerate())
        .map(|(index, read)| async move { (index, read.await) })
        .buffer_unordered(READ_CONCURRENCY)
        .collect()
        .await;
    results.sort_unstable_by_key(|(index, _)| *index);
    results.into_iter().map(|(_, result)| result).collect()
}

type ThrottleListener = Box<dyn Fn(ThrottleNotice) + Send + Sync>;
static THROTTLE_LISTENER: std::sync::OnceLock<ThrottleListener> = std::sync::OnceLock::new();

/// Called with every throttle retry, so the app can show that Graph is busy.
pub fn set_throttle_listener(listener: impl Fn(ThrottleNotice) + Send + Sync + 'static) {
    let _ = THROTTLE_LISTENER.set(Box::new(listener));
}

fn is_throttled(status: StatusCode) -> bool {
    matches!(status.as_u16(), 429 | 503 | 504)
}

fn retry_wait(response: &reqwest::Response, attempt: u32) -> std::time::Duration {
    let header = response
        .headers()
        .get(reqwest::header::RETRY_AFTER)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.trim().parse::<u64>().ok());
    let secs = match header {
        Some(secs) => secs.max(1),
        None => (2u64 << attempt.min(4)).min(MAX_BACKOFF_SECS),
    };
    std::time::Duration::from_secs(secs)
}

#[derive(Debug, Error)]
pub enum GraphError {
    #[error("HTTP {status}: {message}")]
    Request {
        status: u16,
        code: Option<String>,
        message: String,
        permission_related: bool,
    },
    #[error(transparent)]
    Http(#[from] reqwest::Error),
    #[error(transparent)]
    Json(#[from] serde_json::Error),
}

impl GraphError {
    pub fn permission_related(&self) -> bool {
        matches!(
            self,
            GraphError::Request {
                permission_related: true,
                ..
            }
        )
    }

    /// A different filter or expansion may succeed on a rejected query.
    /// Never start another pagination pass on throttling, timeouts or a dropped connection.
    pub(crate) fn can_try_alternate_query(&self) -> bool {
        matches!(self.status(), Some(400 | 403 | 404 | 405 | 422 | 501))
    }

    pub fn status(&self) -> Option<u16> {
        match self {
            GraphError::Request { status, .. } => Some(*status),
            _ => None,
        }
    }
}

#[derive(Debug, Deserialize)]
pub struct GraphCollection<T> {
    pub value: Vec<T>,
    #[serde(default)]
    #[allow(dead_code)]
    #[serde(rename = "@odata.count")]
    pub odata_count: Option<u32>,
    #[serde(default)]
    #[serde(rename = "@odata.nextLink")]
    pub next_link: Option<String>,
}

#[derive(Debug, Deserialize)]
struct GraphErrorBody {
    error: GraphErrorDetail,
}

#[derive(Debug, Deserialize)]
struct GraphErrorDetail {
    code: Option<String>,
    message: Option<String>,
}

// Group sibling requests without keeping an account, URL, or bearer value in memory
// after the request. An account switch must not inherit another session's wait.
fn throttle_bucket(request: &reqwest::Request) -> u64 {
    static HASHER: OnceLock<std::collections::hash_map::RandomState> = OnceLock::new();
    let mut path = request.url().path().trim_start_matches('/').split('/').skip(1);
    HASHER.get_or_init(Default::default).hash_one((
        request.headers().get(reqwest::header::AUTHORIZATION),
        request.method(),
        path.next(),
        path.next(),
    ))
}

fn retry_later(status: StatusCode, wait: Duration) -> GraphError {
    GraphError::Request {
        status: status.as_u16(),
        code: None,
        message: format!(
            "Microsoft Graph is busy. Try again in {} seconds.",
            wait.as_secs().saturating_add((wait.subsec_nanos() != 0) as u64),
        ),
        permission_related: false,
    }
}

async fn request_slot(bucket: u64) -> Result<SemaphorePermit<'static>, GraphError> {
    loop {
        let slot = REQUESTS.acquire().await.expect("Graph request queue stays open");
        // Recheck after queueing. A sibling may have received a 429 in the meantime.
        let wait = {
            let mut pauses = COOLDOWNS.lock().unwrap_or_else(|error| error.into_inner());
            let now = Instant::now();
            pauses.retain(|(_, until)| *until > now);
            pauses.iter().find(|(key, _)| *key == bucket).map(|(_, until)| *until - now)
        };
        let Some(wait) = wait else { return Ok(slot) };
        drop(slot);
        if wait > MAX_INLINE_WAIT {
            return Err(retry_later(StatusCode::TOO_MANY_REQUESTS, wait));
        }
        tokio::time::sleep(wait).await;
    }
}

fn pause_bucket(bucket: u64, wait: Duration) {
    let Some(until) = Instant::now().checked_add(wait) else { return };
    let mut pauses = COOLDOWNS.lock().unwrap_or_else(|error| error.into_inner());
    if let Some((_, previous)) = pauses.iter_mut().find(|(key, _)| *key == bucket) {
        *previous = (*previous).max(until);
    } else {
        pauses.push((bucket, until));
    }
}

struct GraphResponse {
    inner: reqwest::Response,
    _slot: SemaphorePermit<'static>,
}

impl GraphResponse {
    fn status(&self) -> StatusCode {
        self.inner.status()
    }

    async fn json<T: DeserializeOwned>(self) -> Result<T, reqwest::Error> {
        self.inner.json().await
    }

    async fn text(self) -> Result<String, reqwest::Error> {
        self.inner.text().await
    }
}

pub struct GraphClient {
    http: reqwest::Client,
}

impl Default for GraphClient {
    fn default() -> Self {
        // Clones share the connection pool. Authorization stays on individual requests.
        static HTTP: OnceLock<reqwest::Client> = OnceLock::new();
        let http = HTTP.get_or_init(|| {
            reqwest::Client::builder()
                .user_agent(concat!("Axis/", env!("CARGO_PKG_VERSION")))
                .build()
                .unwrap_or_default()
        });
        Self { http: http.clone() }
    }
}

impl GraphClient {
    pub fn new() -> Self {
        Self::default()
    }

    pub async fn fetch<T: DeserializeOwned>(
        &self,
        access_token: &str,
        path: &str,
        version: &str,
    ) -> Result<T, GraphError> {
        self.request(Method::GET, access_token, path, version, None, true)
            .await
    }

    /// GET without `ConsistencyLevel: eventual` — Intune catalog APIs reject it.
    pub async fn fetch_plain<T: DeserializeOwned>(
        &self,
        access_token: &str,
        path: &str,
        version: &str,
    ) -> Result<T, GraphError> {
        self.request(Method::GET, access_token, path, version, None, false)
            .await
    }

    pub async fn post<T: DeserializeOwned>(
        &self,
        access_token: &str,
        path: &str,
        version: &str,
        body: &impl Serialize,
    ) -> Result<T, GraphError> {
        let payload = serde_json::to_value(body)?;
        self.request(
            Method::POST,
            access_token,
            path,
            version,
            Some(payload),
            false,
        )
        .await
    }

    /// POST a JSON batch (`/beta/$batch`) and return the first response body.
    ///
    /// Some Intune endpoints only accept writes through the batch pipeline —
    /// `mobileDeviceManagementPolicies` rejects a direct PATCH with
    /// "This API is not supported for AAD accounts".
    pub async fn post_batch(
        &self,
        access_token: &str,
        requests: &[Value],
    ) -> Result<Vec<Value>, GraphError> {
        let mut ids = std::collections::HashSet::new();
        for request in requests {
            let id = request["id"].as_str().unwrap_or_default();
            if id.is_empty() || !ids.insert(id.to_ascii_lowercase()) {
                return Err(GraphError::Request {
                    status: 400, code: None, permission_related: false,
                    message: "Every batch item needs a unique request ID.".into(),
                });
            }
        }
        let mut applied = Vec::new();
        for chunk in requests.chunks(20) {
            let mut pending = chunk.to_vec();
            for attempt in 0..=MAX_RETRIES {
                let result = self.request::<Value>(
                    Method::POST, access_token, "/$batch", "beta",
                    Some(json!({ "requests": pending })), false,
                ).await;
                let entries = result.as_ref().ok()
                    .and_then(|value| value["responses"].as_array());
                let mut retry = Vec::new();
                let mut wait = 0;
                let mut failed = 0;
                let mut unknown = 0;
                let mut failure = result.as_ref().err().and_then(GraphError::status);
                for item in &pending {
                    let id = item["id"].as_str().unwrap_or_default();
                    let mut matches = entries.into_iter().flatten().filter(|row|
                        row["id"].as_str().is_some_and(|v| v.eq_ignore_ascii_case(id)));
                    let row = matches.next().filter(|_| matches.next().is_none());
                    let status = row.and_then(|r| r["status"].as_u64())
                        .filter(|s| (200..600).contains(s)).map(|s| s as u16);
                    if status == Some(429) && attempt < MAX_RETRIES {
                        let delay = row.and_then(|r| r["headers"].as_object())
                            .and_then(|h| h.iter().find(|(key, _)| key.eq_ignore_ascii_case("retry-after")))
                            .and_then(|(_, v)| v.as_u64().or_else(|| v.as_str()?.trim().parse().ok()))
                            .unwrap_or((2u64 << attempt).min(MAX_BACKOFF_SECS)).max(1);
                        if delay <= MAX_INLINE_WAIT.as_secs() {
                            wait = wait.max(delay);
                            retry.push(item.clone());
                            continue;
                        }
                    }
                    let ok = matches!(status, Some(200..=299));
                    if ok {
                        applied.push(row.unwrap().clone());
                    } else if let Some(code) = status {
                        failed += 1;
                        failure.get_or_insert(code);
                    } else {
                        unknown += 1;
                    }
                    if write_log::enabled() && write_log::batch_is_write(std::slice::from_ref(item)) {
                        let method = item["method"].as_str().and_then(|m| m.parse().ok()).unwrap_or(Method::POST);
                        write_log::record(write_log::WriteRecord {
                            access_token, method: &method, version: "beta",
                            path: item["url"].as_str().unwrap_or("/$batch"),
                            body: item.get("body"), before: None, after: None, created_id: None,
                            state_tracked: false, status, failed: !ok,
                        });
                    }
                }
                if failed + unknown > 0 {
                    let status = failure.unwrap_or(502);
                    let remaining = requests.len() - applied.len() - failed - unknown;
                    return Err(GraphError::Request {
                        status, code: None, permission_related: matches!(status, 401 | 403),
                        message: format!("Batch stopped. {} applied, {failed} failed, {unknown} unverified, {remaining} outstanding. Check write activity and refresh before retrying.", applied.len()),
                    });
                }
                if retry.is_empty() { break; }
                tokio::time::sleep(Duration::from_secs(wait)).await;
                pending = retry;
            }
        }
        Ok(applied)
    }

    pub async fn put_empty(
        &self,
        access_token: &str,
        path: &str,
        version: &str,
        body: &impl Serialize,
    ) -> Result<(), GraphError> {
        let payload = serde_json::to_value(body)?;
        self.write_no_content(Method::PUT, access_token, path, version, Some(payload))
            .await
    }

    /// PATCH that treats 2xx (including empty 204) as success.
    pub async fn patch_no_content(
        &self,
        access_token: &str,
        path: &str,
        version: &str,
        body: &impl Serialize,
    ) -> Result<(), GraphError> {
        let payload = serde_json::to_value(body)?;
        self.write_no_content(Method::PATCH, access_token, path, version, Some(payload))
            .await
    }

    /// POST that treats 2xx (including empty 204) as success.
    pub async fn post_no_content(
        &self,
        access_token: &str,
        path: &str,
        version: &str,
        body: &impl Serialize,
    ) -> Result<(), GraphError> {
        let payload = serde_json::to_value(body)?;
        self.write_no_content(Method::POST, access_token, path, version, Some(payload))
            .await
    }

    /// POST with an empty body. Intune `renewUpload` rejects `{}`.
    pub async fn post_empty(
        &self,
        access_token: &str,
        path: &str,
        version: &str,
    ) -> Result<(), GraphError> {
        self.write_no_content(Method::POST, access_token, path, version, None)
            .await
    }

    pub async fn delete(
        &self,
        access_token: &str,
        path: &str,
        version: &str,
    ) -> Result<(), GraphError> {
        self.write_no_content(Method::DELETE, access_token, path, version, None)
            .await
    }

    /// Send a write whose response body is ignored, and record it in the write log.
    pub(crate) async fn write_no_content(
        &self,
        method: Method,
        access_token: &str,
        path: &str,
        version: &str,
        payload: Option<Value>,
    ) -> Result<(), GraphError> {
        let tracked = self.begin_write(access_token, &method, path, version).await;
        let url = format!("{GRAPH_BASE}/{version}{path}");
        let mut request = self.http.request(method.clone(), url).bearer_auth(access_token);
        request = match &payload {
            Some(payload) => request.json(payload),
            None if method == Method::DELETE => request,
            // Intune `renewUpload` rejects `{}`, so an empty POST sends no body.
            None => request
                .header(reqwest::header::CONTENT_TYPE, "application/json")
                .header(reqwest::header::CONTENT_LENGTH, "0")
                .body(""),
        };
        let result = async {
            let response = self.send(request).await?;
            let status = response.status();
            if status.is_success() {
                return Ok(());
            }
            Err(graph_error_from_response(
                status,
                response.json().await.unwrap_or_default(),
            ))
        }
        .await;
        self.finish_write(tracked, access_token, &method, path, version, payload.as_ref(), None, result.as_ref().err())
            .await;
        result
    }

    /// Read the object a write is about to change. `None` when the request is
    /// not logged; `Some(None)` when it is logged but has no prior state.
    async fn begin_write(
        &self,
        access_token: &str,
        method: &Method,
        path: &str,
        version: &str,
    ) -> Option<Option<Value>> {
        if !write_log::enabled() || !write_log::is_write(method, path) {
            return None;
        }
        if !write_log::state_tracking() {
            return Some(None);
        }
        let Some(state_path) = write_log::state_path(method, path) else {
            return Some(None);
        };
        Some(self.read_state(access_token, version, &state_path).await)
    }

    /// Record a write in the log, reading the object again once it succeeded so
    /// a later undo can tell whether anything changed it since.
    #[allow(clippy::too_many_arguments)]
    async fn finish_write(
        &self,
        tracked: Option<Option<Value>>,
        access_token: &str,
        method: &Method,
        path: &str,
        version: &str,
        body: Option<&Value>,
        response: Option<&Value>,
        error: Option<&GraphError>,
    ) {
        let Some(before) = tracked else {
            return;
        };
        let mut after = None;
        let mut created_id = None;
        let state_tracked = write_log::state_tracking();
        if error.is_none() && state_tracked {
            if let Some((object_path, id)) = write_log::created_object_path(method, path, response) {
                created_id = Some(id);
                after = self
                    .read_state(access_token, version, &write_log::object_state_path(&object_path))
                    .await;
            } else if *method != Method::DELETE {
                if let Some(state_path) = write_log::state_path(method, path) {
                    after = self.read_state(access_token, version, &state_path).await;
                }
            }
        }
        write_log::record(write_log::WriteRecord {
            access_token,
            method,
            path,
            version,
            body,
            before,
            after,
            created_id,
            state_tracked,
            status: error.and_then(GraphError::status),
            failed: error.is_some(),
        });
    }

    /// Send a request, retrying while Graph throttles it.
    ///
    /// A 429 was refused before Graph acted on it, so any request may be sent
    /// again. A 503 or 504 can arrive after a POST was carried out, so those are
    /// only retried for GET, PUT, PATCH, and DELETE, where repeating is harmless.
    /// The last throttled response is returned when retries run out.
    async fn send(&self, request: reqwest::RequestBuilder) -> Result<GraphResponse, GraphError> {
        let mut request = request.build()?;
        // A stalled read must eventually give its slot back to other screens.
        if request.method() == Method::GET && request.timeout().is_none() {
            *request.timeout_mut() = Some(Duration::from_secs(120));
        }
        let bucket = throttle_bucket(&request);
        let mut attempt = 0;
        loop {
            let slot = request_slot(bucket).await?;
            let repeatable = request.method() != Method::POST;
            let next = request.try_clone();
            let response = self.http.execute(request).await?;
            let status = response.status();
            let retry = status == StatusCode::TOO_MANY_REQUESTS || (repeatable && is_throttled(status));
            if !retry {
                return Ok(GraphResponse { inner: response, _slot: slot });
            }
            let wait = retry_wait(&response, attempt);
            if status == StatusCode::TOO_MANY_REQUESTS {
                pause_bucket(bucket, wait);
            }
            // Never replay a streamed request or an ambiguous POST.
            let Some(next) = next.filter(|_| attempt < MAX_RETRIES) else {
                return Ok(GraphResponse { inner: response, _slot: slot });
            };
            if wait > MAX_INLINE_WAIT {
                return Err(retry_later(status, wait));
            }
            attempt += 1;
            if let Some(listener) = THROTTLE_LISTENER.get() {
                let url = response.url();
                listener(ThrottleNotice {
                    status: status.as_u16(),
                    path: url.path().trim_start_matches("/beta").trim_start_matches("/v1.0").to_string(),
                    attempt,
                    max_attempts: MAX_RETRIES,
                    wait_ms: wait.as_millis() as u64,
                });
            }
            drop(response);
            drop(slot);
            tokio::time::sleep(wait).await;
            request = next;
        }
    }

    /// GET an object's current state for the write log. `None` when it cannot be read.
    pub(crate) async fn read_state(&self, access_token: &str, version: &str, path: &str) -> Option<Value> {
        let url = format!("{GRAPH_BASE}/{version}{path}");
        if path.ends_with("/assignments") {
            let rows = self.fetch_all_pages::<Value>(access_token, path, version, usize::MAX).await.ok()?;
            if rows.iter().any(|row| !row["target"].is_object()) {
                return None;
            }
            return Some(json!({ "value": rows }));
        }
        let response = self.send(self.http.get(url).bearer_auth(access_token)).await.ok()?;
        if !response.status().is_success() {
            return None;
        }
        let mut state = response.json::<Value>().await.ok()?;
        let complete = self.complete_expansion(access_token, &mut state, "settings").await;
        if let Some(policy_id) = path.strip_prefix("/deviceManagement/configurationPolicies/")
            .and_then(|path| path.strip_suffix("?$expand=settings"))
        {
            // Intune may cap the expanded collection. Save a verified snapshot for recovery.
            if let Some(count) = state["settingCount"].as_u64() {
                if complete.is_err() || state["settings"].as_array().is_none_or(|rows| rows.len() as u64 != count) {
                    let rows = self.fetch_policy_settings(access_token, policy_id, count).await.ok()?;
                    let fields = state.as_object_mut()?;
                    fields.remove("settings@odata.nextLink");
                    fields.remove("settings@odata.count");
                    fields.insert("settings".into(), Value::Array(rows));
                }
            } else {
                complete.ok()?;
            }
            let rows = state["settings"].as_array()?;
            if state["settingCount"].as_u64().is_some_and(|count| count != rows.len() as u64)
                || rows.iter().any(|row| !row["settingInstance"].is_object())
            {
                return None;
            }
            crate::settings_catalog::validate_setting_collection(rows).ok()?;
        } else {
            complete.ok()?;
        }
        Some(state)
    }

    /// GET with extra headers and no ConsistencyLevel (BitLocker / LAPS).
    pub async fn fetch_with_headers<T: DeserializeOwned>(
        &self,
        access_token: &str,
        path: &str,
        version: &str,
        headers: &[(&str, &str)],
    ) -> Result<T, GraphError> {
        let url = format!("{GRAPH_BASE}/{version}{path}");
        let mut request = self.http.get(url).bearer_auth(access_token);
        for (name, value) in headers {
            request = request.header(*name, *value);
        }
        let response = self.send(request).await?;
        let status = response.status();
        if status.is_success() {
            return Ok(response.json().await?);
        }
        Err(graph_error_from_response(
            status,
            response.json().await.unwrap_or_default(),
        ))
    }

    /// Intune can return the report as JSON, or as a raw or JSON-quoted base64 document.
    pub async fn post_intune_report<T: DeserializeOwned>(
        &self,
        access_token: &str,
        path: &str,
        body: &impl Serialize,
    ) -> Result<T, GraphError> {
        use base64::Engine;
        let text = self.post_intune_report_text(access_token, path, body).await?;
        let text = text.trim_start_matches('\u{feff}').trim();
        if text.is_empty() {
            return Ok(serde_json::from_str("{}")?);
        }
        if text.starts_with('{') || text.starts_with('[') {
            return Ok(serde_json::from_str(text)?);
        }
        let encoded = serde_json::from_str::<String>(text).unwrap_or_else(|_| text.to_owned());
        let compact: String = encoded.split_whitespace().collect();
        let bytes = base64::engine::general_purpose::STANDARD.decode(&compact)
            .or_else(|_| base64::engine::general_purpose::STANDARD_NO_PAD.decode(&compact))
            .map_err(|_| GraphError::Request {
                status: 502, code: None, permission_related: false,
                message: format!("Invalid Intune report document from {path}."),
            })?;
        Ok(serde_json::from_slice(&bytes)?)
    }

    /// Same POST as `post_intune_report`, returning the raw success body.
    /// Some app reports return a base64 document rather than a JSON object.
    pub async fn post_intune_report_text(
        &self,
        access_token: &str,
        path: &str,
        body: &impl Serialize,
    ) -> Result<String, GraphError> {
        let payload = serde_json::to_value(body)?;
        let url = format!("{GRAPH_BASE}/beta{path}");
        let request = self
            .http
            .post(url)
            .bearer_auth(access_token)
            .header("Accept", "*/*")
            .header("Accept-Language", "en")
            .header("x-ms-effective-locale", "en.en-us")
            .json(&payload);
        let response = self.send(request).await?;
        let status = response.status();
        if status.is_success() {
            return Ok(response.text().await?);
        }
        Err(graph_error_from_response(
            status,
            response.json().await.unwrap_or_default(),
        ))
    }

    async fn request<T: DeserializeOwned>(
        &self,
        method: Method,
        access_token: &str,
        path: &str,
        version: &str,
        body: Option<serde_json::Value>,
        consistency_level: bool,
    ) -> Result<T, GraphError> {
        // `post_batch` records the batch itself, with its per-request outcome.
        let tracked = if path == "/$batch" {
            None
        } else {
            self.begin_write(access_token, &method, path, version).await
        };
        let url = format!("{GRAPH_BASE}/{version}{path}");
        let mut request = self.http.request(method.clone(), url).bearer_auth(access_token);
        if consistency_level {
            request = request.header("ConsistencyLevel", "eventual");
        }
        if let Some(body) = &body {
            request = request.json(body);
        }
        if tracked.is_none() {
            let response = self.send(request).await?;
            let status = response.status();
            if status.is_success() {
                return Ok(response.json().await?);
            }
            return Err(graph_error_from_response(
                status,
                response.json().await.unwrap_or_default(),
            ));
        }
        // Logged writes keep the response, so a create can record the new object's id.
        let result: Result<Value, GraphError> = async {
            let response = self.send(request).await?;
            let status = response.status();
            if status.is_success() {
                return Ok(response.json().await?);
            }
            Err(graph_error_from_response(
                status,
                response.json().await.unwrap_or_default(),
            ))
        }
        .await;
        self.finish_write(
            tracked,
            access_token,
            &method,
            path,
            version,
            body.as_ref(),
            result.as_ref().ok(),
            result.as_ref().err(),
        )
        .await;
        Ok(serde_json::from_value(result?)?)
    }

    /// Only try another query shape when the service rejects a query option.
    /// A transport failure or exhausted retry is not a reason to restart pagination.
    pub async fn count(
        &self,
        access_token: &str,
        path: &str,
        version: &str,
    ) -> Result<u32, GraphError> {
        if !rejects_odata_count(path) {
            let count_path = append_query(path, "$count=true&$top=1");
            match self
                .fetch::<GraphCollection<serde_json::Value>>(access_token, &count_path, version)
                .await
            {
                Ok(json) => {
                    if let Some(count) = json.odata_count {
                        return Ok(count);
                    }
                }
                Err(error) if matches!(error.status(), Some(400 | 405 | 501)) => {}
                Err(error) => return Err(error),
            }
        }

        match self
            .count_by_paging(access_token, path, version, true)
            .await
        {
            Ok(total) => Ok(total),
            Err(error) if matches!(error.status(), Some(400 | 405 | 501)) => {
                self.count_by_paging(access_token, path, version, false).await
            }
            Err(error) => Err(error),
        }
    }

    async fn count_by_paging(
        &self,
        access_token: &str,
        path: &str,
        version: &str,
        select_id: bool,
    ) -> Result<u32, GraphError> {
        let query = if select_id {
            "$select=id&$top=100"
        } else {
            "$top=100"
        };
        let mut url = format!("{GRAPH_BASE}/{version}{}", append_query(path, query));
        let mut visited = std::collections::HashSet::new();
        let mut total = 0u32;

        loop {
            if !url.starts_with("https://graph.microsoft.com/") || !visited.insert(url.clone()) {
                return Err(incomplete_page());
            }
            let mut request = self.http.get(&url).bearer_auth(access_token);
            request = request.header("ConsistencyLevel", "eventual");
            let response = self.send(request).await?;

            let status = response.status();
            if !status.is_success() {
                return Err(graph_error_from_response(
                    status,
                    response.json().await.unwrap_or_default(),
                ));
            }

            let page: GraphCollection<serde::de::IgnoredAny> = response.json().await?;
            total = total.saturating_add(page.value.len() as u32);
            let Some(next) = page.next_link else { break };
            url = next;
        }

        Ok(total)
    }

    /// GET a single collection page without `ConsistencyLevel` (Intune catalog).
    /// `path_or_url` may be a Graph-relative path or a full `@odata.nextLink`.
    pub async fn fetch_plain_collection<T: DeserializeOwned>(
        &self,
        access_token: &str,
        path_or_url: &str,
        version: &str,
    ) -> Result<GraphCollection<T>, GraphError> {
        let url = if path_or_url.starts_with("https://") || path_or_url.starts_with("http://") {
            path_or_url.to_string()
        } else {
            format!("{GRAPH_BASE}/{version}{path_or_url}")
        };
        let response = self.send(self.http.get(&url).bearer_auth(access_token)).await?;
        let status = response.status();
        if status.is_success() {
            return Ok(response.json().await?);
        }
        Err(graph_error_from_response(
            status,
            response.json().await.unwrap_or_default(),
        ))
    }

    /// Finish a paged navigation property before using an expanded object as a write baseline.
    pub(crate) async fn complete_expansion(
        &self,
        access_token: &str,
        object: &mut Value,
        field: &str,
    ) -> Result<(), GraphError> {
        let key = format!("{field}@odata.nextLink");
        if let Some(link) = object.get(&key) {
            let url = link.as_str().filter(|url| !url.is_empty()).ok_or_else(incomplete_page)?;
            let rest = self.collect_pages::<Value>(access_token, url.to_string(), usize::MAX, false).await?;
            object[field].as_array_mut().ok_or_else(incomplete_page)?.extend(rest);
            if let Some(map) = object.as_object_mut() {
                map.remove(&key);
            }
        }
        if let Some(count) = object.get(format!("{field}@odata.count")) {
            let count = count.as_u64().ok_or_else(incomplete_page)?;
            if object[field].as_array().is_none_or(|rows| rows.len() as u64 != count) {
                return Err(incomplete_page());
            }
        }
        Ok(())
    }

    pub async fn fetch_all_pages<T: DeserializeOwned + Send + 'static>(
        &self,
        access_token: &str,
        path: &str,
        version: &str,
        max_items: usize,
    ) -> Result<Vec<T>, GraphError> {
        self.collect_pages(access_token, format!("{GRAPH_BASE}/{version}{path}"), max_items, true).await
    }

    /// Intune can report the first page size as @odata.count even when more settings follow.
    pub(crate) async fn fetch_policy_settings(
        &self,
        access_token: &str,
        policy_id: &str,
        setting_count: u64,
    ) -> Result<Vec<Value>, GraphError> {
        let path = format!("/deviceManagement/configurationPolicies/{policy_id}/settings");
        let url = format!("{GRAPH_BASE}/beta{path}?$top=1000");
        let rows = self.collect_pages(access_token, url, usize::MAX, false).await?;
        if rows.len() as u64 != setting_count {
            return Err(GraphError::Request {
                status: 502,
                code: None,
                message: format!("GET {path} returned {} settings, expected {setting_count}. Refresh before saving.", rows.len()),
                permission_related: false,
            });
        }
        Ok(rows)
    }

    async fn collect_pages<T: DeserializeOwned + Send>(
        &self,
        access_token: &str,
        url: String,
        max_items: usize,
        check_collection_count: bool,
    ) -> Result<Vec<T>, GraphError> {
        let mut items = Vec::new();
        self.visit_pages(access_token, url, max_items, check_collection_count, |page: Vec<T>| items.extend(page)).await?;
        Ok(items)
    }

    pub(crate) async fn for_each_page<T: DeserializeOwned + Send>(
        &self,
        access_token: &str,
        path: &str,
        version: &str,
        visit: impl FnMut(Vec<T>) + Send,
    ) -> Result<(), GraphError> {
        self.visit_pages(access_token, format!("{GRAPH_BASE}/{version}{path}"), usize::MAX, true, visit).await
    }

    async fn visit_pages<T: DeserializeOwned + Send>(
        &self,
        access_token: &str,
        mut url: String,
        max_items: usize,
        check_collection_count: bool,
        mut visit: impl FnMut(Vec<T>) + Send,
    ) -> Result<(), GraphError> {
        let mut visited = std::collections::HashSet::new();
        let mut received = 0;
        let mut expected = None;
        while received < max_items {
            if !url.starts_with("https://graph.microsoft.com/") || !visited.insert(url.clone()) {
                return Err(incomplete_page());
            }
            let response = self.send(self.http.get(&url).bearer_auth(access_token)).await?;
            let status = response.status();
            if !status.is_success() {
                return Err(graph_error_from_response(
                    status,
                    response.json().await.unwrap_or_default(),
                ));
            }
            let mut page: GraphCollection<T> = response.json().await?;
            if visited.len() == 1 && check_collection_count && max_items == usize::MAX {
                // Intune returns @odata.count=0 even on populated app assignment pages.
                // Keep following all links and validate every nonzero count.
                let spurious_zero = page.odata_count == Some(0) && !page.value.is_empty()
                    && url == format!("{GRAPH_BASE}/beta{APP_ASSIGNMENTS_PATH}");
                if !spurious_zero { expected = page.odata_count; }
            }
            page.value.truncate(max_items - received);
            received += page.value.len();
            visit(page.value);
            let Some(next) = page.next_link else { break };
            url = next;
        }
        if expected.is_some_and(|count| count as usize != received) {
            return Err(incomplete_page());
        }
        Ok(())
    }
}

fn incomplete_page() -> GraphError {
    GraphError::Request {
        status: 502,
        code: None,
        message: "The Graph collection is incomplete. Check the continuation links and row count.".into(),
        permission_related: false,
    }
}

fn graph_error_from_response(status: StatusCode, body: serde_json::Value) -> GraphError {
    let detail = serde_json::from_value::<GraphErrorBody>(body.clone()).ok();
    let code = detail.as_ref().and_then(|value| value.error.code.clone());
    let message = detail
        .as_ref()
        .and_then(|value| value.error.message.clone())
        .unwrap_or_else(|| body.to_string());
    // Conditional Access (and others) put the real reason in error.details; the top message is generic.
    let details: Vec<String> = body["error"]["details"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|item| {
            let text = item["message"].as_str()?.trim();
            (!text.is_empty() && text != message).then(|| match item["target"].as_str() {
                Some(target) if !target.is_empty() => format!("{target}: {text}"),
                _ => text.to_string(),
            })
        })
        .collect();
    let message = if details.is_empty() { message } else { format!("{message} {}", details.join(" ")) };
    let permission_related = is_permission_error(status, code.as_deref(), &message);
    let message = if is_throttled(status) {
        format!("Microsoft Graph is busy. Wait a few minutes and try again. ({message})")
    } else {
        message
    };
    GraphError::Request {
        status: status.as_u16(),
        code,
        message,
        permission_related,
    }
}

fn append_query(path: &str, query: &str) -> String {
    if path.contains('?') {
        format!("{path}&{query}")
    } else {
        format!("{path}?{query}")
    }
}

/// Intune beta collections that 400 on `$count` (Graph or the Intune proxy).
fn rejects_odata_count(path: &str) -> bool {
    const PATHS: &[&str] = &[
        "/deviceManagement/compliancePolicies",
        "/deviceManagement/configurationPolicies",
        "/deviceManagement/windowsFeatureUpdateProfiles",
        "/deviceManagement/windowsQualityUpdateProfiles",
        "/deviceManagement/assignmentFilters",
    ];
    let resource = path.split('?').next().unwrap_or(path);
    PATHS.contains(&resource)
}

fn is_permission_error(status: StatusCode, code: Option<&str>, message: &str) -> bool {
    if status == StatusCode::FORBIDDEN {
        return true;
    }
    let haystack = format!("{} {}", code.unwrap_or_default(), message).to_lowercase();
    haystack.contains("authorization")
        || haystack.contains("access denied")
        || haystack.contains("insufficient")
        || haystack.contains("permission")
}

pub fn format_graph_error(prefix: &str, error: &GraphError) -> (String, bool) {
    match error {
        GraphError::Request {
            status,
            code,
            message,
            permission_related,
        } => (
            format!(
                "{prefix}: HTTP {status}{}{}",
                code.as_ref()
                    .map(|value| format!(" {value}"))
                    .unwrap_or_default(),
                if message.is_empty() {
                    String::new()
                } else {
                    format!(" — {message}")
                }
            ),
            *permission_related,
        ),
        GraphError::Http(err) => (format!("{prefix}: {err}"), false),
        GraphError::Json(err) => (format!("{prefix}: {err}"), false),
    }
}
