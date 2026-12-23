'use client'

import { memo, useLayoutEffect, useRef, useState } from 'react'
import { activeLineIndex, type PlaybackClock } from '@/lib/playback/clock'
import { ease, handoff, ramp, smooth, type Phrase, type Score, type Token } from '@/lib/playback/score'
import type { StageSettings } from '@/lib/playback/stage-settings'
import { typeFor } from '@/lib/playback/typography'
import { paintEntrance, wordText } from './word-motion'
import './afterglow.css'

interface Props {
  score: Score
  clock: PlaybackClock
  settings: StageSettings
}

type Face = 'title' | 'script' | 'mono' | 'white'
interface Row { face: Face; words: Token[] }

// Read in vocal order. Reserve the large line for a sustained word and give
// longer phrases a second, handwritten answer instead of shrinking everything.
function arrange(phrase: Phrase, index: number) {
  const { words, hero } = phrase
  const rows: Row[] = []
  const add = (face: Face, group: Token[]) => {
    if (group.length) rows.push({ face, words: group })
  }
  const end = words.length - 1
  const focus = words.findIndex(w => w.index === hero)
  if (end === 0) add(index % 2 ? 'white' : 'title', words)
  else if (index % 3 === 1) {
    const split = Math.min(end, Math.max(1, focus === end ? 1 : focus + 1))
    add('title', words.slice(0, split))
    add('mono', words.slice(split, end))
    add('script', words.slice(end))
  } else {
    add(index % 3 === 2 ? 'white' : 'mono', words.slice(0, focus))
    add('title', [words[focus]])
    add(index % 3 === 2 ? 'mono' : 'script', words.slice(focus + 1))
  }
  return rows
}

function Composition({ phrase, index, accents, animation }: { phrase: Phrase; index: number; accents: boolean; animation: string }) {
  const rows = arrange(phrase, index)
  return <div className="ag-composition" data-index={index} data-look={index % 3}>
    {accents && <svg className="ag-ornament" viewBox="-450 -240 900 480" aria-hidden>
      <path pathLength="1" strokeDasharray="1" d={index % 3 === 2
        ? 'M-428 -110 L-215 -85 -248 -224 -75 -145 39 -236 84 -159 294 -202 225 -81 433 -117 319 -6 421 93 222 79 268 212 57 149 -84 230 -135 146 -332 196 -237 68 -439 81 -323 -19 Z'
        : 'M-324 137 C-625 70 212 -223 355 -123 C541 7 -187 185 -324 137'} />
      <g className="ag-flare">
        <path d="M0 -38 Q2 -3 30 0 Q2 3 0 38 Q-2 3 -30 0 Q-2 -3 0 -38Z" />
        <path transform="translate(39 22) scale(.35)" d="M0 -38 Q2 -3 30 0 Q2 3 0 38 Q-2 3 -30 0 Q-2 -3 0 -38Z" />
      </g>
    </svg>}
    {rows.map(({ face, words }, j) => (
      <div key={j} className={`ag-row ag-${face}`} data-face={face}>
        {words.map(word => {
          const text = word.text
          return <span className="ag-token" key={word.key} data-index={word.index} data-hero={word.index === phrase.hero}>
            <span className="ag-fill">{wordText(text, animation)}</span>
            {face === 'title' && <span className="ag-outline" aria-hidden>{text}</span>}
          </span>
        })}
      </div>
    ))}
  </div>
}

