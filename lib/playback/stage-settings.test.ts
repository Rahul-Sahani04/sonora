import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_STAGE_SETTINGS, loadStageSettings, pondLights, saveStageSettings } from './stage-settings'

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

  it('restores the selected scene and keeps its pigments independent', () => {
    const stored = {
      theme: 'aurora',
      aurora: ['#72fbb0', '#060afe'],
      ink: ['#231cff', '#fef800'],
      afterglow: null,
    }
    vi.stubGlobal('window', { localStorage: { getItem: () => JSON.stringify(stored) } })
    expect(loadStageSettings()).toMatchObject(stored)
  })

  it('discards obsolete scene names and invalid pigment pairs', () => {
    const stored = { theme: 'removed', ink: [null, '#fef800'], aurora: ['#fff'] }
    vi.stubGlobal('window', { localStorage: { getItem: () => JSON.stringify(stored) } })
    expect(loadStageSettings()).toMatchObject({ theme: 'constellation', ink: null, aurora: null })
  })

  it('restores Polaroid film and uses Classic for legacy or unknown values', () => {
    const stored = { theme: 'polaroid', filmStock: 'Mono' }
    vi.stubGlobal('window', { localStorage: { getItem: () => JSON.stringify(stored) } })
    expect(loadStageSettings()).toMatchObject(stored)
    stored.filmStock = 'obsolete'
    expect(loadStageSettings().filmStock).toBe('Classic')
  })

  it.each(pondLights)('saves and restores %s without changing the accent for other scenes', pondLight => {
    let saved = ''
    vi.stubGlobal('window', { localStorage: {
      setItem: (_key: string, value: string) => { saved = value },
      getItem: () => saved,
    } })
    saveStageSettings({ ...DEFAULT_STAGE_SETTINGS, theme: 'koi', pondLight, accent: 'rose' })
    expect(loadStageSettings()).toMatchObject({ theme: 'koi', pondLight, accent: 'rose' })
  })

  it.each([
    ['Jade', 'Day'], ['Dusk', 'Evening'], ['Moonlight', 'Night'], ['invalid', 'Day'], [undefined, 'Day'],
  ])('migrates stored pond lighting %s to %s', (pondLight, expected) => {
    const stored = { theme: 'koi', pondLight, typography: { koi: { animation: 'Karaoke' } } }
    vi.stubGlobal('window', { localStorage: { getItem: () => JSON.stringify(stored) } })
    expect(loadStageSettings()).toMatchObject({ ...stored, pondLight: expected })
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

it.each([['Stars', 'Stars'], ['Bubbles', 'Bubbles'], ['Sparks', 'Sparks'], ['obsolete', 'Auto']])(
  'restores particle style %s', (particleStyle, expected) => {
    vi.stubGlobal('window', { localStorage: { getItem: () => JSON.stringify({ particleStyle }) } })
    try { expect(loadStageSettings().particleStyle).toBe(expected) }
    finally { vi.unstubAllGlobals() }
  },
)
