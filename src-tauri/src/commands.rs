//! Tauri IPC commands. All OS/network/cache work happens here or in the poll
//! loop; the frontend only receives plain serializable snapshots and events.

use std::sync::Arc;

use tauri::{Emitter, State};

use crate::lrclib::{self, matching};
use crate::models::{AppState, LyricCandidate, LyricPayload, PlaybackSnapshot};
use crate::playback;

pub async fn resolve_lyrics(
    state: &Arc<AppState>,
    snapshot: &PlaybackSnapshot,
    allow_network: bool,
) -> LyricPayload {
    lrclib::resolve(&state.cache, &state.lrclib, &state.liriqo, snapshot, allow_network).await
}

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
    Ok(resolve_lyrics(&state, &snapshot, true).await)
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
    state.cache.put(&track_id, record.clone());
    state.cache.set_override(&track_id, record_id);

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