function prepare(stage: HTMLElement, score: Score, settings: StageSettings) {
  const { phrases, tokens } = score
  const speed = settings.motionSpeed
  const scenes = Array.from(stage.querySelectorAll<HTMLElement>('.ag-composition'), element => {
    const index = Number(element.dataset.index)
    const phrase = phrases[index]
    const rows = Array.from(element.querySelectorAll<HTMLElement>('.ag-row'), row => {
      const words = Array.from(row.querySelectorAll<HTMLElement>('.ag-token'), node => ({
        node, word: tokens[Number(node.dataset.index)],
        fill: node.querySelector<HTMLElement>('.ag-fill')!,
        outline: node.querySelector<HTMLElement>('.ag-outline'),
      }))
      const face = row.dataset.face!
      return { row, words, face, fit: 1, width: 0, y: 0, height: 0 }
    })
    const title = rows.find(r => r.face === 'title') ?? rows[0]
    const signature = rows.find(r => r.face === 'script')
    return { index, element, phrase, rows, title, signature,
      line: element.querySelector<SVGPathElement>('.ag-ornament > path'),
      flare: element.querySelector<SVGGElement>('.ag-flare') }
  })

  // Batch reads at mount, font load and resize. Animate in design coordinates.
  const type = typeFor(settings)
  let spanWidth = 0
  let scale = 1
  function measure() {
    const width = stage.clientWidth
    const height = stage.clientHeight
    const portrait = height > width
    const span = portrait ? 790 : 980
    spanWidth = span * .84
    scale = Math.min(width / span, height / 530)
    for (const { rows } of scenes) {
      let extent = 0
      for (const row of rows) {
        const available = span * (row.face === 'script' ? .72 : .84)
        row.fit = Math.min(type.scale, available / Math.max(1, row.row.offsetWidth))
        row.width = row.row.offsetWidth * row.fit
        const h = type.face !== 'auto' ? row.row.offsetHeight : row.face === 'title' ? 182 : row.face === 'script' ? 130 : row.face === 'white' ? 104 : 80
        row.height = h * (type.face === 'auto' ? (type.leading || 100) / 100 : 1) * Math.min(1.15, Math.max(.38, row.fit))
        row.y = extent + row.height / 2
        extent += row.height
      }
      const shrink = Math.min(1, 455 / Math.max(1, extent))
      for (const row of rows) {
        row.y = (row.y - extent / 2) * shrink
        row.fit *= shrink
        row.width *= shrink
        row.height *= shrink
      }
    }
  }

  function render(t: number, reduced: boolean) {
    for (const { index, element, phrase, title, signature, rows, line, flare } of scenes) {
      const next = phrases[index + 1]
      const enter = reduced ? Number(t >= phrase.timeMs) : handoff(phrases, index, t, speed)
      const exit = !next ? 0 : reduced ? Number(t >= next.timeMs) : handoff(phrases, index + 1, t, speed)
      const rest = 1 - smooth(ramp(t, phrase.endMs + 700, 1000))
      const echo = next && next.timeMs - phrase.endMs < 1100 && !reduced
        ? .35 * (1 - smooth(ramp(t, next.timeMs + 150, 650))) : 0
      const alpha = Math.min(1, enter * 3) * (1 - exit * (1 - echo)) * rest
      element.style.opacity = String(alpha)
      if (!alpha) continue
      const dir = index % 2 ? 1 : -1
      const zoom = scale * (1 - .16 * (1 - enter) - .61 * exit)
      const travel = 1 - enter - exit
      element.style.transform = `translate(${scale * dir * travel * 126}px,${scale * (78 * (1 - enter) - 182 * exit)}px) rotate(${dir * travel * 7}deg) scale(${zoom})`

      const onset = title.words[0].word.timeMs
      if (line && flare) {
        line.style.strokeDashoffset = String(1 - (reduced ? Number(t >= onset) : smooth(ramp(t, onset - 155, 820 / speed))))
        const flash = reduced ? Number(t >= onset) : ease(ramp(t, onset, 380 / speed))
        flare.style.transform = `translate(${dir * 315}px, ${index % 3 === 2 ? 149 : -173}px) rotate(${(1 - flash) * 84}deg) scale(${flash})`
      }
      // Reframe the existing rows as each new register enters the scene.
      const arrivals = rows.map(r => {
        const at = r.words[0].word.timeMs
        return reduced ? 1 : smooth(ramp(t, at - 190 / speed, 440 / speed))
      })
      const shift = reduced ? 0 : rows.reduce((offset, row, n) =>
        offset + (n ? row.height * (1 - arrivals[n]) / 2 : 0), 0)
      rows.forEach(({ row, words, face, fit, width, y }, n) => {
        const script = face === 'script'
        const big = face === 'title'
        const tilt = script && type.face === 'auto' ? -10 : 0
        const answer = rows[0] === title && rows.length === 3 && signature
        const shiftX = (spanWidth - width) / 2
        const x = type.align === 'Left' ? -shiftX : type.align === 'Right' ? shiftX : type.align === 'Center' ? 0 : script ? dir * 56 : answer && n === 1 ? -dir * 102 : 0
        const lift = script && !answer && type.face === 'auto' ? 48 : 0
        const reveal = arrivals[n]
        const outline = big && signature ? arrivals[rows.length - 1] : 0
        const emphasis = big ? 1 - .085 * outline : 1
        row.style.transform = `translate(-50%,-50%) translate(${x}px,${y + shift - lift}px) rotate(${tilt}deg) scale(${fit * emphasis},${fit * emphasis * (big ? 1.15 : 1)})`
        words.forEach(({ node, word, fill, outline: edge }) => {
          const span = Math.min(script ? 640 : 310, Math.max(100, (word.endMs - word.timeMs) * .78)) / speed
          const p = reduced ? Number(t >= word.timeMs) : ramp(t, word.timeMs - Math.min(95, span * .3), span)
          if (type.animation !== 'Auto') {
            paintEntrance(node, word, t, speed, type.animation, reduced)
            if (edge) edge.style.opacity = '0'
            return
          }
          const ink = ease(p)
          node.style.opacity = String(Math.min(1, ink * 1.6))
          if (!p) return
          if (script) {
            const pen = 167 * (1 - (1 - p) ** 2) - 28
            node.style.clipPath = p === 1 ? 'none' :
              `polygon(-40% -60%, ${pen + 15}% -60%, ${pen - 10}% 160%, -40% 160%)`
          } else {
            const dx = big ? 0 : dir * 44 * (1 - ink)
            const dy = big ? 50 * (1 - ink) : -22 * (1 - ink)
            node.style.transform = `translate(${dx}px,${dy}px) scaleY(${big ? .62 + .38 * ink : 1})`
          }
          if (edge) {
            fill.style.opacity = String(1 - .92 * outline)
            edge.style.opacity = String(.25 + .75 * outline)
          }
        })
        row.style.opacity = String(reduced ? 1 : Math.min(1, reveal * 3))
      })
    }
  }
  return { measure, render }
}

