'use client'

import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { activeLineIndex, type PlaybackClock } from '@/lib/playback/clock'
import { ramp, smooth, type Score } from '@/lib/playback/score'
import type { StageSettings } from '@/lib/playback/stage-settings'
import { typeFor } from '@/lib/playback/typography'
import { paintEntrance, wordText } from './word-motion'
import { makeRoll, printCues } from './polaroid-roll'
import './polaroid.css'

interface Props {
  photos: string[]
  score: Score
  clock: PlaybackClock
  settings: StageSettings
}

function fitCaptions(stage: HTMLElement) {
  if (!stage.isConnected) return
  stage.querySelectorAll<HTMLElement>('.scene-line').forEach(line => {
    const area = line.parentElement!
    line.style.fontSize = ''
    let size = parseFloat(getComputedStyle(line).fontSize)
    // Prefer one line when it only takes a small adjustment.
    for (let step = 0; step < 10; step++) {
      const tall = line.offsetHeight > area.clientHeight
      if (!tall && (step >= 3 || line.offsetHeight < 1.55 * size)) break
      size *= tall ? Math.max(.6, Math.min(.94, Math.sqrt(area.clientHeight / line.offsetHeight))) : .95
      line.style.fontSize = size + 'px'
    }
  })
}

function getPrint(el: HTMLElement) {
  return {
    el, id: Number(el.dataset.print),
    image: el.querySelector('img')!,
    wash: el.querySelector<HTMLElement>('.print-wash')!,
    caption: el.querySelector<HTMLElement>('.print-caption')!,
    shade: el.querySelector<HTMLElement>('.paper-shade')!,
    doodle: el.querySelector<SVGElement>('.paper-stars')!,
    words: Array.from(el.querySelectorAll<HTMLElement>('.scene-word'), word => ({
      el: word, stroke: word.querySelector('svg'), lastInk: -1,
    })),
  }
}

// Pull the next print clear of the stack before lifting it over the top.
// All distances are fractions of the paper size, independent of the viewport.
function position(print: ReturnType<typeof getPrint>, slot: number, t: number, portrait: boolean) {
  const { id, el, shade, caption } = print
  const tilt = id % 2 ? 2.7 : -3.4
  const side = portrait ? 27 : 72
  const drop = portrait ? 22 : 6
  let x = 0, y = 0, angle = 0, scale = .8, light = 0, opacity = 1, layer = 0
  if (slot === 0) {
    const lift = smooth(ramp(t, 0, .25))
    const slide = smooth(ramp(t, .25, .55))
    const arc = Math.sin(Math.PI * slide)
    light = slide
    x = (side + (102 - side) * lift) * (1 - slide) - 4 * arc
    y = -(drop + 3 * lift) * (1 - slide) - 4 * arc
    angle = (12 + 5 * lift) * (1 - slide) + tilt * slide - 4 * arc
    scale += .2 * slide + .082 * arc
    layer = t < .25 ? 1 : 3
  } else if (slot === -1) {
    const slide = smooth(ramp(t, 0, .78))
    light = 1 - slide
    x = -side * slide
    y = drop * slide + 3 * Math.sin(Math.PI * slide)
    angle = tilt * light - 13 * slide
    scale += .2 * light
    layer = 2
  } else {
    const entering = slot === 1
    opacity = entering ? smooth(ramp(t, .2, .62)) : 1 - smooth(ramp(t, .18, .55))
    x = entering ? side + 16 * (1 - opacity) : -side - 12 * (1 - opacity)
    y = entering ? -drop : drop
    angle = entering ? 12 + 6 * (1 - opacity) : -13 - 7 * (1 - opacity)
  }
  el.style.transform = `translate(${x}%,${y}%) rotate(${angle}deg) scale(${scale})`
  el.style.opacity = String(opacity)
  el.style.zIndex = String(layer)
  shade.style.opacity = String(1 - light)
  const reveal = slot === 0 ? smooth(ramp(t, .28, .27)) : slot === 1 ? 0 : 1
  caption.style.opacity = String(reveal)
  print.doodle.style.opacity = String(1 - reveal)
  const tuck = slot < 0 && !portrait && id >= 0 ? 1 - light : 0
  caption.style.transform = `translateX(${-14 * tuck}%) scale(${1 - .31 * tuck})`
}

