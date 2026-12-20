import { describe, expect, it } from 'vitest'
import type { LyricLine } from './types'
import {
  buildWordCues,
  kineticTokenRotation,
  lengthTier,
  lyricContextFragment,
  wordTimingWeight,
} from './word-cues'

const line = (timeMs: number, text: string, words?: LyricLine['words']): LyricLine => ({
  timeMs,
  text,
  words,
})

describe('buildWordCues', () => {
  it('distributes line-level words by sung weight and leaves a breath before the next line', () => {
    const cues = buildWordCues(
      [line(1000, 'one two three four'), line(5000, 'next line')],
      9000,
    )
    expect(cues.map((cue) => cue.text)).toEqual([
      'one', 'two', 'three', 'four', 'next', 'line',
    ])
    // "three" (5 chars) is sung for longer than the 3-letter words around it;
    // the final line is capped instead of stretching to the track end.
    expect(cues.map((cue) => cue.timeMs)).toEqual([1000, 1775, 2551, 3552, 5000, 6500])
    expect(cues.every((cue) => cue.lineIndex === (cue.timeMs < 5000 ? 0 : 1))).toBe(true)
    // Breath: the first line's last word ends well before the next line starts.
    expect(cues[3].endMs).toBe(4440)
    expect(5000 - cues[3].endMs).toBeGreaterThanOrEqual(200)
    // Cue windows are contiguous and monotonic.
    for (let i = 1; i < cues.length; i += 1) {
      expect(cues[i].timeMs).toBeGreaterThan(cues[i - 1].timeMs)
      expect(cues[i - 1].endMs).toBeLessThanOrEqual(cues[i].timeMs + 1)
    }
  })

  it('gives long words much more time than short ones', () => {
    const cues = buildWordCues([line(0, 'I unbelievable'), line(10_000, 'next')], 20_000)
    const [i, unbelievable] = cues
    const iDur = i.endMs - i.timeMs
    const longDur = unbelievable.endMs - unbelievable.timeMs
    expect(longDur).toBeGreaterThan(iDur * 2)
    // Even spacing would start "unbelievable" halfway through the sung window.
    expect(unbelievable.timeMs).toBeLessThan(4300)
  })

  it('pauses longer after punctuation', () => {
    expect(wordTimingWeight('hello,')).toBeGreaterThan(wordTimingWeight('hello'))
    expect(wordTimingWeight('hello.')).toBeGreaterThan(wordTimingWeight('hello,'))
    const plain = buildWordCues([line(0, 'hello world again'), line(6000, 'next')], 12_000)
    const comma = buildWordCues([line(0, 'hello, world again'), line(6000, 'next')], 12_000)
    expect(comma[1].timeMs).toBeGreaterThan(plain[1].timeMs)
  })

  it('does not stretch the final line over a long instrumental outro', () => {
    const cues = buildWordCues([line(1000, 'a b')], 21_000)
    expect(cues.map((cue) => cue.timeMs)).toEqual([1000, 2500])
    expect(cues[1].endMs).toBe(4000)
  })

  it('leaves room for an instrumental break and preserves explicit sustained vocals', () => {
    const cues = buildWordCues([
      line(0, 'Come back'),
      line(24000, 'stay', [{ text: 'stay', startMs: 24000, endMs: 39500 }]),
      line(40000, 'now'),
    ], 44000)
    expect(cues[1].timeMs).toBeLessThan(2000)
    expect(cues[1].endMs).toBeLessThan(4000)
    expect(cues[2].endMs).toBe(39500)
    expect(cues[3].timeMs).toBe(40000)
  })

  it('distinguishes vowel groups and sustained sounds at equal lengths', () => {
    expect(wordTimingWeight('radio')).toBeGreaterThan(wordTimingWeight('light'))
    expect(wordTimingWeight('oooooh')).toBeGreaterThan(wordTimingWeight('bright'))
  })

  it('uses the track duration for the final line', () => {
    const cues = buildWordCues([line(1000, 'a b c d')], 5000)
    expect(cues.map((cue) => cue.timeMs)).toEqual([1000, 1750, 2500, 3250])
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
    // Missing endMs falls back to the next word's start.
    expect(cues.map((cue) => cue.endMs)).toEqual([2500, 2900])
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
    expect(cues.map((cue) => cue.timeMs)).toEqual([0, 1504, 3000])
  })

  it('returns nothing for an empty lyric', () => {
    expect(buildWordCues([], 200_000)).toEqual([])
  })
})

describe('lyricContextFragment', () => {
  it('takes the last words for the previous line and first words for the next', () => {
    const text = 'one two three four five six seven'
    expect(lyricContextFragment(text, 'prev')).toBe('five six seven')
    expect(lyricContextFragment(text, 'next')).toBe('one two three')
  })

  it('keeps short lines whole and tolerates messy whitespace', () => {
    expect(lyricContextFragment('  just   two words ', 'prev')).toBe('just two words')
    expect(lyricContextFragment('', 'next')).toBe('')
  })
})

describe('kineticTokenRotation', () => {
  it('is deterministic, bounded, and varies by position', () => {
    expect(kineticTokenRotation(3, 5)).toBe(kineticTokenRotation(3, 5))
    const values = new Set<number>()
    for (let line = 0; line < 6; line += 1) {
      for (let token = 0; token < 8; token += 1) {
        const rotation = kineticTokenRotation(line, token)
        expect(rotation).toBeGreaterThanOrEqual(-1.8)
        expect(rotation).toBeLessThanOrEqual(1.8)
        values.add(rotation)
      }
    }
    expect(values.size).toBeGreaterThan(2)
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
