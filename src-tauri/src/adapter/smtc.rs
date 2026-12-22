//! Convert sparse Windows media-session positions to poll-time samples.
use super::AdapterSample;

pub(super) fn is_spotify(id: &str) -> bool {
    let id = id.to_ascii_lowercase();
    let name = id.rsplit(['\\', '/']).next().unwrap_or_default();
    matches!(
        name,
        "spotify" | "spotify.exe" | "spotify.spotify" | "com.spotify.music" | "spotifymusic"
    ) || name.starts_with("spotifyab.spotifymusic")
        || name.starts_with("spotify.exe.")
}

// SMTC values are 100 ns ticks. Some sessions have a non-zero origin or
// expose only a seek range while their end time is being populated.
pub(super) fn media_times(start: i64, end: i64, position: i64, max_seek: i64) -> (u64, u64) {
    let relative = |ticks: i64| (ticks.saturating_sub(start).max(0) / 10_000) as u64;
    let duration = relative(if end > start { end } else { max_seek });
    (duration, relative(position).min(duration))
}

#[derive(Debug, Default)]
pub(super) struct Timeline {
    previous: Option<(AdapterSample, u64, u64)>,
}

impl Timeline {
    // Keep one missed heartbeat from tearing down the current lyric lookup.
    // Never advance the last successful capture time on an error.
    pub(super) fn interrupted(&mut self, now: u64, error: Option<String>) -> AdapterSample {
        if let Some((last, _, captured)) = &self.previous {
            let elapsed = now.saturating_sub(*captured);
            if elapsed <= 1500 {
                let mut held = last.clone();
                if held.is_playing {
                    held.position_ms = held
                        .position_ms
                        .saturating_add(elapsed)
                        .min(held.duration_ms);
                }
                return held;
            }
        }
        self.previous = None;
        AdapterSample::not_found(error)
    }

    pub(super) fn project(&mut self, sample: &mut AdapterSample, age_ms: Option<u64>, now: u64) {
        let raw = sample.position_ms;
        let previous = self.previous.as_ref().filter(|(last, _, _)| {
            last.title == sample.title
                && last.artist == sample.artist
                && last.duration_ms.abs_diff(sample.duration_ms) <= 100
        });
        // Track keys include whole seconds. Avoid changing keys when an end
        // time fluctuates by a few milliseconds across a second boundary.
        if let Some((last, _, _)) = previous {
            sample.duration_ms = last.duration_ms;
        }
        // Metadata and timeline can arrive separately during a track switch.
        // Do not add the previous track's elapsed time to the new position.
        let age_ms = age_ms.filter(|age| match (&self.previous, previous) {
            (Some((_, _, captured)), None) => *age <= now.saturating_sub(*captured),
            _ => true,
        });
        // Re-reading the same cached position must not reset the anchor.
        // Freeze on pause and exclude the paused interval on resume.
        let position = match previous {
            Some((last, last_raw, captured)) if *last_raw == raw => {
                let elapsed = if last.is_playing {
                    now.saturating_sub(*captured)
                } else {
                    0
                };
                last.position_ms.saturating_add(elapsed)
            }
            _ if sample.is_playing => {
                // Ignore invalid wall times or a timestamp left over from a
                // previous session. A changed position can be a real seek.
                let age = age_ms
                    .filter(|age| *age <= 10_000 && *age <= sample.duration_ms.saturating_sub(raw));
                raw.saturating_add(age.unwrap_or(0))
            }
            _ => raw,
        };
        sample.position_ms = position.min(sample.duration_ms);
        self.previous = Some((sample.clone(), raw, now));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn poll(
        clock: &mut Timeline,
        now: u64,
        raw: u64,
        age: Option<u64>,
        playing: bool,
        title: &str,
    ) -> u64 {
        let mut sample = AdapterSample {
            found: true,
            title: title.into(),
            position_ms: raw,
            duration_ms: 60_000,
            is_playing: playing,
            ..Default::default()
        };
        clock.project(&mut sample, age, now);
        sample.position_ms
    }

    #[test]
    fn sparse_windows_reports_do_not_replay_lyrics() {
        let mut t = Timeline::default();
        for now in (0..=5000).step_by(250) {
            let raw = 10_000 + now / 2000 * 2000;
            assert_eq!(
                poll(&mut t, now, raw, Some(now % 2000 + 125), true, "A"),
                10_125 + now
            );
        }
    }

    #[test]
    fn handles_missing_timestamps_pause_resume_seeks_and_track_change() {
        let mut t = Timeline::default();
        assert_eq!(poll(&mut t, 0, 5000, None, true, "A"), 5000);
        assert_eq!(poll(&mut t, 750, 5000, None, true, "A"), 5750);
        assert_eq!(poll(&mut t, 1000, 5000, None, false, "A"), 6000);
        assert_eq!(poll(&mut t, 4000, 5000, None, false, "A"), 6000);
        assert_eq!(poll(&mut t, 5000, 5000, Some(5000), true, "A"), 6000);
        assert_eq!(poll(&mut t, 5250, 1000, Some(25), true, "A"), 1025);
        assert_eq!(poll(&mut t, 5500, 20000, Some(0), true, "A"), 20000);
        assert_eq!(poll(&mut t, 6500, 20000, None, true, "B"), 20000);
    }

    #[test]
    fn spotify_session_identity_and_relative_times() {
        assert!(is_spotify(r"C:\Apps\Spotify.exe"));
        assert!(is_spotify("SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify"));
        assert!(!is_spotify("Chrome.exe"));
        assert!(!is_spotify("NotSpotify.exe"));
        assert_eq!(
            media_times(10_000_000, 0, 15_000_000, 30_000_000),
            (2000, 500)
        );
        assert_eq!(media_times(10_000_000, 30_000_000, 5, 0), (2000, 0));
    }

    #[test]
    fn interruptions_expire_and_do_not_reset_the_song() {
        let mut t = Timeline::default();
        assert_eq!(poll(&mut t, 0, 1000, Some(30000), true, "A"), 1000);
        assert_eq!(t.interrupted(250, None).position_ms, 1250);
        assert_eq!(t.interrupted(500, None).position_ms, 1500);
        assert_eq!(poll(&mut t, 750, 1000, None, true, "A"), 1750);
        assert_eq!(poll(&mut t, 1000, 2000, None, false, "A"), 2000);
        assert_eq!(t.interrupted(2250, None).position_ms, 2000);
        assert!(!t.interrupted(2750, None).found);
        assert_eq!(poll(&mut t, 3000, 2000, None, true, "A"), 2000);
    }

    #[test]
    fn duration_jitter_preserves_track_key_and_new_track_ignores_old_timestamp() {
        let mut t = Timeline::default();
        poll(&mut t, 0, 5000, None, true, "A");
        let mut sample = AdapterSample {
            title: "A".into(),
            duration_ms: 59_999,
            position_ms: 5000,
            found: true,
            is_playing: true,
            ..Default::default()
        };
        t.project(&mut sample, None, 750);
        assert_eq!((sample.duration_ms, sample.position_ms), (60_000, 5750));
        assert_eq!(poll(&mut t, 1000, 0, Some(3000), true, "B"), 0);
    }
}
