import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_STAGE_SETTINGS, loadStageSettings } from './stage-settings'

describe('stage settings defaults', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('hides the kinetic fill and the player bar by default', () => {
    expect(DEFAULT_STAGE_SETTINGS.kineticFill).toBe(false)
    expect(DEFAULT_STAGE_SETTINGS.showPlayerBar).toBe(false)
  })

  it('keeps legacy stored settings working with the new keys defaulted off', () => {
    vi.stubGlobal('window', {
      localStorage: {
        getItem: () => JSON.stringify({ accent: 'rose', syncOffsetMs: 120 }),
        setItem: vi.fn(),
      },
    })

    const loaded = loadStageSettings()
    expect(loaded.accent).toBe('rose')
    expect(loaded.syncOffsetMs).toBe(120)
    expect(loaded.kineticFill).toBe(false)
    expect(loaded.showPlayerBar).toBe(false)
  })

  it('restores toggled-on values from storage', () => {
    vi.stubGlobal('window', {
      localStorage: {
        getItem: () => JSON.stringify({ kineticFill: true, showPlayerBar: true }),
        setItem: vi.fn(),
      },
    })

    const loaded = loadStageSettings()
    expect(loaded.kineticFill).toBe(true)
    expect(loaded.showPlayerBar).toBe(true)
  })
})
