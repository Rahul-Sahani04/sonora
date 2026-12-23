//! Serialized, identified, retrying LRCLIB HTTP client.
//!
//! * One `RateLimiter` mutex is held across each request, so no parallel bursts.
//! * 200–500 ms spacing between requests by default.
//! * `Retry-After` on 429/503 is honored with up to 30% jitter.
//! * Status and `Content-Type` are checked before JSON parsing.

use std::sync::Arc;
use std::time::{Duration, Instant};

use reqwest::header::{HeaderMap, HeaderValue, CONTENT_TYPE, RETRY_AFTER, USER_AGENT};
use serde::de::DeserializeOwned;
use tokio::sync::{Mutex, MutexGuard};

use super::Config;
use crate::models::{ApiErrorBody, LyricRecord, LyricSummary};

/// Public alias re-exported by `lrclib::mod`.
pub use crate::lrclib::Config as LrclibConfig;

#[derive(Debug, thiserror::Error)]
pub enum LrclibError {
    #[error("LRCLIB HTTP {status} {name:?}: {message:?}")]
    Http {
        status: u16,
        name: Option<String>,
        message: Option<String>,
    },
    #[error("LRCLIB track not found")]
    NotFound,
    #[error("LRCLIB returned non-JSON content (status {status}, content-type {content_type:?})")]
    NonJson {
        status: u16,
        content_type: Option<String>,
    },
    #[error("LRCLIB network error: {0}")]
    Network(#[from] reqwest::Error),
    #[error("LRCLIB request timed out")]
    Timeout,
    #[error("invalid LRCLIB client configuration: {0}")]
    Config(String),
    #[error("LRCLIB JSON parse error: {0}")]
    Json(#[from] serde_json::Error),
}

/// Serializing gate: holds its mutex while a request is in flight, and keeps
/// a minimum spacing between the starts of consecutive requests.
pub struct RateLimiter {
    spacing: Duration,
    last: Mutex<Instant>,
}

impl RateLimiter {
    pub fn new(spacing: Duration) -> Self {
        Self {
            spacing,
            last: Mutex::new(Instant::now().checked_sub(spacing).unwrap_or_else(Instant::now)),
        }
    }

    /// Returns the guard so the caller keeps the gate held while sending.
    pub async fn acquire(&self) -> MutexGuard<'_, Instant> {
        let mut last = self.last.lock().await;
        let now = Instant::now();
        let wait = self.spacing.saturating_sub(now.duration_since(*last));
        if !wait.is_zero() {
            tokio::time::sleep(wait).await;
        }
        *last = Instant::now();
        last
    }

    /// Push the next-allowed time out after a throttle response.
    pub async fn suppress_until(&self, until: Instant) {
        let mut last = self.last.lock().await;
        if *last < until {
            *last = until;
        }
    }
}

pub struct LrclibClient {
    http: reqwest::Client,
    base_url: String,
    limiter: Arc<RateLimiter>,
    max_retries: u32,
}

impl LrclibClient {
    pub fn new(config: Config) -> Result<Self, LrclibError> {
        let mut headers = HeaderMap::new();
        headers.insert(
            USER_AGENT,
            HeaderValue::from_str(&config.user_agent)
                .map_err(|_| LrclibError::Config("invalid User-Agent".to_string()))?,
        );
        if let Some(app_id) = config.app_id {
            // Public client id only. Never send Lrclib-Api-Key from a desktop app.
            headers.insert(
                "Lrclib-App-Id",
                HeaderValue::from_str(&app_id)
                    .map_err(|_| LrclibError::Config("invalid Lrclib-App-Id".to_string()))?,
            );
        }

        let http = reqwest::Client::builder()
            .default_headers(headers)
            .timeout(config.timeout)
            .build()?;

        Ok(Self {
            http,
            base_url: config.base_url.trim_end_matches('/').to_string(),
            limiter: Arc::new(RateLimiter::new(config.request_spacing)),
            max_retries: config.max_retries,
        })
    }

    /// `GET /api/get` with a track signature. Duration is optional and must be
    /// within 1..=3600 seconds; LRCLIB matches within ±2 seconds.
    pub async fn get_by_signature(
        &self,
        track_name: &str,
        artist_name: &str,
        album_name: Option<&str>,
        duration: Option<u32>,
    ) -> Result<LyricRecord, LrclibError> {
        let mut params = vec![
            ("track_name", track_name.to_string()),
            ("artist_name", artist_name.to_string()),
        ];
        if let Some(album) = album_name.filter(|a| !a.is_empty()) {
            params.push(("album_name", album.to_string()));
        }
        if let Some(seconds) = duration {
            params.push(("duration", seconds.to_string()));
        }
        self.get_json("/api/get", &params).await
    }

