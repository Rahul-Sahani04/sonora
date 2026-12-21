import { expect, it } from 'vitest'
import { compose } from './score'
import { stickersFor, stickerPose } from './stickers'

it('keeps the closing emphasis and matches distinct accents to individual words', () => {
  const { phrases } = compose([
    { timeMs: 6400, text: 'I need to feel the pain' },
    { timeMs: 9600, text: 'Sad songs tonight' },
    { timeMs: 12800, text: 'For a little while' },
  ], 16000, 6)
  expect(phrases[0].hero).toBe(phrases[0].words.at(-1)?.index)
  expect(stickersFor(phrases[0], 'test').get(phrases[0].hero)?.asset).toBe('wilted_flower')
  const stickers = stickersFor(phrases[1], 'test')
  expect(phrases[1].words.map(w => stickers.get(w.index)?.asset))
    .toEqual(['pensive_face', 'musical_notes', 'crescent_moon'])
})

it('samples the same sticker pose after a seek and holds still with reduced motion', () => {
  const pose = (t: number, reduced = false) => stickerPose('pensive_face', t, 0, reduced, 7)
  const bounce = pose(390)
  expect(pose(-5).alpha).toBe(0)
  expect(pose(390)).toEqual(bounce)
  expect(pose(1, true)).toEqual(pose(980, true))
})
