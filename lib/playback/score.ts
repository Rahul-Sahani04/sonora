import { activeLineIndex, progressBetween } from './clock'
import type { LyricLine } from './types'
import { buildWordCues, wordTimingWeight, type WordCueView } from './word-cues'

export type Token = WordCueView & { index: number; estimated: boolean }
export interface Phrase {
  timeMs: number
  endMs: number
  words: Token[]
  hero: number
  right: boolean
  text: string
}

// Reconcile syllable boundaries with the written line. Keep the first onset
// and last release, even when the provider emits whitespace as separate cues.
function writtenLine(line: LyricLine): LyricLine {
  const parts = line.words?.filter(w => w.text.trim() && Number.isFinite(w.startMs))
    .sort((a, b) => a.startMs - b.startMs)
  if (!parts?.length) return { ...line, words: null }
  // Timed spans are the readable units in scripts without word spaces.
  if (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u.test(line.text)) {
    return { ...line, words: parts }
  }
  const spelling = line.text.trim().split(/\s+/)
  const joined = parts.map(w => w.text.trim()).join('')
  if (spelling.join('') !== joined || spelling.length >= parts.length) return { ...line, words: parts }
  const words = []
  let cursor = 0
  for (const text of spelling) {
    const startMs = parts[cursor].startMs
    let size = 0
    while (size < text.length) size += parts[cursor++].text.trim().length
    if (size !== text.length) return { ...line, words: parts }
    words.push({ text, startMs, endMs: parts[cursor - 1].endMs })
  }
  return { ...line, words }
}

// Fill gaps only when the supplied cues form an unambiguous subsequence.
// Never shift a known start to accommodate an estimated word.
function completeLine(line: LyricLine, end: number) {
  const parts = line.words
  const text = line.text.trim().split(/\s+/)
  if (!parts?.length || text.length <= parts.length) return line
  let cursor = 0
  const anchors = text.map(word => word === parts[cursor]?.text.trim() ? parts[cursor++] : undefined)
  if (cursor !== parts.length) return line
  const words = []
  for (let i = 0; i < text.length;) {
    const anchor = anchors[i]
    if (anchor) {
      words.push(anchor)
      i++
      continue
    }
    const start = i
    while (i < text.length && !anchors[i]) i++
    const prev = anchors[start - 1]
    const until = anchors[i]?.startMs ?? end
    const from = prev ? (prev.endMs && prev.endMs < until ? prev.endMs :
      prev.startMs + (until - prev.startMs) / (i - start + 1)) : line.timeMs
    const step = Math.max(0, until - from) / (i - start)
    for (let j = start; j < i; j++) {
      words.push({ text: text[j], startMs: Math.round(from + step * (j - start)), estimated: true })
    }
  }
  return { ...line, words }
}

export function compose(lines: LyricLine[], duration: number, limit: number) {
  const ordered = lines.map(writtenLine).sort((a, b) => a.timeMs - b.timeMs)
  const completed = ordered.map((line, i) =>
    completeLine(line, ordered[i + 1]?.timeMs ?? (duration || line.timeMs + 3000)))
  const tokens = buildWordCues(completed, duration).map((cue, index) => ({
    ...cue, index, estimated: cue.estimated ?? !ordered[cue.lineIndex].words?.length,
  }))
  const phrases: Phrase[] = []
  let right = false
  let start = 0
  while (start < tokens.length) {
    let end = start + 1
    let length = tokens[start].text.length
    while (end < tokens.length && end - start < limit &&
      tokens[end].lineIndex === tokens[start].lineIndex) {
      const prev = tokens[end - 1]
      if (tokens[end].timeMs - prev.endMs > 1400) break
      // Avoid orphaning a single closing word when a line fills two cards.
      if (limit >= 4 && end - start === limit - 1 && tokens[end + 1]?.lineIndex === prev.lineIndex &&
        tokens[end + 2]?.lineIndex !== prev.lineIndex) break
      if (end - start >= 2 && (length + tokens[end].text.length > limit * 5 ||
        (limit <= 6 && /[,;.!?]$/.test(prev.text)))) break
      length += tokens[end++].text.length
    }
    const words = tokens.slice(start, end)
    // Break near-ties in favor of the phrase ending, including rounded estimates.
    const weight = (w: Token) => wordTimingWeight(w.text) +
      Math.min(1, (w.endMs - w.timeMs) / 1400) + (w === words.at(-1) ? .12 : 0)
    const hero = words.reduce((a, b) => weight(b) >= weight(a) ? b : a)
    const previous = phrases.at(-1)
    if (previous && words[0].lineIndex !== previous.words[0].lineIndex &&
        (words[0].timeMs - previous.endMs > 300 || /[.!?]$/.test(previous.text) ||
         previous.right === phrases.at(-2)?.right)) right = !right
    phrases.push({ timeMs: words[0].timeMs, endMs: words.at(-1)!.endMs,
      words, hero: hero.index, right, text: words.map(w => w.text).join(' ') })
    start = end
  }
  return { tokens, phrases }
}

