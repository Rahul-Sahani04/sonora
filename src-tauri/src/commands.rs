//! Tauri IPC commands. All OS/network/cache work happens here or in the poll
//! loop; the frontend only receives plain serializable snapshots and events.

use std::sync::Arc;

use tauri::{Emitter, State};

use crate::lrclib::{self, matching};
use crate::models::{AppState, LyricCandidate, LyricPayload, PlaybackSnapshot};
use crate::playback;

#[tauri::command]
pub fn playback_current(state: State<'_, Arc<AppState>>) -> Option<PlaybackSnapshot> {
    state.playback.current()
}

// A newly attached window may have missed the one-time lyrics event.
#[tauri::command]
pub fn lyrics_current(state: State<'_, Arc<AppState>>) -> Option<LyricPayload> {
    let mut payload = state.playback.current_lyrics()?;
    payload.offset_ms = state.cache.get_offset(&payload.track_id);
    Some(payload)
}

/// Backend monotonic clock in ms since process start. The frontend subtracts
/// this from `performance.now()` once to rebase snapshot `captured_at_ms`.
#[tauri::command]
pub fn playback_clock_anchor() -> u64 {
    playback::monotonic_ms()
}

#[tauri::command]
pub async fn lyrics_for_snapshot(
    snapshot: PlaybackSnapshot,
    state: State<'_, Arc<AppState>>,
) -> Result<LyricPayload, String> {
    Ok(lrclib::resolve(&state, &snapshot, |_| {}).await)
}

#[tauri::command]
pub async fn lyrics_candidates(
    snapshot: PlaybackSnapshot,
    state: State<'_, Arc<AppState>>,
) -> Result<Vec<LyricCandidate>, String> {
    let album = snapshot.album.as_deref();
    let summaries = state
        .lrclib
        .search_v2(&snapshot.title, &snapshot.artist, album)
        .await
        .map_err(|err| err.to_string())?;
    Ok(matching::rank(
        &snapshot.title,
        &snapshot.artist,
        album,
        snapshot.duration_ms,
        summaries,
    ))
}

#[tauri::command]
pub async fn lyrics_select_candidate(
    track_id: String,
    record_id: u64,
    app: tauri::AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<LyricPayload, String> {
    let record = state
        .lrclib
        .get_by_id(record_id)
        .await
        .map_err(|err| err.to_string())?;
    state.cache.set_override(&track_id, record_id);
    state.cache.put(&track_id, record.clone());

    let payload = lrclib::payload_from(&track_id, &record, &state.cache, "manual");
    if state.playback.store_lyrics(&payload) {
        let _ = app.emit("lyrics:update", &payload);
    }
    Ok(payload)
}

#[tauri::command]
pub fn lyrics_set_offset(
    track_id: String,
    offset_ms: i64,
    app: tauri::AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<(), String> {
    let clamped = offset_ms.clamp(-60_000, 60_000);
    state.cache.set_offset(&track_id, clamped).map_err(|err| err.to_string())?;
    let _ = app.emit("lyrics:offset", &LyricOffsetEvent {
        track_id,
        offset_ms: clamped,
    });
    Ok(())
}

#[tauri::command]
pub fn lyrics_get_offset(
    track_id: String,
    state: State<'_, Arc<AppState>>,
) -> i64 {
    state.cache.get_offset(&track_id)
}

#[tauri::command]
pub fn lyrics_clear_cache(state: State<'_, Arc<AppState>>) -> Result<(), String> {
    state.cache.clear();
    Ok(())
}

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct LyricOffsetEvent {
    track_id: String,
    offset_ms: i64,
}

/// The webview receives only the current Spotify cover, never a general URL proxy.
#[tauri::command]
pub async fn current_cover(state: State<'_, Arc<AppState>>, track_id: String) -> Result<tauri::ipc::Response, ()> {
    let track = state.playback.current().filter(|t| t.track_id == track_id).ok_or(())?;
    #[cfg(target_os = "windows")]
    let image = tokio::time::timeout(
        std::time::Duration::from_secs(5),
        crate::adapter::windows::cover(&track.title, &track.artist),
    ).await.map_err(|_| ())?.ok_or(())?;
    #[cfg(not(target_os = "windows"))]
    let image = download_cover(&state, track.spotify_id.as_deref().ok_or(())?).await?;
    Ok(tauri::ipc::Response::new(image))
}

#[cfg(not(target_os = "windows"))]
async fn download_cover(state: &AppState, id: &str) -> Result<Vec<u8>, ()> {
    let url = crate::adapter::macos::cover_url(id).await.ok_or(())?;
    let mut response = state.timed_http.get(url).send().await.map_err(|_| ())?
        .error_for_status().map_err(|_| ())?;
    let mut image = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| ())? {
        if image.len() + chunk.len() > 5_000_000 { return Err(()); }
        image.extend_from_slice(&chunk);
    }
    Ok(image)
}