    /// `GET /api/get/{id}` for manual candidate selection.
    pub async fn get_by_id(&self, id: u64) -> Result<LyricRecord, LrclibError> {
        self.get_json(&format!("/api/get/{id}"), &[]).await
    }

    /// `GET /api/v2/search` (beta): lightweight summaries, no lyrics payloads.
    pub async fn search_v2(
        &self,
        track_name: &str,
        artist_name: &str,
        album_name: Option<&str>,
    ) -> Result<Vec<LyricSummary>, LrclibError> {
        let mut params = vec![("track_name", track_name.to_string())];
        if !artist_name.is_empty() {
            params.push(("artist_name", artist_name.to_string()));
        }
        if let Some(album) = album_name.filter(|a| !a.is_empty()) {
            params.push(("album_name", album.to_string()));
        }
        match self.search_rows("/api/v2/search", &params).await {
            Ok(list) => Ok(list),
            Err(LrclibError::NotFound) => Ok(Vec::new()),
            Err(err) => Err(err),
        }
    }

    pub(super) async fn search_records(
        &self, title: &str, artist: &str,
    ) -> Result<Vec<LyricRecord>, LrclibError> {
        self.search_rows("/api/search", &[
            ("track_name", title.to_string()),
            ("artist_name", artist.to_string()),
        ]).await
    }

    async fn search_rows<T: DeserializeOwned>(
        &self, path: &str, params: &[(&str, String)],
    ) -> Result<Vec<T>, LrclibError> {
        let rows = self.get_json::<Vec<serde_json::Value>>(path, params).await?;
        Ok(valid_rows(rows)?)
    }

