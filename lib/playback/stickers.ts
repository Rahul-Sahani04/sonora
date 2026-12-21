import { emojiSeedFor, wordEmoji } from './lyric-accents'
import { ease, ramp, type Phrase, type Token } from './score'

// Only the mounted phrase window requests files. Unmapped emoji render natively.
const artwork: Record<string, string> = {
  '✈': 'airplane', '⏰': 'alarm_clock', '🚗': 'automobile',
  '🎈': 'balloon', '💔': 'broken_heart', '🦋': 'butterfly',
  '📷': 'camera', '🌸': 'cherry_blossom', '🏙': 'cityscape',
  '☁': 'cloud', '🌧': 'cloud_with_rain', '🌙': 'crescent_moon',
  '👑': 'crown', '😢': 'crying_face', '💧': 'droplet',
  '👀': 'eyes', '🔥': 'fire', '💎': 'gem_stone',
  '👻': 'ghost', '🌟': 'glowing_star', '🎸': 'guitar',
  '🎧': 'headphone', '⚡': 'high_voltage', '⏳': 'hourglass_not_done',
  '🔑': 'key', '💋': 'kiss_mark', '💡': 'light_bulb',
  '🔒': 'locked', '💌': 'love_letter', '🎤': 'microphone',
  '📱': 'mobile_phone', '💰': 'money_bag', '🎶': 'musical_notes',
  '😔': 'pensive_face', '🥺': 'pleading_face', '🌈': 'rainbow',
  '❤': 'red_heart', '💍': 'ring', '🚀': 'rocket',
  '🌹': 'rose', '🌠': 'shooting_star', '💀': 'skull',
  '😴': 'sleeping_face', '🥰': 'smiling_face_with_hearts', '❄': 'snowflake',
  '✨': 'sparkles', '☀': 'sun', '🌊': 'water_wave',
  '🥀': 'wilted_flower', '🍷': 'wine_glass',
  '🎵': 'musical_notes', '⭐': 'glowing_star', '📸': 'camera', '🌩': 'high_voltage',
  '🚘': 'automobile',
}

const associations = new Map<string, string>()
for (const group of [
  '🥀 pain hurts hurt wilted grief', '😔 sad sadness lonely alone', '😢 crying cry tears',
  '💔 broken heartbreak heartbroken', '⚡ thunder lightning electric', '❤️ heart hearts heartbeat',
  '🥰 love loved loving', '🌟 stars star starlight', '✨ shine sparkle glitter',
  '🌙 moon moonlight midnight night tonight', '🌧️ rain raining storm', '🔥 fire flames flame burning',
  '🦋 butterfly butterflies', '🎶 song songs music melody', '🌹 rose roses',
  '📸 memories memory remember pictures photograph', '⏳ waiting wait forever',
  '🚗 car cars drive driving ride speeding', '🎤 sing singing voice', '🎧 listen listening',
  '🌊 waves wave ocean sea tide', '🏙️ city skyline', '💡 lights light idea',
  '💋 kiss kisses kissing lips', '✈️ airport flying flight', '💰 cash money rich',
  '💎 diamonds diamond', '💌 letters letter message', '📱 calling call phone text',
  '😴 sleep sleeping asleep', '🌠 wish dreams dream', '⏰ time clock hours',
  '🥺 please begging', '❄️ cold winter snow', '☀️ sunshine sun sunny', '👀 eyes staring',
  '🍷 wine drunk drinking', '🌸 bloom flowers', '🔒 locked secrets', '💧 drop drops',
]) {
  const [emoji, ...words] = group.split(' ')
  for (const word of words) associations.set(word, emoji)
}

interface Sticker {
  cue: Token
  emoji: string
  asset?: string
  seed: number
}

export function stickersFor(phrase: Phrase, track: string) {
  const picks = new Map<number, Sticker>()
  const seen = new Set<string>()
  const candidates = phrase.words.flatMap(cue => {
    const key = cue.text.toLowerCase().replace(/[^a-z0-9]/g, '')
    const seed = emojiSeedFor(track, 0, cue.lineIndex, cue.index)
    const semantic = associations.get(key)
    const emoji = semantic ?? wordEmoji(key, seed)
    if (!emoji) return []
    const asset = artwork[emoji.replace(/\uFE0F/g, '')]
    const priority = (semantic ? 4 : 0) + (cue.index === phrase.hero ? 2 : 0) + Number(!!asset)
    return [{ cue, emoji, asset, seed, priority }]
  })
  for (const candidate of candidates.sort((a, b) => b.priority - a.priority)) {
    const id = candidate.asset ?? candidate.emoji
    if (seen.has(id)) continue
    seen.add(id)
    picks.set(candidate.cue.index, candidate)
    if (picks.size === 3) break
  }
  return picks
}

