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
    expect(loaded.frameLimit).toBe('uncapped')
    expect(loaded.showFps).toBe(false)
    expect(loaded.accent).toBe('rose')
    expect(loaded.syncOffsetMs).toBe(120)
    expect(loaded.kineticFill).toBe(false)
    expect(loaded.showPlayerBar).toBe(false)
  })

  it.each([60, 120, 'uncapped'] as const)('restores the %s frame limit and FPS meter', frameLimit => {
    vi.stubGlobal('window', {
      localStorage: { getItem: () => JSON.stringify({ frameLimit, showFps: true }) },
    })
    expect(loadStageSettings()).toMatchObject({ frameLimit, showFps: true })
  })

  it('ignores malformed frame settings', () => {
    vi.stubGlobal('window', {
      localStorage: { getItem: () => JSON.stringify({ frameLimit: -1, showFps: 'false' }) },
    })
    expect(loadStageSettings()).toMatchObject({ frameLimit: 'uncapped', showFps: false })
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
