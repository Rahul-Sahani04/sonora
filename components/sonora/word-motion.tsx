import { ramp } from '@/lib/playback/score'
import type { Token } from '@/lib/playback/score'

const segmenter = typeof Intl.Segmenter === 'function'
  ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null

export function wordText(text: string, animation: string) {
  if (animation !== 'Typewriter') return text
  const letters = segmenter ? Array.from(segmenter.segment(text), part => part.segment) : Array.from(text)
  return letters.map((letter, i) => <b key={i} className="type-letter">{letter}</b>)
}

const runs = new WeakMap<HTMLElement, { letters: NodeListOf<HTMLElement>; shown: number }>()

// The existing renderers own scene movement. Only override the word entrance.
// Derive every frame from playback time so pause and backward seek are exact.
export function paintEntrance(el: HTMLElement, word: Token, time: number, speed: number,
  motion: string, reduced: boolean) {
  const duration = Math.max(1, word.endMs - word.timeMs)
  const progress = reduced ? Number(time >= word.timeMs)
    : ramp(time, word.timeMs, motion === 'Karaoke' ? duration : Math.min(duration, 420 / speed))
  el.style.opacity = String(motion === 'Fade' ? progress : motion === 'Karaoke' ? 1 : Number(progress > 0))
  el.style.transform = motion === 'Bounce' && progress < 1
    ? `translateY(${-Math.sin(progress * Math.PI) * .24}em)` : ''
  if (motion === 'Pulse') {
    const energy = reduced ? 0 : Math.sin(Math.PI * progress)
    el.style.transform = energy ? `scale(${1 + .065 * energy})` : ''
    el.style.fontWeight = energy ? `calc(var(--type-weight, 500) + ${Math.round(200 * energy)})` : ''
  }
  el.style.clipPath = motion === 'Reveal' && progress < 1
    ? `inset(-50% ${100 - progress * 100}% -50% -10%)` : ''
  if (motion === 'Typewriter') {
    let run = runs.get(el)
    if (!run) {
      run = { letters: el.querySelectorAll('.type-letter'), shown: -1 }
      runs.set(el, run)
    }
    const shown = Math.ceil(run.letters.length * progress)
    if (shown !== run.shown) {
      run.letters.forEach((letter, i) => { letter.style.visibility = i < shown ? 'visible' : 'hidden' })
      run.shown = shown
    }
  }
  if (motion === 'Karaoke') el.style.setProperty('--sung', progress * 100 + '%')
}
