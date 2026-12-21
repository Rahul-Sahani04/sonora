//! Background detection loop support: sampling, snapshot diffing, dedupe.

use std::sync::{Arc, OnceLock, RwLock};
use std::time::Instant;

use crate::adapter::{to_snapshot, PlaybackAdapter};
use crate::models::{LyricPayload, PlaybackSnapshot, PlaybackStatus};

/// Monotonic origin for the backend clock. The frontend rebases this onto
/// `performance.now()` once at subscription time (see `playback_clock_anchor`).
static PROCESS_ORIGIN: OnceLock<Instant> = OnceLock::new();

pub fn process_origin() -> &'static Instant {
    PROCESS_ORIGIN.get_or_init(Instant::now)
}

pub fn monotonic_ms() -> u64 {
    process_origin().elapsed().as_millis() as u64
}

pub struct PlaybackManager {
    adapter: Arc<dyn PlaybackAdapter>,
    current: RwLock<Option<PlaybackSnapshot>>,
    lyrics: RwLock<Option<LyricPayload>>,
}

impl PlaybackManager {
    pub fn new(adapter: Arc<dyn PlaybackAdapter>) -> Self {
        Self {
            adapter,
            current: RwLock::new(None),
            lyrics: RwLock::new(None),
        }
    }

    /// Read the OS once and immediately stamp a monotonic capture time.
    pub async fn sample_snapshot(&self) -> PlaybackSnapshot {
        let sample = self.adapter.sample().await;
        to_snapshot(sample, monotonic_ms())
    }

    pub fn current(&self) -> Option<PlaybackSnapshot> {
        self.current.read().expect("snapshot lock poisoned").clone()
    }

    pub fn commit(&self, snapshot: PlaybackSnapshot) {
        let mut current = self.current.write().expect("snapshot lock poisoned");
        if current.as_ref().map(|s| &s.track_id) != Some(&snapshot.track_id) {
            *self.lyrics.write().expect("lyrics lock poisoned") = None;
        }
        *current = Some(snapshot);
    }

    pub fn current_lyrics(&self) -> Option<LyricPayload> {
        self.lyrics.read().expect("lyrics lock poisoned").clone()
    }

    pub fn store_lyrics(&self, payload: &LyricPayload) -> bool {
        let current = self.current.read().expect("snapshot lock poisoned");
        if current.as_ref().map(|s| &s.track_id) != Some(&payload.track_id) {
            return false;
        }
        let mut lyrics = self.lyrics.write().expect("lyrics lock poisoned");
        if lyrics.as_ref().is_some_and(|l| l.source == "manual") && payload.source != "manual" {
            return false;
        }
        *lyrics = Some(payload.clone());
        true
    }

    /// Emit on any meaningful change, and continuously while playing so the
    /// clock receives fresh anchors even between seek events.
    pub fn should_emit(&self, next: &PlaybackSnapshot) -> bool {
        let previous = self.current.read().expect("snapshot lock poisoned");
        let Some(previous) = previous.as_ref() else {
            return true;
        };

        if previous.track_id != next.track_id
            || previous.status != next.status
            || previous.is_playing != next.is_playing
        {
            return true;
        }

        // Compare against where uninterrupted playback would be now.
        if !next.is_playing {
            return next.position_ms != previous.position_ms;
        }
        let elapsed = next.captured_at_ms.saturating_sub(previous.captured_at_ms);
        let expected = previous.position_ms.saturating_add(elapsed);
        next.position_ms.abs_diff(expected) >= 500 || elapsed >= 750
    }

    pub fn is_meaningful(&self, snapshot: &PlaybackSnapshot) -> bool {
        !matches!(
            snapshot.status,
            PlaybackStatus::SpotifyNotRunning | PlaybackStatus::Stopped
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::adapter::stub::StubAdapter;

    fn snap(track: &str, pos: u64, playing: bool, status: PlaybackStatus, at: u64) -> PlaybackSnapshot {
        PlaybackSnapshot {
            spotify_id: None,
            track_id: crate::normalization::compute_track_id(track, "Mira Sol", 194_000),
            title: track.to_string(),
            artist: "Mira Sol".to_string(),
            album: None,
            duration_ms: 194_000,
            position_ms: pos,
            is_playing: playing,
            captured_at_ms: at,
            status,
            error_message: None,
        }
    }

    #[tokio::test]
    async fn emits_first_sample_and_on_track_change() {
        let manager = PlaybackManager::new(Arc::new(StubAdapter));
        let first = snap("Satellite Heart", 0, true, PlaybackStatus::Playing, 1000);
        assert!(manager.should_emit(&first));
        manager.commit(first.clone());

        assert!(!manager.should_emit(&first));
        let other = snap("Blue Hour", 0, true, PlaybackStatus::Playing, 1750);
        assert!(manager.should_emit(&other));
    }

    #[tokio::test]
    async fn emits_on_seek_and_pause() {
        let manager = PlaybackManager::new(Arc::new(StubAdapter));
        let playing = snap("Satellite Heart", 10_000, true, PlaybackStatus::Playing, 1000);
        manager.commit(playing.clone());

        let seek = snap("Satellite Heart", 60_000, true, PlaybackStatus::Playing, 1750);
        assert!(manager.should_emit(&seek));

        let paused = snap("Satellite Heart", 60_000, false, PlaybackStatus::Paused, 2500);
        assert!(manager.should_emit(&paused));
    }

    #[test]
    fn detects_seeks_before_heartbeat_and_rejects_old_lyrics() {
        let manager = PlaybackManager::new(Arc::new(StubAdapter));
        let first = snap("First", 10_000, true, PlaybackStatus::Playing, 1000);
        manager.commit(first.clone());
        for (position, emit) in [(10_250, false), (10_950, true), (9_500, true)] {
            let next = snap("First", position, true, PlaybackStatus::Playing, 1250);
            assert_eq!(manager.should_emit(&next), emit);
        }
        let paused = snap("Second", 1000, false, PlaybackStatus::Paused, 1500);
        manager.commit(paused);
        assert!(manager.should_emit(&snap("Second", 1100, false, PlaybackStatus::Paused, 1750)));
        let late = LyricPayload::for_state(&first.track_id, crate::models::LyricStateKind::Offline, None);
        assert!(!manager.store_lyrics(&late));
        assert!(manager.current_lyrics().is_none());
    }

    #[test]
    fn monotonic_ms_never_goes_backwards() {
        let a = monotonic_ms();
        let b = monotonic_ms();
        assert!(b >= a);
    }
}
