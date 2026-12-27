import type { StageTheme } from './stage-settings'

export const faces = {
  inter: ['Inter', 'var(--font-inter)'],
  flex: ['Roboto Flex', '"Roboto Flex Variable"'],
  space: ['Space Grotesk', '"Space Grotesk Variable"'],
  bebas: ['Bebas Neue', '"Bebas Neue"'],
  archivo: ['Archivo Black', '"Archivo Black"'],
  baloo: ['Baloo 2', '"Baloo 2 Variable"'],
  bodoni: ['Bodoni Moda', '"Afterglow Display"'],
  cormorant: ['Cormorant Garamond', '"Cormorant Garamond Variable"'],
  playfair: ['Playfair Display', '"Playfair Display Variable"'],
  dm: ['DM Serif Display', '"DM Serif Display"'],
  instrument: ['Instrument Serif', 'var(--font-instrument)'],
  editorial: ['Classic serif', 'Georgia, serif'],
  caveat: ['Caveat', 'Caveat'],
  script: ['Mrs Saint Delafield', '"Afterglow Script"'],
  mono: ['Geist Mono', 'var(--font-geist-mono)'],
  plex: ['IBM Plex Mono', '"IBM Plex Mono"'],
  pixel: ['Silkscreen', 'Silkscreen'],
  hindi: ['Noto Sans Devanagari', '"Noto Sans Devanagari Variable"'],
  punjabi: ['Noto Sans Gurmukhi', '"Noto Sans Gurmukhi Variable"'],
} as const

export const sceneFaces: Record<StageTheme, keyof typeof faces> = {
  constellation: 'space', thread: 'inter', kinetic: 'archivo', ink: 'dm',
  afterglow: 'bodoni', vinyl: 'playfair', polaroid: 'caveat', ocean: 'instrument',
  aurora: 'cormorant', ride: 'pixel', koi: 'cormorant',
}

export const animations = ['Auto', 'Fade', 'Reveal', 'Bounce', 'Pulse', 'Typewriter', 'Karaoke'] as const
export const effects = ['Auto', 'Plain', 'Shadow', 'Glow', 'Outline', 'Gradient'] as const
export const alignments = ['Auto', 'Left', 'Center', 'Right'] as const
export const cases = ['Auto', 'Original', 'Uppercase', 'Lowercase'] as const
export const styles = ['Auto', 'Regular', 'Italic'] as const

export const defaults = {
  face: 'auto', emphasis: 'auto', scale: 1, weight: 0, tracking: 0, leading: 0,
  width: 100, slant: 0, style: 'Auto', casing: 'Auto', align: 'Auto',
  effect: 'Auto', animation: 'Auto',
}
export type Typography = typeof defaults
export type TypePreset = { name: string; value: Typography }
export type SceneTypes = Partial<Record<StageTheme, Typography>>

export function family(id: string) {
  const name = Object.hasOwn(faces, id) ? faces[id as keyof typeof faces][1]
    : /^local-[a-f0-9-]+$/.test(id) ? id : 'var(--font-inter)'
  return name + ', "Noto Sans Devanagari Variable", "Noto Sans Gurmukhi Variable", "Hiragino Sans", "Yu Gothic", "Malgun Gothic", sans-serif'
}

export function readType(input: Partial<Typography> | null): Typography {
  const v = input ?? {}
  const face = (id?: string) => typeof id === 'string' && (Object.hasOwn(faces, id) ||
    /^local-[a-f0-9-]+$/.test(id)) ? id : 'auto'
  const choice = (value: string | undefined, list: readonly string[]) =>
    value && list.includes(value) ? value : 'Auto'
  const number = (key: keyof Typography, min: number, max: number) => {
    const n = v[key]
    return typeof n === 'number' && Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : Number(defaults[key])
  }
  return {
    face: face(v.face), emphasis: face(v.emphasis),
    scale: number('scale', .7, 1.4), weight: v.weight ? number('weight', 100, 900) : 0,
    tracking: number('tracking', -4, 12), leading: v.leading ? number('leading', 90, 160) : 0,
    width: number('width', 60, 140), slant: number('slant', 0, 10),
    style: choice(v.style, styles), casing: choice(v.casing, cases), align: choice(v.align, alignments),
    effect: choice(v.effect, effects), animation: choice(v.animation, animations),
  }
}

export function typeFor(settings: { theme: StageTheme; typography: SceneTypes }) {
  return settings.typography[settings.theme] ?? defaults
}
