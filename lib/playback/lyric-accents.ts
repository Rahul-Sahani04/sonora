/**
 * Expressive helpers for Kinetic Type, Messages, and Constellation visualizers.
 * Pure functions so they stay deterministic, fast, and easy to unit-test.
 */

const WORD_EMOJI_MAP: Record<string, string> = {
  // Motion & vehicles (Video 1: "Speedin' car goin' 90 in the rain")
  car: '🚗',
  cars: '🚗',
  drive: '🚗',
  driving: '🚗',
  speed: '⚡',
  speedin: '⚡',
  speeding: '⚡',
  fast: '⚡',
  rain: '🌧️',
  raining: '🌧️',
  storm: '⛈️',
  thunder: '🌩️',
  lightning: '⚡',

  // Heartbreak & emotion (Video 1: "She took my heart, filled it with nothin' but pain")
  heart: '❤️',
  hearts: '❤️',
  heartbeat: '💓',
  love: '❤️',
  loving: '❤️',
  pain: '💔',
  broken: '💔',
  ache: '💔',
  cry: '💧',
  crying: '💧',
  tears: '💧',
  she: '💃',
  dance: '💃',
  dancing: '💃',

  // Celestial & night (Video 2: "too close to the stars")
  star: '✦',
  stars: '✨',
  moon: '🌙',
  moonlight: '🌙',
  sun: '☀️',
  sunlight: '☀️',
  sky: '🌌',
  night: '🌃',
  midnight: '🌃',
  dream: '💭',
  dreams: '💭',

  // Luxury & vibe (Video 3: "All VVSs, put you in a necklace")
  diamond: '💎',
  diamonds: '💎',
  vvss: '💎',
  vvs: '💎',
  ice: '❄️',
  gold: '✨',
  golden: '✨',
  crown: '👑',
  king: '👑',
  queen: '👑',
  fire: '🔥',
  burn: '🔥',
  flame: '🔥',
  rose: '🌹',
  roses: '🌹',
  angel: '🪽',
  wings: '🪽',
  eyes: '👀',
  music: '🎵',
  song: '🎶',
  ocean: '🌊',
  waves: '🌊',
  money: '💸',
  cash: '💸',
}

/**
 * Return an inline emoji accent for vivid lyric words, or null if none matches.
 * Strips surrounding punctuation before lookup.
 */
export function wordEmoji(rawWord: string): string | null {
  const cleaned = rawWord.toLowerCase().replace(/[^a-z0-9]/g, '')
  if (!cleaned) return null
  return WORD_EMOJI_MAP[cleaned] ?? null
}

/**
 * Determine if a word should receive subtle editorial italic emphasis in Kinetic mode.
 */
export function isEditorialWord(rawWord: string): boolean {
  const cleaned = rawWord.toLowerCase().replace(/[^a-z0-9]/g, '')
  if (!cleaned) return false
  if (/^\d+$/.test(cleaned)) return true
  return Boolean(WORD_EMOJI_MAP[cleaned])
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
