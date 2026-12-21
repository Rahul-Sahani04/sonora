'use client'

import { memo, useLayoutEffect, useRef, useState } from 'react'
import { activeLineIndex, type PlaybackClock } from '@/lib/playback/clock'
import { camera, ease, handoff, point, ramp, smooth, type Phrase, type Score, type Token } from '@/lib/playback/score'
import { detectLocationPlace, emojiSeedFor, kineticStickers, wordEmoji } from '@/lib/playback/lyric-accents'
import type { StageSettings } from '@/lib/playback/stage-settings'
import type { StageTheme } from './stage-canvas'

interface Props {
  theme: StageTheme
  clock: PlaybackClock
  score: Score
  settings: StageSettings
  track: string
  accentsReady: boolean
}

function paint(el: HTMLElement | SVGElement, opacity: number, transform: string) {
  const alpha = String(opacity)
  if (el.style.opacity !== alpha) el.style.opacity = alpha
  if (el.style.transform !== transform) el.style.transform = transform
}

function reveal(word: Token, t: number, speed: number, reduced: boolean) {
  if (reduced) return Number(t >= word.timeMs)
  const span = Math.min(280 / speed, Math.max(70, (word.endMs - word.timeMs) * .8))
  return ease(ramp(t, word.timeMs - span * .31, span))
}

function Star({ word }: { word: Token }) {
  const [x, y] = point(word.index)
  const [a, b] = point(Math.max(0, word.index - 1))
  return <>
    <svg className="orbit" viewBox="0 0 100 100" preserveAspectRatio="none"
      style={{ transformOrigin: a + '% ' + b + '%' }} aria-hidden>
      <line x1={a} y1={b} x2={x} y2={y} />
    </svg>
    <div className="beacon" style={{ left: x + '%', top: y + '%' }}>
      <i>✦</i>
      <span style={{ fontSize: Math.min(3.7, 30 / word.text.length) + 'em' }}>{word.text}</span>
    </div>
  </>
}

function phraseView(phrase: Phrase, i: number, { theme, settings, track }: Props) {
  const { words, text, hero, right } = phrase
  const chat = theme === 'thread'
  const ink = theme === 'ink'
  const place = chat && settings.showAccents && detectLocationPlace(text)
  const reaction = chat && settings.showAccents && words.map(w => wordEmoji(w.text)).find(Boolean)
  const stickers = settings.showAccents && !chat && !ink
    ? kineticStickers(words, emojiSeedFor(track, 0, i, 0)) : null
  const sticker = stickers?.keys().next().value
  const subject = words.find(w => w.index === hero)!
  const layout = ink ? 'verse' : chat ? 'reply' : 'print'
  const size = Math.min(12, 92 / Math.max(subject.text.length, text.length * .36))
  return <div key={i} className={layout} data-right={right} data-layout={i % 3}
    style={chat ? undefined : { fontSize: `calc(min(${size}cqw, ${ink ? 8 : 16}cqh) * var(--lyric-scale))` }}>
    {place && <div className="location-map" aria-hidden><div className="map-water" /><div className="map-pin">•</div></div>}
    <div className="typeset">
      {words.map(w => <span className="mask-word" key={w.key} data-hero={w.index === hero}>
        <span className="glyph">{w.text}
          {settings.kineticFill && theme === 'kinetic' && <span aria-hidden className="wash">{w.text}</span>}
          {sticker === w.index && <sup aria-hidden>{stickers?.get(sticker)}</sup>}
        </span>
      </span>)}
    </div>
    {place && <small>{place}</small>}
    {reaction && <b aria-hidden>{reaction}</b>}
  </div>
}

function chartPainter(root: HTMLElement, score: Score, start: number, speed: number) {
  const nodes = Array.from(root.querySelectorAll<HTMLElement>('.beacon'))
  const beams = root.querySelectorAll('svg')
  return (t: number, reduced: boolean) => {
    const current = activeLineIndex(score.tokens, t)
    const [dx, dy] = reduced ? [0, 0] : camera(score.tokens, t)
    root.style.transform = `translate(${dx}%,${dy}%)`
    nodes.forEach((node, n) => {
      const i = start + n
      const w = score.tokens[i]
      const next = score.tokens[i+1]
      const entry = reveal(w, t, speed, reduced)
      const release = Math.min(next?.timeMs ?? Infinity, w.endMs + 250)
      const focus = reduced ? Number(i === current) : 1 - smooth(ramp(t, release - 65, 350 / speed))
      const age = current - i
      const advance = reduced || current < 0 ? 1 : smooth(ramp(t, score.tokens[current].timeMs, 250 / speed))
      const trail = Math.max(0, 1 - Math.max(0, age - 1 + advance) / 6)
      const opacity = entry * (.48 * trail + .52 * focus) * (1 - .86 * smooth(ramp(t, w.endMs + 1000, 900)))
      paint(node, opacity, `scale(${.47 + .53 * focus})`)
      const beam = beams[n]
      const draw = reduced ? entry : ease(ramp(t, w.timeMs - 110 / speed, 310 / speed))
      const gap = i && w.timeMs - score.tokens[i - 1].endMs > 1900
      const light = i && !gap ? trail * (.29 + .4 * focus) * (1 - smooth(ramp(t, w.endMs + 1200, 1600))) : 0
      paint(beam, light, `scale(${draw})`)
    })
  }
}

