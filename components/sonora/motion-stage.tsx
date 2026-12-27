'use client'

import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { activeLineIndex, type PlaybackClock } from '@/lib/playback/clock'
import { camera, ease, handoff, kineticEmphasis, point, ramp, smooth, type Phrase, type Score, type Token } from '@/lib/playback/score'
import { detectLocationPlace } from '@/lib/playback/lyric-accents'
import { planAccents, stickerPose } from '@/lib/playback/stickers'
import type { StageSettings } from '@/lib/playback/stage-settings'
import { typeFor } from '@/lib/playback/typography'
import { paintEntrance, wordText } from './word-motion'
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

function Star({ word, hero, animation }: { word: Token; hero: boolean; animation: string }) {
  const [x, y] = point(word.index)
  const [a, b] = point(Math.max(0, word.index - 1))
  return <>
    <svg className="orbit" viewBox="0 0 100 100" preserveAspectRatio="none"
      style={{ transformOrigin: a + '% ' + b + '%' }} aria-hidden>
      <line x1={a} y1={b} x2={x} y2={y} />
    </svg>
    <div className="beacon" data-above={y < 30} style={{ left: x + '%', top: y + '%' }}>
      <i>✦</i>
      <span data-hero={hero} style={{ fontSize: Math.min(3.7, 30 / word.text.length) + 'em' }}>{wordText(word.text, animation)}</span>
    </div>
  </>
}

function phraseView(phrase: Phrase, i: number, { theme, settings }: Props,
  picks?: ReturnType<typeof planAccents>[number]) {
  const { words, text, hero, right } = phrase
  const motion = typeFor(settings).animation
  const kineticAuto = theme === 'kinetic' && motion === 'Auto'
  const chat = theme === 'thread'
  const ink = theme === 'ink'
  const place = chat && settings.showAccents && detectLocationPlace(text)
  const reaction = chat ? picks?.values().next().value : undefined
  const stickers = chat ? undefined : picks
  const subject = words.find(w => w.index === hero)!
  const layout = ink ? 'verse' : chat ? 'reply' : 'print'
  const size = Math.min(12, 92 / Math.max(subject.text.length, text.length * .36))
  return <div key={i} className={layout} data-right={right} data-layout={i % 3}
    style={chat ? undefined : { fontSize: `calc(min(${size}cqw, ${ink ? 8 : 16}cqh) * var(--lyric-scale))` }}>
    {place && <div className="location-map" aria-hidden><div className="map-water" /><div className="map-pin">•</div></div>}
    <div className="typeset" dir="auto">
      {words.map((w, j) => {
        const sticker = stickers?.get(w.index)
        const next = words[j + 1]
        return <span className="mask-word" key={w.key} data-hero={w.index === hero}>
          {sticker && <span className="sticker" aria-hidden data-asset={sticker.asset}
            data-at={w.timeMs} data-seed={sticker.seed} data-next={next?.timeMs}>
            {sticker.asset ? <img src={`/stickers/${sticker.asset}.webp`} alt="" width={256} height={256} />
              : <span className="native-sticker">{sticker.emoji}</span>}
            {sticker.asset === 'wilted_flower' && <i />}
          </span>}
          <span className="glyph-window"><span className="glyph">{wordText(w.text, motion)}
            {settings.kineticFill && kineticAuto && <span aria-hidden className="wash">{w.text}</span>}
          </span></span>
          {kineticAuto && settings.showAccents && w.index === hero && i % 3 !== 2 &&
            <svg className="ink-stroke" aria-hidden viewBox="0 0 300 18" preserveAspectRatio="none">
              <path fill="currentColor" d="M1 14Q99 -4 242 2Q281 3 299 8Q239 5 200 8L218 9Q124 8 12 17L18 15Q-2 18 1 14Z" />
            </svg>}
        </span>
      })}
    </div>
    {place && <small>{place}</small>}
    {reaction && <span className="tapback" aria-hidden>
      {reaction.asset ? <img src={`/stickers/${reaction.asset}.webp`} alt="" width={40} height={40} />
        : <span>{reaction.emoji}</span>}
    </span>}
  </div>
}

