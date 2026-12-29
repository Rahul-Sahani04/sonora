'use client'

import { Images, MoonStar, RotateCcw, SlidersHorizontal, Sun, Sunrise, Sunset, Type, X } from 'lucide-react'
import { memo, useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { gradients, type Palette } from '@/lib/playback/afterglow-palette'
import type { StageAccent } from './stage-canvas'
import {
  DEFAULT_STAGE_SETTINGS, filmStocks, particleStyles, pondLights,
  type PondLight, type StageSettings,
} from '@/lib/playback/stage-settings'

import { printColors } from './use-afterglow-colors'
import { LyricDiagnostics } from './lyric-diagnostics'
import { TypographyPanel, type TypeProps } from './typography-panel'
import { pondColors } from './koi/garden'

interface StageControlsProps extends TypeProps {
  palette?: { key: 'afterglow' | 'aurora' | 'ink'; colors: Palette; fromCover: boolean }
  trackOffset?: number
  onTrackOffset: (offset: number) => Promise<void>
  photos: string[]
  onPhotosChange: (photos: string[]) => void
  motionTools: boolean
  onMotionToolsChange: (enabled: boolean) => void
  open: boolean
  onToggle: () => void
  onClose: () => void
  accentOptions: { id: StageAccent; label: string; swatch: string }[]
}

const lightIcons = { Day: Sunrise, Afternoon: Sun, Evening: Sunset, Night: MoonStar }

export function PondLights({ selected, onSelect, compact = false }: {
  selected: PondLight
  onSelect: (light: PondLight) => void
  compact?: boolean
}) {
  return <div className={compact ? 'accent-swatches pond-shortcuts' : 'pond-options'}
    role="group" aria-label="Time of day">
    {pondLights.map(light => {
      const Icon = lightIcons[light]
      return <button key={light} type="button" className="pond-option"
        style={{ '--pond-color': pondColors[light].highlight } as CSSProperties}
        title={light} aria-label={light} aria-pressed={selected === light} onClick={() => onSelect(light)}>
        <Icon size={17} aria-hidden />
        {!compact && light}
      </button>
    })}
  </div>
}

export function GradientSwatches({ selected, onSelect, ink }: {
  ink: boolean
  selected: Palette | null
  onSelect: (colors: Palette) => void
}) {
  const choices = ink ? [{ name: 'Ink default', colors: printColors }, ...gradients] : gradients
  return choices.map(({ colors, name }) => (
    <button key={name} type="button" className="accent-swatch"
      title={name} aria-label={name + ' gradient'}
      style={{ '--swatch-color': `linear-gradient(125deg, ${colors.join(',')})` } as CSSProperties}
      aria-pressed={selected?.[0] === colors[0] && selected[1] === colors[1]}
      onClick={() => onSelect(colors)} />
  ))
}

export const StageControls = memo(function StageControls({
  palette, fonts, sample, photos, onPhotosChange,
  trackOffset,
  onTrackOffset,
  motionTools,
  onMotionToolsChange,
  open,
  onToggle,
  onClose,
  settings,
  onChange,
  accentOptions,
}: StageControlsProps) {
  const [typing, setTyping] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveFailed, setSaveFailed] = useState(false)
  const saveTrackOffset = async (offset: number) => {
    setSaving(true)
    setSaveFailed(false)
    try {
      await onTrackOffset(offset)
    } catch {
      setSaveFailed(true)
    } finally {
      setSaving(false)
    }
  }

  const files = useRef<HTMLInputElement>(null)
  const wrapRef = useRef<HTMLDivElement>(null)

  const trigger = useRef<HTMLButtonElement>(null)
  const typeTrigger = useRef<HTMLButtonElement>(null)
  const showPanel = (type: boolean) => {
    if (!open || typing === type) onToggle()
    setTyping(type)
    wrapRef.current?.querySelector('.controls-popover')?.scrollTo(0, 0)
  }
  const closeAndFocus = () => {
    onClose()
    const button = typing ? typeTrigger : trigger
    button.current?.focus()
  }

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeAndFocus()
    }
    const onPointerDown = (event: PointerEvent) => {
      if (typing && event.target instanceof Element && event.target.closest('.mode-options, .motion-debug')) return
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) {
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('pointerdown', onPointerDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('pointerdown', onPointerDown)
    }
  }, [open, onClose, typing])

  const patch = <K extends keyof StageSettings>(key: K, value: StageSettings[K]) => {
    onChange({ ...settings, [key]: value })
  }

  return (
    <div className="controls-anchor" ref={wrapRef}>
      <button type="button" ref={typeTrigger} className={`controls-trigger ${open && typing ? 'is-open' : ''}`}
        title="Typography" aria-label="Typography" aria-expanded={open && typing}
        aria-controls="stage-controls-popover" onClick={() => showPanel(true)}>
        <Type size={17} /><span>Typography</span>
      </button>
      <button
        type="button"
        className={`controls-trigger ${open && !typing ? 'is-open' : ''}`}
        ref={trigger}
        aria-label="Customize"
        aria-expanded={open && !typing}
        aria-controls="stage-controls-popover"
        onClick={() => showPanel(false)}
      >
        <SlidersHorizontal size={16} />
        <span>Customize</span>
      </button>

      {open ? (
        <div
          id="stage-controls-popover"
          className="controls-popover"
          role="dialog"
          aria-label="Customize stage and typography"
        >
          <div className="controls-header">
            <div className="panel-choices">
              {['Stage', 'Typography'].map((label, i) => <button type="button" key={label}
                aria-pressed={typing === Boolean(i)} onClick={e => {
                  setTyping(Boolean(i))
                  e.currentTarget.closest('.controls-popover')?.scrollTo(0, 0)
                }}>{label}</button>)}
            </div>
            <div className="controls-header-actions">
              {!typing && <button
                type="button"
                className="controls-icon-btn"
                title="Reset defaults"
                aria-label="Reset defaults"
                onClick={() => {
                  if (motionTools) onMotionToolsChange(false)
                  if (settings.theme === 'polaroid') onPhotosChange([])
                  onChange({ ...DEFAULT_STAGE_SETTINGS, theme: settings.theme, typography: settings.typography, presets: settings.presets })
                }}
              >
                <RotateCcw size={12} />
              </button>}
              <button
                type="button"
                className="controls-icon-btn"
                title="Close"
                aria-label="Close controls"
                onClick={closeAndFocus}
              >
                <X size={13} />
              </button>
            </div>
          </div>

          {typing ? <TypographyPanel fonts={fonts} sample={sample} settings={settings} onChange={onChange} /> : <>
          <LyricDiagnostics />
          {settings.theme === 'polaroid' && (
            <div className="controls-section">
              <span className="controls-row-label">Film stock</span>
              <div className="controls-segmented" role="group" aria-label="Film stock">
                {filmStocks.map(stock => <button key={stock} type="button"
                  aria-pressed={settings.filmStock === stock}
                  className={`controls-seg-btn ${settings.filmStock === stock ? 'is-active' : ''}`}
                  onClick={() => patch('filmStock', stock)}>{stock}</button>)}
              </div>
              <div className="print-picker">
                <input hidden type="file" multiple accept="image/jpeg,image/png,image/webp,image/avif"
                  ref={files} onChange={event => {
                    const selected = Array.from(event.target.files ?? []).filter(file =>
                      ['image/jpeg', 'image/png', 'image/webp', 'image/avif'].includes(file.type))
                    if (selected.length) onPhotosChange(selected.map(file => URL.createObjectURL(file)))
                    event.target.value = ''
                  }} />
                <button type="button" className="controls-seg-btn" onClick={() => files.current?.click()}>
                  <Images size={15} aria-hidden />{photos.length ? 'Replace photos' : 'Choose photos'}
                </button>
                {photos.length > 0 && <button type="button" className="controls-seg-btn"
                  onClick={() => onPhotosChange([])}>Use originals</button>}
              </div>
              <span className="controls-hint" role="status">
                {photos.length > 0 && `${photos.length} selected. `}
                Photos stay on this device until you reload.
                {photos.length > 0 && photos.length < 3 && ' Original photos fill the remaining spaces.'}
              </span>
            </div>
          )}
          {settings.theme === 'koi' ? (
            <div className="controls-section">
              <span className="controls-row-label">Time of day</span>
              <PondLights selected={settings.pondLight} onSelect={light => patch('pondLight', light)} />
            </div>
          ) : palette ? (
            <div className="controls-section">
              <div className="controls-row-label">
                <span>Scene gradient</span>
                <span className="controls-value">{settings[palette.key] ? 'Manual' : palette.fromCover ? 'Album art' : 'Auto · Default colors'}</span>
              </div>
              <div className="controls-swatches compact-gradients" role="group" aria-label="Gradient presets">
                <GradientSwatches ink={palette.key === 'ink'} selected={settings[palette.key]} onSelect={colors => patch(palette.key, colors)} />
              </div>
              <div className="gradient-picker">
                {palette.colors.map((color, i) => (
                  <label key={i}>
                    <input type="color" value={color} aria-label={i ? 'End color' : 'Start color'}
                      onChange={event => patch(palette.key, i
                        ? [palette.colors[0], event.target.value]
                        : [event.target.value, palette.colors[1]])} />
                    {color}
                  </label>
                ))}
              </div>
              <button type="button" className="controls-seg-btn" aria-pressed={!settings[palette.key]}
                onClick={() => patch(palette.key, null)}>Follow album colors</button>
            </div>
          ) : <>
          <div className="controls-section">
            <div className="controls-row-label">
              <span>{settings.theme === 'polaroid' ? 'Ink accent' : 'Glow Accent'}</span>
              <span className="controls-value">{settings.accent}</span>
            </div>
            <div className="controls-swatches" role="group" aria-label={settings.theme === 'polaroid' ? 'Ink accent' : 'Glow color'}>
              {accentOptions.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-label={opt.label}
                  aria-pressed={settings.accent === opt.id}
                  className={`accent-swatch ${settings.accent === opt.id ? 'is-active' : ''}`}
                  style={{ '--swatch-color': opt.swatch } as CSSProperties}
                  onClick={() => patch('accent', opt.id)}
                />
              ))}
            </div>
          </div>

          </>}
          <div className="controls-section">
            <span className="controls-row-label">Frame rate limit</span>
            <div className="controls-segmented" role="group" aria-label="Frame rate limit">
              {([60, 120, 'uncapped'] as const).map(limit => (
                <button key={limit} type="button"
                  aria-pressed={settings.frameLimit === limit}
                  className={`controls-seg-btn ${settings.frameLimit === limit ? 'is-active' : ''}`}
                  onClick={() => patch('frameLimit', limit)}>
                  {limit === 'uncapped' ? 'Uncapped' : `${limit} FPS`}
                </button>
              ))}
            </div>
            <button type="button" role="switch" aria-checked={settings.showFps}
              className={`controls-toggle ${settings.showFps ? 'is-on' : ''}`}
              onClick={() => patch('showFps', !settings.showFps)}>
              <span>Show FPS meter</span>
              <i className="toggle-pill" aria-hidden="true"><b /></i>
            </button>
          </div>

          <div className="controls-section">
            <label className="controls-slider-label">
              <span className="controls-row-label">
                <span>{settings.theme === 'koi' ? 'Reflected light' : settings.theme === 'polaroid' ? 'Light leaks' : 'Edge Glow'}</span>
                <span className="controls-value">{Math.round(settings.edgeGlow * 100)}%</span>
              </span>
              <input
                type="range"
                min={0}
                max={1.5}
                step={0.05}
                value={settings.edgeGlow}
                onChange={(e) => patch('edgeGlow', Number(e.target.value))}
              />
            </label>

            <label className="controls-slider-label">
              <span className="controls-row-label">
                <span>{settings.theme === 'koi' ? 'Petals and pollen' : settings.theme === 'polaroid' ? 'Dust in sunlight' : 'Particles'}</span>
                <span className="controls-value">{Math.round(settings.particles * 100)}%</span>
              </span>
              <input
                type="range"
                min={0}
                max={1.5}
                step={0.05}
                value={settings.particles}
                onChange={(e) => patch('particles', Number(e.target.value))}
              />
            </label>
            {['constellation', 'thread', 'kinetic'].includes(settings.theme) && (
              <div className="controls-segmented" role="group" aria-label="Particle style">
                {particleStyles.map(style => <button type="button" key={style}
                  className={`controls-seg-btn ${settings.particleStyle === style ? 'is-active' : ''}`}
                  aria-pressed={settings.particleStyle === style}
                  onClick={() => patch('particleStyle', style)}>{style}</button>)}
              </div>
            )}

            <label className="controls-slider-label">
              <span className="controls-row-label">
                <span>Animation Speed</span>
                <span className="controls-value">{settings.motionSpeed.toFixed(1)}x</span>
              </span>
              <input
                type="range"
                min={0.6}
                max={1.6}
                step={0.1}
                value={settings.motionSpeed}
                onChange={(e) => patch('motionSpeed', Number(e.target.value))}
              />
            </label>

            <div className="controls-slider-label">
              <span className="controls-row-label">
                <span>All songs</span>
                <span className="controls-value">
                  {settings.syncOffsetMs > 0 ? `+${settings.syncOffsetMs}` : settings.syncOffsetMs} ms
                </span>
              </span>
              <input
                type="range"
                aria-label="Lyric sync offset in milliseconds"
                min={-2500}
                max={2500}
                step={50}
                value={settings.syncOffsetMs}
                onChange={(e) => patch('syncOffsetMs', Number(e.target.value))}
              />
              <span className="controls-sync-scale" aria-hidden="true">
                <span>← later</span>
                <span>
                  {settings.syncOffsetMs === 0
                    ? 'on the beat'
                    : settings.syncOffsetMs < 0
                      ? `${-settings.syncOffsetMs} ms later`
                      : `${settings.syncOffsetMs} ms earlier`}
                </span>
                <span>earlier →</span>
              </span>
              <span className="controls-nudge-row" role="group" aria-label="Nudge lyric sync">
                {[-250, -50, 50, 250].map((delta) => (
                  <button
                    key={delta}
                    type="button"
                    className="controls-nudge-btn"
                    aria-label={`Lyrics ${delta > 0 ? 'earlier' : 'later'} by ${Math.abs(delta)} milliseconds`}
                    onClick={() =>
                      patch(
                        'syncOffsetMs',
                        Math.min(2500, Math.max(-2500, settings.syncOffsetMs + delta)),
                      )
                    }
                  >
                    {delta > 0 ? `+${delta}` : delta}
                  </button>
                ))}
                <button
                  type="button"
                  className="controls-nudge-btn"
                  aria-label="Reset lyric sync to the default offset"
                  onClick={() => patch('syncOffsetMs', DEFAULT_STAGE_SETTINGS.syncOffsetMs)}
                >
                  Reset
                </button>
              </span>
              <span className="controls-hint">Tip: Alt + [ / ] nudges by 50 ms while a song plays.</span>
            </div>
            {trackOffset !== undefined && (
              <div className="controls-slider-label">
                <span className="controls-row-label">
                  <span>This song only</span>
                  <span className="controls-value">{trackOffset > 0 ? '+' : ''}{trackOffset} ms</span>
                </span>
                <span className="controls-nudge-row" role="group" aria-label="Adjust timing for this song">
                  {[-250, -50, 50, 250, 0].map((delta) => (
                    <button
                      key={delta}
                      type="button"
                      className="controls-nudge-btn"
                      disabled={saving}
                      onClick={() => void saveTrackOffset(delta ? trackOffset + delta : 0)}
                    >
                      {delta === 0 ? 'Reset' : delta > 0 ? `+${delta}` : delta}
                    </button>
                  ))}
                </span>
                <span className="controls-hint" role="status">
                  {saveFailed ? 'Could not save. Try again.' : 'Adds to the global offset. Positive values show lyrics earlier.'}
                </span>
              </div>
            )}
          </div>

          {settings.theme !== 'polaroid' && <div className="controls-section controls-toggles">
            <button
              type="button"
              role="switch"
              aria-checked={settings.showGrid}
              className={`controls-toggle ${settings.showGrid ? 'is-on' : ''}`}
              onClick={() => patch('showGrid', !settings.showGrid)}
            >
              <span>Stage Grid</span>
              <i className="toggle-pill" aria-hidden="true"><b /></i>
            </button>

            <button
              type="button"
              role="switch"
              aria-checked={settings.showAccents}
              className={`controls-toggle ${settings.showAccents ? 'is-on' : ''}`}
              onClick={() => patch('showAccents', !settings.showAccents)}
            >
              <span>Type Accents &amp; Map Cards</span>
              <i className="toggle-pill" aria-hidden="true"><b /></i>
            </button>

            <button
              type="button"
              role="switch"
              aria-checked={settings.kineticFill}
              className={`controls-toggle ${settings.kineticFill ? 'is-on' : ''}`}
              onClick={() => patch('kineticFill', !settings.kineticFill)}
            >
              <span>Kinetic Word Fill</span>
              <i className="toggle-pill" aria-hidden="true"><b /></i>
            </button>
          </div>}

          <div className="controls-section controls-toggles">
            <span className="controls-section-title">Developer</span>
            {process.env.NODE_ENV === 'development' && <>
              <button
                type="button"
                role="switch"
                aria-checked={motionTools}
                className={`controls-toggle ${motionTools ? 'is-on' : ''}`}
                onClick={() => onMotionToolsChange(!motionTools)}
              >
                <span>Motion tools</span>
                <i className="toggle-pill" aria-hidden="true"><b /></i>
              </button>
              <span className="controls-hint">
                Show timing, frame rate and preview controls until you reload.
              </span>
            </>}
            <button
              type="button"
              role="switch"
              aria-checked={settings.showPlayerBar}
              className={`controls-toggle ${settings.showPlayerBar ? 'is-on' : ''}`}
              onClick={() => patch('showPlayerBar', !settings.showPlayerBar)}
            >
              <span>Show Player Bar</span>
              <i className="toggle-pill" aria-hidden="true"><b /></i>
            </button>
            <span className="controls-hint">
              The bottom bar is song details, timings, and the progress rail.
            </span>
          </div>
          </>}
        </div>
      ) : null}
    </div>
  )
})
