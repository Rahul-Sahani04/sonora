/**
 * Expressive helpers for Kinetic Type, Messages, and Constellation visualizers.
 * Pure functions so they stay deterministic, fast, and easy to unit-test.
 */

/**
 * Curated emoji candidates per lyric word. First entry is the hero emoji
 * (returned when no seed is given); the rest are alternates a seeded pick
 * may choose so repeated words don't always show the identical accent.
 */
const WORD_EMOJI_CANDIDATES: Record<string, readonly string[]> = {
  // Motion & vehicles (Video 1: "Speedin' car goin' 90 in the rain")
  car: ['🚗', '🚙', '🏎️'],
  cars: ['🚗', '🚙', '🏎️'],
  drive: ['🚗', '🏎️', '🛣️'],
  driving: ['🚗', '🏎️', '💨'],
  speed: ['⚡', '💨', '🏎️'],
  speedin: ['⚡', '💨', '🏎️'],
  speeding: ['⚡', '💨', '🏎️'],
  fast: ['⚡', '💨', '🏎️'],
  rain: ['🌧️', '☔', '🌦️'],
  raining: ['🌧️', '☔', '🌦️'],
  storm: ['⛈️', '🌩️', '🌧️'],
  thunder: ['🌩️', '⛈️', '⚡'],
  lightning: ['⚡', '🌩️', '⛈️'],

  // Heartbreak & emotion (Video 1: "She took my heart, filled it with nothin' but pain")
  heart: ['❤️', '💓', '💖', '💘'],
  hearts: ['❤️', '💕', '💖', '💘'],
  heartbeat: ['💓', '❤️', '💖'],
  love: ['❤️', '💓', '💖', '💘'],
  loving: ['❤️', '💖', '💓'],
  pain: ['💔', '🥀', '😞'],
  broken: ['💔', '🥀', '🩹'],
  ache: ['💔', '🥀', '🤕'],
  cry: ['💧', '😢', '😭'],
  crying: ['💧', '😢', '😭'],
  tears: ['💧', '😢', '🥲'],
  she: ['💃', '👩', '✨'],
  dance: ['💃', '🕺', '🎶'],
  dancing: ['💃', '🕺', '🎶'],

  // Celestial & night (Video 2: "too close to the stars")
  star: ['✦', '⭐', '✨'],
  stars: ['✨', '⭐', '🌟', '✦'],
  moon: ['🌙', '🌕', '✨'],
  moonlight: ['🌙', '✨', '🌕'],
  sun: ['☀️', '🌞', '✨'],
  sunlight: ['☀️', '🌞', '✨'],
  sky: ['🌌', '⭐', '☁️'],
  night: ['🌃', '🌙', '✨'],
  midnight: ['🌃', '🌙', '⭐'],
  dream: ['💭', '🌙', '💤', '✨'],
  dreams: ['💭', '💤', '🌙', '✨'],

  // Luxury & vibe (Video 3: "All VVSs, put you in a necklace")
  diamond: ['💎', '💍', '✨'],
  diamonds: ['💎', '💍', '✨'],
  vvss: ['💎', '💍', '✨'],
  vvs: ['💎', '💍', '✨'],
  ice: ['❄️', '🧊', '🥶'],
  gold: ['✨', '🪙', '👑'],
  golden: ['✨', '🪙', '👑'],
  crown: ['👑', '💎', '✨'],
  king: ['👑', '💎', '✨'],
  queen: ['👑', '💎', '✨'],
  fire: ['🔥', '♨️'],
  burn: ['🔥', '🥵', '♨️'],
  flame: ['🔥', '🕯️', '✨'],
  rose: ['🌹', '🥀', '🌺'],
  roses: ['🌹', '🌺', '🥀'],
  angel: ['🪽', '😇', '✨'],
  wings: ['🪽', '🪶', '✨'],
  eyes: ['👀', '👁️', '✨'],
  music: ['🎵', '🎶', '🎧'],
  song: ['🎶', '🎵', '🎤'],
  ocean: ['🌊', '🐚', '🏖️'],
  waves: ['🌊', '🏄', '🐚'],
  money: ['💸', '💰', '🤑'],
  cash: ['💸', '💵', '💰'],
}

