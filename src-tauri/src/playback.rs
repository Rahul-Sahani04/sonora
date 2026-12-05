//! Background detection loop support: sampling, snapshot diffing, dedupe.

use std::sync::{Arc, OnceLock, RwLock};
use std::time::Instant;

use crate::adapter::{to_snapshot, PlaybackAdapter};
use crate::models::{PlaybackSnapshot, PlaybackStatus};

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
}

impl PlaybackManager {
    pub fn new(adapter: Arc<dyn PlaybackAdapter>) -> Self {
        Self {
            adapter,
            current: RwLock::new(None),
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
        *self.current.write().expect("snapshot lock poisoned") = Some(snapshot);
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

        // Seek / skip: a big jump relative to the last known position.
        if next.position_ms.abs_diff(previous.position_ms) > 1_500 {
            return true;
        }

        // Normal playback: emit roughly once per poll tick (~750 ms).
        next.is_playing
            && next.captured_at_ms.saturating_sub(previous.captured_at_ms) >= 500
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
    fn monotonic_ms_never_goes_backwards() {
        let a = monotonic_ms();
        let b = monotonic_ms();
        assert!(b >= a);
    }
}
