'use client'

import { memo, useLayoutEffect, useRef, useState } from 'react'
import { activeLineIndex, type PlaybackClock } from '@/lib/playback/clock'
import { ease, ramp, type Phrase, type Score } from '@/lib/playback/score'
import type { StageSettings } from '@/lib/playback/stage-settings'
import { typeFor } from '@/lib/playback/typography'
import { paintEntrance, wordText } from './word-motion'
import './record-scenes.css'

export type RecordScene = 'vinyl' | 'polaroid' | 'ocean' | 'ride' | 'aurora' | 'koi'

interface Props {
  theme: RecordScene
  cover?: string
  score: Score
  clock: PlaybackClock
  settings: StageSettings
}

const photoSequence = [0, 1, 3, 7, 4, 5, 2, 6]

function photograph(phrases: Phrase[], index: number) {
  const line = phrases[index]?.text ?? ''
  if (/\bparis\b/i.test(line)) return 4
  if (/\b(stars?|galaxy|moon)\b/i.test(line)) return 2
  if (/\b(sea|ocean|beach|waves?)\b/i.test(line)) return 7
  if (/\b(road|drive|highway)\b/i.test(line)) return 3
  if (/\b(city|street|neon)\b/i.test(line)) return 1
  return photoSequence[(index + photoSequence.length) % photoSequence.length]
}

function Disc({ cover }: { cover?: string }) {
  return <div className="deck" aria-hidden>
    <div className="platter">
      <div className="rotor">
        <div className="lp-label">{cover ? <img src={cover} alt="" /> : <><small>STEREO</small><small>33 ⅓</small></>}</div>
      </div>
      <div className="spindle" />
    </div>
    <div className="pivot"><div className="tonearm"><i /></div></div>
  </div>
}

function Print({ photo, children }: { photo: number; children?: React.ReactNode }) {
  return <div className="instant-print">
    <div className="exposure"><img src={`/polaroid/${photo}.jpg`} alt="" /></div>
    {children}
  </div>
}

function paintWords(
  words: HTMLElement[], phrase: Phrase, time: number, speed: number, still: boolean, theme: RecordScene, animation: string,
) {
  words.forEach((el, i) => {
    const word = phrase.words[i]
    const span = Math.min(210 / speed, word.endMs - word.timeMs)
    const reveal = still ? Number(time >= word.timeMs) : ease(ramp(time, word.timeMs, span))
    if (animation !== 'Auto') {
      paintEntrance(el, word, time, speed, animation, still)
    } else if (theme === 'koi') {
      // The phrase is legible before it is sung. A small crest follows the voice.
      const progress = ramp(time, word.timeMs, word.endMs - word.timeMs)
      const crest = still ? 0 : Math.sin(Math.PI * progress)
      el.style.opacity = String(.58 + .42 * reveal)
      el.style.transform = still ? '' : `translateY(${(1-reveal)*.1-crest*.064}em)`
    } else if (theme === 'polaroid') {
      el.style.clipPath = `inset(-20% ${105 - reveal * 110}% -20% -5%)`
    } else {
      el.style.opacity = String(.42 + .58 * reveal)
      el.style.transform = still ? '' : `translateY(${(1 - reveal) * .12}em)`
    }
    const active = time >= word.timeMs && time < word.endMs
    el.classList.toggle('sounding', active)
  })
}

