import { describe, expect, it } from 'vitest'
import { pondOrbit, swim } from './swim'

describe('Koi Pond', () => {
  it.each([[390, 690], [800, 800], [1920, 640]])('keeps a steady glide at %i × %i', (w, h) => {
    const orbit = pondOrbit(w, h)
    const step = orbit.length / 500
    for (let i = -5; i < 500; i++) {
      const head = orbit.at(i * step)
      const next = orbit.at((i + 1) * step)
      const move = Math.hypot(next.x - head.x, next.y - head.y)
      expect(move / step).toBeCloseTo(1, 2)
      expect(Math.abs(head.x / w - .5) > .29 || Math.abs(head.y / h - .5) > .185).toBe(true)
    }
  })

  it('keeps both sides attached across a turn and across the orbit seam', () => {
    const orbit = pondOrbit(1200, 720)
    const fish = swim(orbit, 0, 400, 2, 0)
    const loop = swim(orbit, orbit.length, 400, 2, 0)
    for (const s of [-.5, 7.8, 19, 45, 73, 100]) {
      const a = fish(s, -3), b = fish(s, 3)
      expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeCloseTo(24)
      expect(a.x).toBeCloseTo(loop(s, -3).x)
      expect(a.y).toBeCloseTo(loop(s, -3).y)
    }
  })
})
