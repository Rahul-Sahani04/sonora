# SONORA — Tauri 2 playback detector & LRCLIB client/cache

The Next.js UI is untouched. Tauri is added alongside it: `next build` produces
`out/`, and `tauri.conf.json` points `frontendDist` at `../out`. In dev, Tauri
loads `http://localhost:3000` while `pnpm dev` runs.

**No Spotify OAuth, token, Web API or login is used anywhere.** macOS reads the
local client through Apple Events; Windows reads the SMTC media session. All
OS access, HTTP, and caching stay in Rust; React receives only plain
serializable snapshots and events, so the WebGL render loop never does IO.

```
OS (Spotify) ─▶ PlaybackAdapter ─▶ PlaybackManager ─▶ emit "playback:update"
                                        │                    │
                                        │              PlaybackClock (TS)
                                        ▼                    │
                              lrclib::resolve  ◀─────────────┘ (track change)
                              ├─ cache (disk)        emit "lyrics:update"
                              └─ LrclibClient ──▶ https://lrclib.net
```

## Rust modules (`src-tauri/src/`)

| Module | Responsibility |
| --- | --- |
| `models.rs` | `PlaybackSnapshot` (camelCase on the wire), `PlaybackStatus`, `LyricPayload`, `LyricLine`, `WordCue`, `LyricCandidate`, LRCLIB wire shapes (`LyricRecord`, `LyricSummary`, `ApiErrorBody`), `AppState`. |
| `normalization.rs` | NFKD/diacritic folding, removal of `feat.`/remaster/parenthetical noise, token similarity, deterministic SHA-256 `track_id` from normalized title + artist + seconds. |
| `adapter/mod.rs` | `PlaybackAdapter` trait (`async_trait`), raw `AdapterSample`, `to_snapshot()` classification (`ad_or_unknown`, `spotify_not_running`, clamp position), platform factory. |
| `adapter/macos.rs` | `osascript` Apple Events query for title/artist/album/duration/player position/player state; timeouts and Automation errors become samples, never panics. |
| `adapter/windows.rs` | SMTC: `GlobalSystemMediaTransportControlsSessionManager` → Spotify session by `SourceAppUserModelId`, `TryGetMediaPropertiesAsync`, `GetTimelineProperties`, `PlaybackStatus`; 100 ns ticks → ms. |
| `adapter/stub.rs` | Compiles on any other target; reports `spotify_not_running`. |
| `playback.rs` | `PlaybackManager`: monotonic clock (`Instant` since process start), snapshot diffing (track/status/seek/heartbeat), dedupe. |
| `lrclib/client.rs` | `LrclibClient`: `User-Agent` identification, optional public `Lrclib-App-Id` (never `Lrclib-Api-Key`), serialized `RateLimiter`, `Retry-After` + ≤30% jitter on 429/503, status & `Content-Type` checks before JSON. |
| `lrclib/matching.rs` | Search candidate scoring (title/artist/album/duration), `MIN_ACCEPT_SCORE`, v2 summaries → UI candidates. |
| `lrclib/cache.rs` | `lyrics-cache.json`: records by track id, per-track `offset_ms`, manual candidate overrides, recent-404 misses; corrupt file recovery, atomic rename writes. |
| `lrclib/lrc.rs` | `[mm:ss.xx]` LRC parsing (incl. multiple tags per line), Lyricsfile YAML word timings, lyric state normalization. Word cues only when `hasWordSync`. |
| `lrclib/mod.rs` | Lookup orchestration: cache → `/api/get` → `/api/v2/search` + rank → `/api/get/{id}`, validation (`1..=3600` s), state mapping. |
| `commands.rs` | Tauri commands + `emit`; `resolve_lyrics` shared with the poll loop. |
| `lib.rs` / `main.rs` | Builder, state setup, 250 ms background poll loop, handlers. |

### Cargo.toml crates

| Crate | Why |
| --- | --- |
| `tauri` 2, `tauri-build` 2 | Desktop shell, events, commands, path helpers. |
| `serde`, `serde_json`, `serde_yaml` | IPC contracts and Lyricsfile YAML. |
| `tokio` (`rt-multi-thread`, `time`, `sync`, `process`, `macros`) | Poll loop, async gate, `osascript` timeout. |
| `reqwest` (`rustls-tls`, `json`, `gzip`; default features off) | HTTPS without system OpenSSL — important for cross-platform builds. |
| `async-trait` | Object-safe async `PlaybackAdapter`. |
| `thiserror`, `rand`, `sha2`, `unicode-normalization` | Typed errors, retry jitter, stable ids, normalization. |
| `windows` (Windows only: `Foundation`, `Media`, `Media_Control`, `System`, `Win32_*`) + `windows-future` | SMTC bindings and `IntoFuture` for `IAsyncOperation` (the `windows` crate disables `windows-future/std` by default). |
| `tempfile` (dev) | Isolated cache tests. |

## Frontend (`lib/playback/`)