export interface EmojiListEntry {
  id: string
  emoji: string
  keywords?: string[]
  category?: string
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'are', 'but', 'not', 'you', 'all', 'can', 'had', 'her',
  'was', 'one', 'our', 'out', 'has', 'his', 'how', 'its', 'let', 'may', 'new',
  'now', 'old', 'see', 'way', 'who', 'did', 'get', 'got', 'him', 'too', 'use',
  'with', 'this', 'that', 'from', 'they', 'have', 'been', 'what', 'when',
  'make', 'like', 'just', 'know', 'take', 'into', 'your', 'some', 'them',
  'than', 'then', 'look', 'only', 'come', 'over', 'also', 'back', 'after',
  'very', 'even', 'most', 'more', 'much', 'such', 'here', 'there', 'where',
  'will', 'would', 'could', 'should', 'about', 'going', 'gonna', 'wanna',
  'dont', 'cant', 'wont', 'feel', 'feels', 'said', 'says', 'tell', 'told',
  'want', 'need', 'keep', 'kept', 'away', 'down', 'high', 'long', 'good',
  'well', 'time', 'yeah', 'ooh', 'ahh', 'hey', 'man', 'men', 'woman',
  'women', 'face', 'hand', 'person', 'people', 'symbol', 'sign', 'button',
  'arrow', 'square', 'circle', 'blue', 'red', 'green', 'yellow', 'black',
  'white', 'orange', 'purple', 'brown', 'dark', 'light', 'left', 'right',
])

const DYNAMIC_EMOJI_MAP = new Map<string, string[]>()
let emojiLoadPromise: Promise<boolean> | null = null

/** At most this many alternates are kept per dynamic word (hero first). */
const MAX_DYNAMIC_CANDIDATES = 3

function addDynamicCandidate(key: string, emoji: string): void {
  const existing = DYNAMIC_EMOJI_MAP.get(key)
  if (!existing) {
    DYNAMIC_EMOJI_MAP.set(key, [emoji])
  } else if (existing.length < MAX_DYNAMIC_CANDIDATES && !existing.includes(emoji)) {
    existing.push(emoji)
  }
}

/** Index `public/emoji-data-list.json` into `DYNAMIC_EMOJI_MAP`. */
export function buildEmojiIndex(entries: EmojiListEntry[]): void {
  // Pass 1: exact `id` matches (highest signal).
  for (const entry of entries) {
    if (!entry.emoji || entry.category === 'flags') continue
    const idKey = entry.id.toLowerCase().replace(/[^a-z0-9]/g, '')
    if (
      idKey.length >= 3 &&
      /^[a-z]+$/.test(idKey) &&
      !STOP_WORDS.has(idKey) &&
      !WORD_EMOJI_CANDIDATES[idKey]
    ) {
      addDynamicCandidate(idKey, entry.emoji)
    }
  }
  // Pass 2: single-word alphabetic keywords. Entries are visited in file
  // order, so the first emoji added for a key stays the hero and later
  // matches become seeded alternates.
  for (const entry of entries) {
    if (!entry.emoji || entry.category === 'flags' || !entry.keywords) continue
    for (const kw of entry.keywords) {
      const key = kw.toLowerCase().replace(/[^a-z0-9]/g, '')
      if (
        key.length >= 3 &&
        /^[a-z]+$/.test(key) &&
        !STOP_WORDS.has(key) &&
        !WORD_EMOJI_CANDIDATES[key]
      ) {
        addDynamicCandidate(key, entry.emoji)
      }
    }
  }
}

