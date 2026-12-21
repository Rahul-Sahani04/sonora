//! LiriQo Lyrics API client and response normalizer.
//!
//! Fetches normalized lyrics (with native syllable/word timing where
//! available) from LiriQo and converts them into Sonora's `LyricRecord`
//! contract so they share the existing cache and frontend pipeline.

use std::collections::HashMap;
use std::sync::Arc;
use std::time::{Duration, Instant};

use reqwest::header::{HeaderMap, HeaderValue, RETRY_AFTER, USER_AGENT};
use serde::Deserialize;
use serde_json::Value;

use crate::lrclib::client::RateLimiter;
use crate::lrclib::DEFAULT_USER_AGENT;
use crate::models::{LyricLine, LyricRecord, WordCue};

pub const DEFAULT_LIRIQO_BASE_URL: &str = "https://api.liriqo-alfarrizi.my.id/v1";

#[derive(Debug, Clone)]
pub struct LiriqoConfig {
    pub base_url: String,
    pub user_agent: String,
    pub request_spacing: Duration,
    pub timeout: Duration,
    pub max_retries: u32,
}

impl Default for LiriqoConfig {
    fn default() -> Self {
        Self {
            base_url: DEFAULT_LIRIQO_BASE_URL.to_string(),
            user_agent: DEFAULT_USER_AGENT.to_string(),
            request_spacing: Duration::from_millis(500),
            timeout: Duration::from_secs(15),
            max_retries: 1,
        }
    }
}

