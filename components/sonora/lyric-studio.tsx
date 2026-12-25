'use client'

import { AudioLines, Check, Disc3, ListMusic, Maximize, Minimize, Pause, Play, VolumeX } from 'lucide-react'
import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { activeLineIndex, type PlaybackClock } from '@/lib/playback/clock'
import { loadEmojiIndex } from '@/lib/playback/lyric-accents'
import { compose } from '@/lib/playback/score'
import { gradients } from '@/lib/playback/afterglow-palette'
import { printColors, useAfterglowColors } from './use-afterglow-colors'
import { Afterglow } from './afterglow'
import { RecordScenes } from './record-scenes'
import { MotionStage } from './motion-stage'
import { MotionDebug } from './motion-debug'
import {
  DEFAULT_STAGE_SETTINGS,
  themeOptions,
  loadStageSettings,
  saveStageSettings,
  type StageSettings,
} from '@/lib/playback/stage-settings'
import { usePlayback } from '@/lib/playback/use-playback'
import { useLocalFonts } from './local-fonts'
import { family, sceneFaces, typeFor } from '@/lib/playback/typography'
import './fonts.css'
import './typography.css'
import { StageCanvas, type StageAccent } from './stage-canvas'
import { useStageFullscreen } from './use-stage-fullscreen'
import { StylePreview } from './style-preview'
import { GradientSwatches, StageControls } from './stage-controls'
import { LyricsPanel } from './lyrics-panel'

const ACCENT_OPTIONS: { id: StageAccent; label: string; swatch: string }[] = [
  { id: 'amber', label: 'Amber glow', swatch: '#ff8a2b' },
  { id: 'gold', label: 'Golden glow', swatch: '#f2c94c' },
  { id: 'starlight', label: 'Starlight blue', swatch: '#79a4ff' },
  { id: 'rose', label: 'Neon rose', swatch: '#ff5e7f' },
]

