import type { PlaybackSnapshot } from './types'

export type FrameLimit = 60 | 120 | 'uncapped'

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
  private listeners = new Set<(time: number, frame: number) => void>()
  private frame = 0
  private rate = 1
  private loop = false
  private horizon = Infinity

  private frameInterval = 0
  private nextFrame: number | null = null

  setFrameLimit(limit: FrameLimit) {
    this.frameInterval = limit === 'uncapped' ? 0 : 1000 / limit
    this.nextFrame = null
  }

  /** One sample per accepted display frame, shared by the DOM, background and UI. */
  subscribe(listener: (time: number, frame: number) => void) {
    this.listeners.add(listener)
    if (!this.frame) this.frame = requestAnimationFrame(this.tick)
    return () => {
      this.listeners.delete(listener)
      if (!this.listeners.size) {
        cancelAnimationFrame(this.frame)
        this.frame = 0
        this.nextFrame = null
      }
    }
  }

  private tick = (frame: number) => {
    this.frame = requestAnimationFrame(this.tick)
    if (this.frameInterval) {
      // Carry fractional deadlines across refreshes (e.g. 60 on 144 Hz).
      // Allow for rounded rAF timestamps and discard backlog after stalls.
      const due = this.nextFrame ?? frame
      if (frame + .5 < due) return
      this.nextFrame = (frame - due >= this.frameInterval ? frame : due) + this.frameInterval
    }
    const time = this.songTimeMs()
    for (const listener of this.listeners) listener(time, frame)
  }

  /** Stop extrapolating after missed desktop heartbeats. */
  setSampleHorizon(ms: number) {
    this.horizon = ms
  }

  /** Local, silent preview transport. Explicit scrubs bypass drift correction. */
  preview(sample: PlaybackSnapshot, positionMs: number, playing: boolean, rate = 1) {
    this.loop = true
    this.rate = rate
    this.anchorMs = this.now()
    this.slewOffsetMs = 0
    this.frozenMs = playing ? null : positionMs
    this.snapshot = { ...sample, positionMs, capturedAtMs: this.anchorMs,
      isPlaying: playing, status: playing ? 'playing' : 'paused' }
    return this.snapshot
  }

  private snapshot: PlaybackSnapshot | null = null
  private readonly now: () => number
  private readonly seekSnapThresholdMs: number
  private clockOffsetMs: number
  private userOffsetMs = 0
  private globalOffsetMs = 0
  private anchorMs = 0
  private frozenMs: number | null = null
  // Sub-seek snapshot corrections are slewed instead of stepped: the Rust
  // side polls Spotify every ~250 ms and each sample lands with a few
  // hundred ms of jitter (AppleScript latency, coarse position reads).
  // Hard-replacing the anchor on every sample made the playhead — and
  // therefore every lyric cue — jump backwards/forwards on each poll.
  // `slewOffsetMs` is the correction still owed at ingest time; it decays
  // smoothly to zero so the playhead converges instead of teleporting.
  private slewOffsetMs = 0
  private slewStartMs = 0
  private slewDurationMs = 0

  constructor(options: PlaybackClockOptions = {}) {
    this.now = options.now ?? (() => performance.now())
    this.clockOffsetMs = options.clockOffsetMs ?? 0
    this.seekSnapThresholdMs = options.seekSnapThresholdMs ?? 500
  }

  /** Feed a fresh snapshot. Returns whether the clock snapped. */
  ingest(snapshot: PlaybackSnapshot): IngestResult {
    const previous = this.snapshot
    const nowMs = this.now()
    const trackChanged = !previous || previous.trackId !== snapshot.trackId
    if (trackChanged && previous) this.userOffsetMs = 0
    const moving = snapshot.isPlaying && snapshot.status === 'playing'
    const age = nowMs - (snapshot.capturedAtMs + this.clockOffsetMs)
    const newBaseMs = snapshot.positionMs + (moving ? Math.min(age, this.horizon) : 0)
    const driftMs = trackChanged ? 0 : newBaseMs - this.positionMs(nowMs)
    const stale = nowMs - this.anchorMs >= this.horizon
    this.rate = 1
    this.loop = false
    const seeked = !trackChanged && Math.abs(driftMs) >= this.seekSnapThresholdMs
    const resumed = Boolean(previous && !previous.isPlaying && snapshot.isPlaying)

    this.snapshot = snapshot
    this.anchorMs = snapshot.capturedAtMs + this.clockOffsetMs
    this.frozenMs = snapshot.isPlaying && snapshot.status === 'playing'
      ? null
      : snapshot.positionMs

    if (stale || trackChanged || seeked || resumed || this.frozenMs !== null || Math.abs(driftMs) < 1) {
      // Authoritative jump (or nothing to correct): land exactly on the
      // new snapshot. Paused snapshots are authoritative too — a frozen
      // playhead must sit on the reported position, not glide to it.
      this.slewOffsetMs = 0
      this.slewDurationMs = 0
    } else {
      // Small drift: owe `-driftMs` now and repay it smoothly. Faster
      // convergence for larger drifts so we never lag the music by much,
      // but never teleport — a 300 ms correction spread over ~660 ms is
      // invisible, stepped instantly it reads as a lyric hiccup.
      this.slewOffsetMs = -driftMs
      this.slewStartMs = nowMs
      this.slewDurationMs = Math.min(1400, Math.max(280, Math.abs(driftMs) * 2.2))
    }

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

    const withOffset = this.positionMs() + this.userOffsetMs + this.globalOffsetMs
    return Math.min(Math.max(withOffset, 0), snapshot.durationMs || Infinity)
  }

  positionMs(now = this.now()): number {
    if (!this.snapshot) return 0
    if (this.frozenMs !== null) return this.frozenMs
    const elapsed = Math.min(this.horizon, now - this.anchorMs)
    const raw = this.snapshot.positionMs + elapsed * this.rate + this.slewOffsetAt(this.anchorMs + elapsed)
    return this.loop && this.snapshot.durationMs ? raw % this.snapshot.durationMs : raw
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

  /** Remaining slew correction at `now` (smoothstep decay to zero). */
  private slewOffsetAt(nowMs: number): number {
    if (this.slewOffsetMs === 0 || this.slewDurationMs <= 0) return 0
    const progress = Math.min(
      1,
      Math.max(0, (nowMs - this.slewStartMs) / this.slewDurationMs),
    )
    if (progress >= 1) return 0
    const eased = progress * progress * (3 - 2 * progress)
    return this.slewOffsetMs * (1 - eased)
  }

  /** Calibration from `playback_clock_anchor`. */
  setClockOffsetMs(offsetMs: number): void {
    this.clockOffsetMs = offsetMs
    if (this.snapshot) {
      this.anchorMs = this.snapshot.capturedAtMs + offsetMs
    }
    // Re-anchoring invalidates any in-flight correction trajectory.
    this.slewOffsetMs = 0
    this.slewDurationMs = 0
  }

  getSnapshot(): PlaybackSnapshot | null {
    return this.snapshot
  }

  reset(): void {
    this.snapshot = null
    this.rate = 1
    this.loop = false
    this.frozenMs = null
    this.anchorMs = 0
    this.userOffsetMs = 0
    this.slewOffsetMs = 0
    this.slewDurationMs = 0
  }
}