/** Lazily fetch `/emoji-data-list.json` once in the browser. */
export function loadEmojiIndex(): Promise<boolean> {
  if (DYNAMIC_EMOJI_MAP.size > 0) return Promise.resolve(true)
  if (typeof window === 'undefined' || typeof fetch !== 'function') {
    return Promise.resolve(false)
  }
  if (!emojiLoadPromise) {
    emojiLoadPromise = fetch('/emoji-data-list.json')
      .then((res) => (res.ok ? (res.json() as Promise<EmojiListEntry[]>) : []))
      .then((entries) => {
        if (Array.isArray(entries) && entries.length > 0) {
          buildEmojiIndex(entries)
          return true
        }
        return false
      })
      .catch(() => false)
  }
  return emojiLoadPromise
}

/** Small deterministic string hash (djb2) for seeding emoji picks. */
function hashString(value: string): number {
  let hash = 5381
  for (let i = 0; i < value.length; i += 1) {
    hash = ((hash << 5) + hash + value.charCodeAt(i)) | 0
  }
  return hash >>> 0
}

/**
 * Build a stable seed for one word occurrence in one play of a track.
 * Same inputs always give the same seed (scrub-safe, no flicker on
 * re-render); a different `playSalt`, track, line, or token varies the pick.
 */
export function emojiSeedFor(
  trackId: string,
  playSalt: number,
  lineIndex: number,
  tokenIndex: number,
): number {
  return hashString(`${trackId}|${playSalt}|${lineIndex}|${tokenIndex}`)
}

function emojiCandidates(cleaned: string): readonly string[] | undefined {
  return WORD_EMOJI_CANDIDATES[cleaned] ?? DYNAMIC_EMOJI_MAP.get(cleaned)
}

/**
 * Hero-weighted seeded pick: the first candidate (hero) gets double weight,
 * alternates share the rest. Deterministic for a given seed — never use
 * `Math.random()` here, or the emoji would change between re-renders.
 */
function pickEmojiCandidate(
  candidates: readonly string[],
  cleaned: string,
  seed: number,
): string {
  if (candidates.length === 1) return candidates[0]
  const mixedSeed = (seed ^ hashString(cleaned)) >>> 0
  const weighted = pseudoRandom(mixedSeed) * (candidates.length + 1)
  if (weighted < 2) return candidates[0]
  const index = Math.min(candidates.length - 1, 1 + Math.floor(weighted - 2))
  return candidates[index]
}

/**
 * Return an inline emoji accent for vivid lyric words, or null if none matches.
 * Strips surrounding punctuation before lookup. Without a `seed` the hero
 * candidate is returned (stable per word); pass a seed from `emojiSeedFor`
 * to vary the pick per occurrence while staying deterministic per seed.
 */
export function wordEmoji(rawWord: string, seed?: number): string | null {
  const cleaned = rawWord.toLowerCase().replace(/[^a-z0-9]/g, '')
  if (!cleaned) return null
  const candidates = emojiCandidates(cleaned)
  if (!candidates || candidates.length === 0) return null
  if (seed === undefined || !Number.isFinite(seed)) return candidates[0]
  return pickEmojiCandidate(candidates, cleaned, seed)
}

/** Pick distinct matching cues once per line, independently of playback position. */
export function kineticStickers(
  words: { text: string; index: number }[],
  seed: number,
): Map<number, string> {
  const matches = words.flatMap(({ text, index }) => {
    const emoji = wordEmoji(text, seed + index)
    return emoji ? [{ index, emoji, rank: pseudoRandom(seed + index + 1) }] : []
  })
  const count = 1 + Math.floor(pseudoRandom(seed) * Math.min(4, matches.length))
  matches.sort((a, b) => a.rank - b.rank)
  return new Map(matches.slice(0, count).map(({ index, emoji }) => [index, emoji]))
}

/**
 * Determine if a word should receive subtle editorial italic emphasis in Kinetic mode.
 */
export function isEditorialWord(rawWord: string): boolean {
  const cleaned = rawWord.toLowerCase().replace(/[^a-z0-9]/g, '')
  if (!cleaned) return false
  if (/^\d+$/.test(cleaned)) return true
  return Boolean(emojiCandidates(cleaned))
}

