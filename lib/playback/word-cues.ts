import type { LyricLine } from './types'

export type LengthTier = 'short' | 'medium' | 'long' | 'xlarge'

/** Long lyric lines need fewer neighbours and smaller type to stay readable. */
export function lengthTier(text: string): LengthTier {
  const size = text.trim().length
  if (size <= 28) return 'short'
  if (size <= 48) return 'medium'
  if (size <= 72) return 'long'
  return 'xlarge'
}

export const tierClass = (text: string) => `lyric-tier-${lengthTier(text)}`

/**
 * Context fragment for the Kinetic poster's surrounding lines.
 *
 * Showing whole neighbouring lines competed with the sung line. Instead
 * the previous line contributes only its last few words (rendered small
 * and flipped, like supporting type in a kinetic poster) and the next
 * line only its first few — enough to orient, never enough to steal focus.
 */
export function lyricContextFragment(text: string, kind: 'prev' | 'next'): string {
  const words = text.trim().split(/\s+/).filter(Boolean)
  if (words.length <= 3) return words.join(' ')
  return kind === 'prev' ? words.slice(-3).join(' ') : words.slice(0, 3).join(' ')
}

/**
 * Resting tilt (degrees) a popped-in Kinetic word settles at. Deterministic
 * per word position so the poster layout is stable while scrubbing, and
 * small (±1.8°) so the line reads as set type, not scattered letters.
 */
export function kineticTokenRotation(lineIndex: number, tokenIndex: number): number {
  const step = (((lineIndex * 31 + tokenIndex * 17) % 5) + 5) % 5 - 2
  return Math.round(step * 0.9 * 10) / 10
}

export interface WordCueView {
  key: string
  text: string
  timeMs: number
  /** End of this word's sung window (start of the next word, or its breath). */
  endMs: number
  lineIndex: number
  estimated?: boolean
}

/**
 * How long a word takes to sing, relative to a plain 3-letter word.
 *
 * Evenly splitting a line across its words was the single biggest reason
 * synthesized (LRCLIB line-level) sync felt wrong: "I" and "unbelievable"
 * got identical windows, and a comma got no pause. This weights by length
 * (longer words need more time — sublinearly, since singing rate is mostly
 * syllable rate) and adds a beat after clause/sentence punctuation.
 */
export function wordTimingWeight(text: string): number {
  const word = text.trim()
  const chars = Array.from(word).length
  // Approximate vowel nuclei for Latin words. Keep character weights for
  // other scripts and count prolonged vowels separately from syllables.
  const latin = word.normalize('NFD').replace(/\p{M}/gu, '').replace(/[^a-z]/gi, '')
  const pronounced = latin.replace(/([^aeiouy])e$/i, '$1')
  const nuclei = pronounced.match(/[aeiouy]+/gi)?.length ?? 1
  const sustained = latin.match(/([aeiou])\1{2,}/i)?.[0].length ?? 0
  let weight = 0.62 + chars * 0.16 + Math.max(0, nuclei - 1) * .34
  weight += Math.min(1.2, sustained * .14)
  if (/[,;:]$/.test(word)) weight += 0.38
  else if (/[.!?…]$/.test(word)) weight += 0.85
  return weight
}

/** Trailing breath left between the last sung word and the next line. */
function breathMs(spanMs: number, isLastLine: boolean): number {
  if (isLastLine) return 0
  if (spanMs <= 1500) return spanMs * 0.1
  return Math.min(1600, Math.max(200, spanMs * 0.14))
}

/**
 * The window the words of a line are actually sung in.
 *
 * Two failure modes are squeezed out:
 *  - Continuous verses: the next line's timestamp is when it *starts*, so
 *    the previous line's words should finish with a short breath before
 *    it — not stretch right up to (and visually collide with) the cue.
 *  - Final line / long interlude gaps: the span to the track end is mostly
 *    instrumental outro. Stretching words over all of it makes the last
 *    line crawl; cap the sung window and let the line rest afterwards.
 */
function sungSpanMs(spanMs: number, isLastLine: boolean, weight: number): number {
  if (spanMs <= 0) return 0
  // A long line-to-line interval may contain an instrumental break. Only
  // shorten clear outliers, allowing extra space for a sustained final note.
  const vocalBudget = Math.max(3000, weight * 900 + 800)
  if (spanMs > Math.max(8000, vocalBudget * 1.5)) return vocalBudget
  if (!isLastLine) return Math.max(1, spanMs - breathMs(spanMs, false))
  return Math.min(spanMs, Math.min(12000, Math.max(3000, spanMs * 0.65)))
}

/**
 * Build a flat word timeline for the constellation theme.
 *
 * Word-synced Lyricsfiles supply exact cue times. Otherwise each line's
 * words are distributed by `wordTimingWeight` across the line's sung
 * window (see `sungSpanMs`). This is display timing only: it is never
 * written back to the lyric payload or the Rust cache, so line-level LRC
 * is not promoted to real word-level data.
 */
export function buildWordCues(lines: LyricLine[], durationMs: number): WordCueView[] {
  const cues: WordCueView[] = []
  const ordered = [...lines].sort((a, b) => a.timeMs - b.timeMs)

  ordered.forEach((line, lineIndex) => {
    const start = line.timeMs
    const next = ordered[lineIndex + 1]?.timeMs
    const isLast = next === undefined
    const end = next !== undefined
      ? Math.max(start + 1, next)
      : Math.max(start + 1, durationMs || start + 3000)

    if (line.words?.length) {
      const words = line.words.filter((word) => word.text.trim())
      words.forEach((word, wordIndex) => {
        const nextStart = words[wordIndex + 1]?.startMs
        const release = word.endMs && word.endMs > word.startMs ? word.endMs : undefined
        const cueEnd = nextStart !== undefined ? Math.min(nextStart, release ?? nextStart)
          : release ?? (isLast ? Math.min(end, word.startMs + 3000) : end - breathMs(end - start, false))
        cues.push({
          key: `l${lineIndex}w${wordIndex}`,
          text: word.text.trim(),
          estimated: 'estimated' in word && word.estimated === true,
          timeMs: word.startMs,
          endMs: Math.max(word.startMs + 1, cueEnd),
          lineIndex,
        })
      })
      return
    }

    const words = line.text.split(/\s+/).filter(Boolean)
    if (words.length === 0) return
    const weights = words.map(wordTimingWeight)
    const totalWeight = weights.reduce((sum, weight) => sum + weight, 0)
    const singSpan = sungSpanMs(end - start, isLast, totalWeight)
    let cursor = start
    words.forEach((text, wordIndex) => {
      const dur = (singSpan * weights[wordIndex]) / totalWeight
      cues.push({
        key: `l${lineIndex}w${wordIndex}`,
        text,
        timeMs: Math.round(cursor),
        endMs: Math.round(cursor + dur),
        lineIndex,
      })
      cursor += dur
    })
  })

  return cues.sort((a, b) => a.timeMs - b.timeMs)
}
