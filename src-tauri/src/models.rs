//! Shared contracts between the Rust backend and the React frontend.
//! Everything crossing IPC is `serde`-serializable with camelCase keys.

use std::sync::Arc;

use serde::{Deserialize, Serialize};

use crate::lrclib::{cache::LyricsCache, client::LrclibClient};
use crate::playback::PlaybackManager;

// ---------------------------------------------------------------------------
// Playback
// ---------------------------------------------------------------------------

/// The single source of truth for "what is playing". Emitted as
/// `playback:update` and returned by `playback_current`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaybackSnapshot {
    /// Deterministic key: normalize(title) | normalize(artist) | seconds.
    pub track_id: String,
    /// Original platform id for TTML lookups. Keep the local key for offsets.
    #[serde(default)]
    pub spotify_id: Option<String>,
    pub title: String,
    pub artist: String,
    pub album: Option<String>,
    pub duration_ms: u64,
    pub position_ms: u64,
    pub is_playing: bool,
    /// Monotonic milliseconds on the backend's clock (since process start).
    /// The frontend rebases this once onto `performance.now()` at subscription
    /// time via `playback_clock_anchor`.
    pub captured_at_ms: u64,
    pub status: PlaybackStatus,
    /// Diagnostic only (e.g. an Automation permission error). Additive field;
    /// the frontend ignores it when rendering.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error_message: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PlaybackStatus {
    Playing,
    Paused,
    Stopped,
    SpotifyNotRunning,
    AdOrUnknown,
}

impl PlaybackStatus {
    pub fn as_str(&self) -> &'static str {
        match self {
            PlaybackStatus::Playing => "playing",
            PlaybackStatus::Paused => "paused",
            PlaybackStatus::Stopped => "stopped",
            PlaybackStatus::SpotifyNotRunning => "spotify_not_running",
            PlaybackStatus::AdOrUnknown => "ad_or_unknown",
        }
    }
}

// ---------------------------------------------------------------------------
// Lyrics
// ---------------------------------------------------------------------------

/// Normalized UI state. Keeps the WebGL layer free of parsing decisions.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LyricStateKind {
    Loading,
    Synced,
    Unsynced,
    Instrumental,
    NotFound,
    Offline,
    AdOrNonSong,
    Error,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WordCue {
    pub text: String,
    pub start_ms: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub end_ms: Option<u64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LyricLine {
    pub time_ms: u64,
    pub text: String,
    /// Present only when the Lyricsfile actually carried word-level timings.
    /// Never synthesized from line-level `syncedLyrics`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub words: Option<Vec<WordCue>>,
}

/// Lightweight search result sent to the UI for manual candidate picking.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LyricCandidate {
    pub id: u64,
    pub track_name: String,
    pub artist_name: String,
    pub album_name: Option<String>,
    pub duration_ms: u64,
    pub instrumental: bool,
    pub has_word_sync: bool,
    pub has_plain_lyrics: Option<bool>,
    pub has_synced_lyrics: Option<bool>,
    pub has_lyricsfile: Option<bool>,
    /// Higher is better. Duration and metadata similarity.
    pub score: f64,
}

/// The complete lyrics payload consumed by the frontend.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LyricPayload {
    pub track_id: String,
    pub state: LyricStateKind,
    pub record_id: Option<u64>,
    pub title: Option<String>,
    pub artist: Option<String>,
    pub album: Option<String>,
    pub duration_ms: Option<u64>,
    pub instrumental: bool,
    pub has_word_sync: bool,
    pub lines: Vec<LyricLine>,
    pub plain_lyrics: Option<String>,
    pub synced_lyrics: Option<String>,
    /// Persisted per track; the frontend adds this in `PlaybackClock`.
    pub offset_ms: i64,
    /// "cache" | "api:get" | "api:search" | "liriqo" | "manual" | "none"
    pub source: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub provider: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
}

impl LyricPayload {
    pub fn for_state(
        track_id: &str,
        state: LyricStateKind,
        message: Option<String>,
    ) -> Self {
        Self {
            track_id: track_id.to_string(),
            state,
            record_id: None,
            title: None,
            artist: None,
            album: None,
            duration_ms: None,
            instrumental: false,
            has_word_sync: false,
            lines: Vec::new(),
            plain_lyrics: None,
            synced_lyrics: None,
            offset_ms: 0,
            source: "none".to_string(),
            provider: None,
            message,
        }
    }
}

// ---------------------------------------------------------------------------
// LRCLIB wire shapes
// ---------------------------------------------------------------------------

/// v1 record returned by `/api/get`, `/api/get/{id}` and `/api/search`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LyricRecord {
    pub id: u64,
    /// Backwards-compatible alias of `track_name` in the API.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    pub track_name: String,
    pub artist_name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub album_name: Option<String>,
    pub duration: f64,
    #[serde(default)]
    pub instrumental: bool,
    #[serde(default)]
    pub has_word_sync: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub plain_lyrics: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub synced_lyrics: Option<String>,
    /// Raw Lyricsfile YAML; every v1 record is guaranteed to include one.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lyricsfile: Option<String>,
    /// Pre-parsed lines from LiriQo (with native word/syllable timings when available).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub liriqo_lines: Option<Vec<LyricLine>>,
    /// Upstream lyric provider label (e.g. "Apple Music", "NetEase", "LRCLIB").
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub provider: Option<String>,
}

/// Beta `/api/v2/search` summary (no lyrics payloads).
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LyricSummary {
    pub id: u64,
    #[serde(default)]
    pub track_name: String,
    #[serde(default)]
    pub artist_name: String,
    #[serde(default)]
    pub album_name: Option<String>,
    #[serde(default)]
    pub duration: f64,
    #[serde(default)]
    pub instrumental: bool,
    #[serde(default)]
    pub has_word_sync: bool,
    #[serde(default)]
    pub has_plain_lyrics: bool,
    #[serde(default)]
    pub has_synced_lyrics: bool,
    #[serde(default)]
    pub has_lyricsfile: bool,
}

/// Structured API error body. Framework-level failures may be plain text,
/// so this is parsed defensively and never required.
#[derive(Debug, Clone, Default, Deserialize)]
pub struct ApiErrorBody {
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub message: Option<String>,
    #[serde(rename = "statusCode", default)]
    pub status_code: Option<u16>,
    #[serde(default)]
    pub scope: Option<String>,
}

// ---------------------------------------------------------------------------
// In-process state
// ---------------------------------------------------------------------------

pub struct AppState {
    pub diagnostics: Arc<crate::diagnostics::Diagnostics>,
    pub playback: Arc<PlaybackManager>,
    pub lrclib: Arc<LrclibClient>,
    pub timed_http: reqwest::Client,
    pub liriqo: Arc<crate::liriqo::LiriqoClient>,
    pub cache: Arc<LyricsCache>,
}
