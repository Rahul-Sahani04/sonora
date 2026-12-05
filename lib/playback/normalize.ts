/**
 * TypeScript mirror of `src-tauri/src/normalization.rs` so the UI can score
 * manual candidates locally without an extra IPC round-trip.
 * The Rust `track_id` remains authoritative for caching and offsets.
 */

const NOISE_TAGS = [
  'feat', 'feat.', 'ft', 'ft.', 'featuring', 'remaster', 'remastered',
  'remix', 'explicit', 'radio', 'karaoke', 'instrumental',
]

function stripDiacritics(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
}

function isNoiseToken(token: string): boolean {
  const t = token.replace(/^\W+|\W+$/g, '')
  if (!t) return false
  if (/^\d{4}$/.test(t)) return true
  return NOISE_TAGS.some((tag) => t.startsWith(tag))
}

/** Lowercase, strip diacritics/parentheticals/tags, strip punctuation. */
export function normalizeCore(input: string): string {
  const deaccented = stripDiacritics(input.toLowerCase())

  let withoutGroups = ''
  let depth = 0
  for (const char of deaccented) {
    if (char === '(' || char === '[' || char === '{') depth += 1
    else if (char === ')' || char === ']' || char === '}') depth = Math.max(0, depth - 1)
    else if (depth === 0) withoutGroups += char
  }

  return withoutGroups
    .replace(/[,;/|]/g, ' ')
    .replace(/&/g, ' and ')
    .split(/\s+/)
    .filter((token) => token && !isNoiseToken(token))
    .map((token) => token.replace(/[^\p{L}\p{N}\s]/gu, ''))
    .filter(Boolean)
    .join(' ')
}

/** Similarity in [0, 1]: Jaccard + containment of normalized tokens. */
export function similarity(a: string, b: string): number {
  const left = normalizeCore(a)
  const right = normalizeCore(b)
  if (left === right) return 1
  if (!left || !right) return 0

  const leftTokens = left.split(' ')
  const rightTokens = right.split(' ')
  const shared = leftTokens.filter((token) => rightTokens.includes(token)).length
  const union = leftTokens.length + rightTokens.length - shared
  const jaccard = shared / union
  const containment = shared / Math.min(leftTokens.length, rightTokens.length)
  return Math.min(1, Math.max(0, jaccard * 0.6 + containment * 0.4))
}

/** Deterministic local grouping key (FNV-1a). Not used for persisted cache. */
export function localTrackKey(title: string, artist: string, durationMs: number): string {
  const source = `${normalizeCore(title)}|${normalizeCore(artist)}|${Math.round(durationMs / 1000)}`
  let hash = 0x811c9dc5
  for (let i = 0; i < source.length; i += 1) {
    hash ^= source.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}
