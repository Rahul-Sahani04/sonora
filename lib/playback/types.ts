/**
 * Mirror of the Rust `PlaybackSnapshot` contract in `src-tauri/src/models.rs`.
 * All keys are camelCase: serde uses `rename_all = "camelCase"` on the wire.
 */
export type PlaybackStatus =
  | 'playing'
  | 'paused'
  | 'stopped'
  | 'spotify_not_running'
  | 'ad_or_unknown'

export interface PlaybackSnapshot {
  trackId: string
  spotifyId?: string | null
  title: string
  artist: string
  album: string | null
  durationMs: number
  positionMs: number
  isPlaying: boolean
  /** Backend monotonic ms; rebase with `playback_clock_anchor` once. */
  capturedAtMs: number
  status: PlaybackStatus
  errorMessage?: string | null
}

export type LyricState =
  | 'loading'
  | 'synced'
  | 'unsynced'
  | 'instrumental'
  | 'not_found'
  | 'offline'
  | 'ad_or_non_song'
  | 'error'

export interface WordCue {
  text: string
  startMs: number
  endMs?: number | null
}

export interface LyricLine {
  timeMs: number
  text: string
  /** Only present for genuine word-level timings from a Lyricsfile. */
  words?: WordCue[] | null
}

export interface LyricCandidate {
  id: number
  trackName: string
  artistName: string
  albumName: string | null
  durationMs: number
  instrumental: boolean
  hasWordSync: boolean
  hasPlainLyrics?: boolean | null
  hasSyncedLyrics?: boolean | null
  hasLyricsfile?: boolean | null
  /** Higher is better; combines normalized metadata and duration proximity. */
  score: number
}

export interface LyricPayload {
  trackId: string
  state: LyricState
  recordId: number | null
  title: string | null
  artist: string | null
  album: string | null
  durationMs: number | null
  instrumental: boolean
  hasWordSync: boolean
  lines: LyricLine[]
  plainLyrics: string | null
  syncedLyrics: string | null
  offsetMs: number
  /** cache | api:get | api:search | liriqo | amll | better | manual | none */
  source: string
  provider?: string | null
  message?: string | null
}

export interface LyricOffsetEvent {
  trackId: string
  offsetMs: number
}

export const EVENTS = {
  playbackUpdate: 'playback:update',
  lyricsUpdate: 'lyrics:update',
  lyricsOffset: 'lyrics:offset',
} as const

export const EMPTY_LYRICS: LyricPayload = {
  trackId: '',
  state: 'loading',
  recordId: null,
  title: null,
  artist: null,
  album: null,
  durationMs: null,
  instrumental: false,
  hasWordSync: false,
  lines: [],
  plainLyrics: null,
  syncedLyrics: null,
  offsetMs: 0,
  source: 'none',
  provider: null,
}
