import type { PlaybackSnapshot } from './types'

export type SnapReason = 'initial' | 'track' | 'seek' | 'resume' | 'none'

export interface IngestResult {
  snapped: boolean
  reason: SnapReason
  songTimeMs: number
}

export interface PlaybackClockOptions {
  /** Injectable time source. Defaults to `performance.now()`. */
  now?: () => number
  /** Difference between `performance.now()` and the Rust monotonic clock. */
  clockOffsetMs?: number
  /** Position delta above which a new snapshot is treated as a seek. */
  seekSnapThresholdMs?: number
}

/**
 * Interpolates song time between sparse backend snapshots:
 *
 *   songTimeMs = positionMs + (now() - capturedAtMs) + userOffsetMs
 *
 * Freezes while paused/stopped and snaps immediately on seeks, skips and
 * track changes. It never touches the network or React state, so a WebGL
 * render loop can poll `songTimeMs()` at frame rate without re-rendering.
 */
export class PlaybackClock {
  private snapshot: PlaybackSnapshot | null = null
  private readonly now: () => number
  private readonly seekSnapThresholdMs: number
  private clockOffsetMs: number
  private userOffsetMs = 0
  private globalOffsetMs = 0
  private anchorMs = 0
  private frozenMs: number | null = null

  constructor(options: PlaybackClockOptions = {}) {
    this.now = options.now ?? (() => performance.now())
    this.clockOffsetMs = options.clockOffsetMs ?? 0
    this.seekSnapThresholdMs = options.seekSnapThresholdMs ?? 2000
  }

  /** Feed a fresh snapshot. Returns whether the clock snapped. */
  ingest(snapshot: PlaybackSnapshot): IngestResult {
    const previous = this.snapshot
    const previousSongTime = previous ? this.songTimeMs() : null
    const trackChanged = !previous || previous.trackId !== snapshot.trackId
    const seeked =
      !trackChanged &&
      previous !== null &&
      previousSongTime !== null &&
      Math.abs(
        snapshot.positionMs - (previousSongTime - this.userOffsetMs - this.globalOffsetMs),
      ) > this.seekSnapThresholdMs
    const resumed = Boolean(previous && !previous.isPlaying && snapshot.isPlaying)

    this.snapshot = snapshot
    this.anchorMs = snapshot.capturedAtMs + this.clockOffsetMs
    this.frozenMs = snapshot.isPlaying && snapshot.status === 'playing'
      ? null
      : snapshot.positionMs

    const reason: SnapReason = trackChanged
      ? 'initial'
      : seeked
        ? 'seek'
        : resumed
          ? 'resume'
          : 'none'

    return { snapped: reason !== 'none', reason, songTimeMs: this.songTimeMs() }
  }

  /** Current interpolated position in ms, clamped to the track duration. */
  songTimeMs(): number {
    const snapshot = this.snapshot
    if (!snapshot) return 0

    const base = this.frozenMs !== null
      ? this.frozenMs
      : snapshot.positionMs + (this.now() - this.anchorMs)

    const withOffset = base + this.userOffsetMs + this.globalOffsetMs
    return Math.min(Math.max(withOffset, 0), Math.max(snapshot.durationMs, 0))
  }

  /** User lyric offset in ms. Applies immediately, even while paused. */
  setUserOffsetMs(offsetMs: number): void {
    this.userOffsetMs = Number.isFinite(offsetMs) ? offsetMs : 0
  }

  getUserOffsetMs(): number {
    return this.userOffsetMs
  }

  /** Global audio-latency compensation in ms (negative delays lyrics). */
  setGlobalOffsetMs(offsetMs: number): void {
    this.globalOffsetMs = Number.isFinite(offsetMs) ? offsetMs : 0
  }

  getGlobalOffsetMs(): number {
    return this.globalOffsetMs
  }

  /** Calibration from `playback_clock_anchor`. */
  setClockOffsetMs(offsetMs: number): void {
    this.clockOffsetMs = offsetMs
    if (this.snapshot) {
      this.anchorMs = this.snapshot.capturedAtMs + offsetMs
    }
  }

  getSnapshot(): PlaybackSnapshot | null {
    return this.snapshot
  }

  reset(): void {
    this.snapshot = null
    this.frozenMs = null
    this.anchorMs = 0
    this.userOffsetMs = 0
  }
}

/** Index of the last line whose timestamp is <= `timeMs` (-1 before line one). */
export function activeLineIndex(lines: { timeMs: number }[], timeMs: number): number {
  let index = -1
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].timeMs <= timeMs) index = i
    else break
  }
  return index
}

/** Index of the last word cue active at `timeMs` within a line. */
export function activeWordIndex(words: { startMs: number }[], timeMs: number): number {
  let index = -1
  for (let i = 0; i < words.length; i += 1) {
    if (words[i].startMs <= timeMs) index = i
    else break
  }
  return index
}
