//! macOS adapter: reads the local Spotify client through Apple Events.
//!
//! No OAuth, no Web API, no login. The only requirement is the macOS
//! Automation permission (`NSAppleEventsUsageDescription`, see Info.plist).
//! Permission denials surface as `AdapterSample.error` and the snapshot
//! becomes `spotify_not_running` instead of crashing the poll loop.

use std::time::Duration;

use async_trait::async_trait;
use tokio::process::Command;

use super::{AdapterSample, PlaybackAdapter};

const SEP: &str = "~~SONORA~~";

const SCRIPT: &str = r#"
if application "Spotify" is not running then return "NOT_RUNNING"
tell application "Spotify"
    set stateText to (player state) as text
    set titleText to (name of current track) as text
    set artistText to (artist of current track) as text
    set albumText to (album of current track) as text
    set durationText to (duration of current track) as text
    set trackUri to ""
    try
        set trackUri to (id of current track) as text
    end try
    set positionText to (player position) as text
    return stateText & "~~SONORA~~" & titleText & "~~SONORA~~" & artistText & "~~SONORA~~" & albumText & "~~SONORA~~" & durationText & "~~SONORA~~" & positionText & "~~SONORA~~" & trackUri
end tell
"#;

#[derive(Debug, Default)]
pub struct MacosAdapter;

#[async_trait]
impl PlaybackAdapter for MacosAdapter {
    async fn sample(&self) -> AdapterSample {
        let output = match tokio::time::timeout(
            Duration::from_secs(3),
            Command::new("osascript").kill_on_drop(true).arg("-e").arg(SCRIPT).output(),
        )
        .await
        {
            Ok(Ok(output)) => output,
            Ok(Err(err)) => {
                return AdapterSample::not_found(Some(format!("osascript failed: {err}")))
            }
            Err(_) => return AdapterSample::not_found(Some("osascript timed out".to_string())),
        };

        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
            let message = if stderr.contains("-1743") || stderr.to_lowercase().contains("not authorized") {
                "Automation permission denied for Spotify".to_string()
            } else if stderr.is_empty() {
                "Spotify returned no current track".to_string()
            } else {
                stderr
            };
            return AdapterSample::not_found(Some(message));
        }

        let text = String::from_utf8_lossy(&output.stdout).trim().to_string();
        if text == "NOT_RUNNING" || text.is_empty() {
            return AdapterSample::not_found(None::<String>);
        }

        parse_sample(&text)
    }
}

fn parse_sample(text: &str) -> AdapterSample {
    let parts: Vec<&str> = text.split(SEP).collect();
    if !(6..=7).contains(&parts.len()) {
        return AdapterSample::not_found(Some("unexpected AppleScript response".to_string()));
    }
    let is_playing = parts[0].trim().eq_ignore_ascii_case("playing");
    // Spotify's AppleScript `duration` is reported in milliseconds on modern
    // clients; older versions returned seconds. `player position` is seconds.
    let duration_ms = parse_duration_ms(parts[4]);
    let position_ms = parse_seconds_to_ms(parts[5]);

    AdapterSample {
        found: true,
        spotify_id: parts.get(6).map(|uri| uri.trim().trim_start_matches("spotify:track:"))
            .filter(|id| crate::timed::valid_id(id)).map(str::to_owned),
        title: parts[1].trim().to_string(),
        artist: parts[2].trim().to_string(),
        album: Some(parts[3].trim().to_string()),
        duration_ms,
        position_ms,
        is_playing,
        error: None,
    }
}

fn parse_seconds_to_ms(value: &str) -> u64 {
    value
        .trim()
        .parse::<f64>()
        .map(|seconds| (seconds * 1000.0).max(0.0).round() as u64)
        .unwrap_or(0)
}

fn parse_duration_ms(value: &str) -> u64 {
    let Ok(raw) = value.trim().parse::<f64>() else {
        return 0;
    };
    if raw <= 0.0 {
        return 0;
    }
    // 3600 s is the longest track LRCLIB accepts; larger numbers are ms.
    if raw > 3600.0 {
        raw.round() as u64
    } else {
        (raw * 1000.0).round() as u64
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_applescript_response() {
        let raw = format!("playing{SEP}Satellite Heart{SEP}Mira Sol{SEP}Soft Signals{SEP}194{SEP}18.42");
        let sample = parse_sample(&raw);
        assert!(sample.found);
        assert!(sample.is_playing);
        assert_eq!(sample.title, "Satellite Heart");
        assert_eq!(sample.artist, "Mira Sol");
        assert_eq!(sample.album.as_deref(), Some("Soft Signals"));
        assert_eq!(sample.duration_ms, 194_000);
        assert_eq!(sample.position_ms, 18_420);
    }

    #[test]
    fn rejects_malformed_response() {
        let sample = parse_sample("playing~~only-two");
        assert!(!sample.found);
        assert!(sample.error.is_some());
    }

    #[test]
    fn converts_seconds_and_spotify_milliseconds() {
        assert_eq!(parse_seconds_to_ms("3.25"), 3250);
        assert_eq!(parse_seconds_to_ms("nope"), 0);
        // Modern Spotify AppleScript reports duration as milliseconds.
        assert_eq!(parse_duration_ms("222610"), 222_610);
        // Older clients reported seconds.
        assert_eq!(parse_duration_ms("194"), 194_000);
        assert_eq!(parse_duration_ms("0"), 0);
    }
}

/// Read cover art on demand, outside the position poll. Check the URI in the
/// same Apple event script so a skip cannot attach another song's artwork.
pub async fn cover_url(spotify_id: &str) -> Option<reqwest::Url> {
    if !crate::timed::valid_id(spotify_id) {
        return None;
    }
    let script = r#"
if application "Spotify" is not running then return ""
tell application "Spotify"
    set song to current track
    return (id of song as text) & "~~SONORA~~" & (artwork url of song as text)
end tell
"#;
    let output = tokio::time::timeout(
        Duration::from_secs(3),
        Command::new("osascript").kill_on_drop(true).arg("-e").arg(script).output(),
    ).await.ok()?.ok()?;
    let text = std::str::from_utf8(&output.stdout).ok()?;
    let (id, url) = text.trim().split_once(SEP)?;
    if id.trim_start_matches("spotify:track:") != spotify_id {
        return None;
    }
    let url = reqwest::Url::parse(url).ok()?;
    let trusted = url.scheme() == "https"
        && matches!(url.host_str(), Some("i.scdn.co" | "image-cdn-ak.spotifycdn.com" | "image-cdn-fa.spotifycdn.com"));
    trusted.then_some(url)
}
