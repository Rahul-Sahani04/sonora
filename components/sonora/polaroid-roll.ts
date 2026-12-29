import type { Phrase } from '@/lib/playback/score'

// A print stays with its lyric through the whole move, including reverse seeks.
const subjects = [
  /\b(city|skyline|bridge|brooklyn)\b/i,
  /\b(nights?|street|neon|midnight)\b/i,
  /\b(stars?|galaxy|moon|universe)\b/i,
  /\b(road|drive|highway|desert)\b/i,
  /\bparis\b/i,
  /\b(mist|hills?|fog|dream)\b/i,
  /\b(mountains?|snow|winter|ice)\b/i,
  /\b(sea|ocean|beach|waves?)\b/i,
  /\b(lights?|home|cabin|forest|woods)\b/i,
  /\b(heart|love|hands?|together|kiss)\b/i,
  /\b(rain|raining|storm|tears?|window)\b/i,
  /\b(sunrise|sunset|free|sun|coast)\b/i,
]

export function makeRoll(phrases: Pick<Phrase, 'text'>[]) {
  const matches = phrases.map(p => subjects.findIndex(pattern => pattern.test(p.text)))
  const roll: number[] = []
  const fallback = [8, 0, 9, 10, 4, 1, 2, 11, 6, 3, 7, 5]
  let cursor = 0
  for (let i = 0; i < phrases.length; i++) {
    let photo = matches[i]
    cursor = Math.max(cursor, i)
    // Keep even the two outer prints distinct. Save the next two matches
    // when choosing a filler so they can land on their actual cues.
    if (photo < 0 || roll.slice(-2).includes(photo)) {
      do {
        photo = fallback[cursor++ % fallback.length]
      } while (roll.slice(-2).includes(photo) || matches.slice(i + 1, i + 3).includes(photo))
    }
    roll.push(photo)
  }
  const bookend = (adjacent: number[]) => [11, 7, 5, 6].find(n => !adjacent.includes(n))!
  roll.unshift(bookend(roll.slice(0, 2)))
  roll.push(bookend(roll.slice(-2)))
  return roll
}

export function printCues(phrases: Pick<Phrase, 'timeMs'>[], speed: number) {
  return phrases.map(({ timeMs }, i) => {
    const previous = phrases[i - 1]
    const next = phrases[i + 1]
    // Anticipate the vocal so the new line is already legible on its first beat.
    const duration = previous ? Math.max(0, Math.min(780 / speed,
      timeMs - previous.timeMs, next ? next.timeMs - timeMs : Infinity)) : 0
    return { timeMs: timeMs - duration * .70, duration }
  })
}
