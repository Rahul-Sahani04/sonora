//! Windows adapter: reads the active Spotify media session through
//! Windows.System.Media.Controls (SMTC). No OAuth or Spotify SDK required.

use async_trait::async_trait;
use windows::core::Result as WinResult;
use windows::Media::Control::{
    GlobalSystemMediaTransportControlsSession, GlobalSystemMediaTransportControlsSessionManager,
    GlobalSystemMediaTransportControlsSessionPlaybackStatus as Status,
};

use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use super::{
    smtc::{is_spotify, media_times, Timeline},
    AdapterSample, PlaybackAdapter,
};

#[derive(Debug, Default)]
pub struct WindowsAdapter {
    timeline: Mutex<Timeline>,
}

#[async_trait]
impl PlaybackAdapter for WindowsAdapter {
    async fn sample(&self) -> AdapterSample {
        let result = tokio::time::timeout(Duration::from_millis(1250), sample_inner()).await;
        let now = crate::playback::monotonic_ms();
        let mut timeline = self.timeline.lock().expect("SMTC timeline lock poisoned");
        match result {
            Ok(Ok(Some((mut sample, age_ms)))) => {
                timeline.project(&mut sample, age_ms, now);
                sample
            }
            Ok(Ok(None)) => timeline.interrupted(now, None),
            Ok(Err(err)) => timeline.interrupted(now, Some(format!("SMTC error: {err}"))),
            Err(_) => timeline.interrupted(now, Some("SMTC read timed out".into())),
        }
    }
}

async fn sample_inner() -> WinResult<Option<(AdapterSample, Option<u64>)>> {
    let Some(session) = find_spotify_session().await? else {
        return Ok(None);
    };

    let props = session.TryGetMediaPropertiesAsync()?.await?;
    let title = props.Title()?.to_string();
    let mut artist = props.Artist()?.to_string();
    if artist.trim().is_empty() {
        if let Ok(album_artist) = props.AlbumArtist() {
            artist = album_artist.to_string();
        }
    }
    let album = match props.AlbumTitle() {
        Ok(value) => Some(value.to_string()).filter(|s| !s.is_empty()),
        Err(_) => None,
    };

    let status = session.GetPlaybackInfo()?.PlaybackStatus()?;
    if !matches!(status, Status::Playing | Status::Paused) {
        return Ok(None);
    }
    let is_playing = status == Status::Playing;
    let timeline = session.GetTimelineProperties()?;
    let (duration_ms, position_ms) = media_times(
        timeline.StartTime()?.Duration,
        timeline.EndTime()?.Duration,
        timeline.Position()?.Duration,
        timeline
            .MaxSeekTime()
            .map(|time| time.Duration)
            .unwrap_or(0),
    );
    if title.trim().is_empty() || duration_ms == 0 {
        return Ok(None);
    }

    // SMTC reports the position at LastUpdatedTime, not at poll time.
    // WinRT DateTime counts 100 ns ticks since 1601, UTC.
    let age_ms = timeline.LastUpdatedTime().ok().and_then(|stamp| {
        let updated = ticks_to_ms(stamp.UniversalTime).checked_sub(11_644_473_600_000)?;
        let now = SystemTime::now().duration_since(UNIX_EPOCH).ok()?;
        (now.as_millis() as u64).checked_sub(updated)
    });

    Ok(Some((
        AdapterSample {
            found: true,
            spotify_id: None,
            title,
            artist,
            album,
            duration_ms,
            position_ms,
            is_playing,
            error: None,
        },
        age_ms,
    )))
}

async fn find_spotify_session() -> WinResult<Option<GlobalSystemMediaTransportControlsSession>> {
    let manager = GlobalSystemMediaTransportControlsSessionManager::RequestAsync()?.await?;
    let mut paused = None;
    for session in manager.GetSessions()? {
        let Ok(id) = session.SourceAppUserModelId() else {
            continue;
        };
        if !is_spotify(&id.to_string()) {
            continue;
        }
        match session
            .GetPlaybackInfo()
            .and_then(|info| info.PlaybackStatus())
        {
            Ok(Status::Playing) => return Ok(Some(session)),
            Ok(Status::Paused) => paused = Some(session),
            _ => continue,
        }
    }
    // The system-wide current session can belong to a browser or another player.
    Ok(paused)
}

/// Windows `TimeSpan.Duration` is in 100-nanosecond ticks.
fn ticks_to_ms(ticks: i64) -> u64 {
    (ticks.max(0) / 10_000) as u64
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn converts_100ns_ticks_to_ms() {
        assert_eq!(ticks_to_ms(10_000), 1);
        assert_eq!(ticks_to_ms(194_000_000), 19_400);
        assert_eq!(ticks_to_ms(-1), 0);
    }
}
