//! OS playback adapters. No Spotify OAuth, token, or network login is used:
//! macOS reads the local client through Apple Events (osascript); Windows
//! reads the SMTC media session. Both degrade to a `not found` sample.

pub mod macos;
pub mod stub;
#[cfg(any(target_os = "windows", test))]
mod smtc;
#[cfg(target_os = "windows")]
pub mod windows;

use std::sync::Arc;

use async_trait::async_trait;

use crate::models::{PlaybackSnapshot, PlaybackStatus};
use crate::normalization::compute_track_id;

/// Raw sample from an OS adapter, before snapshot derivation.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct AdapterSample {
    pub found: bool,
    pub spotify_id: Option<String>,
    pub title: String,
    pub artist: String,
    pub album: Option<String>,
    pub duration_ms: u64,
    pub position_ms: u64,
    pub is_playing: bool,
    /// Permission/Automation/session errors are reported, never thrown.
    pub error: Option<String>,
}

impl AdapterSample {
    pub fn not_found(error: impl Into<Option<String>>) -> Self {
        Self {
            found: false,
            error: error.into(),
            ..Default::default()
        }
    }
}

#[async_trait]
pub trait PlaybackAdapter: Send + Sync {
    async fn sample(&self) -> AdapterSample;
}

/// Convert an adapter sample into the unified snapshot contract.
/// A monotonic capture time is taken here, immediately after the read.
pub fn to_snapshot(sample: AdapterSample, captured_at_ms: u64) -> PlaybackSnapshot {
    let title = sample.title.trim().to_string();
    let artist = sample.artist.trim().to_string();
    let empty = title.is_empty() && artist.is_empty();

    let status = if !sample.found {
        PlaybackStatus::SpotifyNotRunning
    } else if is_ad_or_unknown(&title, &artist) || sample.duration_ms == 0 || empty {
        PlaybackStatus::AdOrUnknown
    } else if sample.is_playing {
        PlaybackStatus::Playing
    } else {
        PlaybackStatus::Paused
    };

    PlaybackSnapshot {
        spotify_id: sample.spotify_id,
        track_id: compute_track_id(&title, &artist, sample.duration_ms),
        title,
        artist,
        album: sample.album.filter(|a| !a.is_empty()),
        duration_ms: sample.duration_ms,
        position_ms: sample.position_ms.min(sample.duration_ms),
        is_playing: status == PlaybackStatus::Playing,
        captured_at_ms,
        status,
        error_message: sample.error,
    }
}

fn is_ad_or_unknown(title: &str, artist: &str) -> bool {
    let t = title.to_lowercase();
    let a = artist.to_lowercase();
    a == "spotify"
        || t == "advertisement"
        || t == "ad"
        || t.starts_with("advertisement:")
}

/// Platform factory. Stub on unsupported targets; always compiles.
pub fn create_adapter() -> Arc<dyn PlaybackAdapter> {
    #[cfg(target_os = "macos")]
    {
        Arc::new(macos::MacosAdapter::default())
    }
    #[cfg(target_os = "windows")]
    {
        Arc::new(windows::WindowsAdapter::default())
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        Arc::new(stub::StubAdapter::default())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sample_becomes_playing_snapshot() {
        let sample = AdapterSample {
            found: true,
            spotify_id: None,
            title: "Satellite Heart".into(),
            artist: "Mira Sol".into(),
            album: Some("Soft Signals".into()),
            duration_ms: 194_000,
            position_ms: 18_400,
            is_playing: true,
            error: None,
        };
        let snap = to_snapshot(sample, 1234);
        assert_eq!(snap.status, PlaybackStatus::Playing);
        assert!(snap.is_playing);
        assert_eq!(snap.album.as_deref(), Some("Soft Signals"));
        assert_eq!(snap.position_ms, 18_400);
        assert_eq!(snap.captured_at_ms, 1234);
    }

    #[test]
    fn ad_and_missing_spotify_are_classified() {
        let ad = AdapterSample {
            found: true,
            title: "Advertisement".into(),
            artist: "Spotify".into(),
            duration_ms: 30_000,
            ..Default::default()
        };
        assert_eq!(to_snapshot(ad, 0).status, PlaybackStatus::AdOrUnknown);

        let missing = AdapterSample::not_found(Some("not running".to_string()));
        let snap = to_snapshot(missing, 0);
        assert_eq!(snap.status, PlaybackStatus::SpotifyNotRunning);
        assert_eq!(snap.error_message.as_deref(), Some("not running"));
    }

    #[test]
    fn position_is_clamped_to_duration() {
        let sample = AdapterSample {
            found: true,
            title: "x".into(),
            artist: "y".into(),
            duration_ms: 1000,
            position_ms: 5000,
            is_playing: false,
            ..Default::default()
        };
        assert_eq!(to_snapshot(sample, 0).position_ms, 1000);
    }
}