| File | Purpose |
| --- | --- |
| `types.ts` | Exact TS mirror of the Rust contracts: `PlaybackSnapshot`, `PlaybackStatus`, `LyricPayload`, `LyricLine`, `WordCue`, `LyricCandidate`, `LyricState`, event names. |
| `clock.ts` | `PlaybackClock` — `positionMs + (now() - capturedAtMs) + userOffsetMs`, freeze on pause, snap on seek/skip/track change, clamp to duration; injectable `now()` for tests; `activeLineIndex`/`activeWordIndex`. |
| `normalize.ts` | Local mirror for scoring manual candidates; persisted ids stay authoritative in Rust. |
| `bridge.ts` | `listen` to `playback:update`, `lyrics:update`, `lyrics:offset`; rebase the Rust monotonic clock onto `performance.now()` once; invoke wrappers. Browser-safe via `isTauri()` (no-op outside Tauri). |
| `use-playback.ts` | React hook exposing snapshot, lyrics, throttled `songTimeMs`, candidates and actions. For the WebGL loop, read `clock.songTimeMs()` inside `requestAnimationFrame` instead of React state. |

### Commands / events

- Commands: `playback_current`, `lyrics_current`, `playback_clock_anchor`, `lyrics_for_snapshot`,
  `lyrics_candidates`, `lyrics_select_candidate`, `lyrics_set_offset`,
  `lyrics_get_offset`, `lyrics_clear_cache`.
- Events: `playback:update` (`PlaybackSnapshot`), `lyrics:update` (`LyricPayload`),
  `lyrics:offset` (`{ trackId, offsetMs }`).

`captured_at_ms` is a Rust monotonic clock (process start), while the browser
uses `performance.now()`. `calibrateClock()` samples `playback_clock_anchor`
twice at subscription time and stores the constant offset; both clocks tick at
the same rate, so interpolation stays accurate.

## macOS permissions

- Add `NSAppleEventsUsageDescription` (`src-tauri/Info.plist`, auto-detected by
  Tauri). The user must grant **Automation → SONORA → Spotify** once; denial is
  reported in `PlaybackSnapshot.errorMessage` and produces
  `spotify_not_running` rather than a crash.
- The AppleScript check uses `application "Spotify" is not running` before
  `tell`, so a missing Spotify is not launched by the probe.
- Hardened runtime: keep the Apple Events entitlement if you enable it; the
  capability is `com.apple.security.apple-events` for direct Apple Events.

## Windows dependencies

- `WebView2` runtime (standard Tauri requirement) and Windows 10+ SMTC.
- The `windows` crate features listed above + `windows-future` for async
  WinRT operations; no Spotify SDK, no token.
- `SourceAppUserModelId` is used to pick the Spotify session when other apps
  also publish media sessions. If Spotify is the only session, the current
  session is used as a fallback.

## Edge cases to test

1. Spotify closed / paused / stopped / track skipped; ad or podcast episodes
   (`ad_or_unknown`, no lookup).
2. Automation denied (macOS), WebView2 or SMTC unavailable (Windows).
3. Track titles with `feat.`, `(Remastered 2011)`, `[Live]`, diacritics,
   punctuation, and artist/title swaps — `/api/get` 404 must fall back to search.
4. Duration outside `1..=3600` s, and durations off by >2 s from LRCLIB's.
5. Instrumental records (`instrumental: true`), plain-only lyrics (`unsynced`),
   line-only LRC (must **not** invent word cues), and word-synced Lyricsfiles.
6. `429`/`503` with numeric `Retry-After`, jitter, retry exhaustion; plain-text
   edge/framework errors and non-JSON `Content-Type` must not be parsed as JSON.
7. Cache hit (instant), cached miss TTL, manual override persistence, per-track
   offset persistence, corrupt cache file recovery.
8. Clock: stale snapshots, seeks/skips, pause/resume, user offset beyond track
   bounds, long gaps between polls, and cross-clock calibration drift.

## Commands

```bash
pnpm test          # Vitest: normalization + PlaybackClock
pnpm test:rust     # 34 Rust tests: adapter, normalization, LRC, cache, matching, rate limit
pnpm tauri:dev     # Next dev server + Tauri window
pnpm build         # static export to out/
pnpm tauri:build   # signed/notarized as configured in tauri.conf.json
```

`LyricStudio` is now connected: it calls `usePlayback()`, renders `lyrics.lines`
from the Rust LRCLIB client, highlights using the interpolated `songTimeMs`, and
has no transport controls (play/pause/seek/next/prev/volume were removed).
The Star map theme animates word by word: `buildWordCues` distributes each
line's words across the time until the next line (or uses real Lyricsfile word
timings), and a sliding queue keeps only the last 5 words plus the current one,
with anime.js popping each incoming word. Run
`pnpm tauri:dev` with Spotify open to see live playback — no Spotify login.
Outside Tauri (plain `pnpm dev`) the stage shows a "Waiting for Spotify" state.

Note: Spotify's macOS AppleScript `duration` is in **milliseconds** on current
clients while `player position` is in seconds; the adapter handles both units.
