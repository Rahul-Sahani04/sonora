import { describe, expect, it } from 'vitest'
import type { LyricLine } from './types'
import { buildWordCues, lengthTier } from './word-cues'

const line = (timeMs: number, text: string, words?: LyricLine['words']): LyricLine => ({
  timeMs,
  text,
  words,
})

describe('buildWordCues', () => {
  it('spreads line-level words evenly across the span until the next line', () => {
    const cues = buildWordCues(
      [line(1000, 'one two three four'), line(5000, 'next line')],
      9000,
    )
    expect(cues.map((cue) => cue.text)).toEqual([
      'one', 'two', 'three', 'four', 'next', 'line',
    ])
    expect(cues.map((cue) => cue.timeMs)).toEqual([1000, 2000, 3000, 4000, 5000, 7000])
    expect(cues.every((cue) => cue.lineIndex === (cue.timeMs < 5000 ? 0 : 1))).toBe(true)
  })

  it('uses the track duration for the final line', () => {
    const cues = buildWordCues([line(1000, 'a b c d')], 5000)
    expect(cues.map((cue) => cue.timeMs)).toEqual([1000, 2000, 3000, 4000])
  })

  it('uses exact word-synced timings when available', () => {
    const cues = buildWordCues(
      [
        line(1000, 'ignored', [
          { text: 'hello', startMs: 1200 },
          { text: 'world', startMs: 2500, endMs: 2900 },
        ]),
      ],
      5000,
    )
    expect(cues.map((cue) => cue.timeMs)).toEqual([1200, 2500])
    expect(cues.map((cue) => cue.text)).toEqual(['hello', 'world'])
  })

  it('sorts by time and skips empty words', () => {
    const cues = buildWordCues(
      [
        line(3000, 'later', [
          { text: 'later', startMs: 3000 },
          { text: '  ', startMs: 2500 },
        ]),
        line(0, 'early word'),
      ],
      6000,
    )
    expect(cues.map((cue) => cue.text)).toEqual(['early', 'word', 'later'])
    expect(cues.map((cue) => cue.timeMs)).toEqual([0, 1500, 3000])
  })

  it('returns nothing for an empty lyric', () => {
    expect(buildWordCues([], 200_000)).toEqual([])
  })
})

describe('lengthTier', () => {
  it('categorizes long lines for type scaling', () => {
    expect(lengthTier('short line')).toBe('short')
    expect(lengthTier('You know I try but I dont do too well')).toBe('medium')
    expect(lengthTier('I hope I dont run out of time, could someone call a referee?')).toBe('long')
    expect(lengthTier('a'.repeat(90))).toBe('xlarge')
  })
})
