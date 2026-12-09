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

/**
 * Generate smooth, well-spaced star coordinates [x%, y%] for Constellation mode.
 * Uses a golden-angle harmonic walk so consecutive stars are comfortably separated
 * and never pile onto the same spot.
 */
export function constellationPosition(index: number): [number, number] {
  const golden = 2.399963229728653 // ~137.5 deg
  const angle = index * golden
  const ring = 0.42 + 0.36 * Math.sin(index * 0.85 + 0.6)
  const x = 50 + Math.cos(angle) * 34 * ring + Math.sin(index * 1.7) * 5
  const y = 50 + Math.sin(angle) * 30 * ring + Math.cos(index * 1.3) * 4
  return [
    Math.round(Math.max(14, Math.min(86, x)) * 10) / 10,
    Math.round(Math.max(16, Math.min(84, y)) * 10) / 10,
  ]
}