// Rotate by visible occurrence, never by render order or wall time.
const alternatives: Record<string, string[]> = {
  '🥰': ['❤️', '💕', '🫶', '💌', '💖'], '❤️': ['💓', '💖', '💘', '💕'],
  '😔': ['🥺', '😢', '💔'], '😢': ['😭', '💧', '🥺'],
  '🥀': ['💔', '😢', '❤️‍🩹'], '💔': ['🥀', '❤️‍🩹'],
  '🌙': ['🌠', '🌌', '✨'], '🌟': ['✨', '🌠', '💫'],
  '🎶': ['🎧', '🎤', '🎼'], '🌧️': ['☔', '💧', '⛈️'],
  '🔥': ['❤️‍🔥', '💥'], '🌹': ['💐', '🌷'], '💋': ['😘', '💞'],
  '🚗': ['🏎️', '🚙'], '📸': ['🎞️', '📷'], '⚡': ['⛈️', '🌩️'],
  '✨': ['🌟', '💫'], '💰': ['💸', '💵'], '🌊': ['🐚', '🏝️'],
}

function refrain(text: string) {
  return text.toLowerCase().replace(/\([^)]*\)/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim().replace(/^(but|and|oh) /, '')
}

export function planAccents(phrases: Phrase[], track: string, chat: boolean) {
  const counts = new Map<string, number>()
  const lines = chat ? phrases.map(p => refrain(p.text)) : []
  let lastReaction = ''
  return phrases.map((phrase, i) => {
    const picks = new Map<number, Sticker>()
    const next = phrases[i + 1]
    if (chat && next && lines[i] && lines[i] === lines[i + 1] && next.timeMs - phrase.endMs < 1800) {
      return picks
    }
    const used = new Set<string>()
    for (const [index, pick] of stickersFor(phrase, track)) {
      const base = pick.emoji
      const count = counts.get(base) ?? 0
      const variants = [base, ...(alternatives[base] ?? [])]
      const offset = count % variants.length
      const options = [...variants.slice(offset), ...variants.slice(0, offset)]
      const emoji = options.find(icon => !used.has(icon) && (!chat || icon !== lastReaction))
      if (!emoji) continue
      used.add(emoji)
      counts.set(base, count + 1)
      const asset = artwork[emoji.replace(/\uFE0F/g, '')]
      const seed = emojiSeedFor(track, 0, 0, base.codePointAt(0)!) + count
      picks.set(index, { ...pick, seed, emoji, asset })
      if (chat) {
        lastReaction = emoji
        break
      }
    }
    return picks
  })
}

export function stickerPose(asset: string, elapsed: number, exit: number, reduced: boolean, seed: number) {
  const flower = asset === 'wilted_flower'
  const drop = !flower && (asset === 'pensive_face' || seed % 3 === 1)
  const sweep = !flower && !drop && seed % 3 === 2
  const direction = seed % 2 ? 1 : -1
  const tilt = flower ? 19 : direction * (drop ? 10 : 12 + seed % 9)
  if (reduced) return { alpha: Number(elapsed >= 0), transform: `rotate(${tilt}deg)` }
  const p = ramp(elapsed, 0, drop ? 340 : 430)
  const settle = ease(p)
  const bounce = ramp(elapsed, 340, 310)
  const drift = Math.sin(Math.max(0, elapsed - 430) / 440)
  const x = direction * (drop ? 78 * exit : (sweep ? 68 : 18) * (1 - settle) + 14 * exit)
  const y = drop ? -82 * (1 - p * p) - 14 * Math.sin(bounce * Math.PI) + 80 * exit ** 2
    : sweep ? -26 * Math.sin(settle * Math.PI) - 7 * drift - 24 * exit
    : 66 * (1 - settle) - 5 * drift - 28 * exit
  const angle = tilt + direction * (drop ? -32 * (1 - p) + 135 * exit : 23 * (1 - settle) + drift * 4)
  return {
    alpha: ease(ramp(elapsed, 0, 160)),
    transform: `translate(${x}%,${y}%) rotate(${angle}deg) scale(${.72 + .28 * settle})`,
  }
}
