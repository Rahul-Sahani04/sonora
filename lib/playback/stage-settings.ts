import type { StageAccent } from '@/components/sonora/stage-canvas'

export type StageFont = 'sans' | 'editorial' | 'mono'

export interface StageSettings {
  accent: StageAccent
  edgeGlow: number       // 0.0 – 1.5
  particles: number      // 0.0 – 1.5
  showGrid: boolean
  showAccents: boolean   // typographic accents in Kinetic + Maps cards in Messages
  font: StageFont
  fontScale: number      // 0.85 – 1.25
  motionSpeed: number    // 0.6 – 1.6 (multiplier: >1 is faster)
  syncOffsetMs: number   // -2500 – 2500 (negative delays lyrics to match audio output)
  kineticFill: boolean   // gradient karaoke fill sweeping the current Kinetic word
  showPlayerBar: boolean // developer: bottom song-details/time/progress bar
}

export const DEFAULT_STAGE_SETTINGS: StageSettings = {
  accent: 'amber',
  edgeGlow: 1.0,
  particles: 1.0,
  showGrid: true,
  showAccents: true,
  font: 'sans',
  fontScale: 1.0,
  motionSpeed: 1.0,
  syncOffsetMs: -350,
  kineticFill: false,
  showPlayerBar: false,
}

const STORAGE_KEY = 'sonora.stageSettings.v1'

export function loadStageSettings(): StageSettings {
  if (typeof window === 'undefined') return DEFAULT_STAGE_SETTINGS
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return DEFAULT_STAGE_SETTINGS
    const parsed = JSON.parse(raw) as Partial<StageSettings>
    return {
      ...DEFAULT_STAGE_SETTINGS,
      ...parsed,
      edgeGlow: clamp(parsed.edgeGlow ?? DEFAULT_STAGE_SETTINGS.edgeGlow, 0, 1.5),
      particles: clamp(parsed.particles ?? DEFAULT_STAGE_SETTINGS.particles, 0, 1.5),
      fontScale: clamp(parsed.fontScale ?? DEFAULT_STAGE_SETTINGS.fontScale, 0.85, 1.25),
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
