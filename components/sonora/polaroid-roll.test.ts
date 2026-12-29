import { describe, expect, it } from 'vitest'
import { makeRoll, printCues } from './polaroid-roll'

describe('Polaroid', () => {
  it('reserves matching shots for upcoming lines and includes both bookends', () => {
    const roll = makeRoll(['Here', 'Home', 'City', 'Rain', 'Paris'].map(text => ({ text })))
    expect(roll).toHaveLength(7)
    expect(roll.slice(2, -1)).toEqual([8, 0, 10, 4])
  })

  it('keeps three distinct prints in view even on a repeated chorus and a single line', () => {
    for (const length of [1, 2, 50]) {
      const lyrics = Array.from({ length }, () => ({ text: 'Stars' }))
      const roll = makeRoll(lyrics)
      expect(roll).toEqual(makeRoll(lyrics))
      for (let i = 0; i < length; i++) {
        expect(new Set(roll.slice(i, i + 3)).size).toBe(3)
      }
    }
  })

  it('does not overlap moves on close or simultaneous cues', () => {
    const times = [0, 3000, 3060, 3080, 3080, 5000]
    const cues = printCues(times.map(timeMs => ({ timeMs })), .6)
    for (const [i, cue] of cues.entries()) {
      expect(cue.timeMs).toBeLessThanOrEqual(times[i])
      expect(cue.timeMs + cue.duration).toBeGreaterThanOrEqual(times[i])
      if (i) expect(cues[i - 1].timeMs + cues[i - 1].duration).toBeLessThanOrEqual(cue.timeMs)
    }
  })

  it('varies handoff speed without moving the vocal cue', () => {
    const lines = [{ timeMs: 0 }, { timeMs: 3000 }]
    const slow = printCues(lines, .8)[1]
    const fast = printCues(lines, 1.6)[1]
    expect(slow.duration).toBe(2 * fast.duration)
    expect(slow.timeMs).toBeLessThan(fast.timeMs)
    expect(lines[1].timeMs).toBe(3000)
  })
})