export type Score = ReturnType<typeof compose>
export const smooth = (x: number) => x * x * (3 - 2 * x)
export const ease = (x: number) => 1 - (1 - x) ** 4
export const ramp = (t: number, start: number, duration: number) =>
  progressBetween(start, start + duration, t)

// Keep the word intact for joined scripts. The lift anticipates the cue slightly,
// then the letters stretch and settle while the underline follows the vocal.
export function kineticEmphasis(word: Token, time: number, speed: number, reduced: boolean) {
  const duration = Math.max(1, word.endMs - word.timeMs)
  const span = Math.min(480 / speed, duration)
  const progress = reduced ? Number(time >= word.timeMs) : ramp(time, word.timeMs - span * .16, span)
  const lift = ease(Math.min(1, progress / .64))
  const stretch = 1 - smooth(Math.abs(progress - .4) / (progress < .4 ? .4 : .6))
  const stroke = reduced ? progress : smooth(ramp(time, word.timeMs + span * .2,
    Math.min(duration * .74, 620 / speed)))
  return {
    opacity: Math.min(1, lift * 1.5),
    transform: progress === 1 ? '' : `translateY(${(1 - lift) * 104}%) scale(${.78 + .22 * lift},${.72 + .28 * lift + .095 * stretch})`,
    stroke,
  }
}

export function handoff(phrases: Phrase[], i: number, t: number, speed: number) {
  const at = phrases[i].timeMs
  const before = at - (phrases[i - 1]?.timeMs ?? at - 1000)
  const after = (phrases[i + 1]?.timeMs ?? at + 1000) - at
  const span = Math.min(540 / speed, before * .72, after * .72)
  return smooth(ramp(t, at - span * .42, span))
}

// Two interlocking paths. A new word reuses a point only after it has
// left the visible trail. Both DOM and shader use the same projection.
const chart = [[17,37],[41,19],[59,46],[82,24],[74,66],[47,73],[23,61],[43,43]]
export function point(i: number) {
  return chart[i % chart.length]
}
export function camera(tokens: Token[], t: number) {
  const i = activeLineIndex(tokens, t)
  if (i < 0) return [0, 0]
  const a = point(Math.max(0, i - 1))
  const b = point(i)
  const p = smooth(ramp(t, tokens[i].timeMs, Math.min(460, (tokens[i+1]?.timeMs ?? t + 500) - tokens[i].timeMs)))
  return a.map((v, k) => (50 - v - (b[k] - v) * p) * .105)
}

// A phrase envelope derived from cue density, never a simulated audio beat.
export function envelope(phrases: Phrase[], t: number) {
  const phrase = phrases[activeLineIndex(phrases, t)]
  if (!phrase) return 0
  const density = phrase.words.length * 300 / Math.max(500, phrase.endMs - phrase.timeMs)
  return (.44 + Math.min(.56, density)) * smooth(ramp(t, phrase.timeMs, 85)) *
    (1 - ease(ramp(t, phrase.timeMs + 85, 1050)))
}