function chartPainter(root: HTMLElement, score: Score, start: number, speed: number, motion: string) {
  const nodes = Array.from(root.querySelectorAll<HTMLElement>('.beacon'))
  const labels = root.querySelectorAll<HTMLElement>('.beacon span')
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
      const opacity = entry * (.74 * trail + .26 * focus) * (1 - .8 * smooth(ramp(t, w.endMs + 1900, 1100)))
      paint(node, opacity, `scale(${.52 + .48 * focus})`)
      if (motion !== 'Auto') paintEntrance(labels[n], w, t, speed, motion, reduced)
      const beam = beams[n]
      const draw = reduced ? entry : ease(ramp(t, w.timeMs - 110 / speed, 310 / speed))
      const gap = i && w.timeMs - score.tokens[i - 1].endMs > 1900
      const light = i && !gap ? trail * (.55 + .3 * focus) * (1 - smooth(ramp(t, w.endMs + 2000, 1600))) : 0
      paint(beam, light, `scale(${draw})`)
    })
  }
}

function phrasePainter(root: HTMLElement, props: Props, start: number) {
  const { score: { phrases }, settings: { motionSpeed: speed }, theme } = props
  const chat = theme === 'thread'
  const ink = theme === 'ink'
  const motion = typeFor(props.settings).animation
  const rows = Array.from(root.querySelectorAll<HTMLElement>('.reply,.print,.verse')).map((el, n) => {
    const i = start + n
    const glyphs = Array.from(el.querySelectorAll<HTMLElement>('.glyph')).map(glyph =>
      ({ glyph, wash: glyph.querySelector<HTMLElement>('.wash') }))
    const stroke = el.querySelector<SVGElement>('.ink-stroke')
    const accents = Array.from(el.querySelectorAll<HTMLElement>('.sticker'), sticker => ({
      el: sticker, asset: sticker.dataset.asset ?? 'native', at: Number(sticker.dataset.at),
      next: Number(sticker.dataset.next ?? Infinity), seed: Number(sticker.dataset.seed),
      petal: sticker.querySelector('i'),
    }))
    return { el, i, phrase: phrases[i], glyphs, stroke, accents, reaction: el.querySelector<HTMLElement>('.tapback'), height: 0 }
  })
  const figure = root.querySelector<HTMLElement>('.ink-flight,.ink-boat')
  const measure = () => {
    if (chat) rows.forEach(row => { row.height = row.el.offsetHeight + 14 })
    // A wrapped emphasis word can have lyrics immediately above it.
    // Position its sticker at the open edge, using untransformed layout boxes.
    if (theme === 'kinetic') for (const { accents } of rows) {
      for (const { el } of accents) {
        const word = el.parentElement!
        if (word.dataset.hero !== 'true' || !el.hasAttribute('data-next')) continue
        const previous = word.previousElementSibling as HTMLElement | null
        const next = word.nextElementSibling as HTMLElement | null
        if (!previous || previous.offsetTop + previous.offsetHeight <= word.offsetTop + 1) {
          el.dataset.edge = 'left'
        } else if (!next || next.offsetTop >= word.offsetTop + word.offsetHeight - 1) {
          el.dataset.edge = 'right'
        } else delete el.dataset.edge
      }
    }
  }
  const render = (t: number, reduced: boolean) => {
    let lift = 0
    const active = activeLineIndex(phrases, t)
    if (figure) figure.style.transform = reduced ? '' : `translate(${12 * Math.sin(t / 7600)}%,${6 * Math.cos(t / 2900)}%)`
    for (let n = rows.length - 1; n >= 0; n--) {
      const { i, phrase, glyphs, stroke, el, height, reaction, accents } = rows[n]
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
        if (reaction) {
          const last = phrase.words.at(-1)!
          const at = Math.min(last.timeMs + 180, last.endMs, next?.timeMs ?? Infinity)
          const p = reduced ? Number(t >= at) : ramp(t, at, 420 / speed)
          const pop = 1 - (1 - p) ** 3 * Math.cos(p * Math.PI * 2.5)
          paint(reaction, Math.min(1, p * 5), `scale(${pop}) rotate(${side * 16 * (1 - pop)}deg)`)
        }
      } else {
        const travel = 1 - enter - exit
        const scale = ink ? 1 : 1 - .22 * (1 - enter) - .53 * exit
        const tilt = ink || reduced ? 0 : (i % 3 - 1) * (1.6 + 6 * travel)
        paint(el, Math.min(1, enter * 2.8) * (1 - exit ** 1.6) * rest,
          `translate(${ink ? 0 : travel * side * 9}%, ${travel * (ink ? 72 : 41)}%) rotate(${tilt}deg) scale(${scale})`)
      }
      for (const accent of accents) {
        const elapsed = (t - accent.at) * speed
        const pose = stickerPose(accent.asset, elapsed, exit, reduced, accent.seed)
        const release = reduced ? Number(t >= accent.next)
          : smooth(ramp(t, Math.max(accent.next, accent.at + 260), 410 / speed))
        const drift = accent.seed % 2 ? 22 : -22
        paint(accent.el, pose.alpha * (1 - release),
          `translate(${drift * release}%, ${-40 * release}%) ${pose.transform}`)
        if (accent.petal) {
          const fall = ramp(elapsed, 340, 820)
          paint(accent.petal, reduced ? 0 : Math.sin(fall * Math.PI),
            `translate(${130 * Math.sin(fall * Math.PI) + 250 * fall}%,${570 * fall ** 2}%) rotate(${fall * 180}deg)`)
        }
      }
      glyphs.forEach(({ glyph, wash }, j) => {
        const word = phrase.words[j]
        const lead = word.index === phrase.hero
        if (motion !== 'Auto') paintEntrance(glyph, word, t, speed, motion, reduced)
        else if (theme === 'kinetic' && lead) {
          const pose = kineticEmphasis(word, t, speed, reduced)
          paint(glyph, pose.opacity, pose.transform)
          if (stroke) stroke.style.clipPath = `inset(0 ${100 - pose.stroke * 100}% 0 0)`
        } else {
          const p = reveal(word, t, speed, reduced)
          const x = chat || ink ? 0 : side * (1 - p) * 36
          const y = (1 - p) * (chat ? 24 : ink ? 42 : 56)
          paint(glyph, Math.min(1, p * 1.6), `translate(${x}%,${y}%)`)
        }
        if (wash) {
          const finish = reduced ? Number(t >= word.timeMs) : ramp(t, word.timeMs, word.endMs - word.timeMs)
          wash.style.clipPath = `inset(0 ${100 - finish * 100}% 0 0)`
        }
      })
    }
  }
  return { measure, render }
}