function formatTime(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

export function LyricStudio() {
  // Live Spotify playback + ranked lyrics come from the Rust backend.
  const { snapshot, lyrics, songTimeMs, connected, clock, lines, transport, setOffset } = usePlayback()
  const [settings, setSettings] = useState<StageSettings>(DEFAULT_STAGE_SETTINGS)
  const { theme } = settings
  const fonts = useLocalFonts()
  const type = typeFor(settings)
  const face = type.face === 'auto' ? sceneFaces[theme] : type.face
  const [controlsOpen, setControlsOpen] = useState(false)
  const [lyricsOpen, setLyricsOpen] = useState(false)
  const lyricsTrigger = useRef<HTMLButtonElement>(null)
  const closeControls = useCallback(() => setControlsOpen(false), [])
  const closePanels = useCallback(() => {
    closeControls()
    setLyricsOpen(false)
  }, [closeControls])
  const fullscreen = useStageFullscreen(closePanels)
  const [accentsReady, setAccentsReady] = useState(false)
  useEffect(() => {
    const saved = { ...loadStageSettings() }
    if (process.env.NODE_ENV === 'development' && new URLSearchParams(location.search).has('stickers')) {
      saved.theme = 'kinetic'
    }
    if (process.env.NODE_ENV === 'development' && new URLSearchParams(location.search).has('afterglow')) {
      saved.theme = 'afterglow'
    }
    setSettings(saved)
    // The index supplies additional word matches for typography and stickers.
    void loadEmojiIndex().then((loaded) => {
      if (loaded) setAccentsReady(true)
    })
  }, [])

  useEffect(() => {
    clock.setGlobalOffsetMs(settings.syncOffsetMs)
  }, [clock, settings.syncOffsetMs])

  useEffect(() => {
    clock.setFrameLimit(settings.frameLimit)
  }, [clock, settings.frameLimit])

  // Alt+[ / Alt+] nudges lyric timing by 50 ms without opening Customize.
  // Positive offset advances the clock, so lyrics appear earlier: ] = earlier.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.altKey || event.metaKey || event.ctrlKey) return
      // e.code, not e.key: macOS reports Alt+[ as "å", not "[".
      const isEarlier = event.key === ']' || event.code === 'BracketRight'
      const isLater = event.key === '[' || event.code === 'BracketLeft'
      if (!isEarlier && !isLater) return
      const target = event.target as HTMLElement | null
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return
      event.preventDefault()
      const delta = isEarlier ? 50 : -50
      setSettings((previous) => {
        const next: StageSettings = {
          ...previous,
          syncOffsetMs: Math.min(2500, Math.max(-2500, previous.syncOffsetMs + delta)),
        }
        saveStageSettings(next)
        return next
      })
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const updateSettings = (next: StageSettings) => {
    setSettings(next)
    saveStageSettings(next)
  }

  const durationMs = snapshot?.durationMs ?? 0
  const preview = lyrics.provider === 'Preview'
  const state = lyrics.state

  const limit = theme === 'thread' ? 14 : theme === 'ink' ? 4 : 6
  const score = useMemo(() => compose(lines, durationMs, limit), [lines, durationMs, limit])

  const hasSong = Boolean(
    snapshot &&
      snapshot.status !== 'spotify_not_running' &&
      snapshot.status !== 'stopped' &&
      snapshot.status !== 'ad_or_unknown',
  )
  const hasLyrics = lines.length > 0 && (state === 'synced' || state === 'unsynced')

  const paletteKey = theme === 'afterglow' || theme === 'aurora' || theme === 'ink' ? theme : null
  const manual = paletteKey ? settings[paletteKey] : null
  const needsCover = theme === 'vinyl' || (paletteKey && !manual)
  const palette = useAfterglowColors(needsCover && hasSong && !preview ? snapshot?.trackId : undefined, manual, theme === 'ink')
  const emptyState = describeState(connected, snapshot?.status, state, lyrics.message, snapshot)
  const isPlaying = Boolean(snapshot?.isPlaying)
  const statusLabel = preview ? 'Motion preview' : !connected
    ? 'Not connected'
    : snapshot?.status === 'playing'
      ? 'Playing from Spotify'
      : snapshot?.status === 'paused'
        ? 'Paused'
        : snapshot?.status === 'ad_or_unknown'
          ? 'Ad / non-song'
          : 'Waiting for Spotify'

  return (
    <main
      className="sonora-shell"
      data-fullscreen={fullscreen.active}
      data-accent={settings.accent}
      data-font={type.face === 'auto' ? 'sans' : type.face}
      data-effect={type.effect}
      data-animation={type.animation}
      data-align={type.align}
      data-emphasis={type.emphasis !== 'auto'}
      data-leading={type.leading || undefined}
      data-custom={type.face !== 'auto' || theme !== 'afterglow'}
      data-show-grid={settings.showGrid ? 'true' : 'false'}
      style={{
        '--lyric-scale': type.scale,
        '--type-face': family(face),
        '--type-accent': type.emphasis !== 'auto' ? family(type.emphasis) : undefined,
        '--type-weight': type.weight || undefined,
        '--type-align': type.align === 'Auto' ? undefined : type.align.toLowerCase(),
        '--type-space': type.tracking ? type.tracking / 100 + 'em' : undefined,
        '--type-height': type.leading ? type.leading / 100 : undefined,
        '--type-case': type.casing === 'Auto' ? undefined : type.casing === 'Original' ? 'none' : type.casing.toLowerCase(),
        '--type-style': type.style === 'Auto' ? (type.face === 'auto' ? undefined : 'normal') : type.style === 'Italic' ? 'italic' : 'normal',
        '--type-axes': face === 'flex' ? `"wdth" ${type.width}, "slnt" ${-type.slant || (type.style === 'Italic' ? -10 : 0)}` : undefined,
        '--motion-speed': settings.motionSpeed,
        '--ink-start': palette.colors[0],
        '--ink-end': palette.colors[1],
      } as CSSProperties}
    >
      <header className="topbar">
        <a className="brand" href="#home" aria-label="SONORA home">
          <img src="/icon.svg" width="30" height="30" alt="" />SONORA
        </a>
        <div className="now-track" title={statusLabel}>
          <AudioLines size={18} aria-hidden />
          <div>{hasSong && snapshot
            ? <>{snapshot.title} <span>· {snapshot.artist}</span></>
            : connected ? 'Waiting for Spotify' : 'Desktop app required'}</div>
        </div>
        <div className="mode-tools">
          {paletteKey ? (
            <div className="accent-swatches" role="group" aria-label="Scene gradient">
              <button type="button" className="cover-color" aria-label="Use album colors"
                title={palette.fromCover ? 'Using album colors' : 'Use album colors when available'}
                aria-pressed={!manual}
                onClick={() => updateSettings({ ...settings, [paletteKey]: null })}>
                <Disc3 size={16} /> Auto
              </button>
              <GradientSwatches ink={theme === 'ink'} selected={manual}
                onSelect={colors => updateSettings({ ...settings, [paletteKey]: colors })} />
            </div>
          ) : <div className="accent-swatches" role="group" aria-label="Stage glow color">
            {ACCENT_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-label={opt.label} title={opt.label}
                aria-pressed={settings.accent === opt.id}
                className={`accent-swatch ${settings.accent === opt.id ? 'is-active' : ''}`}
                style={{ '--swatch-color': opt.swatch } as CSSProperties}
                onClick={() => updateSettings({ ...settings, accent: opt.id })}
              />
            ))}
          </div>}
          <button type="button" className={`controls-trigger lyrics-trigger ${lyricsOpen ? 'is-open' : ''}`}
            ref={lyricsTrigger} title="Lyrics" aria-label="Lyrics" aria-expanded={lyricsOpen}
            aria-controls={lyricsOpen ? 'lyrics-panel' : undefined}
            onClick={() => setLyricsOpen(open => !open)}>
            <ListMusic size={17} aria-hidden /><span>Lyrics</span>
          </button>
          <StageControls
            palette={paletteKey ? { ...palette, key: paletteKey } : undefined}
            fonts={fonts}
            sample={score.phrases[Math.max(0, activeLineIndex(score.phrases, songTimeMs))]?.text || 'We left the lights on'}
            trackOffset={connected && hasLyrics ? lyrics.offsetMs : undefined}
            onTrackOffset={setOffset}
            open={controlsOpen}
            onToggle={() => setControlsOpen((prev) => !prev)}
            onClose={closeControls}
            settings={settings}
            onChange={updateSettings}
            accentOptions={ACCENT_OPTIONS}
          />

          <button type="button" className="controls-trigger stage-expand" ref={fullscreen.trigger}
            aria-label="Full screen" title="Full screen (F)" aria-keyshortcuts="F" onClick={fullscreen.toggle}>
            <Maximize size={18} aria-hidden />
          </button>
        </div>
      </header>

      <section className="studio" aria-label="Lyric visualizer">
        <div className="viewer">
          <div className={`stage stage-${theme}`}
            ref={fullscreen.stage} tabIndex={-1}
            onDoubleClick={fullscreen.toggle}
            onClick={fullscreen.active ? fullscreen.revealExit : undefined}>
            <StageCanvas
              theme={theme}
              accent={settings.accent}
              gradient={palette.colors}
              score={score}
              playbackClock={clock}
              isPlaying={isPlaying}
              edgeGlow={settings.edgeGlow}
              particleStyle={settings.particleStyle}
              particleIntensity={settings.particles}
              motionSpeed={settings.motionSpeed}
            />
            <div className="stage-grid" aria-hidden="true" />
            {hasSong && hasLyrics ? (
              theme === 'afterglow'
                ? <Afterglow key={lyrics.trackId + type.animation} score={score} clock={clock} settings={settings} />
                : theme === 'vinyl' || theme === 'polaroid' || theme === 'ocean' || theme === 'ride' || theme === 'aurora'
                  ? <RecordScenes cover={preview ? '/polaroid/1.jpg' : palette.url} key={lyrics.trackId + theme + type.animation} theme={theme} score={score}
                    clock={clock} settings={settings} />
                  : <MotionStage key={lyrics.trackId + theme + type.animation} score={score} track={lyrics.trackId}
                    clock={clock} settings={settings} theme={theme} accentsReady={accentsReady} />
            ) : (
              <StageMessage title={emptyState.title} detail={emptyState.detail} />
            )}
            {settings.showFps && (
              <span className="fps-meter">
                {isPlaying ? <FpsMeter key={settings.frameLimit} clock={clock} /> : 0} FPS
              </span>
            )}
            {fullscreen.active && (
              <button type="button" className="stage-collapse" data-visible={fullscreen.showExit}
                aria-label="Exit full screen" title="Exit full screen (Esc)" aria-keyshortcuts="Escape F"
                onClick={event => { event.stopPropagation(); void fullscreen.toggle() }}
                onDoubleClick={event => event.stopPropagation()}>
                <Minimize size={19} aria-hidden />
              </button>
            )}
          </div>

          {preview && !fullscreen.active && (
            <div className="preview-bar">
              <button type="button" aria-label={isPlaying ? 'Pause preview' : 'Play preview'}
                onClick={() => transport(clock.positionMs(), !isPlaying, 1)}>
                {isPlaying ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
              </button>
              <span>{formatTime(songTimeMs)}</span>
              <PreviewSeek clock={clock} duration={durationMs} playing={isPlaying} transport={transport} />
              <span>{formatTime(durationMs)}</span>
              <span className="silent"><VolumeX size={16} /> Silent preview</span>
            </div>
          )}
          {lyricsOpen && (
            <LyricsPanel trackId={snapshot?.trackId} clock={clock}
              lines={hasSong && hasLyrics && lyrics.trackId === snapshot?.trackId ? lines : undefined}
              synced={state === 'synced'} emptyMessage={emptyState.title} onClose={() => {
                setLyricsOpen(false)
                lyricsTrigger.current?.focus()
              }} />
          )}
        </div>
        {process.env.NODE_ENV === 'development' && snapshot && (
          <MotionDebug clock={clock} score={score} theme={theme} preview={preview}
            playing={isPlaying} duration={durationMs} transport={transport} />
        )}
        <div className="mode-options" role="radiogroup" aria-label="Lyric visualization style">
          {themeOptions.map((option, index) => (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-label={option.label}
              aria-checked={theme === option.id}
              tabIndex={theme === option.id ? 0 : -1}
              className={`mode-option ${theme === option.id ? 'is-selected' : ''}`}
              onPointerMove={event => {
                if (event.pointerType !== 'mouse' || !window.matchMedia('(prefers-reduced-motion: no-preference)').matches) return
                const card = event.currentTarget
                const { left, top } = card.getBoundingClientRect()
                card.style.setProperty('--spotlight-x', `${event.clientX - left}px`)
                card.style.setProperty('--spotlight-y', `${event.clientY - top}px`)
              }}
              onKeyDown={event => {
                if (event.altKey || event.metaKey || event.ctrlKey) return
                const count = themeOptions.length
                const next = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? (index + 1) % count
                  : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? (index + count - 1) % count
                  : event.key === 'Home' ? 0 : event.key === 'End' ? count - 1 : null
                if (next === null) return
                event.preventDefault()
                const target = event.currentTarget.parentElement?.querySelectorAll('button')[next]
                target?.focus()
                target?.click()
              }}
              onClick={() => updateSettings({ ...settings, theme: option.id })}
            >
              <StylePreview theme={option.id} colors={
                option.id === 'aurora' ? settings.aurora ?? palette.art ?? gradients[0].colors
                  : option.id === 'ink' ? settings.ink ?? palette.art ?? printColors : undefined
              } />
              <span>{option.id === 'kinetic' ? <>Kinetic<span className="type-suffix"> type</span></> : option.label}</span>
              {theme === option.id && <Check className="selected-check" size={18} strokeWidth={3} aria-hidden />}
            </button>
          ))}
        </div>
      </section>

      {/* Bottom song-details/time bar: hidden by default for a full-stage
          lyric view; re-enable from Customize > Developer. */}
      {settings.showPlayerBar ? (
      <section className="player" aria-label="Spotify playback status">
        <div className="track-info">
          <div className="album-art-wrap">
            <div className="album-art-fallback" aria-hidden="true">
              <span /><span /><span />
            </div>
            <span className="art-spark" />
          </div>
          <div className="track-copy">
            <span className="track-title">{snapshot?.title ?? 'Nothing playing'}</span>
            <span className="track-artist">
              {snapshot?.artist ?? 'Open Spotify to begin'}
              {snapshot?.album ? <><span>·</span>{snapshot.album}</> : null}
            </span>
          </div>
        </div>

        <div className="player-center">
          <div className="status-row">
            <span className={`status-dot ${snapshot?.isPlaying ? 'is-playing' : ''}`} />
            <span className="status-label">{statusLabel}</span>
            <span className="time-readout">
              {formatTime(songTimeMs)} <span className="topbar-divider">/</span> {formatTime(durationMs)}
            </span>
          </div>
          <ProgressRail clock={clock} durationMs={durationMs} />
        </div>

        <div className="player-tools">
          <span
            className="quality-tag"
            title={`Lyric timing offset ${settings.syncOffsetMs > 0 ? '+' : ''}${settings.syncOffsetMs} ms (Alt+[ / Alt+] to nudge)`}
          >
            {state === 'synced' ? (score.tokens.some(w => w.estimated) ? 'EST. WORDS' : 'WORD SYNC') : state.toUpperCase()}
          </span>
        </div>
      </section>
      ) : null}

    </main>
  )
}