    async fn get_json<T: DeserializeOwned>(
        &self,
        path: &str,
        params: &[(&str, String)],
    ) -> Result<T, LrclibError> {
        let url = format!("{}{}", self.base_url, path);

        for attempt in 0..=self.max_retries {
            // Await the gate *before* sending, and keep the guard for the send
            // so concurrent callers cannot burst.
            let guard = self.limiter.acquire().await;
            let owned_params = params.to_vec();
            let result = self
                .http
                .get(&url)
                .query(&owned_params)
                .send()
                .await;
            drop(guard);

            let response = match result {
                Ok(response) => response,
                Err(err) if err.is_timeout() => return Err(LrclibError::Timeout),
                Err(err) if attempt >= self.max_retries => return Err(LrclibError::Network(err)),
                Err(_) => continue,
            };

            let status = response.status().as_u16();
            let retry_after = parse_retry_after(response.headers());

            if let Some(delay) = decide_retry(
                status,
                retry_after,
                attempt,
                self.max_retries,
                random_unit(),
            ) {
                self.limiter.suppress_until(Instant::now() + delay).await;
                tokio::time::sleep(delay).await;
                continue;
            }

            let content_type = response
                .headers()
                .get(CONTENT_TYPE)
                .and_then(|v| v.to_str().ok())
                .map(str::to_string);

            if !status_is_success(status) {
                let body = response.bytes().await.map_err(LrclibError::Network)?;
                let api_error: Option<ApiErrorBody> = if is_json(content_type.as_deref()) {
                    serde_json::from_slice(&body).ok()
                } else {
                    None
                };
                // Framework-level errors may be plain text; rely on status.
                if status == 404 {
                    return Err(LrclibError::NotFound);
                }
                return Err(LrclibError::Http {
                    status,
                    name: api_error.as_ref().and_then(|e| e.name.clone()),
                    message: api_error.as_ref().and_then(|e| e.message.clone()),
                });
            }

            if !is_json(content_type.as_deref()) {
                return Err(LrclibError::NonJson { status, content_type });
            }

            let body = response.bytes().await.map_err(LrclibError::Network)?;
            return serde_json::from_slice(&body).map_err(LrclibError::Json);
        }

        Err(LrclibError::Timeout)
    }
}

// A null duration or malformed field in one result must not discard valid
// siblings. If the whole response is malformed, do not cache a false miss.
fn valid_rows<T: DeserializeOwned>(rows: Vec<serde_json::Value>) -> Result<Vec<T>, serde_json::Error> {
    let mut valid = Vec::new();
    let mut error = None;
    for row in rows {
        match serde_json::from_value(row) {
            Ok(record) => valid.push(record),
            Err(e) => error = Some(e),
        }
    }
    if let (true, Some(e)) = (valid.is_empty(), error) {
        return Err(e);
    }
    Ok(valid)
}

fn status_is_success(status: u16) -> bool {
    (200..300).contains(&status)
}

fn is_json(content_type: Option<&str>) -> bool {
    content_type
        .map(|value| {
            let value = value.to_ascii_lowercase();
            value.contains("application/json") || value.contains("+json")
        })
        .unwrap_or(false)
}

/// `Retry-After` is normally numeric seconds. HTTP-date form is intentionally
/// ignored so we fall back to a short default rather than waiting forever.
pub fn parse_retry_after(headers: &HeaderMap) -> Option<Duration> {
    headers
        .get(RETRY_AFTER)
        .and_then(|value| value.to_str().ok())
        .and_then(|text| text.trim().parse::<f64>().ok())
        .filter(|seconds| seconds.is_finite() && *seconds >= 0.0)
        .map(Duration::from_secs_f64)
}

/// Retry policy as a pure function so throttling behavior is unit-testable.
/// `jitter` is a value in `[0, 1)`; up to 30% of the delay is added.
pub fn decide_retry(
    status: u16,
    retry_after: Option<Duration>,
    attempt: u32,
    max_retries: u32,
    jitter: f64,
) -> Option<Duration> {
    if status != 429 && status != 503 {
        return None;
    }
    if attempt >= max_retries {
        return None;
    }
    let base = retry_after.unwrap_or_else(|| {
        Duration::from_secs(if status == 503 { 1 } else { 2 })
    });
    let factor = 1.0 + jitter.clamp(0.0, 1.0) * 0.30;
    Some(base.mul_f64(factor))
}

fn random_unit() -> f64 {
    rand::random::<f64>().clamp(0.0, 1.0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn malformed_search_row_does_not_hide_synced_results() {
        let bad = serde_json::json!({"id":1,"duration":null});
        let good = serde_json::json!({"id":2,"trackName":"Consume","artistName":"Chase Atlantic",
            "duration":268,"hasSyncedLyrics":true});
        let rows = vec![bad.clone(), good];
        assert_eq!(valid_rows::<LyricSummary>(rows.clone()).unwrap()[0].id, 2);
        assert_eq!(valid_rows::<LyricRecord>(rows).unwrap()[0].id, 2);
        assert!(valid_rows::<LyricSummary>(vec![bad]).is_err());
        assert!(valid_rows::<LyricSummary>(vec![]).unwrap().is_empty());
    }

    #[test]
    fn retry_only_on_throttle_with_bounded_jitter() {
        let after = Duration::from_secs(5);
        assert_eq!(
            decide_retry(429, Some(after), 0, 3, 0.5),
            Some(Duration::from_millis(5750))
        );
        assert_eq!(
            decide_retry(503, Some(after), 1, 3, 0.0),
            Some(Duration::from_secs(5))
        );
        assert_eq!(decide_retry(404, Some(after), 0, 3, 0.5), None);
        assert_eq!(decide_retry(429, Some(after), 3, 3, 0.5), None);
        assert_eq!(
            decide_retry(429, None, 0, 3, 0.0),
            Some(Duration::from_secs(2))
        );
        assert_eq!(
            decide_retry(503, None, 0, 3, 0.0),
            Some(Duration::from_secs(1))
        );
    }

    #[test]
    fn parses_numeric_retry_after() {
        let mut headers = HeaderMap::new();
        assert_eq!(parse_retry_after(&headers), None);
        headers.insert(RETRY_AFTER, HeaderValue::from_static("1.5"));
        assert_eq!(parse_retry_after(&headers), Some(Duration::from_millis(1500)));
        headers.insert(RETRY_AFTER, HeaderValue::from_static("Wed, 21 Oct 2015 07:28:00 GMT"));
        assert_eq!(parse_retry_after(&headers), None);
    }

    #[test]
    fn content_type_check_is_strict() {
        assert!(is_json(Some("application/json")));
        assert!(is_json(Some("application/json; charset=utf-8")));
        assert!(is_json(Some("application/ld+json")));
        assert!(!is_json(Some("text/html")));
        assert!(!is_json(None));
    }

    #[tokio::test]
    async fn limiter_spaces_requests_serially() {
        let limiter = RateLimiter::new(Duration::from_millis(80));
        let start = Instant::now();
        let _ = limiter.acquire().await;
        let _ = limiter.acquire().await;
        assert!(start.elapsed() >= Duration::from_millis(70));
    }

    #[test]
    fn config_uses_identified_user_agent() {
        let config = LrclibConfig::default();
        assert!(config.user_agent.starts_with(concat!("SONORA v", env!("CARGO_PKG_VERSION"))));
        assert_eq!(config.base_url, "https://lrclib.net");
        assert!(config.request_spacing >= Duration::from_millis(200));
        assert!(config.request_spacing <= Duration::from_millis(500));
    }
}
