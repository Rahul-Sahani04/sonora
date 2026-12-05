import { describe, expect, it } from 'vitest'
import { activeLineIndex, activeWordIndex, PlaybackClock } from './clock'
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
})
