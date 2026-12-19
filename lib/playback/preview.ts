import { EMPTY_LYRICS, type LyricPayload, type PlaybackSnapshot } from './types'

const phrases = [
  'We left the lights on',
  'Somewhere above the city',
  'Your heart beats like thunder',
  'And the rain turns to gold',
  'Meet me in Paris',
  'When the night falls',
  'We could be stars',
  'For a little while',
]
const phraseMs = 3200
const durationMs = phrases.length * phraseMs

export const previewSnapshot: PlaybackSnapshot = {
  trackId: 'sonora-preview',
  title: 'Lights On',
  artist: 'Sonora',
  album: 'Motion preview',
  durationMs,
  positionMs: 0,
  capturedAtMs: 0,
  isPlaying: true,
  status: 'playing',
}

export const previewLyrics: LyricPayload = {
  ...EMPTY_LYRICS,
  trackId: previewSnapshot.trackId,
  provider: 'Preview',
  state: 'synced',
  durationMs,
  lines: phrases.map((text, index) => ({ text, timeMs: index * phraseMs })),
}
