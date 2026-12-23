import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  activeLineIndex,
  activeWordIndex,
  lineProgressAt,
  PlaybackClock,
  progressBetween,
} from './clock'
import type { PlaybackSnapshot } from './types'

function snapshot(overrides: Partial<PlaybackSnapshot> = {}): PlaybackSnapshot {
  return {
    trackId: 't1',
    title: 'Satellite Heart',
    artist: 'Mira Sol',
    album: null,
    durationMs: 194_000,
    positionMs: 10_000,
    isPlaying: true,
    capturedAtMs: 1000,
    status: 'playing',
    errorMessage: null,
    ...overrides,
  }
}

describe('PlaybackClock', () => {
  it('returns zero before any snapshot', () => {
    let now = 0
    const clock = new PlaybackClock({ now: () => now })
    expect(clock.songTimeMs()).toBe(0)
  })

  it('interpolates between snapshots while playing', () => {
    let now = 1000
    const clock = new PlaybackClock({ now: () => now })
    const result = clock.ingest(snapshot())

    expect(result.snapped).toBe(true)
    expect(result.reason).toBe('initial')
    expect(clock.songTimeMs()).toBe(10_000)

    now = 1500
    expect(clock.songTimeMs()).toBe(10_500)

    now = 2250
    expect(clock.songTimeMs()).toBe(11_250)
  })

  it('freezes on pause regardless of elapsed time', () => {
    let now = 1000
    const clock = new PlaybackClock({ now: () => now })
    clock.ingest(snapshot())
    now = 1400

    clock.ingest(snapshot({ positionMs: 10_400, capturedAtMs: 1400, isPlaying: false, status: 'paused' }))
    now += 10_000

    expect(clock.songTimeMs()).toBe(10_400)
  })

  it('snaps immediately on a seek', () => {
    let now = 1000
    const clock = new PlaybackClock({ now: () => now })
    clock.ingest(snapshot())
    now = 1500
    expect(clock.songTimeMs()).toBe(10_500)

    const result = clock.ingest(snapshot({ positionMs: 60_000, capturedAtMs: 1500 }))
    expect(result.snapped).toBe(true)
    expect(result.reason).toBe('seek')
    expect(clock.songTimeMs()).toBe(60_000)

    now = 2000
    expect(clock.songTimeMs()).toBe(60_500)
  })

  it.each([-750, 750])('snaps immediately on a %i ms seek', (delta) => {
    let now = 1000
    const clock = new PlaybackClock({ now: () => now })
    clock.ingest(snapshot())
    now += 250
    const positionMs = 10_250 + delta
    expect(clock.ingest(snapshot({ positionMs, capturedAtMs: now })).reason).toBe('seek')
    expect(clock.songTimeMs()).toBe(positionMs)
  })

  it('snaps on track change and on resume', () => {
    let now = 1000
    const clock = new PlaybackClock({ now: () => now })
    clock.ingest(snapshot())

    const changed = clock.ingest(snapshot({ trackId: 't2', positionMs: 0, capturedAtMs: 1100 }))
    expect(changed.reason).toBe('initial')
    expect(clock.songTimeMs()).toBe(0)

    clock.ingest(snapshot({ trackId: 't2', positionMs: 0, capturedAtMs: 1500, isPlaying: false, status: 'paused' }))
    now = 3000
    const resumed = clock.ingest(snapshot({ trackId: 't2', positionMs: 200, capturedAtMs: 3000 }))
    expect(resumed.reason).toBe('resume')
    expect(clock.songTimeMs()).toBe(200)
  })

  it('slews small drift instead of jumping on every poll snapshot', () => {
    let now = 1000
    const clock = new PlaybackClock({ now: () => now })
    clock.ingest(snapshot())

    // Poll is 750 ms later; Spotify reports 11350 where pure interpolation
    // predicts 11000 (350 ms of AppleScript/position jitter). A hard
    // re-anchor would teleport every lyric cue 350 ms forward.
    now = 2000
    const result = clock.ingest(snapshot({ positionMs: 11_350, capturedAtMs: 2000 }))
    expect(result.snapped).toBe(false)
    expect(clock.songTimeMs()).toBe(10_000 + 1000) // still on predicted trajectory

    // Mid-slew: halfway (smoothstep) between the trajectories.
    now = 2000 + 385 // slew duration = 350 * 2.2 = 770 ms
    expect(clock.songTimeMs()).toBeCloseTo(11_350 + 385 - 175, 0)

    // Converged: exactly on the new snapshot's trajectory.
    now = 2000 + 770
    expect(clock.songTimeMs()).toBe(11_350 + 770)
  })

  it('respects a custom seek threshold', () => {
    let now = 1000
    const clock = new PlaybackClock({ now: () => now, seekSnapThresholdMs: 2000 })
    clock.ingest(snapshot())
    now = 1500
    // 1900 ms of drift: under the 2000 ms seek threshold, so it slews.
    const slewed = clock.ingest(snapshot({ positionMs: 12_400, capturedAtMs: 1500 }))
    expect(slewed.snapped).toBe(false)
    expect(clock.songTimeMs()).toBe(10_500)
    // 2100 ms: over threshold → snap.
    const snapped = clock.ingest(snapshot({ positionMs: 40_000, capturedAtMs: 1500 }))
    expect(snapped.snapped).toBe(true)
    expect(snapped.reason).toBe('seek')
    expect(clock.songTimeMs()).toBe(40_000)
  })

  it('applies the user offset without losing interpolation', () => {
    let now = 1000
    const clock = new PlaybackClock({ now: () => now })
    clock.ingest(snapshot())
    clock.setUserOffsetMs(1200)
    now = 1500

    expect(clock.getUserOffsetMs()).toBe(1200)
    expect(clock.songTimeMs()).toBe(11_700)
  })

  it('clamps to the track duration', () => {
    let now = 1000
    const clock = new PlaybackClock({ now: () => now })
    clock.ingest(snapshot({ positionMs: 193_000 }))
    now = 10_000
    expect(clock.songTimeMs()).toBe(194_000)

    clock.setUserOffsetMs(5000)
    expect(clock.songTimeMs()).toBe(194_000)
  })

  it('rebases a Rust monotonic clock onto performance.now()', () => {
    let now = 50_000
    const clock = new PlaybackClock({ now: () => now })
    clock.setClockOffsetMs(49_000) // performance.now() - rustMs
    clock.ingest(snapshot({ positionMs: 5000, capturedAtMs: 1000 }))
    now = 51_000

    expect(clock.songTimeMs()).toBe(6000)
  })
})

