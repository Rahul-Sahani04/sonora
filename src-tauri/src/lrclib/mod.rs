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
    LyricCandidate, LyricPayload, LyricRecord, LyricStateKind, PlaybackSnapshot,
};

/// SONORA identifies itself on every request. No `Lrclib-Api-Key` is ever
/// embedded in a desktop client; `Lrclib-App-Id` is public when configured.
pub const DEFAULT_USER_AGENT: &str = "SONORA v0.1.0 (https://github.com/Rahul-Sahani04)";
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

/// Cache first, then LiriQo (for word/syllable sync), then LRCLIB `/api/get` + search.
pub async fn resolve(
    cache: &cache::LyricsCache,
    client: &LrclibClient,
    liriqo: &crate::liriqo::LiriqoClient,
    snapshot: &PlaybackSnapshot,
    allow_network: bool,
) -> LyricPayload {
    let track_id = &snapshot.track_id;

    // Manual override always wins, and can be served from cache offline.
    if let Some(id) = cache.get_override(track_id) {
        if let Some(record) = cache.get_by_id(id) {
            return payload_from(track_id, &record, cache, "manual");
        }
        if allow_network {
            return match client.get_by_id(id).await {
                Ok(record) => {
                    cache.put(track_id, record.clone());
                    payload_from(track_id, &record, cache, "manual")
                }
                Err(err) => error_payload(track_id, &err),
            };
        }
        return LyricPayload::for_state(track_id, LyricStateKind::Offline, None);
    }

    // 1. Local cache hit: instant, no network.
    if let Some(record) = cache.get(track_id) {
        return payload_from(track_id, &record, cache, "cache");
    }

    if !allow_network {
        return LyricPayload::for_state(track_id, LyricStateKind::Offline, None);
    }

    // Recent 404s are cached so the same missing track is not re-queried every
    // poll tick. Ten minutes is long enough to be useful, short enough to recover.
    if cache.is_recent_not_found(track_id, 10 * 60 * 1000) {
        return LyricPayload::for_state(
            track_id,
            LyricStateKind::NotFound,
            Some("Cached miss: no lyrics found on LRCLIB".to_string()),
        );
    }

    let duration_secs = duration_secs(snapshot.duration_ms);
    let album = snapshot.album.as_deref().filter(|a| !a.is_empty());

    // 2. Try LiriQo first for native word/syllable-level sync across 8 providers.
    let mut liriqo_plain_fallback: Option<LyricRecord> = None;
    if let Ok(Some(record)) = liriqo
        .get_lyrics(&snapshot.title, &snapshot.artist, album, duration_secs)
        .await
    {
        if record.has_word_sync || record.liriqo_lines.is_some() || record.synced_lyrics.is_some() {
            cache.put(track_id, record.clone());
            return payload_from(track_id, &record, cache, "liriqo");
        }
        liriqo_plain_fallback = Some(record);
    }

    // 3. Exact LRCLIB signature lookup.
    match client
        .get_by_signature(&snapshot.title, &snapshot.artist, album, duration_secs)
        .await
    {
        Ok(record) => {
            cache.put(track_id, record.clone());
            return payload_from(track_id, &record, cache, "api:get");
        }
        Err(LrclibError::NotFound) => { /* fall through to search */ }
        Err(err) => return error_payload(track_id, &err),
    }

    // 3. Search fallback for feat./remaster/punctuation mismatches.
    let candidates = match client
        .search_v2(&snapshot.title, &snapshot.artist, album)
        .await
    {
        Ok(list) => list,
        Err(LrclibError::NotFound) => Vec::new(),
        Err(err) => return error_payload(track_id, &err),
    };
    let ranked = matching::rank(
        &snapshot.title,
        &snapshot.artist,
        album,
        snapshot.duration_ms,
        candidates,
    );

    let best = ranked.into_iter().find(|candidate| {
        candidate.score >= matching::MIN_ACCEPT_SCORE && !candidate.instrumental
    });

    if let Some(best) = best {
        return match client.get_by_id(best.id).await {
            Ok(record) => {
                cache.put(track_id, record.clone());
                payload_from(track_id, &record, cache, "api:search")
            }
            Err(err) => error_payload(track_id, &err),
        };
    }

    if let Some(record) = liriqo_plain_fallback {
        cache.put(track_id, record.clone());
        return payload_from(track_id, &record, cache, "liriqo");
    }

    // A deliberately cached miss avoids hammering LRCLIB for the same missing
    // track every few seconds.
    cache.mark_not_found(track_id);
    LyricPayload::for_state(
        track_id,
        LyricStateKind::NotFound,
        Some("No matching lyrics found on LRCLIB".to_string()),
    )
}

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
        record_id: Some(record.id),
        title: Some(record.track_name.clone()),
        artist: Some(record.artist_name.clone()),
        album: record.album_name.clone(),
        duration_ms: Some((record.duration * 1000.0).round() as u64),
        instrumental: record.instrumental,
        has_word_sync: record.has_word_sync,
        lines,
        plain_lyrics: record.plain_lyrics.clone(),
        synced_lyrics: record.synced_lyrics.clone(),
        offset_ms: cache.get_offset(track_id),
        source: source.to_string(),
        provider: record.provider.clone().or_else(|| Some("LRCLIB".to_string())),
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