#[derive(Debug, thiserror::Error)]
pub enum LiriqoError {
    #[error("LiriQo HTTP {status}")]
    Http { status: u16 },
    #[error("LiriQo network error: {0}")]
    Network(#[from] reqwest::Error),
    #[error("LiriQo request timed out")]
    Timeout,
    #[error("invalid LiriQo client configuration: {0}")]
    Config(String),
    #[error("LiriQo JSON parse error: {0}")]
    Json(#[from] serde_json::Error),
}

pub struct LiriqoClient {
    http: reqwest::Client,
    base_url: String,
    limiter: Arc<RateLimiter>,
    max_retries: u32,
}

impl LiriqoClient {
    pub fn new(config: LiriqoConfig) -> Result<Self, LiriqoError> {
        let mut headers = HeaderMap::new();
        headers.insert(
            USER_AGENT,
            HeaderValue::from_str(&config.user_agent)
                .map_err(|_| LiriqoError::Config("invalid User-Agent".to_string()))?,
        );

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

    /// Query `GET /lyrics` using track metadata and convert the best usable
    /// result into a `LyricRecord`. Returns `Ok(None)` when no lyrics match.
    pub async fn get_lyrics(
        &self,
        title: &str,
        artist: &str,
        album: Option<&str>,
        duration_secs: Option<u32>,
    ) -> Result<Option<LyricRecord>, LiriqoError> {
        let mut params = vec![
            ("title", title.to_string()),
            ("artist", artist.to_string()),
        ];
        if let Some(album) = album.filter(|a| !a.is_empty()) {
            params.push(("album", album.to_string()));
        }
        if let Some(secs) = duration_secs {
            params.push(("duration", secs.to_string()));
        }

        let url = format!("{}/lyrics", self.base_url);

        for attempt in 0..=self.max_retries {
            let guard = self.limiter.acquire().await;
            let result = self.http.get(&url).query(&params).send().await;
            drop(guard);

            let response = match result {
                Ok(resp) => resp,
                Err(err) if err.is_timeout() => return Err(LiriqoError::Timeout),
                Err(err) if attempt >= self.max_retries => return Err(LiriqoError::Network(err)),
                Err(_) => continue,
            };

            let status = response.status().as_u16();
            if status == 404 {
                return Ok(None);
            }
            if matches!(status, 429 | 503) {
                let retry_after = response
                    .headers()
                    .get(RETRY_AFTER)
                    .and_then(|v| v.to_str().ok())
                    .and_then(|s| s.trim().parse::<u64>().ok())
                    .map(Duration::from_secs);
                let delay = retry_after
                    .unwrap_or_else(|| Duration::from_secs(1 << attempt))
                    .min(Duration::from_secs(10));
                self.limiter.suppress_until(Instant::now() + delay).await;
                if attempt < self.max_retries {
                    tokio::time::sleep(delay).await;
                    continue;
                }
                return Err(LiriqoError::Http { status });
            }
            if !response.status().is_success() {
                return Err(LiriqoError::Http { status });
            }

            let body = response.text().await?;
            let parsed: LiriqoResponse = serde_json::from_str(&body)?;
            return Ok(record_from_response(parsed, title, artist, album, duration_secs));
        }

        Ok(None)
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LiriqoResponse {
    #[serde(default)]
    metadata: Option<LiriqoMetadata>,
    #[serde(default)]
    primary: Option<LiriqoTrack>,
    #[serde(default)]
    tracks: Vec<LiriqoTrack>,
    #[serde(default)]
    error: Option<Value>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LiriqoMetadata {
    #[serde(default)]
    title: Option<String>,
    #[serde(default)]
    artist: Option<String>,
    #[serde(default)]
    duration: Option<Value>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LiriqoTrack {
    #[serde(default)]
    provider: Option<String>,
    #[serde(default)]
    upstream_provider: Option<String>,
    #[serde(default)]
    sync_level: Option<String>,
    #[serde(default)]
    plain: Option<String>,
    #[serde(default)]
    lrc: Option<String>,
    #[serde(default)]
    timed: Vec<LiriqoTimedLine>,
    #[serde(default)]
    words: HashMap<String, Vec<LiriqoWord>>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LiriqoTimedLine {
    #[serde(default)]
    id: Option<Value>,
    #[serde(default)]
    text: String,
    #[serde(default)]
    start: Option<u64>,
    #[serde(default)]
    end: Option<u64>,
    #[serde(default)]
    words: Option<Vec<LiriqoWord>>,
    #[serde(default)]
    is_instrumental: Option<bool>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LiriqoWord {
    text: String,
    start: u64,
    #[serde(default)]
    end: Option<u64>,
}

/// Convert a LiriQo API response into a `LyricRecord`.
pub fn record_from_response_json(
    json: &str,
    fallback_title: &str,
    fallback_artist: &str,
    fallback_album: Option<&str>,
    fallback_duration_secs: Option<u32>,
) -> Result<Option<LyricRecord>, serde_json::Error> {
    let parsed: LiriqoResponse = serde_json::from_str(json)?;
    Ok(record_from_response(
        parsed,
        fallback_title,
        fallback_artist,
        fallback_album,
        fallback_duration_secs,
    ))
}

fn record_from_response(
    resp: LiriqoResponse,
    fallback_title: &str,
    fallback_artist: &str,
    fallback_album: Option<&str>,
    fallback_duration_secs: Option<u32>,
) -> Option<LyricRecord> {
    if resp.error.is_some() && resp.primary.is_none() && resp.tracks.is_empty() {
        return None;
    }

    // The designated primary can be plain while an alternate has native timing.
    let metadata = resp.metadata.as_ref();
    resp.primary.into_iter().chain(resp.tracks)
        .filter_map(|track| {
            let record = normalize_track(track, metadata, fallback_title, fallback_artist,
                fallback_album, fallback_duration_secs)?;
            let (status, lines) = crate::lrclib::lrc::build_lines(&record);
            let timed = lines.iter().filter(|line| line.words.is_some()).count();
            let rank = (status == crate::models::LyricStateKind::Synced,
                timed * 100 / lines.len().max(1), lines.len());
            Some((rank, record))
        })
        .max_by_key(|(rank, _)| *rank)
        .map(|(_, record)| record)
}

fn normalize_track(
    track: LiriqoTrack,
    metadata: Option<&LiriqoMetadata>,
    fallback_title: &str,
    fallback_artist: &str,
    fallback_album: Option<&str>,
    fallback_duration_secs: Option<u32>,
) -> Option<LyricRecord> {
    let sync_level = track.sync_level.as_deref().unwrap_or("");
    let allows_word_sync = matches!(sync_level, "syllable" | "word");

    let mut lines = Vec::new();
    let mut any_word_cues = false;

    for timed in &track.timed {
        if timed.is_instrumental.unwrap_or(false) {
            continue;
        }
        let Some(start_ms) = timed.start else {
            continue;
        };

        let raw_words: Option<&Vec<LiriqoWord>> = if allows_word_sync {
            timed.words.as_ref().or_else(|| {
                timed
                    .id
                    .as_ref()
                    .and_then(value_key)
                    .and_then(|key| track.words.get(&key))
            })
        } else {
            None
        };

        let word_cues: Option<Vec<WordCue>> = raw_words.and_then(|list| {
            let mapped: Vec<WordCue> = list
                .iter()
                .filter(|w| !w.text.is_empty())
                .map(|w| WordCue {
                    text: w.text.clone(),
                    start_ms: w.start,
                    end_ms: w.end.or(timed.end),
                })
                .collect();
            if mapped.is_empty() {
                None
            } else {
                Some(mapped)
            }
        });

        if word_cues.is_some() {
            any_word_cues = true;
        }

        let text = if timed.text.trim().is_empty() {
            word_cues
                .as_ref()
                .map(|ws| ws.iter().map(|w| w.text.as_str()).collect::<String>())
                .unwrap_or_default()
        } else {
            timed.text.clone()
        };

        if text.trim().is_empty() && word_cues.is_none() {
            continue;
        }

        lines.push(LyricLine {
            time_ms: start_ms,
            text,
            words: word_cues,
        });
    }

    lines.sort_by_key(|l| l.time_ms);

    let has_plain = track
        .plain
        .as_deref()
        .is_some_and(|p| !p.trim().is_empty());
    let has_lrc = track.lrc.as_deref().is_some_and(|l| !l.trim().is_empty());

    if lines.is_empty() && !has_plain && !has_lrc {
        return None;
    }

    let duration = metadata
        .and_then(|m| m.duration.as_ref())
        .and_then(parse_duration_secs)
        .or_else(|| fallback_duration_secs.map(f64::from))
        .unwrap_or(0.0);

    let track_name = metadata
        .and_then(|m| m.title.clone())
        .filter(|t| !t.trim().is_empty())
        .unwrap_or_else(|| fallback_title.to_string());

    let artist_name = metadata
        .and_then(|m| m.artist.clone())
        .filter(|a| !a.trim().is_empty())
        .unwrap_or_else(|| fallback_artist.to_string());

    let provider_label = track
        .upstream_provider
        .or(track.provider)
        .filter(|p| !p.trim().is_empty())
        .map(|p| format_provider(&p));

    Some(LyricRecord {
        id: 0,
        name: None,
        track_name,
        artist_name,
        album_name: fallback_album.map(str::to_string),
        duration,
        instrumental: false,
        has_word_sync: any_word_cues,
        plain_lyrics: track.plain,
        synced_lyrics: track.lrc,
        lyricsfile: None,
        liriqo_lines: (!lines.is_empty()).then_some(lines),
        provider: provider_label,
    })
}

fn value_key(val: &Value) -> Option<String> {
    match val {
        Value::Number(n) => Some(n.to_string()),
        Value::String(s) => Some(s.clone()),
        _ => None,
    }
}

fn parse_duration_secs(val: &Value) -> Option<f64> {
    match val {
        Value::Number(n) => n.as_f64(),
        Value::String(s) => {
            if let Some((m, sec)) = s.split_once(':') {
                let mins = m.trim().parse::<f64>().ok()?;
                let secs = sec.trim().parse::<f64>().ok()?;
                Some(mins * 60.0 + secs)
            } else {
                s.trim().parse::<f64>().ok()
            }
        }
        _ => None,
    }
}

fn format_provider(raw: &str) -> String {
    match raw {
        "apple_music_liriqo" => "Apple Music".to_string(),
        "musixmatch" => "Musixmatch".to_string(),
        "unison_community" => "Unison".to_string(),
        "netease" => "NetEase".to_string(),
        "kugou_legato" => "KuGou".to_string(),
        "qq_portato" => "QQ Music".to_string(),
        "lrclib" => "LRCLIB".to_string(),
        "ytm_line" => "YouTube Music".to_string(),
        other => other.to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_embedded_word_timing() {
        let json = r#"{
            "metadata": { "title": "Dynamite", "artist": "BTS", "duration": 199 },
            "primary": {
                "provider": "netease",
                "upstreamProvider": "NetEase Cloud Music",
                "syncLevel": "word",
                "plain": "Hello world",
                "timed": [
                    {
                        "id": 0,
                        "text": "Hello world",
                        "start": 1000,
                        "end": 3000,
                        "words": [
                            { "text": "Hello ", "start": 1000, "end": 1800 },
                            { "text": "world", "start": 1900, "end": 3000 }
                        ]
                    }
                ]
            }
        }"#;

        let record = record_from_response_json(json, "Dynamite", "BTS", None, Some(199))
            .unwrap()
            .expect("record");
        assert!(record.has_word_sync);
        assert_eq!(record.provider.as_deref(), Some("NetEase Cloud Music"));
        let lines = record.liriqo_lines.expect("lines");
        assert_eq!(lines.len(), 1);
        assert_eq!(lines[0].time_ms, 1000);
        let words = lines[0].words.as_ref().expect("words");
        assert_eq!(words.len(), 2);
        assert_eq!(words[0].text, "Hello ");
        assert_eq!(words[0].start_ms, 1000);
        assert_eq!(words[0].end_ms, Some(1800));
    }

    #[test]
    fn falls_back_to_top_level_words_map() {
        let json = r#"{
            "primary": {
                "provider": "apple_music_liriqo",
                "syncLevel": "syllable",
                "timed": [
                    { "id": 42, "text": "Shining", "start": 500, "end": 1200 }
                ],
                "words": {
                    "42": [
                        { "text": "Shi", "start": 500, "end": 800 },
                        { "text": "ning", "start": 800, "end": 1200 }
                    ]
                }
            }
        }"#;

        let record = record_from_response_json(json, "Song", "Artist", None, None)
            .unwrap()
            .expect("record");
        assert!(record.has_word_sync);
        assert_eq!(record.provider.as_deref(), Some("Apple Music"));
        let words = record.liriqo_lines.unwrap()[0].words.clone().unwrap();
        assert_eq!(words.len(), 2);
        assert_eq!(words[0].text, "Shi");
        assert_eq!(words[1].text, "ning");
    }

    #[test]
    fn line_sync_does_not_claim_word_sync() {
        let json = r#"{
            "primary": {
                "provider": "lrclib",
                "syncLevel": "line",
                "timed": [
                    {
                        "id": 0,
                        "text": "Line only",
                        "start": 1000,
                        "end": 2000,
                        "words": [{ "text": "Line", "start": 1000, "end": 2000 }]
                    }
                ]
            }
        }"#;

        let record = record_from_response_json(json, "Song", "Artist", None, None)
            .unwrap()
            .expect("record");
        assert!(!record.has_word_sync);
        assert!(record.liriqo_lines.unwrap()[0].words.is_none());
    }
}