const LOCATION_MATCHERS: { pattern: RegExp; label: string }[] = [
  { pattern: /\bpiccadilly\b/i, label: 'Piccadilly Circus, London' },
  { pattern: /\blondon\b/i, label: 'London, United Kingdom' },
  { pattern: /\bparis\b/i, label: 'Paris, France' },
  { pattern: /\btokyo\b/i, label: 'Tokyo, Japan' },
  { pattern: /\bnew york\b|\bnyc\b|\bmanhattan\b|\bbrooklyn\b/i, label: 'New York, NY' },
  { pattern: /\blos angeles\b|\bhollywood\b|\bbeverly\b/i, label: 'Los Angeles, CA' },
  { pattern: /\bmiami\b/i, label: 'Miami Beach, FL' },
  { pattern: /\bvegas\b/i, label: 'Las Vegas, NV' },
  { pattern: /\bchicago\b/i, label: 'Chicago, IL' },
  { pattern: /\btoronto\b/i, label: 'Toronto, Canada' },
  { pattern: /\bhighway\b|\bfreeway\b/i, label: 'Pacific Coast Hwy' },
  { pattern: /\bbeach\b|\bocean\b|\bcoast\b/i, label: 'Malibu Coastline' },
  { pattern: /\bcity\b|\bdowntown\b|\bstreet\b|\bavenue\b/i, label: 'Downtown District' },
]

/**
 * Detect if a lyric line mentions a recognizable place/setting for the
 * Apple Maps-style location card in Messages mode.
 */
export function detectLocationPlace(text: string): string | null {
  for (const entry of LOCATION_MATCHERS) {
    if (entry.pattern.test(text)) {
      return entry.label
    }
  }
  return null
}

function pseudoRandom(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453
  return x - Math.floor(x)
}

function rawCandidate(index: number, attempt: number): [number, number] {
  const rx = pseudoRandom(index * 31 + attempt * 17 + 3)
  const ry = pseudoRandom(index * 47 + attempt * 23 + 11)
  return [
    Math.round((14 + rx * 72) * 10) / 10,
    Math.round((20 + ry * 56) * 10) / 10,
  ]
}

const positionCache = new Map<number, [number, number]>()

/**
 * Generate organic, non-overlapping star coordinates [x%, y%] for Constellation mode.
 * Uses deterministic pseudo-random candidates and rejects positions too close to
 * recent stars in the 8-word window so the layout stays airy without a rigid pattern.
 */
export function constellationPosition(index: number): [number, number] {
  const cached = positionCache.get(index)
  if (cached) return cached

  const neighbors: [number, number][] = []
  const start = Math.max(0, index - 7)
  for (let i = start; i < index; i += 1) {
    neighbors.push(constellationPosition(i))
  }

  let best: [number, number] = rawCandidate(index, 0)
  let bestScore = -1

  for (let attempt = 0; attempt < 20; attempt += 1) {
    const cand = rawCandidate(index, attempt)
    let minDist = Infinity
    for (const [nx, ny] of neighbors) {
      // Weight horizontal spacing slightly less than vertical so wide labels don't collide.
      const dx = (cand[0] - nx) * 0.85
      const dy = (cand[1] - ny) * 1.25
      const d = Math.hypot(dx, dy)
      if (d < minDist) minDist = d
    }
    if (minDist > bestScore) {
      bestScore = minDist
      best = cand
    }
    if (minDist >= 22) break
  }

  positionCache.set(index, best)
  return best
}

/** Deterministic per-star scale variation [0.82 .. 1.38] for organic typography. */
export function constellationScale(index: number): number {
  const r = pseudoRandom(index * 73 + 19)
  // Bias slightly toward normal/small with occasional larger focal words.
  const curved = Math.pow(r, 1.35)
  return Math.round((0.82 + curved * 0.56) * 100) / 100
}
