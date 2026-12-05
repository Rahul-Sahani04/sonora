import { describe, expect, it } from 'vitest'
import { localTrackKey, normalizeCore, similarity } from './normalize'

describe('metadata normalization', () => {
  it('strips parentheticals, tags and punctuation', () => {
    expect(normalizeCore('Bohemian Rhapsody (Remastered 2011)')).toBe('bohemian rhapsody')
    expect(normalizeCore('Get Lucky [feat. Pharrell Williams]')).toBe('get lucky')
    expect(normalizeCore('A,B & C!')).toBe('a b and c')
    expect(normalizeCore('  Multiple   Spaces  ')).toBe('multiple spaces')
  })

  it('strips diacritics and case', () => {
    expect(normalizeCore('Désirée')).toBe('desiree')
    expect(normalizeCore('Björk')).toBe('bjork')
  })

  it('keeps meaningful words', () => {
    expect(normalizeCore('Live Forever')).toBe('live forever')
  })

  it('scores formatting variants above the acceptance threshold', () => {
    expect(similarity('Satellite Heart', 'satellite heart')).toBe(1)
    expect(similarity('Satellite Heart (Remastered)', 'Satellite Heart')).toBeGreaterThan(0.8)
    expect(similarity('Blue Hour', 'Satellite Heart')).toBe(0)
  })

  it('produces a stable local key from normalized metadata', () => {
    const a = localTrackKey('Satellite Heart (Remastered)', 'Mira Sol', 194_400)
    const b = localTrackKey('satellite heart', 'mira sol', 194_100)
    expect(a).toBe(b)
    expect(a).toMatch(/^[0-9a-f]{8}$/)
    expect(localTrackKey('Blue Hour', 'Mira Sol', 181_000)).not.toBe(a)
  })
})