function FpsMeter({ clock }: { clock: PlaybackClock }) {
  const [fps, setFps] = useState<number | null>(null)
  useEffect(() => {
    let start = -1
    let previousTime = -1
    let frames = 0
    return clock.subscribe((time, frame) => {
      // A stalled stage skips draws even though the clock still polls.
      if (start < 0 || frame - start > 1500) {
        start = frame
        frames = 0
      } else if (time !== previousTime) {
        frames++
      }
      previousTime = time
      if (frame - start < 500) return
      setFps(Math.round(frames * 1000 / (frame - start)))
      frames = 0
      start = frame
    })
  }, [clock])
  return fps ?? '–'
}

function PreviewSeek({ clock, duration, playing, transport }: {
  clock: PlaybackClock
  duration: number
  playing: boolean
  transport: (position: number, playing: boolean, rate: number) => void
}) {
  const slider = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const input = slider.current!
    let painted = -1
    const sync = () => {
      const time = Math.floor(clock.positionMs() / 100) * 100
      if (time === painted) return
      painted = time
      input.value = String(time)
      input.style.setProperty('--progress', time / duration * 100 + '%')
      input.setAttribute('aria-valuetext', formatTime(time))
    }
    sync()
    return clock.subscribe(sync)
  }, [clock, duration])
  return <input ref={slider} className="seek-slider" type="range" min="0" max={duration}
    step="100" aria-label="Preview position" onChange={event => transport(event.target.valueAsNumber, playing, 1)} />
}

