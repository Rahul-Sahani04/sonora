//! LRCLIB lookup, matching and persistence.
//!
//! Network calls are serialized and spaced by the client; this module decides
//! what to do with the result (cache, search fallback, state normalization).

pub mod cache;
pub mod client;
pub mod lrc;
pub mod matching;

use std::time::Duration;

pub use client::{LrclibClient, LrclibConfig, LrclibError};

use crate::models::{
    LyricCandidate, LyricPayload, LyricRecord, LyricStateKind,
};

/// SONORA identifies itself on every request. No `Lrclib-Api-Key` is ever
/// embedded in a desktop client; `Lrclib-App-Id` is public when configured.
pub const DEFAULT_USER_AGENT: &str = concat!("SONORA v", env!("CARGO_PKG_VERSION"), " (https://github.com/Rahul-Sahani04)");
pub const DEFAULT_BASE_URL: &str = "https://lrclib.net";

#[derive(Debug, Clone)]
pub struct Config {
    pub base_url: String,
    pub user_agent: String,
    /// Public registered application id, never a secret.
    pub app_id: Option<String>,
    pub request_spacing: Duration,
    pub timeout: Duration,
    pub max_retries: u32,
}

impl Default for Config {
    fn default() -> Self {
        Self {
            base_url: DEFAULT_BASE_URL.to_string(),
            user_agent: DEFAULT_USER_AGENT.to_string(),
            app_id: None,
            request_spacing: Duration::from_millis(350),
            timeout: Duration::from_secs(10),
            max_retries: 3,
        }
    }
}

mod resolver;
pub use resolver::resolve;
pub(crate) use resolver::network_failure;

/// LRCLIB validates duration as `1..=3600` seconds. `None` omits the param.
pub fn duration_secs(duration_ms: u64) -> Option<u32> {
    let secs = (duration_ms as f64 / 1000.0).round() as u32;
    (1..=3600).contains(&secs).then_some(secs)
}

pub fn payload_from(
    track_id: &str,
    record: &LyricRecord,
    cache: &cache::LyricsCache,
    source: &str,
) -> LyricPayload {
    let (state, lines) = lrc::build_lines(record);
    LyricPayload {
        track_id: track_id.to_string(),
        state,
        record_id: (record.id != 0).then_some(record.id),
        title: Some(record.track_name.clone()),
        artist: Some(record.artist_name.clone()),
        album: record.album_name.clone(),
        duration_ms: Some((record.duration * 1000.0).round() as u64),
        instrumental: record.instrumental,
        has_word_sync: lines.iter().any(|line| line.words.as_ref().is_some_and(|w| !w.is_empty())),
        lines,
        plain_lyrics: record.plain_lyrics.clone(),
        synced_lyrics: record.synced_lyrics.clone(),
        offset_ms: cache.get_offset(track_id),
        source: source.to_string(),
        provider: record.provider.clone().or_else(|| Some(if record.id == 0 { "LiriQo" } else { "LRCLIB" }.to_string())),
        message: None,
    }
}

fn error_payload(track_id: &str, err: &LrclibError) -> LyricPayload {
    let state = match err {
        LrclibError::Network(_) | LrclibError::Timeout => LyricStateKind::Offline,
        LrclibError::NotFound => LyricStateKind::NotFound,
        _ => LyricStateKind::Error,
    };
    LyricPayload::for_state(track_id, state, Some(err.to_string()))
}

/// Convert a v2 summary into a lightweight candidate for the UI chooser.
pub fn summary_to_candidate(summary: crate::models::LyricSummary, score: f64) -> LyricCandidate {
    LyricCandidate {
        id: summary.id,
        track_name: summary.track_name,
        artist_name: summary.artist_name,
        album_name: summary.album_name,
        duration_ms: (summary.duration * 1000.0).round() as u64,
        instrumental: summary.instrumental,
        has_word_sync: summary.has_word_sync,
        has_plain_lyrics: Some(summary.has_plain_lyrics),
        has_synced_lyrics: Some(summary.has_synced_lyrics),
        has_lyricsfile: Some(summary.has_lyricsfile),
        score,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn duration_validation_matches_api_contract() {
        assert_eq!(duration_secs(0), None);
        assert_eq!(duration_secs(500), Some(1));
        assert_eq!(duration_secs(233_400), Some(233));
        assert_eq!(duration_secs(3_600_000), Some(3600));
        assert_eq!(duration_secs(3_600_500), None);
    }
}