// Keep only the active phrase and its immediate context in the DOM. All
// continuous motion is sampled from the same clock, including paused seeks.
export const RecordScenes = memo(function RecordScenes({ theme, cover, score, clock, settings }: Props) {
  const { motionSpeed: speed } = settings
  const type = typeFor(settings)
  const root = useRef<HTMLDivElement>(null)
  const { phrases, tokens } = score
  const [index, setIndex] = useState(() => activeLineIndex(phrases, clock.songTimeMs()))
  const current = phrases[index]
  const before = phrases[index - 1]
  const after = phrases[index + 1]

  // Fit once per phrase or change of metrics. Reserve room for the next
  // line, the print border, or the sun without measuring on playback ticks.
  useLayoutEffect(() => {
    const stage = root.current!
    const line = stage.querySelector<HTMLElement>('.scene-line')
    if (!line) return
    const fit = () => {
      if (!line.isConnected) return
      const portrait = stage.clientWidth < stage.clientHeight * 1.1
      const height = theme === 'polaroid'
        ? line.parentElement!.clientHeight * .20
        : theme === 'koi' ? stage.clientHeight * .37
        : stage.clientHeight * (theme !== 'vinyl' ? .29 : portrait ? .25 : .58)
      line.style.fontSize = ''
      let size = parseFloat(getComputedStyle(line).fontSize)
      for (let step = 0; step < 5 && line.offsetHeight > height; step++) {
        size *= Math.max(.65, Math.min(.92, Math.sqrt(height / line.offsetHeight)))
        line.style.fontSize = size + 'px'
      }
    }
    const observer = new ResizeObserver(fit)
    observer.observe(stage)
    fit()
    void document.fonts.ready.then(fit)
    return () => observer.disconnect()
  }, [current, type, theme])

  useLayoutEffect(() => {
    const stage = root.current!
    const motion = matchMedia('(prefers-reduced-motion: reduce)')
    const rotor = stage.querySelector<HTMLElement>('.rotor')
    const arm = stage.querySelector<HTMLElement>('.tonearm')
    const photo = stage.querySelector<HTMLElement>('.instant-print:last-child')
    const frame = photo?.querySelector('img')
    const line = stage.querySelector<HTMLElement>('.scene-line')
    const words = Array.from(stage.querySelectorAll<HTMLElement>('.scene-word'))
    const duration = Math.max(1, tokens.at(-1)?.endMs ?? 0)
    let last = -1
    const paint = (time: number) => {
      if (last === time) return
      last = time
      const next = activeLineIndex(phrases, time)
      if (next !== index) return setIndex(next)
      const still = motion.matches
      if (rotor && arm && !still) {
        // 33 ⅓ rpm = 200 degrees per second at normal speed.
        rotor.style.transform = `rotate(${time * .2 * speed}deg)`
        arm.style.transform = `rotate(${14 + 15 * Math.min(1, time / duration)}deg)`
      }
      if (!current || !line) return
      const span = Math.min(520 / speed, (current.endMs - current.timeMs) * .45)
      const enter = still ? 1 : ease(ramp(time, current.timeMs, span))
      const leave = ramp(time, current.endMs + 700, still ? 1 : 600)
      if (photo && frame) {
        const tilt = index % 2 ? 3 : -3
        photo.style.transform = `translateY(${(enter - 1) * 32}%) rotate(${tilt * (3 - 2 * enter)}deg)`
        frame.style.opacity = String(.25 + .75 * enter)
        const zoom = still ? 1 : 1 + .07 * ramp(time, current.timeMs, current.endMs - current.timeMs)
        frame.style.transform = `scale(${zoom})`
      } else if (theme === 'koi') {
        line.style.transform = still ? '' : `translateY(${(1-enter)*.16}em)`
      } else {
        line.style.transform = `translateY(${(1 - enter) * 24}%)`
      }
      line.style.opacity = String((.6 + .4 * enter) * (1 - leave))
      paintWords(words, current, time, speed, still, theme, type.animation)
    }
    const refresh = () => {
      last = -1
      if (rotor && arm) {
        rotor.style.transform = ''
        arm.style.transform = ''
      }
      paint(clock.songTimeMs())
    }
    refresh()
    motion.addEventListener('change', refresh)
    const stop = clock.subscribe(paint)
    return () => {
      motion.removeEventListener('change', refresh)
      stop()
    }
  }, [clock, current, phrases, tokens, index, speed, theme, type.animation])

  const line = current && <div className="scene-line" dir="auto" key={index}>
    {theme === 'koi' && <span className="sr-only">{current.text}</span>}
    {current.words.map(word => <span className="scene-word" aria-hidden={theme === 'koi' || undefined}
      data-hero={word.index === current.hero} key={word.key}>{wordText(word.text, type.animation)}</span>)}
  </div>
  return <div className={`record-scene scene-${theme}`} ref={root}>
    {theme === 'vinyl' && <>
      <Disc cover={cover} />
      <div className="sleeve">
        <div className="adjacent">{before?.text}</div>
        {line}
        <div className="adjacent">{after?.text}</div>
      </div>
    </>}
    {theme === 'polaroid' && <div className="album-stack">
      <Print photo={photograph(phrases, index - 1)} />
      <Print photo={photograph(phrases, index + 1)} />
      <Print key={index} photo={photograph(phrases, index)}>{line}</Print>
    </div>}
    {theme !== 'vinyl' && theme !== 'polaroid' && line}
  </div>
})
