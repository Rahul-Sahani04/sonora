import { describe, expect, it } from 'vitest'
import {
  buildEmojiIndex,
  constellationPosition,
  detectLocationPlace,
  isEditorialWord,
  wordEmoji,
} from './lyric-accents'

describe('lyric-accents', () => {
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
    ])
    expect(wordEmoji('rocket')).toBe('🚀')
    expect(wordEmoji('space')).toBe('🚀')
    expect(wordEmoji('happy')).toBe('😄')
    expect(wordEmoji('america')).toBeNull()
    expect(wordEmoji('like')).toBeNull()
    expect(wordEmoji('going')).toBeNull()
  })
})
