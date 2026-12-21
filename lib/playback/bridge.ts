/** Thin Tauri IPC adapter. Keeps React/UI code independent of the event names. */

import { invoke, isTauri } from '@tauri-apps/api/core'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import { activeLineIndex, PlaybackClock } from './clock'
import {
  EVENTS,
  EMPTY_LYRICS,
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
  let best = Infinity
  let offset = 0
  for (let i = 0; i < 3; i++) {
    const before = performance.now()
    const anchor = await invoke<number>('playback_clock_anchor')
    const after = performance.now()
    if (after - before < best) {
      best = after - before
      offset = (before + after) / 2 - anchor
    }
  }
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

  clock.setSampleHorizon(2250)
  await calibrateClock(clock)

  let current: PlaybackSnapshot | null = null
  let receivedLyrics = false
  let visible: LyricPayload | null = null
  let cancelUpgrade: (() => void) | undefined
  const acceptSnapshot = (next: PlaybackSnapshot) => {
    if (current && next.capturedAtMs < current.capturedAtMs) return
    if (current?.trackId !== next.trackId) {
      cancelUpgrade?.()
      visible = null
      receivedLyrics = false
      clock.setUserOffsetMs(0)
      handlers.onLyrics({ ...EMPTY_LYRICS, trackId: next.trackId })
    }
    current = next
    clock.ingest(next)
    handlers.onSnapshot(next)
  }
  const acceptLyrics = (payload: LyricPayload) => {
    if (payload.trackId !== current?.trackId) return
    receivedLyrics = true
    cancelUpgrade?.()
    const apply = () => {
      cancelUpgrade?.()
      cancelUpgrade = undefined
      visible = payload
      handlers.onLyrics({ ...payload, offsetMs: clock.getUserOffsetMs() })
    }
    clock.setUserOffsetMs(payload.offsetMs)
    // Replace a synced verse at the next incoming vocal onset. Plain text,
    // explicit selections, seeks and paused playback can switch immediately.
    if (visible?.state !== 'synced' || payload.state !== 'synced' ||
        payload.source === 'manual' || !current.isPlaying) return apply()
    const now = clock.songTimeMs()
    const line = activeLineIndex(payload.lines, now)
    const boundary = payload.lines[line + 1]?.timeMs
    if (line < 0 || boundary === undefined || now - payload.lines[line].timeMs < 80) return apply()
    let previous = now
    cancelUpgrade = clock.subscribe(time => {
      if (time >= boundary || !current?.isPlaying || time < previous || time - previous > 500) apply()
      previous = time
    })
  }

  const unlisteners: UnlistenFn[] = []
  try {
    unlisteners.push(await listen<LyricPayload>(EVENTS.lyricsUpdate, ({ payload }) => {
      acceptLyrics(payload)
    }))
    unlisteners.push(await listen<LyricOffsetEvent>(EVENTS.lyricsOffset, ({ payload }) => {
      if (payload.trackId !== current?.trackId) return
      clock.setUserOffsetMs(payload.offsetMs)
      handlers.onOffset(payload)
    }))
    unlisteners.push(await listen<PlaybackSnapshot>(EVENTS.playbackUpdate, ({ payload }) => {
      acceptSnapshot(payload)
    }))
    const initial = await readCurrentSnapshot()
    if (initial) acceptSnapshot(initial)
    if (!receivedLyrics) {
      const payload = await invoke<LyricPayload | null>('lyrics_current')
      if (payload && !receivedLyrics) acceptLyrics(payload)
    }
  } catch (error) {
    cancelUpgrade?.()
    unlisteners.forEach((unlisten) => unlisten())
    throw error
  }

  let detached = false
  const recover = async () => {
    if (document.hidden) return
    await calibrateClock(clock)
    const sample = await readCurrentSnapshot()
    if (sample && !detached) acceptSnapshot(sample)
  }
  document.addEventListener('visibilitychange', recover)
  return () => {
    document.removeEventListener('visibilitychange', recover)
    if (detached) return
    detached = true
    cancelUpgrade?.()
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