describe('active cue helpers', () => {
  it('finds the last line at or before the playhead', () => {
    const lines = [{ timeMs: 0 }, { timeMs: 1000 }, { timeMs: 5000 }]
    expect(activeLineIndex(lines, -1)).toBe(-1)
    expect(activeLineIndex(lines, 999)).toBe(0)
    expect(activeLineIndex(lines, 1000)).toBe(1)
    expect(activeLineIndex(lines, 99_999)).toBe(2)
  })

  it('finds the last word cue at or before the playhead', () => {
    const words = [{ startMs: 1000 }, { startMs: 1500 }]
    expect(activeWordIndex(words, 999)).toBe(-1)
    expect(activeWordIndex(words, 1200)).toBe(0)
    expect(activeWordIndex(words, 1600)).toBe(1)
  })

  it('matches a linear scan on a long sorted timeline', () => {
    const lines = Array.from({ length: 500 }, (_, i) => ({ timeMs: i * 1234 }))
    for (const timeMs of [-1, 0, 1233, 1234, 999_999, 250_000]) {
      let expected = -1
      lines.forEach((line, i) => {
        if (line.timeMs <= timeMs) expected = i
      })
      expect(activeLineIndex(lines, timeMs)).toBe(expected)
    }
  })
})

describe('cue progress helpers', () => {
  it('clamps progress to the cue window', () => {
    expect(progressBetween(1000, 2000, 500)).toBe(0)
    expect(progressBetween(1000, 2000, 1500)).toBeCloseTo(0.5)
    expect(progressBetween(1000, 2000, 2500)).toBe(1)
    expect(progressBetween(1000, 1000, 1000)).toBe(1)
    expect(progressBetween(1000, 1000, 999)).toBe(0)
  })

  it('reports progress through the active line toward the next line', () => {
    const lines = [{ timeMs: 0 }, { timeMs: 1000 }, { timeMs: 5000 }]
    expect(lineProgressAt(lines, -1, 500, 9000)).toBe(0)
    expect(lineProgressAt(lines, 0, 500, 9000)).toBeCloseTo(0.5)
    expect(lineProgressAt(lines, 1, 3000, 9000)).toBeCloseTo(0.5)
    // Last line runs to the track duration.
    expect(lineProgressAt(lines, 2, 7000, 9000)).toBeCloseTo(0.5)
    expect(lineProgressAt(lines, 9, 7000, 9000)).toBe(0)
  })
})

describe('stage frame pacing', () => {
  afterEach(() => vi.unstubAllGlobals())

  function display() {
    let tick: FrameRequestCallback
    let now = 0
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      tick = callback
      return 1
    })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    const clock = new PlaybackClock({ now: () => now })
    clock.preview(snapshot(), 0, true)
    const times: number[] = []
    const stop = clock.subscribe(time => times.push(time))
    return { clock, times, stop, frame(ms: number) { now = ms; tick(ms) } }
  }

  it.each([
    [120, 60, 60],
    [144, 60, 60],
    [144, 120, 120],
    [240, 120, 120],
    [60, 120, 60],
    [144, 'uncapped', 144],
  ] as const)('on a %i Hz display with limit %s delivers %i updates per second', (hz, limit, expected) => {
    const { clock, frame, times, stop } = display()
    clock.setFrameLimit(limit)
    for (let i = 0; i <= hz; i++) frame(Math.round(i * 10000 / hz) / 10)
    expect(times).toHaveLength(expected + 1) // Includes the first frame at zero.
    expect(times.at(-1)).toBe(1000)
    stop()
  })

  it('applies changes immediately and skips the backlog after a stall', () => {
    const { clock, frame, times, stop } = display()
    clock.setFrameLimit(60)
    frame(0)
    frame(8)
    frame(5000)
    frame(5008)
    clock.setFrameLimit('uncapped')
    frame(5010)
    frame(5014)
    expect(times).toEqual([0, 5000, 5010, 5014])
    stop()
    expect(cancelAnimationFrame).toHaveBeenCalled()
  })
})
