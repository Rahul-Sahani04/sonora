import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_STAGE_SETTINGS, loadStageSettings, saveStageSettings, themeOptions } from './stage-settings'
import { defaults, family, readType, sceneFaces, typeFor } from './typography'

describe('lyric typography', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('gives every scene a default face and keeps overrides local', () => {
    for (const { id } of themeOptions) expect(sceneFaces[id]).toBeTruthy()
    const typography = { ink: { ...defaults, face: 'flex' } }
    expect(typeFor({ typography, theme: 'ink' }).face).toBe('flex')
    expect(typeFor({ typography, theme: 'aurora' })).toEqual(defaults)
  })

  it('rejects unknown families and animations and bounds stored controls', () => {
    expect(readType({ face: 'constructor', emphasis: 'unset', scale: 999, weight: NaN,
      tracking: -88, animation: 'flash' })).toMatchObject({
      face: 'auto', emphasis: 'auto', scale: 1.4, weight: 0, tracking: -4, animation: 'Auto',
    })
    expect(family('local-user;bad')).not.toContain('bad')
  })

  it('carries the old global preference into every scene', () => {
    vi.stubGlobal('window', { localStorage: { getItem: () => '{"font":"mono","fontScale":1.2}' } })
    const { typography } = loadStageSettings()
    for (const { id } of themeOptions) expect(typography[id]).toMatchObject({ face: 'mono', scale: 1.2 })
  })

  it('round trips a named preset and local font without changing other scenes', () => {
    let saved = ''
    vi.stubGlobal('window', { localStorage: { getItem: () => saved, setItem: (_: string, v: string) => { saved = v } } })
    const value = { ...defaults, face: 'local-a3-ff', animation: 'Karaoke', effect: 'Shadow', leading: 115 }
    const state = { ...DEFAULT_STAGE_SETTINGS, typography: { ride: value }, presets: [{ name: 'Track', value }] }
    saveStageSettings(state)
    expect(loadStageSettings()).toEqual(state)
  })
})