export const Afterglow = memo(function Afterglow({ score, clock, settings }: Props) {
  const root = useRef<HTMLDivElement>(null)
  const { phrases } = score
  const [index, setIndex] = useState(() => activeLineIndex(phrases, clock.songTimeMs()))
  const start = Math.max(0, index - 1)
  useLayoutEffect(() => {
    const stage = root.current!
    const media = matchMedia('(prefers-reduced-motion: reduce)')
    const scene = prepare(stage, score, settings)
    let last = -1
    let alive = true
    const draw = (t: number) => {
      if (last === t) return
      last = t
      const active = activeLineIndex(phrases, t)
      if (index !== active) setIndex(active)
      scene.render(t, media.matches)
    }
    const refresh = () => {
      if (!alive) return
      scene.measure()
      last = -1
      draw(clock.songTimeMs())
    }
    refresh()
    const observer = new ResizeObserver(refresh)
    observer.observe(stage)
    document.fonts.ready.then(refresh)
    media.addEventListener('change', refresh)
    const stop = clock.subscribe(draw)
    return () => {
      alive = false
      stop()
      observer.disconnect()
      media.removeEventListener('change', refresh)
    }
  }, [clock, score, phrases, settings, index])
  return <div className="afterglow" ref={root} aria-live="off">
    {phrases.slice(start, index + 3).map((phrase, n) =>
      <Composition animation={typeFor(settings).animation} key={start+n} phrase={phrase} index={start+n} accents={settings.showAccents} />)}
  </div>
})
