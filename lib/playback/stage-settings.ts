import { readType, type SceneTypes, type TypePreset } from './typography'
import type { StageAccent } from '@/components/sonora/stage-canvas'

import type { FrameLimit } from './clock'
import type { Palette } from './afterglow-palette'

export const themeOptions = [
  { id: 'constellation', label: 'Star map' },
  { id: 'thread', label: 'Messages' },
  { id: 'kinetic', label: 'Kinetic type' },
  { id: 'ink', label: 'Ink' },
  { id: 'afterglow', label: 'Afterglow' },
  { id: 'vinyl', label: 'Vinyl' },
  { id: 'polaroid', label: 'Polaroid' },
  { id: 'ocean', label: 'Ocean' },
  { id: 'aurora', label: 'Aurora' },
  { id: 'ride', label: 'Night Ride' },
  { id: 'koi', label: 'Koi Pond' },
] as const

export type StageTheme = typeof themeOptions[number]['id']



export const particleStyles = ['Auto', 'Stars', 'Bubbles', 'Sparks'] as const
export const filmStocks = ['Classic', 'Sunfade', 'Mono'] as const
export const pondLights = ['Day', 'Afternoon', 'Evening', 'Night'] as const
export type PondLight = typeof pondLights[number]

export interface StageSettings {
  filmStock: typeof filmStocks[number]
  pondLight: PondLight
  particleStyle: typeof particleStyles[number]
  theme: StageTheme
  // Each scene can follow the album cover (null) or hold its own color pair.
  afterglow: Palette | null
  aurora: Palette | null
  ink: Palette | null
  accent: StageAccent
  edgeGlow: number       // 0.0 – 1.5
  particles: number      // 0.0 – 1.5
  showGrid: boolean
  showAccents: boolean   // typographic accents in Kinetic + Maps cards in Messages
  typography: SceneTypes
  presets: TypePreset[]
  motionSpeed: number    // 0.6 – 1.6 (multiplier: >1 is faster)
  syncOffsetMs: number   // -2500 – 2500 (negative delays lyrics to match audio output)
  kineticFill: boolean   // gradient karaoke fill sweeping the current Kinetic word
  frameLimit: FrameLimit
  showFps: boolean
  showPlayerBar: boolean // developer: bottom song-details/time/progress bar
}

export const DEFAULT_STAGE_SETTINGS: StageSettings = {
  filmStock: 'Classic',
  pondLight: 'Day',
  theme: 'constellation',
  afterglow: null,
  aurora: null,
  ink: null,
  accent: 'amber',
  edgeGlow: 1.0,
  particles: 1.0,
  particleStyle: 'Auto',
  showGrid: true,
  showAccents: true,
  typography: {},
  presets: [],
  motionSpeed: 1.0,
  syncOffsetMs: 0,
  kineticFill: false,
  frameLimit: 'uncapped',
  showFps: false,
  showPlayerBar: false,
}

const STORAGE_KEY = 'sonora.stageSettings.v1'

function readPondLight(value: unknown): PondLight {
  // Preserve the closest lighting for existing installations.
  if (value === 'Jade') return 'Day'
  if (value === 'Dusk') return 'Evening'
  if (value === 'Moonlight') return 'Night'
  return pondLights.find(light => light === value) ?? DEFAULT_STAGE_SETTINGS.pondLight
}

export function loadStageSettings(): StageSettings {
  if (typeof window === 'undefined') return DEFAULT_STAGE_SETTINGS
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return DEFAULT_STAGE_SETTINGS
    const parsed = JSON.parse(raw) as Partial<StageSettings> & { font?: string; fontScale?: number }
    const typography: SceneTypes = {}
    for (const { id } of themeOptions) {
      const entry = parsed.typography?.[id]
      if (entry) typography[id] = readType(entry)
      else if (!parsed.typography && (parsed.font === 'mono' || parsed.font === 'editorial' || (parsed.fontScale ?? 1) !== 1)) {
        typography[id] = readType({ face: parsed.font, scale: parsed.fontScale })
      }
    }
    return {
      ...DEFAULT_STAGE_SETTINGS,
      ...parsed,
      theme: themeOptions.find(option => option.id === parsed.theme)?.id ?? DEFAULT_STAGE_SETTINGS.theme,
      filmStock: filmStocks.find(stock => stock === parsed.filmStock) ?? DEFAULT_STAGE_SETTINGS.filmStock,
      pondLight: readPondLight(parsed.pondLight),
      frameLimit: parsed.frameLimit === 60 || parsed.frameLimit === 120 ? parsed.frameLimit : 'uncapped',
      showFps: parsed.showFps === true,
      afterglow: readPalette(parsed.afterglow),
      aurora: readPalette(parsed.aurora),
      ink: readPalette(parsed.ink),
      edgeGlow: clamp(parsed.edgeGlow ?? DEFAULT_STAGE_SETTINGS.edgeGlow, 0, 1.5),
      particleStyle: particleStyles.find(style => style === parsed.particleStyle) ?? 'Auto',
      particles: clamp(parsed.particles ?? DEFAULT_STAGE_SETTINGS.particles, 0, 1.5),
      typography,
      presets: Array.isArray(parsed.presets) ? parsed.presets.flatMap(p =>
        typeof p?.name === 'string' && p.name.trim() ? [{ name: p.name.slice(0, 40), value: readType(p.value) }] : []) : [],
      motionSpeed: clamp(parsed.motionSpeed ?? DEFAULT_STAGE_SETTINGS.motionSpeed, 0.6, 1.6),
      syncOffsetMs: clamp(parsed.syncOffsetMs ?? DEFAULT_STAGE_SETTINGS.syncOffsetMs, -2500, 2500),
    }
  } catch {
    return DEFAULT_STAGE_SETTINGS
  }
}

export function saveStageSettings(settings: StageSettings): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
  } catch {
    // Ignore storage quota or private-mode errors.
  }
}

function clamp(value: number, min: number, max: number): number {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : min
}

function readPalette(value: unknown): Palette | null {
  return Array.isArray(value) && value.length === 2 &&
    value.every(c => typeof c === 'string' && /^#[a-f0-9]{6}$/i.test(c))
    ? [value[0], value[1]] : null
}