export const Polaroid = memo(function Polaroid({ photos, score: { phrases }, clock, settings }: Props) {
  const { motionSpeed: speed, filmStock, edgeGlow, particles } = settings
  const type = typeFor(settings)
  const root = useRef<HTMLDivElement>(null)
  const roll = useMemo(() => makeRoll(phrases), [phrases])
  const cues = useMemo(() => printCues(phrases, speed), [phrases, speed])
  const [index, setIndex] = useState(() => Math.max(0, activeLineIndex(cues, clock.songTimeMs())))

  useLayoutEffect(() => {
    const stage = root.current!
    const motion = matchMedia('(prefers-reduced-motion: reduce)')
    const prints = Array.from(stage.querySelectorAll<HTMLElement>('.instant-print'), getPrint)
    const dust = stage.querySelector<HTMLElement>('.sun-dust')!
    let portrait = false
    let last = -1
    let lastMove = -1
    const paint = (time: number) => {
      if (last === time) return
      const still = motion.matches
      const next = Math.max(0, activeLineIndex(still ? phrases : cues, time))
      if (next !== index) return setIndex(next)
      const cue = cues[index]
      const move = !cue?.duration || still ? 1 : ramp(time, cue.timeMs, cue.duration)
      const phase = still ? 0 : time * speed * .00035
      dust.style.transform = `translate(${4 * Math.sin(phase)}%,${7 * Math.cos(phase * .73)}%)`
      for (const print of prints) {
        const slot = print.id - index
        if (move !== lastMove) position(print, slot, move, portrait)
        const phrase = phrases[print.id]
        if (!phrase) continue
        // Skip settled prints, including when seeking inside the same pause.
        const finish = Math.max(phrase.endMs + 250, phrase.timeMs + 1080 / speed)
        if (last >= 0 && (Math.min(last, time) >= finish ||
          Math.max(last, time) < phrase.timeMs - 200)) continue
        const { image, wash, words } = print
        const elapsed = time - phrase.timeMs
        const developed = still ? 1 : smooth(ramp(elapsed, -180, 1080 / speed))
        wash.style.opacity = String(.53 * (1 - developed))
        const zoom = still ? 0 : smooth(ramp(elapsed, -200, phrase.endMs - phrase.timeMs + 450))
        image.style.transform = `scale(${1 + .055 * (print.id % 2 ? 1 - zoom : zoom)})`
        words.forEach((run, i) => {
          const { el, stroke } = run
          const word = phrase.words[i]
          const ink = still ? Number(time >= word.timeMs)
            : ramp(time, word.timeMs, Math.min(570 / speed, word.endMs - word.timeMs))
          if (type.animation !== 'Auto') paintEntrance(el, word, time, speed, type.animation, still)
          if (run.lastInk === ink) return
          run.lastInk = ink
          if (type.animation === 'Auto') el.style.setProperty('--sung', ink * 110 - 5 + '%')
          stroke?.setAttribute('stroke-dashoffset', String(1 - ink))
        })
      }
      last = time
      lastMove = move
    }
    const refresh = () => {
      last = lastMove = -1
      portrait = stage.clientWidth < stage.clientHeight * 1.15
      fitCaptions(stage)
      paint(clock.songTimeMs())
    }
    const observer = new ResizeObserver(refresh)
    observer.observe(stage)
    refresh()
    document.fonts.addEventListener('loadingdone', refresh)
    motion.addEventListener('change', refresh)
    const stop = clock.subscribe(paint)
    return () => {
      stop()
      observer.disconnect()
      document.fonts.removeEventListener('loadingdone', refresh)
      motion.removeEventListener('change', refresh)
    }
  }, [index, cues, phrases, clock, type, speed])

  return <div className="record-scene scene-polaroid" ref={root} data-stock={filmStock}>
    <div className="print-desk" />
    <div className="album-stack">
      {[-2, -1, 0, 1].map(slot => {
        const id = index + slot
        const phrase = phrases[id]
        const photo = roll[id + 1]
        if (photo === undefined) return null
        const original = `/polaroid/${photo}.jpg`
        const count = Math.max(3, photos.length)
        const source = photos[(id + count) % count] ?? original
        return <div className="instant-print" key={id} data-print={id} data-flipped={id % 2 !== 0} aria-hidden={slot !== 0}>
          <div className="exposure">
            <img src={source} alt="" onError={event => {
              if (event.currentTarget.src.startsWith('blob:')) event.currentTarget.src = original
            }} />
            <div className="print-wash" />
            <div className="print-leak" style={{ opacity: edgeGlow * .46 }} />
          </div>
          <div className="print-caption">
            {phrase ? <>
              <span className="sr-only">{phrase.text}</span>
              <div className="scene-line" dir="auto" aria-hidden>
                {phrase.words.map(word =>
                  <span className="scene-word" data-hero={word.index === phrase.hero} key={word.key}>
                    {word.index === phrase.hero && <svg viewBox="0 0 120 10" preserveAspectRatio="none" strokeDasharray="1">
                      <path pathLength="1" d="M2 7 Q49 0 118 3 Q77 3 28 9" />
                    </svg>}
                    {wordText(word.text, type.animation)}
                  </span>)}
              </div>
            </> : <svg className="paper-heart" viewBox="0 0 58 40">
              <path d="M28 37C22 28 1 16 8 7Q16 -3 27 15C43 -8 61 4 41 24L25 38Q30 29 42 20" />
            </svg>}
          </div>
          <svg className="paper-stars" viewBox="0 0 85 54" aria-hidden>
            <path d="M36 4 Q36 24 53 26 Q37 29 33 49 Q34 29 17 28 Q32 24 36 4 M59 4 Q60 14 70 15 Q59 16 58 28 Q57 16 49 16 Q58 14 59 4 M10 9L16 17 M7 16L12 19 M51 39L57 44" />
          </svg>
          <div className="paper-shade" />
        </div>
      })}
    </div>
    <div className="sun-dust" style={{ opacity: particles * .5 }} />
  </div>
})