function phrasePainter(root: HTMLElement, props: Props, start: number) {
  const { score: { phrases }, settings: { motionSpeed: speed }, theme } = props
  const chat = theme === 'thread'
  const ink = theme === 'ink'
  const rows = Array.from(root.querySelectorAll<HTMLElement>('.reply,.print,.verse')).map((el, n) => {
    const i = start + n
    const glyphs = Array.from(el.querySelectorAll<HTMLElement>('.glyph')).map(glyph =>
      ({ glyph, wash: glyph.querySelector<HTMLElement>('.wash') }))
    return { el, i, phrase: phrases[i], glyphs, reaction: el.querySelector('b'), height: 0 }
  })
  const figure = root.querySelector<HTMLElement>('.ink-flight,.ink-boat')
  const measure = () => {
    if (chat) rows.forEach(row => { row.height = row.el.offsetHeight + 14 })
  }
  const render = (t: number, reduced: boolean) => {
    let lift = 0
    const active = activeLineIndex(phrases, t)
    if (figure) figure.style.transform = reduced ? '' : `translate(${12 * Math.sin(t / 7600)}%,${6 * Math.cos(t / 2900)}%)`
    for (let n = rows.length - 1; n >= 0; n--) {
      const { i, phrase, glyphs, el, height, reaction } = rows[n]
      const next = phrases[i + 1]
      const enter = reduced ? Number(i <= active) : handoff(phrases, i, t, speed)
      const exit = !next ? 0 : reduced ? Number(i < active) : handoff(phrases, i + 1, t, speed)
      const rest = 1 - .9 * smooth(ramp(t, phrase.endMs + 650, 850))
      const side = phrase.right ? 1 : -1
      if (chat) {
        const history = Math.max(0, lift / 360, (active - i - 1 + exit) / 6)
        const appear = reduced ? enter : ease(ramp(t, phrase.timeMs - 80 / speed, 370 / speed))
        const spring = 1 + .036 * Math.sin(appear * Math.PI) - .12 * (1 - appear)
        paint(el, appear * Math.max(0, 1 - history ** 1.6) * (1 - .18 * exit) * (rest + (1 - rest) * exit),
          `translate(${side * 24 * (1 - appear)}px,${-lift + 26 * (1 - appear)}px) scale(${spring})`)
        lift += height * enter
        if (reaction) reaction.style.opacity = String(exit)
      } else {
        const travel = 1 - enter - exit
        const scale = ink ? 1 : 1 - .22 * (1 - enter) - .53 * exit
        const tilt = ink || reduced ? 0 : (i % 3 - 1) * (1.6 + 6 * travel)
        paint(el, Math.min(1, enter * 2.8) * (1 - exit ** 1.6) * rest,
          `translate(${ink ? 0 : travel * side * 9}%, ${travel * (ink ? 72 : 41)}%) rotate(${tilt}deg) scale(${scale})`)
      }
      glyphs.forEach(({ glyph, wash }, j) => {
        const word = phrase.words[j]
        const p = reveal(word, t, speed, reduced)
        const finish = ramp(t, word.timeMs, word.endMs - word.timeMs)
        const lead = word.index === phrase.hero
        const x = chat || ink || lead ? 0 : side * (1 - p) * 36
        const y = (1 - p) * (chat ? 24 : ink ? 42 : lead ? 95 : 56)
        paint(glyph, Math.min(1, p * 1.6), `translate(${x}%,${y}%)`)
        if (wash) wash.style.clipPath = `inset(0 ${100 - finish * 100}% 0 0)`
      })
    }
  }
  return { measure, render }
}

export const MotionStage = memo(function MotionStage(props: Props) {
  const { score, clock, theme, settings } = props
  const root = useRef<HTMLDivElement>(null)
  const stars = theme === 'constellation'
  const list = stars ? score.tokens : score.phrases
  const [center, setCenter] = useState(() => activeLineIndex(list, clock.songTimeMs()))
  const index = Math.min(center, list.length - 1)
  const start = Math.max(0, index - (stars ? 7 : theme === 'thread' ? 6 : 1))
  const end = index + 3
  useLayoutEffect(() => {
    const stage = root.current!
    const media = matchMedia('(prefers-reduced-motion: reduce)')
    const painter = stars ? null : phrasePainter(stage, props, start)
    const render = painter?.render ?? chartPainter(stage, score, start, settings.motionSpeed)
    let last = -1
    const draw = (time: number) => {
      if (last === time) return
      last = time
      const current = activeLineIndex(list, time)
      if (current !== index) setCenter(current)
      render(time, media.matches)
    }
    const refresh = () => {
      painter?.measure()
      last = -1
      draw(clock.songTimeMs())
    }
    refresh()
    const observer = new ResizeObserver(refresh)
    if (theme === 'thread') stage.querySelectorAll('.reply').forEach(el => observer.observe(el))
    media.addEventListener('change', refresh)
    const stop = clock.subscribe(draw)
    return () => {
      stop()
      media.removeEventListener('change', refresh)
      observer.disconnect()
    }
  }, [props, index, start, list, clock, score, settings, stars, theme])
  const water = /\b(sea|ocean|river|sail|shore|tide|waves?|water)\b/i.test(score.phrases[index]?.text ?? '')
  return <div className="score" ref={root} aria-live="off">
    {theme === 'ink' && (water ? <div className="ink-boat" /> : <div className="ink-flight"><i /><i /><i /></div>)}
    {stars ? score.tokens.slice(start, end).map(word => <Star key={word.key} word={word} />)
      : score.phrases.slice(start, end).map((phrase, n) => phraseView(phrase, start + n, props))}
  </div>
})
