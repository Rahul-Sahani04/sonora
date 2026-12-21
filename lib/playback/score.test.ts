import { describe, expect, it } from 'vitest'
import { activeLineIndex, PlaybackClock } from './clock'
import { previewSnapshot } from './preview'
import { camera, compose, envelope, handoff } from './score'

describe('shared playback score', () => {
  it('retains native onsets and joins syllables without stretching words over the next cue', () => {
    const score = compose([{ timeMs: 0, text: 'Hello again', words: [
      { text: 'Hel', startMs: 70 }, { text: 'lo ', startMs: 150, endMs: 1500 },
      { text: 'again', startMs: 640, endMs: 1500 },
    ] }, { timeMs: 2100, text: 'come home' }], 4000, 6)
    expect(score.tokens[0]).toMatchObject({ text: 'Hello', timeMs: 70, endMs: 640, estimated: false })
    expect(score.tokens[2].estimated).toBe(true)
    expect(activeLineIndex(score.tokens, 69)).toBe(-1)
    expect(activeLineIndex(score.tokens, 640)).toBe(1)
  })

  it('fills missing words between verified anchors', () => {
    const { tokens } = compose([{ timeMs: 0, text: 'Where are you', words: [
      { text: 'Where', startMs: 100, endMs: 500 }, { text: 'you', startMs: 800 },
    ] }], 2400, 6)
    expect(tokens.map(w => [w.timeMs, w.estimated])).toEqual([[100, false], [500, true], [800, false]])
  })

  it('keeps the same cue sequence across layouts and reverse seeks', () => {
    const lines = [{ timeMs: 100, text: 'One two three four five six seven' }, { timeMs: 3600, text: 'Goodbye' }]
    const { phrases, tokens } = compose(lines, 6000, 6)
    expect(compose(lines, 6000, 4).tokens).toEqual(tokens)
    const frame = (t: number) => [camera(tokens, t), handoff(phrases, 1, t, 1), envelope(phrases, t)]
    const first = frame(3200)
    frame(5100)
    expect(frame(3200)).toEqual(first)
    expect(handoff(phrases, 1, phrases[1].timeMs, 1)).toBeGreaterThan(0)
  })

  it('clears a track correction on skip but preserves the output offset', () => {
    const clock = new PlaybackClock({ now: () => 0 })
    clock.ingest(previewSnapshot)
    clock.setUserOffsetMs(900)
    clock.setGlobalOffsetMs(40)
    clock.ingest({ ...previewSnapshot, trackId: 'another' })
    expect(clock.songTimeMs()).toBe(40)
  })

  it('freezes stale desktop samples and immediately recovers', () => {
    let now = 0
    const clock = new PlaybackClock({ now: () => now })
    clock.setSampleHorizon(2250)
    clock.ingest(previewSnapshot)
    now = 4000
    expect(clock.songTimeMs()).toBe(2250)
    clock.ingest({ ...previewSnapshot, capturedAtMs: now, positionMs: 2340 })
    expect(clock.songTimeMs()).toBe(2340)
  })

  it('supports sub-threshold scrubs, pause, speed changes and background looping', () => {
    let now = 0
    const clock = new PlaybackClock({ now: () => now })
    clock.preview(previewSnapshot, 300, true, .5)
    now += 1000
    expect(clock.songTimeMs()).toBe(800)
    clock.preview(previewSnapshot, 730, false)
    now += 500
    expect(clock.songTimeMs()).toBe(730)
    clock.preview(previewSnapshot, 730, true, 2)
    now += previewSnapshot.durationMs + 10
    expect(clock.songTimeMs()).toBe(750)
  })
})
