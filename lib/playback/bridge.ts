/** Thin Tauri IPC adapter. Keeps React/UI code independent of the event names. */

import { invoke, isTauri } from '@tauri-apps/api/core'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import { PlaybackClock } from './clock'
import {
  EVENTS,
  type LyricCandidate,
  type LyricOffsetEvent,
  type LyricPayload,
  type PlaybackSnapshot,
} from './types'

/**
 * Snapshot `capturedAtMs` is a Rust monotonic clock (process start) while the
 * frontend interpolates with `performance.now()`. Measure the constant offset
 * once; both clocks tick at the same rate so the offset stays valid.
 */
export async function calibrateClock(clock: PlaybackClock): Promise<number | null> {
  if (!isTauri()) return null
  const first = await invoke<number>('playback_clock_anchor')
  const afterFirst = performance.now()
  const second = await invoke<number>('playback_clock_anchor')
  const afterSecond = performance.now()
  // Midpoints cancel most of the IPC round-trip latency.
  const localMid = (afterFirst + afterSecond) / 2
  const rustMid = (first + second) / 2
  const offset = localMid - rustMid
  clock.setClockOffsetMs(offset)
  return offset
}

export async function readCurrentSnapshot(): Promise<PlaybackSnapshot | null> {
  if (!isTauri()) return null
  return invoke<PlaybackSnapshot | null>('playback_current')
}

export interface PlaybackHandlers {
  onSnapshot(snapshot: PlaybackSnapshot): void
  onLyrics(lyrics: LyricPayload): void
  onOffset(event: LyricOffsetEvent): void
}

/** Subscribe to backend events. Returns an idempotent unsubscribe function. */
export async function attachPlayback(
  clock: PlaybackClock,
  handlers: PlaybackHandlers,
): Promise<() => void> {
  if (!isTauri()) return () => {}

  await calibrateClock(clock)

  const initial = await readCurrentSnapshot()
  if (initial) {
    clock.ingest(initial)
    handlers.onSnapshot(initial)
  }

  const unlisteners: UnlistenFn[] = []
  unlisteners.push(
    await listen<PlaybackSnapshot>(EVENTS.playbackUpdate, (event) => {
      clock.ingest(event.payload)
      handlers.onSnapshot(event.payload)
    }),
    await listen<LyricPayload>(EVENTS.lyricsUpdate, (event) => {
      clock.setUserOffsetMs(event.payload.offsetMs ?? 0)
      handlers.onLyrics(event.payload)
    }),
    await listen<LyricOffsetEvent>(EVENTS.lyricsOffset, (event) => {
      clock.setUserOffsetMs(event.payload.offsetMs)
      handlers.onOffset(event.payload)
    }),
  )

  let detached = false
  return () => {
    if (detached) return
    detached = true
    unlisteners.forEach((unlisten) => unlisten())
  }
}

export async function fetchLyrics(snapshot: PlaybackSnapshot): Promise<LyricPayload | null> {
  if (!isTauri()) return null
  return invoke<LyricPayload>('lyrics_for_snapshot', { snapshot })
}

export async function fetchCandidates(snapshot: PlaybackSnapshot): Promise<LyricCandidate[]> {
  if (!isTauri()) return []
  return invoke<LyricCandidate[]>('lyrics_candidates', { snapshot })
}

export async function selectCandidate(
  trackId: string,
  recordId: number,
): Promise<LyricPayload | null> {
  if (!isTauri()) return null
  return invoke<LyricPayload>('lyrics_select_candidate', { trackId, recordId })
}

export async function persistOffset(trackId: string, offsetMs: number): Promise<void> {
  if (!isTauri()) return
  await invoke('lyrics_set_offset', { trackId, offsetMs })
}

export async function clearLyricsCache(): Promise<void> {
  if (!isTauri()) return
  await invoke('lyrics_clear_cache')
}
