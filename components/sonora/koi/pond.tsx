'use client'

import { memo, useLayoutEffect, useRef } from 'react'
import { activeLineIndex, type PlaybackClock } from '@/lib/playback/clock'
import { ramp, type Score } from '@/lib/playback/score'
import type { PondLight, StageSettings } from '@/lib/playback/stage-settings'
import { drawFish } from './fish'
import { lily, pad, pondColors, water } from './garden'
import { pondOrbit } from './swim'

const turn = 2 * Math.PI
// Position as fractions of the frame, diameter in units of the short edge.
const plants = [
  [0.01, 0.22, 0.28, 1.1, 2],
  [0.17, -0.025, 0.22, 0.5, 1],
  [0.216, 0.078, 0.084, -1, 3],
  [0.068, 0.051, 0.27, 0.73, 0],
  [0.119, 0.16, 0.157, 0.31, 4],
  [0.126, 0.162, 0.144, 0.6, 5],
  [0.006, 0.35, 0.082, 0.7, 3],
  [0.294, -0.018, 0.126, 0.38, 2],
  [0.998, 0.76, 0.24, -2.4, 4],
  [0.86, 1, 0.26, -1, 2],
  [0.785, 0.965, 0.092, -1.9, 1],
  [0.955, 0.942, 0.285, -1.74, 1],
  [0.911, 0.81, 0.18, -0.93, 0],
  [0.922, 0.852, 0.172, -0.6, 5],
  [0.851, 0.911, 0.093, -1, 5],
  [0.98, 0.64, 0.071, -1.15, 3],
  [0.015, 0.978, 0.198, -1.13, 0],
  [0.075, 0.994, 0.091, -2.2, 1],
  [0.988, 0.017, 0.186, 2.65, 3],
]
const fish = [
  { skin: 'gold', offset: 0.64, length: 0.31, lane: 11 },
  { skin: 'sanke', offset: 0.93, length: 0.53, lane: 0 },
  { skin: 'kohaku', offset: 0.41, length: 0.61, lane: 0 },
] as const
const pollen = Array.from({ length: 120 }, (_, i) => ({
  x: (i * 0.618034) % 1,
  y: (i * 0.324718) % 1,
  wave: i * 2.39,
}))
const petal = 'M-8 0 Q-4-6 6-4 L5-1 8 0 Q5 6-8 0'

// A broken reflection on the upper bank. Sample the ripples from playback
// time so a pause, seek or lighting change never disturbs the swim paths.
function reflection(c: CanvasRenderingContext2D, light: PondLight, t: number,
  w: number, h: number, intensity: number) {
  const { sky, pollen } = pondColors[light]
  const night = light === 'Night'
  const evening = light === 'Evening'
  const size = Math.min(w, h)
  const radius = size * (night ? .057 : evening ? .074 : .048)
  c.save()
  c.translate(w * (evening ? .79 : night ? .62 : .57), h * (evening ? .18 : .14))
  c.scale(radius, radius)
  c.globalAlpha = Math.min(1, intensity * .8)
  const glow = c.createRadialGradient(0, 0, 0, 0, 0, 5)
  glow.addColorStop(0, pollen)
  glow.addColorStop(.24, sky + '80')
  glow.addColorStop(1, sky + '00')
  c.fillStyle = glow
  c.fillRect(-5, -5, 10, 10)
  // Horizontal ribbons of light break apart gradually below the disc.
  c.fillStyle = night ? '#effaff' : '#fff4c7'
  for (let i = -20; i <= 60; i++) {
    const y = i / 20
    const wave = Math.sin(i * .73 + t * 1.31) * Math.cos(i * .24 - t * .75)
    const disc = Math.sqrt(Math.max(0, 1 - y * y))
    const trail = Math.max(0, 1 - y / 3) * Math.max(0, wave) * Math.min(1, Math.max(0, y + .1))
    const half = disc * (.94 + .09 * wave) + trail * .86
    if (half <= 0) continue
    c.globalAlpha = Math.min(1, intensity * (.87 * disc + .91 * trail))
    const x = wave * (.1 + .23 * Math.max(0, y))
    c.fillRect(x - half, y, 2 * half, .062 + wave * .021)
  }
  c.restore()
}

