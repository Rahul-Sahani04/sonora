'use client'

import { RotateCcw, SlidersHorizontal, X } from 'lucide-react'
import { memo, useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { gradients, type Palette } from '@/lib/playback/afterglow-palette'
import type { StageAccent } from './stage-canvas'
import {
  DEFAULT_STAGE_SETTINGS,
  type StageFont,
  type StageSettings,
} from '@/lib/playback/stage-settings'

interface StageControlsProps {
  palette?: { colors: Palette; fromCover: boolean }
  trackOffset?: number
  onTrackOffset: (offset: number) => Promise<void>
  open: boolean
  onToggle: () => void
  onClose: () => void
  settings: StageSettings
  onChange: (next: StageSettings) => void
  accentOptions: { id: StageAccent; label: string; swatch: string }[]
}

const FONT_OPTIONS: { id: StageFont; label: string }[] = [
  { id: 'sans', label: 'Sans' },
  { id: 'editorial', label: 'Serif' },
  { id: 'mono', label: 'Mono' },
]

export function GradientSwatches({ selected, onSelect }: {
  selected: Palette | null
  onSelect: (colors: Palette) => void
}) {
  return gradients.map(({ colors, name }) => (
    <button key={name} type="button" className="accent-swatch"
      title={name} aria-label={name + ' gradient'}
      style={{ '--swatch-color': `linear-gradient(125deg, ${colors.join(',')})` } as CSSProperties}
      aria-pressed={selected?.[0] === colors[0] && selected[1] === colors[1]}
      onClick={() => onSelect(colors)} />
  ))
}

export const StageControls = memo(function StageControls({
  palette,
  trackOffset,
  onTrackOffset,
  open,
  onToggle,
  onClose,
  settings,
  onChange,
  accentOptions,
}: StageControlsProps) {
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

  const wrapRef = useRef<HTMLDivElement>(null)

  const trigger = useRef<HTMLButtonElement>(null)
  const closeAndFocus = () => {
    onClose()
    trigger.current?.focus()
  }

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeAndFocus()
    }
    const onPointerDown = (event: PointerEvent) => {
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
  }, [open, onClose])

  const patch = <K extends keyof StageSettings>(key: K, value: StageSettings[K]) => {
    onChange({ ...settings, [key]: value })
  }

  return (
    <div className="controls-anchor" ref={wrapRef}>
      <button
        type="button"
        className={`controls-trigger ${open ? 'is-open' : ''}`}
        ref={trigger}
        aria-label="Customize"
        aria-expanded={open}
        aria-controls="stage-controls-popover"
        onClick={onToggle}
      >
        <SlidersHorizontal size={16} />
        <span>Customize</span>
      </button>

      {open ? (
        <div
          id="stage-controls-popover"
          className="controls-popover"
          role="dialog"
          aria-label="Stage appearance and animation controls"
        >
          <div className="controls-header">
            <span>Stage &amp; motion</span>
            <div className="controls-header-actions">
              <button
                type="button"
                className="controls-icon-btn"
                title="Reset defaults"
                aria-label="Reset defaults"
                onClick={() => onChange(DEFAULT_STAGE_SETTINGS)}
              >
                <RotateCcw size={12} />
              </button>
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

          {palette ? (
            <div className="controls-section">
              <div className="controls-row-label">
                <span>Afterglow gradient</span>
                <span className="controls-value">{settings.afterglow ? 'Manual' : palette.fromCover ? 'Album art' : 'Auto · Neon fallback'}</span>
              </div>
              <div className="controls-swatches compact-gradients" role="group" aria-label="Gradient presets">
                <GradientSwatches selected={settings.afterglow} onSelect={colors => patch('afterglow', colors)} />
              </div>
              <div className="gradient-picker">
                {palette.colors.map((color, i) => (
                  <label key={i}>
                    <input type="color" value={color} aria-label={i ? 'End color' : 'Start color'}
                      onChange={event => patch('afterglow', i
                        ? [palette.colors[0], event.target.value]
                        : [event.target.value, palette.colors[1]])} />
                    {color}
                  </label>
                ))}
              </div>
              <button type="button" className="controls-seg-btn" aria-pressed={!settings.afterglow}
                onClick={() => patch('afterglow', null)}>Follow album colors</button>
            </div>
          ) : <>
          <div className="controls-section">
            <div className="controls-row-label">
              <span>Glow Accent</span>
              <span className="controls-value">{settings.accent}</span>
            </div>
            <div className="controls-swatches" role="group" aria-label="Glow color">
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

          <div className="controls-section">
            <div className="controls-row-label">
              <span>Font Style</span>
              <span className="controls-value">{settings.font}</span>
            </div>
            <div className="controls-segmented" role="group" aria-label="Lyric font">
              {FONT_OPTIONS.map((font) => (
                <button
                  key={font.id}
                  type="button"
                  aria-pressed={settings.font === font.id}
                  className={`controls-seg-btn ${settings.font === font.id ? 'is-active' : ''}`}
                  onClick={() => patch('font', font.id)}
                >
                  {font.label}
                </button>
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
                <span>Edge Glow</span>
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
                <span>Particles</span>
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

            <label className="controls-slider-label">
              <span className="controls-row-label">
                <span>Type Scale</span>
                <span className="controls-value">{Math.round(settings.fontScale * 100)}%</span>
              </span>
              <input
                type="range"
                min={0.85}
                max={1.25}
                step={0.05}
                value={settings.fontScale}
                onChange={(e) => patch('fontScale', Number(e.target.value))}
              />
            </label>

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

          <div className="controls-section controls-toggles">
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
          </div>

          <div className="controls-section controls-toggles">
            <span className="controls-section-title">Developer</span>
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
        </div>
      ) : null}
    </div>
  )
})
