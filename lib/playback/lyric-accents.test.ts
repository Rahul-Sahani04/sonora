import { describe, expect, it } from 'vitest'
import {
  buildEmojiIndex,
  constellationPosition,
  detectLocationPlace,
  emojiSeedFor,
  isEditorialWord,
  kineticStickers,
  wordEmoji,
} from './lyric-accents'

describe('lyric-accents', () => {
  it('chooses one to four stable stickers only at matching word cues', () => {
    const words = ['heart', 'the', 'rain', 'car', 'pain', 'heart'].map((text, index) => ({ text, index }))
    const counts = new Set<number>()
    for (let seed = 0; seed < 100; seed++) {
      const picks = kineticStickers(words, seed)
      expect(picks).toEqual(kineticStickers(words, seed))
      counts.add(picks.size)
      for (const [index, emoji] of picks) {
        expect(emoji).toBe(wordEmoji(words[index].text, seed + index))
      }
    }
    expect(counts).toEqual(new Set([1, 2, 3, 4]))
    expect(kineticStickers([words[1]], 42).size).toBe(0)
    expect([...kineticStickers([words[2]], 42).keys()]).toEqual([2])
  })

  it('maps expressive words to inline emoji accents', () => {
    expect(wordEmoji('car')).toBe('🚗')
    expect(wordEmoji('Rain,')).toBe('🌧️')
    expect(wordEmoji('HEART!')).toBe('❤️')
    expect(wordEmoji('pain')).toBe('💔')
    expect(wordEmoji('the')).toBeNull()
  })

  it('flags numbers and expressive words for editorial emphasis', () => {
    expect(isEditorialWord('90')).toBe(true)
    expect(isEditorialWord('stars')).toBe(true)
    expect(isEditorialWord('going')).toBe(false)
  })

  it('detects location cues for Messages location cards', () => {
    expect(detectLocationPlace('Piccadilly Circus, London')).toBe('Piccadilly Circus, London')
    expect(detectLocationPlace('Midnight drive through Paris')).toBe('Paris, France')
    expect(detectLocationPlace('All VVSs, put you in a necklace')).toBeNull()
  })

  it('generates bounded, distinct constellation coordinates', () => {
    const a = constellationPosition(0)
    const b = constellationPosition(1)
    expect(a[0]).toBeGreaterThanOrEqual(14)
    expect(a[0]).toBeLessThanOrEqual(86)
    expect(a[1]).toBeGreaterThanOrEqual(16)
    expect(a[1]).toBeLessThanOrEqual(84)
    expect(a).not.toEqual(b)
  })

  it('indexes emoji-data-list entries while skipping stop-words and flags', () => {
    buildEmojiIndex([
      { id: 'rocket', emoji: '🚀', keywords: ['space', 'launch'], category: 'travel' },
      { id: 'us', emoji: '🇺🇸', keywords: ['flag', 'america'], category: 'flags' },
      { id: 'smile', emoji: '😄', keywords: ['happy', 'like', 'going'], category: 'people' },
      { id: 'grinning', emoji: '😁', keywords: ['happy'], category: 'people' },
    ])
    expect(wordEmoji('rocket')).toBe('🚀')
    expect(wordEmoji('space')).toBe('🚀')
    expect(wordEmoji('happy')).toBe('😄')
    expect(wordEmoji('america')).toBeNull()
    expect(wordEmoji('like')).toBeNull()
    expect(wordEmoji('going')).toBeNull()
    // Dynamic alternates: seeded picks for `happy` stay within the two
    // indexed smileys, vary across seeds, and are stable per seed. A word
    // with a single candidate (`rocket`) always returns it.
    const happyPicks = new Set<string>()
    for (let seed = 0; seed < 50; seed += 1) {
      happyPicks.add(wordEmoji('happy', seed) as string)
    }
    expect([...happyPicks].every((pick) => pick === '😄' || pick === '😁')).toBe(true)
    expect(happyPicks.size).toBeGreaterThan(1)
    expect(wordEmoji('happy', 42)).toBe(wordEmoji('happy', 42))
    expect(wordEmoji('rocket', 42)).toBe('🚀')
  })

  it('returns the hero emoji without a seed and varies deterministically with one', () => {
    expect(wordEmoji('heart')).toBe('❤️')
    expect(wordEmoji('car')).toBe('🚗')

    const candidates = ['❤️', '💓', '💖', '💘']
    const counts = new Map<string, number>()
    for (let seed = 0; seed < 200; seed += 1) {
      const pick = wordEmoji('heart', seed) as string
      expect(candidates).toContain(pick)
      counts.set(pick, (counts.get(pick) ?? 0) + 1)
    }
    // Variation actually happens across seeds, and the hero (double weight)
    // is the most frequent pick.
    expect(counts.size).toBeGreaterThan(1)
    expect(counts.get('❤️') ?? 0).toBeGreaterThan(counts.get('💘') ?? 0)
    expect(wordEmoji('heart', 42)).toBe(wordEmoji('heart', 42))
  })

  it('builds stable per-occurrence seeds from track, salt, line, and token', () => {
    const seed = emojiSeedFor('track-1', 7, 3, 5)
    expect(seed).toBe(emojiSeedFor('track-1', 7, 3, 5))
    expect(emojiSeedFor('track-1', 7, 3, 6)).not.toBe(seed)
    expect(emojiSeedFor('track-1', 7, 4, 5)).not.toBe(seed)
    expect(emojiSeedFor('track-1', 8, 3, 5)).not.toBe(seed)
    expect(emojiSeedFor('track-2', 7, 3, 5)).not.toBe(seed)
  })
})
