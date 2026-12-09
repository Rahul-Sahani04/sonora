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

export interface WordCueView {
  key: string
  text: string
  timeMs: number
  lineIndex: number
}

/**
 * Build a flat word timeline for the constellation theme.
 *
 * Word-synced Lyricsfiles supply exact cue times. Otherwise each line's words
 * are evenly spread across the span until the next line (the last line uses
 * the track duration). This is display timing only: it is never written back
 * to the lyric payload or the Rust cache, so line-level LRC is not promoted
 * to real word-level data.
 */
export function buildWordCues(lines: LyricLine[], durationMs: number): WordCueView[] {
  const cues: WordCueView[] = []
  const ordered = [...lines].sort((a, b) => a.timeMs - b.timeMs)

  ordered.forEach((line, lineIndex) => {
    const start = line.timeMs
    const next = ordered[lineIndex + 1]?.timeMs
    const end = next !== undefined
      ? Math.max(start + 1, next)
      : Math.max(start + 1, durationMs || start + 3000)

    if (line.words?.length) {
      line.words.forEach((word, wordIndex) => {
        const text = word.text.trim()
        if (!text) return
        cues.push({ key: `l${lineIndex}w${wordIndex}`, text, timeMs: word.startMs, lineIndex })
      })
      return
    }

    const words = line.text.split(/\s+/).filter(Boolean)
    words.forEach((text, wordIndex) => {
      cues.push({
        key: `l${lineIndex}w${wordIndex}`,
        text,
        timeMs: start + (wordIndex / words.length) * (end - start),
        lineIndex,
      })
    })
  })

  return cues.sort((a, b) => a.timeMs - b.timeMs)
}