interface Props {
  score: Score
  clock: PlaybackClock
  settings: StageSettings
}

export const KoiPond = memo(function KoiPond({ score, clock, settings }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const { pondLight } = settings
  const inputs = useRef({ settings, score })
  useLayoutEffect(() => {
    inputs.current = { settings, score }
  }, [settings, score])
  useLayoutEffect(() => {
    const el = canvas.current!
    const c = el.getContext('2d', { alpha: false })
    if (!c) return
    const motion = matchMedia('(prefers-reduced-motion: reduce)')
    const leaves = [0, 1, 2, 3, 4].map(pad).concat(lily())
    const flake = new Path2D(petal)
    const colors = pondColors[pondLight]
    const moonlit = pondLight === 'Night'
    let w = 0,
      h = 0,
      size = 0
    let bed: HTMLCanvasElement
    let orbit: ReturnType<typeof pondOrbit>
    let last = -1
    let previous = inputs.current
    function rings(ctx: CanvasRenderingContext2D, x: number, y: number, age: number, radius: number) {
      if (age <= 0 || age >= 1) return
      ctx.save()
      ctx.translate(x, y)
      for (let i = 0; i < 3; i++) {
        const t = age - i * 0.09
        if (t <= 0) break
        const r = radius * t * (1.8 - 0.8 * t)
        ctx.globalAlpha = Math.min(1, t * 12) * (1 - t) ** 2
        ctx.beginPath()
        ctx.ellipse(0, 0, r, r * 0.87, 0, 0, turn)
        ctx.strokeStyle = '#070d21a6'
        ctx.lineWidth = 3
        ctx.stroke()
        ctx.beginPath()
        ctx.ellipse(0, -1, r, r * 0.87, 0, 0, turn)
        ctx.strokeStyle = i === 0 ? colors.pollen + 'ad' : colors.sky + '7a'
        ctx.lineWidth = 1.25
        ctx.stroke()
      }
      ctx.restore()
    }
    const render = (time: number) => {
      const {
        settings: { motionSpeed, particles, edgeGlow },
        score,
      } = inputs.current
      const still = motion.matches
      const t = still ? 0 : (time * motionSpeed) / 1000
      if ((last === t && previous === inputs.current) || !w || !h) return
      previous = inputs.current
      last = t
      c.drawImage(bed, 0, 0, w, h)
      // Light through moving branches falls on the water below the fish.
      for (let i = 0; i < 3 && edgeGlow > 0; i++) {
        const x = w * (0.14 + i * 0.36 + 0.1 * Math.sin(t * 0.22 + i * 2))
        const y = h * (0.5 + 0.43 * Math.cos(t * 0.24 + i * 2.1))
        const pool = c.createRadialGradient(x, y, 0, x, y, size * 0.46)
        pool.addColorStop(0, colors.sky + '46')
        pool.addColorStop(1, colors.sky + '00')
        c.fillStyle = pool
        c.globalAlpha = edgeGlow / 1.5
        c.fillRect(x - size * 0.46, y - size * 0.46, size * 0.92, size * 0.92)
      }
      c.globalAlpha = 1
      if (edgeGlow > 0 && pondLight !== 'Day') reflection(c, pondLight, t, w, h, edgeGlow)
      const travel = t * size * 0.131
      const fishSize = size * Math.min(1, 0.74 + (0.21 * w) / h)
      for (const [i, koi] of fish.entries()) {
        const glide = t * (0.85 + i * 0.12) + i * 3
        const d = koi.offset * orbit.length + travel + size * 0.052 * Math.sin(glide)
        const phase = t * (i ? 3.1 : 4.3) + i * 2.3 + 0.67 * Math.sin(glide)
        const lane = koi.lane + 4.3 * Math.sin(0.47 * t + i)
        if (!still) {
          const age = (t / 2.85 + i * 0.35) % 1
          const wake = orbit.at(d - age * 2.85 * size * 0.131 - koi.length * fishSize * 0.8)
          rings(c, wake.x, wake.y, age, size * 0.137)
        }
        drawFish(c, orbit, d, koi.length * fishSize, phase, lane, koi.skin)
      }
      if (!still) {
        const active = activeLineIndex(score.phrases, time)
        for (let j = active; j >= 0 && j >= active - 1; j--) {
          const phrase = score.phrases[j]
          const at = score.tokens[phrase.hero].timeMs
          // A petal touches down on the emphasized syllable, then drifts
          // independently from the rings spreading out at the point of impact.
          const age = ramp(time, at, 2550 / motionSpeed)
          const x = w * (0.5 + 0.11 * Math.sin(j * 2.4))
          const y = h * 0.716
          rings(c, x, y, age, size * 0.25)
          const fall = ramp(time, at - 330 / motionSpeed, 330 / motionSpeed)
          if (fall > 0 && age < 1 && particles > 0) {
            const k = size * 0.00235
            c.save()
            c.translate(
              x + size * (0.036 * Math.sin(fall * Math.PI) + 0.06 * age),
              y + size * (0.08 * (fall - 1) + 0.024 * age),
            )
            c.rotate(j + 2 * fall + 0.6 * age)
            c.scale(k, k * (0.72 + 0.24 * Math.cos(fall * turn)))
            c.globalAlpha = Math.min(1, 2 * fall, 2 * (1 - age), particles)
            c.fillStyle = colors.petal
            c.fill(flake)
            c.restore()
          }
        }
      }
      for (const [x, y, d, a, index] of plants) {
        c.save()
        c.translate(
          w * x + size * 0.006 * Math.sin(t * 0.45 + a),
          h * y + size * 0.007 * Math.cos(t * 0.6 + x * 3),
        )
        c.rotate(a + 0.045 * Math.sin(t * 0.6 + y * 6))
        const r = size * d
        c.drawImage(leaves[index], -r / 2, -r / 2, r, r)
        c.restore()
      }
      // Cast the same light over the fish, lilies and pads.
      c.fillStyle = colors.tint
      c.fillRect(0, 0, w, h)
      for (let i = 0; i < particles * 76; i++) {
        const p = pollen[i]
        const x = (p.x + t * 0.007 + 0.02 * Math.sin(t * 0.38 + p.wave) + 1) % 1
        const y = (p.y + t * 0.011 + 0.025 * Math.sin(t * 0.26 + p.wave) + 1) % 1
        const near = Math.min(1, Math.hypot(x - 0.5, y - 0.5) * 5 - 1)
        if (near <= 0) continue
        c.save()
        c.translate(x * w, y * h)
        c.rotate(p.wave + t * 0.41)
        c.globalAlpha = near * (0.61 + 0.27 * Math.sin(p.wave + t * 1.5))
        if (i % 5 === 0) {
          const k = size * (0.0012 + 0.0006 * Math.cos(p.wave))
          c.scale(k, k)
          c.fillStyle = i % 2 ? colors.petal : colors.pollen
          c.fill(flake)
        } else {
          const r = Math.max(1, size * 0.003)
          if (moonlit && i % 3) {
            const glow = c.createRadialGradient(0, 0, 0, 0, 0, r * 6)
            glow.addColorStop(0, '#88fff9a0')
            glow.addColorStop(1, '#38baff00')
            c.fillStyle = glow
            c.fillRect(-6 * r, -6 * r, 12 * r, 12 * r)
          }
          c.fillStyle = i % 3 ? colors.pollen : colors.highlight
          c.fillRect(-r, -r, r, r * 1.7)
        }
        c.restore()
      }
    }
    const refresh = () => {
      last = -1
      render(clock.songTimeMs())
    }
    const sizeCanvas = () => {
      w = el.clientWidth
      h = el.clientHeight
      if (!w || !h) return
      size = Math.min(w, h)
      const ratio = Math.min(window.devicePixelRatio, 2, Math.sqrt(3200000 / (w * h)))
      el.width = Math.round(w * ratio)
      el.height = Math.round(h * ratio)
      c.setTransform(el.width / w, 0, 0, el.height / h, 0, 0)
      bed = water(w, h, pondLight)
      orbit = pondOrbit(w, h)
      refresh()
    }
    const observer = new ResizeObserver(sizeCanvas)
    observer.observe(el)
    const stop = clock.subscribe(render)
    motion.addEventListener('change', refresh)
    return () => {
      stop()
      observer.disconnect()
      motion.removeEventListener('change', refresh)
    }
  }, [clock, pondLight])
  return <canvas ref={canvas} className="pond" aria-hidden />
})
