'use client'

import { useEffect, useRef, useState } from 'react'
import { activeLineIndex, type PlaybackClock } from '@/lib/playback/clock'
import type { Score } from '@/lib/playback/score'

export function MotionDebug({ score, clock, theme, preview, playing, duration, transport }: {
  score: Score
  clock: PlaybackClock
  theme: string
  preview: boolean
  playing: boolean
  duration: number
  transport: (position: number, play: boolean, rate: number) => void
}) {
  const [enabled, enable] = useState(false)
  const output = useRef<HTMLOutputElement>(null)
  const slider = useRef<HTMLInputElement>(null)
  const rate = useRef(1)
  useEffect(() => enable(new URLSearchParams(location.search).has('motion')), [])
  useEffect(() => {
    if (!enabled) return
    let start = performance.now()
    let frames = 0
    return clock.subscribe((time, frame) => {
      frames++
      if (frame - start < 200 || !output.current) return
      const ms = (frame - start) / frames
      const word = score.tokens[activeLineIndex(score.tokens, time)]
      const phrase = activeLineIndex(score.phrases, time)
      const raw = Math.round(clock.positionMs())
      if (slider.current) slider.current.value = String(raw)
      output.current.value = [
        theme, raw + ' ms', 'offset ' + (clock.getGlobalOffsetMs() + clock.getUserOffsetMs()),
        'phrase ' + (phrase + 1), word && time < word.endMs ? word.text + ' @ ' + word.timeMs + (word.estimated ? ' est.' : '') : 'rest',
        Math.round(1000 / ms) + ' fps', ms.toFixed(1) + ' ms/frame',
      ].join(' · ')
      start = frame
      frames = 0
    })
  }, [enabled, clock, score, theme])
  if (!enabled) return null
  return <aside className="motion-debug">
    <output ref={output} />
    {preview && <>
      <button onClick={() => transport(clock.positionMs(), !playing, rate.current)}>{playing ? 'Pause' : 'Play'}</button>
      <button onClick={() => transport(Math.max(0, clock.positionMs() - 2000), true, rate.current)}>Replay 2s</button>
      <select aria-label="Speed" defaultValue="1" onChange={e => {
        rate.current = Number(e.target.value)
        transport(clock.positionMs(), playing, rate.current)
      }}>{[.25, .5, 1, 1.5, 2].map(r => <option key={r} value={r}>{r}×</option>)}</select>
      <input ref={slider} type="range" aria-label="Scrub preview" min="0" max={duration} step="1"
        onChange={e => transport(Number(e.target.value), false, rate.current)} />
    </>}
  </aside>
}
