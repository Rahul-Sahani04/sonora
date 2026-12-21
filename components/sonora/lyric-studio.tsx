'use client'

import { AudioLines } from 'lucide-react'
import { memo, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import type { PlaybackClock } from '@/lib/playback/clock'
import { loadEmojiIndex } from '@/lib/playback/lyric-accents'
import { compose } from '@/lib/playback/score'
import { MotionStage } from './motion-stage'
import { MotionDebug } from './motion-debug'
import {
  DEFAULT_STAGE_SETTINGS,
  loadStageSettings,
  saveStageSettings,
  type StageSettings,
} from '@/lib/playback/stage-settings'
import { usePlayback } from '@/lib/playback/use-playback'
import { StageCanvas, type StageAccent, type StageTheme } from './stage-canvas'
import { StageControls } from './stage-controls'

type Theme = StageTheme

const ACCENT_OPTIONS: { id: StageAccent; label: string; swatch: string }[] = [
  { id: 'amber', label: 'Amber glow', swatch: '#ff8a2b' },
  { id: 'gold', label: 'Golden glow', swatch: '#f2c94c' },
  { id: 'starlight', label: 'Starlight blue', swatch: '#79a4ff' },
  { id: 'rose', label: 'Neon rose', swatch: '#ff5e7f' },
]

const themeOptions: { id: Theme; label: string; sub: string }[] = [
  { id: 'constellation', label: 'Star map', sub: '01' },
  { id: 'thread', label: 'Messages', sub: '02' },
  { id: 'kinetic', label: 'Kinetic type', sub: '03' },
  { id: 'ink', label: 'Ink', sub: '04' },
]

function formatTime(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

export function LyricStudio() {
  // Live Spotify playback + LRCLIB lyrics come from the Rust backend.
  const { snapshot, lyrics, songTimeMs, connected, clock, lines, transport, setOffset } = usePlayback()
  const [theme, setTheme] = useState<Theme>('constellation')
  const [settings, setSettings] = useState<StageSettings>(DEFAULT_STAGE_SETTINGS)
  const [controlsOpen, setControlsOpen] = useState(false)
  const [accentsReady, setAccentsReady] = useState(false)
  useEffect(() => {
    setSettings(loadStageSettings())
    // The index supplies additional word matches for typography and stickers.
    void loadEmojiIndex().then((loaded) => {
      if (loaded) setAccentsReady(true)
    })
  }, [])

  useEffect(() => {
    clock.setGlobalOffsetMs(settings.syncOffsetMs)
  }, [clock, settings.syncOffsetMs])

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
      data-accent={settings.accent}
      data-font={settings.font}
      data-show-grid={settings.showGrid ? 'true' : 'false'}
      style={{
        '--lyric-scale': settings.fontScale,
        '--motion-speed': settings.motionSpeed,
      } as CSSProperties}
    >
      <header className="topbar">
        <a className="brand" href="#home" aria-label="SONORA home">
          <img src="/icon.svg" width="30" height="30" alt="" />SONORA
        </a>
        <div className="topbar-center">
          <span className="live-dot" /> NOW PLAYING <span className="topbar-divider">/</span>{' '}
          {(snapshot?.album ?? 'SPOTIFY').toUpperCase()}
        </div>
        <div className="library-button" aria-label="Spotify connection status">
          <span className="avatar">S</span>
          <span>{preview ? 'Preview · no audio' : connected ? 'Spotify · local' : 'Desktop app required'}</span>
        </div>
      </header>

      <section className="studio" aria-label="SONORA lyric visualizer">
        <div className="visualizer-topline">
          <div>
            <span className="eyebrow">LYRIC VISUALIZER</span>
            <span className="topline-rule" />
            <span className="track-index">
              {state === 'synced' || state === 'unsynced'
                ? (preview ? 'MOTION PREVIEW' : 'LIVE LYRICS')
                : emptyState.title.toUpperCase()}
            </span>
          </div>
        </div>

        <div className={`stage stage-${theme}`} data-paused={!isPlaying}>
          <StageCanvas
            theme={theme}
            accent={settings.accent}
            score={score}
            playbackClock={clock}
            isPlaying={isPlaying}
            edgeGlow={settings.edgeGlow}
            particleIntensity={settings.particles}
            motionSpeed={settings.motionSpeed}
          />
          <div className="stage-grid" aria-hidden="true" />
          {hasSong && hasLyrics ? (
            <MotionStage key={lyrics.trackId + theme} score={score} track={lyrics.trackId}
              clock={clock} settings={settings} theme={theme} accentsReady={accentsReady} />
          ) : (
            <StageMessage title={emptyState.title} detail={emptyState.detail} />
          )}
        </div>

        {process.env.NODE_ENV === 'development' && snapshot && (
          <MotionDebug clock={clock} score={score} theme={theme} preview={preview}
            playing={isPlaying} duration={durationMs} transport={transport} />
        )}
        <div className="mode-bar">
          <div className="mode-label">EXPERIENCE</div>
          <div className="mode-options" role="tablist" aria-label="Lyric visualization style">
            {themeOptions.map((option) => (
              <button
                key={option.id}
                type="button"
                role="tab"
                aria-selected={theme === option.id}
                className={`mode-option ${theme === option.id ? 'is-selected' : ''}`}
                onClick={() => setTheme(option.id)}
              >
                <span className="mode-number">{option.sub}</span>{option.label}
              </button>
            ))}
          </div>
          <div className="mode-tools">
            <div className="accent-swatches" role="group" aria-label="Stage glow color">
              {ACCENT_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-label={opt.label}
                  aria-pressed={settings.accent === opt.id}
                  className={`accent-swatch ${settings.accent === opt.id ? 'is-active' : ''}`}
                  style={{ '--swatch-color': opt.swatch } as CSSProperties}
                  onClick={() => updateSettings({ ...settings, accent: opt.id })}
                />
              ))}
            </div>
            <StageControls
              key={lyrics.trackId}
              trackOffset={connected && hasLyrics ? lyrics.offsetMs : undefined}
              onTrackOffset={setOffset}
              open={controlsOpen}
              onToggle={() => setControlsOpen((prev) => !prev)}
              onClose={() => setControlsOpen(false)}
              settings={settings}
              onChange={updateSettings}
              accentOptions={ACCENT_OPTIONS}
            />
            <div className="mode-hint"><AudioLines size={14} /> {preview ? 'PREVIEW' : 'SYNCED TO SPOTIFY'}</div>
          </div>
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

      <footer className="footer">
        <span>MADE FOR THE MOMENT BETWEEN NOTES</span>
        <span>SONORA <i>•</i> LYRICS BY LRCLIB</span>
      </footer>
    </main>
  )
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
      return { title: 'No lyrics found', detail: `${track} isn't in LRCLIB yet.` }
    case 'offline':
      return { title: 'Offline', detail: 'Lyrics will appear when the network is back.' }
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
