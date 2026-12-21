//! Windows adapter: reads the active Spotify media session through
//! Windows.System.Media.Controls (SMTC). No OAuth or Spotify SDK required.

use async_trait::async_trait;
use windows::core::Result as WinResult;
use windows::Media::Control::{
    GlobalSystemMediaTransportControlsSession,
    GlobalSystemMediaTransportControlsSessionManager,
    GlobalSystemMediaTransportControlsSessionPlaybackStatus,
};

use super::{AdapterSample, PlaybackAdapter};

#[derive(Debug, Default)]
pub struct WindowsAdapter;

#[async_trait]
impl PlaybackAdapter for WindowsAdapter {
    async fn sample(&self) -> AdapterSample {
        match sample_inner().await {
            Ok(sample) => sample,
            Err(err) => AdapterSample::not_found(Some(format!("SMTC error: {err}"))),
        }
    }
}

async fn sample_inner() -> WinResult<AdapterSample> {
    let session = find_spotify_session().await?;

    let is_playing = matches!(
        session.GetPlaybackInfo()?.PlaybackStatus()?,
        GlobalSystemMediaTransportControlsSessionPlaybackStatus::Playing
    );

    let props = session.TryGetMediaPropertiesAsync()?.await?;
    let title = props.Title()?.to_string();
    let artist = props.Artist()?.to_string();
    let album = match props.AlbumTitle() {
        Ok(value) => Some(value.to_string()).filter(|s| !s.is_empty()),
        Err(_) => None,
    };

    let timeline = session.GetTimelineProperties()?;
    let duration_ms = ticks_to_ms(timeline.EndTime()?.Duration);
    let position_ms = ticks_to_ms(timeline.Position()?.Duration).min(duration_ms);

    Ok(AdapterSample {
        found: true,
        spotify_id: None,
        title,
        artist,
        album,
        duration_ms,
        position_ms,
        is_playing,
        error: None,
    })
}

async fn find_spotify_session() -> WinResult<GlobalSystemMediaTransportControlsSession> {
    let manager = GlobalSystemMediaTransportControlsSessionManager::RequestAsync()?.await?;

    for session in manager.GetSessions()? {
        if let Ok(id) = session.SourceAppUserModelId() {
            if id.to_string().to_lowercase().contains("spotify") {
                return Ok(session);
            }
        }
    }

    // If Spotify is the only media session, the "current" one is still usable.
    manager.GetCurrentSession()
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
