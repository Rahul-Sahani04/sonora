//! SONORA desktop backend.
//!
//! Responsibilities (all in Rust, never in the WebGL render loop):
//!   * detect local Spotify playback without OAuth/login (`adapter`, `playback`)
//!   * call LRCLIB with identification + rate limiting (`lrclib::client`)
//!   * cache lyrics, offsets and manual overrides on disk (`lrclib::cache`)
//!   * emit structured `playback:update` / `lyrics:update` events to React.

pub mod adapter;
pub mod commands;
pub mod diagnostics;
pub mod liriqo;
pub mod lrclib;
pub mod models;
pub mod normalization;
pub mod playback;
mod timed;

use std::sync::Arc;
use std::time::Duration;

use adapter::create_adapter;
use liriqo::{LiriqoClient, LiriqoConfig};
use lrclib::{cache::LyricsCache, client::LrclibClient, LrclibConfig};
use models::{AppState, LyricStateKind};
use playback::PlaybackManager;
use tauri::{Emitter, Manager};

/// Spawn the background detection loop. It is the only writer of the current
/// snapshot; the frontend only ever reads through commands/events.
async fn spawn_playback_loop(app: tauri::AppHandle, state: Arc<AppState>) {
    let manager = Arc::clone(&state.playback);
    tokio::spawn(async move {
        let mut lookup: Option<tokio::task::JoinHandle<()>> = None;
        let mut tick = tokio::time::interval(Duration::from_millis(250));
        tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        loop {
            tick.tick().await;
            let snapshot = manager.sample_snapshot().await;
            if !manager.should_emit(&snapshot) {
                continue;
            }
            let changed = manager.current().map_or(true, |old| {
                old.track_id != snapshot.track_id
                    || matches!(old.status, models::PlaybackStatus::Playing | models::PlaybackStatus::Paused)
                        != matches!(snapshot.status, models::PlaybackStatus::Playing | models::PlaybackStatus::Paused)
            });
            manager.commit(snapshot.clone());

            // Emit first so the clock can snap immediately, then resolve lyrics
            // asynchronously (cache hit is instant, miss may hit the network).
            let _ = app.emit("playback:update", &snapshot);

            if !changed {
                continue;
            }
            if let Some(previous) = lookup.take() {
                previous.abort();
            }
            if matches!(
                snapshot.status,
                models::PlaybackStatus::AdOrUnknown
                    | models::PlaybackStatus::SpotifyNotRunning
                    | models::PlaybackStatus::Stopped
            ) {
                // A "no song" state needs no lookup. The frontend freezes the
                // clock from the status field; an ad is reported explicitly.
                if snapshot.status == models::PlaybackStatus::AdOrUnknown {
                    let payload = models::LyricPayload::for_state(
                        &snapshot.track_id,
                        LyricStateKind::AdOrNonSong,
                        None,
                    );
                    let _ = app.emit("lyrics:update", &payload);
                }
                continue;
            }

            let app = app.clone();
            let state = Arc::clone(&state);
            lookup = Some(tokio::spawn(async move {
                loop {
                    let payload = lrclib::resolve(&state, &snapshot, |early| {
                        if state.playback.store_lyrics(early) {
                            let _ = app.emit("lyrics:update", early);
                        }
                    }).await;
                    let usable = matches!(payload.state, LyricStateKind::Synced
                        | LyricStateKind::Unsynced | LyricStateKind::Instrumental);
                    if usable && state.playback.current_lyrics().as_ref() == Some(&payload) {
                        return;
                    }
                    if !state.playback.store_lyrics(&payload) {
                        return;
                    }
                    let _ = app.emit("lyrics:update", &payload);
                    let retry_secs = match payload.state {
                        LyricStateKind::Offline | LyricStateKind::Error => 60,
                        LyricStateKind::NotFound => 600,
                        _ => return,
                    };
                    tokio::time::sleep(Duration::from_secs(retry_secs)).await;
                }
            }));
        }
    });
}

pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let handle = app.handle().clone();
            let app_data = app.path().app_data_dir()?;
            std::fs::create_dir_all(&app_data)?;

            let cache = Arc::new(LyricsCache::open(app_data.join("lyrics-cache.json"))?);
            let client = Arc::new(
                LrclibClient::new(LrclibConfig::default())
                    .expect("valid LRCLIB client configuration"),
            );
            let liriqo = Arc::new(
                LiriqoClient::new(LiriqoConfig::default())
                    .expect("valid LiriQo client configuration"),
            );
            let playback = Arc::new(PlaybackManager::new(create_adapter()));

            let state = Arc::new(AppState {
                diagnostics: Arc::new(diagnostics::Diagnostics::open(app_data.join("lyric-diagnostics.json"))),
                playback,
                lrclib: client,
                timed_http: reqwest::Client::builder()
                    .user_agent(lrclib::DEFAULT_USER_AGENT)
                    .timeout(Duration::from_secs(6))
                    .build()?,
                liriqo,
                cache,
            });
            app.manage(Arc::clone(&state));

            tauri::async_runtime::spawn(spawn_playback_loop(handle, state));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::playback_current,
            commands::current_cover,
            commands::lyrics_current,
            commands::playback_clock_anchor,
            commands::lyrics_for_snapshot,
            commands::lyrics_candidates,
            commands::lyrics_select_candidate,
            commands::lyrics_set_offset,
            commands::lyrics_get_offset,
            commands::lyrics_clear_cache,
            diagnostics::export_diagnostics,
            diagnostics::clear_diagnostics,
            diagnostics::check_providers,
        ])
        .run(tauri::generate_context!())
        .expect("error while running SONORA");
}