export const MotionStage = memo(function MotionStage(props: Props) {
  const { score, clock, theme, settings } = props
  const root = useRef<HTMLDivElement>(null)
  const stars = theme === 'constellation'
  const accents = useMemo(() => {
    if (!settings.showAccents || (theme !== 'kinetic' && theme !== 'thread')) return []
    return planAccents(score.phrases, props.track, theme === 'thread')
  }, [score, props.track, props.accentsReady, settings.showAccents, theme])
  const heroes = useMemo(() => new Set(score.phrases.map(p => p.hero)), [score])
  const list = stars ? score.tokens : score.phrases
  const [center, setCenter] = useState(() => activeLineIndex(list, clock.songTimeMs()))
  const index = Math.min(center, list.length - 1)
  const start = Math.max(0, index - (stars ? 7 : theme === 'thread' ? 6 : 1))
  const end = index + 3
  useLayoutEffect(() => {
    const stage = root.current!
    const media = matchMedia('(prefers-reduced-motion: reduce)')
    const painter = stars ? null : phrasePainter(stage, props, start)
    const render = painter?.render ?? chartPainter(stage, score, start, settings.motionSpeed, typeFor(settings).animation)
    // Drive Ink's decorative CSS keyframes from the same capped lyric clock.
    let scenery: Animation[] = []
    let last = -1
    const draw = (time: number) => {
      if (last === time) return
      last = time
      const current = activeLineIndex(list, time)
      if (current !== index) setCenter(current)
      for (const animation of scenery) animation.currentTime = time
      render(time, media.matches)
    }
    const refresh = () => {
      if (theme === 'ink') scenery = stage.getAnimations({ subtree: true })
      painter?.measure()
      last = -1
      draw(clock.songTimeMs())
    }
    refresh()
    const observer = new ResizeObserver(refresh)
    if (theme === 'thread') stage.querySelectorAll('.reply').forEach(el => observer.observe(el))
    if (theme === 'kinetic') stage.querySelectorAll('.typeset').forEach(el => observer.observe(el))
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
    {stars ? score.tokens.slice(start, end).map(word => <Star animation={typeFor(settings).animation} key={word.key} hero={heroes.has(word.index)} word={word} />)
      : score.phrases.slice(start, end).map((phrase, n) => phraseView(phrase, start + n, props, accents[start + n]))}
  </div>
})