/**
 * Index of the last line whose timestamp is <= `timeMs` (-1 before line one).
 * The lyric UI re-evaluates this on every animation tick, so this is a
 * binary search over the (sorted) line starts rather than a linear scan.
 */
export function activeLineIndex(lines: { timeMs: number }[], timeMs: number): number {
  let low = 0
  let high = lines.length - 1
  let index = -1
  while (low <= high) {
    const mid = (low + high) >> 1
    if (lines[mid].timeMs <= timeMs) {
      index = mid
      low = mid + 1
    } else {
      high = mid - 1
    }
  }
  return index
}

/** Index of the last word cue active at `timeMs` within a line. */
export function activeWordIndex(words: { startMs: number }[], timeMs: number): number {
  let low = 0
  let high = words.length - 1
  let index = -1
  while (low <= high) {
    const mid = (low + high) >> 1
    if (words[mid].startMs <= timeMs) {
      index = mid
      low = mid + 1
    } else {
      high = mid - 1
    }
  }
  return index
}

/**
 * Continuous 0..1 progress through a cue window. This is what turns a
 * stepped word highlight into a karaoke sweep: the UI knows *how far*
 * through the current word/line we are, not just which one is active.
 */
export function progressBetween(startMs: number, endMs: number, timeMs: number): number {
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || !Number.isFinite(timeMs)) return 0
  if (endMs <= startMs) return timeMs >= endMs ? 1 : 0
  return Math.min(1, Math.max(0, (timeMs - startMs) / (endMs - startMs)))
}

/** Progress 0..1 through the active line (0 before the first line). */
export function lineProgressAt(
  lines: { timeMs: number }[],
  activeIndex: number,
  timeMs: number,
  durationMs: number,
): number {
  if (activeIndex < 0 || activeIndex >= lines.length) return 0
  const start = lines[activeIndex].timeMs
  const end = lines[activeIndex + 1]?.timeMs ?? (durationMs > start ? durationMs : start + 3000)
  return progressBetween(start, end, timeMs)
}