const ProgressRail = memo(function ProgressRail({
  clock,
  durationMs,
}: {
  clock: PlaybackClock
  durationMs: number
}) {
  const fillRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let painted = -1
    return clock.subscribe(() => {
      const progress = durationMs > 0
        ? Math.min(1, Math.max(0, clock.positionMs() / durationMs))
        : 0
      const fill = fillRef.current
      if (fill && Math.abs(progress - painted) > 0.0005) {
        painted = progress
        fill.style.transform = `scaleX(${progress})`
      }
    })
  }, [clock, durationMs])

  return (
    <div className="progress-rail" aria-hidden="true">
      <div className="progress-fill" ref={fillRef} />
    </div>
  )
})

function describeState(
  connected: boolean,
  status: string | undefined,
  state: string,
  message: string | null | undefined,
  snapshot: { title: string; artist: string } | null,
): { title: string; detail: string } {
  if (!connected) {
    return {
      title: 'Waiting for Spotify',
      detail: 'Open SONORA as a desktop app, then play a song in Spotify. No login required.',
    }
  }
  if (!status || status === 'spotify_not_running' || status === 'stopped') {
    return { title: 'Spotify is not playing', detail: 'Start a song in Spotify to see its lyrics.' }
  }
  if (status === 'ad_or_unknown') {
    return { title: 'Ad or non-song', detail: 'Lyrics resume when the music comes back.' }
  }
  const track = snapshot ? `${snapshot.title} — ${snapshot.artist}` : 'This track'
  switch (state) {
    case 'loading':
      return { title: 'Finding lyrics', detail: track }
    case 'instrumental':
      return { title: 'Instrumental', detail: `${track} has no lyrics.` }
    case 'not_found':
      return { title: 'No lyrics found', detail: `No provider matched ${track}.` }
    case 'offline':
      return { title: 'Lyrics providers unavailable', detail: message ?? 'Check your connection.' }
    case 'error':
      return { title: 'Lyrics unavailable', detail: message ?? track }
    case 'ad_or_non_song':
      return { title: 'Ad or non-song', detail: 'No lyrics for this item.' }
    default:
      return { title: 'Finding lyrics', detail: track }
  }
}

const StageMessage = memo(function StageMessage({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="stage-message">
      <span className="stage-message-mark">SONORA</span>
      <strong>{title}</strong>
      <span>{detail}</span>
    </div>
  )
})
