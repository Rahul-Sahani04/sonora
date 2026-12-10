'use client'

import { AudioLines } from 'lucide-react'
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, RefObject } from 'react'

import { activeLineIndex, activeWordIndex } from '@/lib/playback/clock'
import type { PlaybackClock } from '@/lib/playback/clock'
import {
  constellationPosition,
  constellationScale,
  detectLocationPlace,
  emojiSeedFor,
  isEditorialWord,
  loadEmojiIndex,
  wordEmoji,
} from '@/lib/playback/lyric-accents'
import {
  DEFAULT_STAGE_SETTINGS,
  loadStageSettings,
  saveStageSettings,
  type StageSettings,
} from '@/lib/playback/stage-settings'
import { buildWordCues, lengthTier, tierClass, type WordCueView } from '@/lib/playback/word-cues'
import type { LyricLine } from '@/lib/playback/types'
import { usePlayback } from '@/lib/playback/use-playback'
import { StageCanvas, type StageAccent } from './stage-canvas'
import { StageControls } from './stage-controls'

type Theme = 'constellation' | 'thread' | 'kinetic'

const ACCENT_OPTIONS: { id: StageAccent; label: string; swatch: string }[] = [
  { id: 'amber', label: 'Amber glow', swatch: '#ff8a2b' },
  { id: 'gold', label: 'Golden glow', swatch: '#f2c94c' },
  { id: 'starlight', label: 'Starlight blue', swatch: '#79a4ff' },
  { id: 'rose', label: 'Neon rose', swatch: '#ff5e7f' },
]

/** Shared with the CSS motion layer (`--ease-out` in globals.css). */
const EASE_OUT = 'cubic-bezier(0.23, 1, 0.32, 1)'

const themeOptions: { id: Theme; label: string; sub: string }[] = [
  { id: 'constellation', label: 'Star map', sub: '01' },
  { id: 'thread', label: 'Messages', sub: '02' },
  { id: 'kinetic', label: 'Kinetic type', sub: '03' },
]

function formatTime(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

function prefersReducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export function LyricStudio() {
  // Live Spotify playback + LRCLIB lyrics come from the Rust backend.
  const { snapshot, lyrics, songTimeMs, connected, clock } = usePlayback()
  const [theme, setTheme] = useState<Theme>('constellation')
  const [settings, setSettings] = useState<StageSettings>(DEFAULT_STAGE_SETTINGS)
  const [controlsOpen, setControlsOpen] = useState(false)
  const [, setEmojiReady] = useState(false)

  useEffect(() => {
    setSettings(loadStageSettings())
    void loadEmojiIndex().then((loaded) => {
      if (loaded) setEmojiReady(true)
    })
  }, [])

  useEffect(() => {
    clock.setGlobalOffsetMs(settings.syncOffsetMs)
  }, [clock, settings.syncOffsetMs])

  const updateSettings = (next: StageSettings) => {
    setSettings(next)
    saveStageSettings(next)
  }

  const durationMs = snapshot?.durationMs ?? 0
  const trackId = snapshot?.trackId ?? ''
  // Generated once per track so emoji variation is stable while scrubbing
  // or re-rendering this play, but differs on the next track load.
  const emojiPlaySalt = useMemo(() => Math.floor(Math.random() * 1_000_000), [trackId])
  const state = lyrics.state

  // Unsynced plain lyrics have no timestamps; space them across the song so
  // they still scroll. Synced lyrics keep the exact LRC/Lyricsfile timings.
  const lines = useMemo(() => {
    if (state !== 'unsynced' || durationMs <= 0 || lyrics.lines.length === 0) return lyrics.lines
    const step = durationMs / lyrics.lines.length
    return lyrics.lines.map((line, index) => ({ ...line, timeMs: Math.round(index * step) }))
  }, [state, durationMs, lyrics.lines])

  const activeIndex = useMemo(() => activeLineIndex(lines, songTimeMs), [lines, songTimeMs])
  const activeLine = activeIndex >= 0 ? lines[activeIndex] : undefined

  // Constellation runs on its own word queue; Messages & Kinetic also use it
  // when exact word-level sync isn't provided by the lyric source.
  const wordCues = useMemo(() => buildWordCues(lines, durationMs), [lines, durationMs])
  const activeCueIndex = useMemo(() => {
    let index = -1
    for (let i = 0; i < wordCues.length; i += 1) {
      if (wordCues[i].timeMs <= songTimeMs) index = i
      else break
    }
    return index
  }, [wordCues, songTimeMs])

  const activeWord = useMemo(() => {
    if (activeLine?.words?.length) {
      return activeWordIndex(activeLine.words, songTimeMs)
    }
    if (activeIndex < 0 || activeCueIndex < 0) return -1
    let wordIdx = -1
    for (let i = 0; i <= activeCueIndex; i += 1) {
      if (wordCues[i]?.lineIndex === activeIndex) {
        wordIdx += 1
      }
    }
    return wordIdx
  }, [activeLine, activeIndex, activeCueIndex, wordCues, songTimeMs])

  // Messages theme only shows the current line at the bottom and previous lines
  // above it (no upcoming lyrics), like a real chat thread.
  const stage = useMemo(() => {
    if (activeIndex < 0) return { offset: 0, rows: [] }
    const tier = lengthTier(lines[activeIndex].text)
    const historyCount = tier === 'short' ? 5 : tier === 'medium' ? 4 : 3
    const offset = Math.max(0, activeIndex - historyCount + 1)
    return { offset, rows: lines.slice(offset, activeIndex + 1) }
  }, [lines, activeIndex])

  const hasSong = Boolean(
    snapshot &&
      snapshot.status !== 'spotify_not_running' &&
      snapshot.status !== 'stopped' &&
      snapshot.status !== 'ad_or_unknown',
  )
  const hasLyrics = lines.length > 0 && (state === 'synced' || state === 'unsynced')

  const emptyState = describeState(connected, snapshot?.status, state, lyrics.message, snapshot)
  const isPlaying = Boolean(snapshot?.isPlaying)
  const pulseKey =
    theme === 'constellation'
      ? activeCueIndex
      : activeWord >= 0
        ? activeIndex * 1000 + activeWord
        : activeIndex
  const statusLabel = !connected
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
          <span className="brand-mark"><i /><i /><i /></span>SONORA
        </a>
        <div className="topbar-center">
          <span className="live-dot" /> NOW PLAYING <span className="topbar-divider">/</span>{' '}
          {(snapshot?.album ?? 'SPOTIFY').toUpperCase()}
        </div>
        <div className="library-button" aria-label="Spotify connection status">
          <span className="avatar">S</span>
          <span>{connected ? 'Spotify · local' : 'Desktop app required'}</span>
        </div>
      </header>

      <section className="studio" aria-label="SONORA lyric visualizer">
        <div className="visualizer-topline">
          <div>
            <span className="eyebrow">LYRIC VISUALIZER</span>
            <span className="topline-rule" />
            <span className="track-index">
              {state === 'synced' || state === 'unsynced'
                ? 'LIVE LYRICS'
                : emptyState.title.toUpperCase()}
            </span>
          </div>
        </div>

        <div className={`stage stage-${theme}`}>
          <StageCanvas
            theme={theme}
            accent={settings.accent}
            pulseKey={pulseKey}
            isPlaying={isPlaying}
            edgeGlow={settings.edgeGlow}
            particleIntensity={settings.particles}
            motionSpeed={settings.motionSpeed}
          />
          <div className="stage-grid" aria-hidden="true" />
          {hasSong && hasLyrics ? (
            <>
              {theme === 'constellation' && (
                <Constellation cues={wordCues} activeCueIndex={activeCueIndex} />
              )}
              {theme === 'thread' && (
                <MessageThread
                  lyrics={stage.rows}
                  activeIndex={activeIndex}
                  offset={stage.offset}
                  songTimeMs={songTimeMs}
                  nextLineTimeMs={
                    activeIndex >= 0
                      ? (lines[activeIndex + 1]?.timeMs ?? (durationMs || lines[activeIndex].timeMs + 3000))
                      : 0
                  }
                  isPlaying={isPlaying}
                  showAccents={settings.showAccents}
                />
              )}
              {theme === 'kinetic' && (
                <KineticLyrics
                  lyrics={lines}
                  activeIndex={activeIndex}
                  activeWord={activeWord}
                  isPlaying={isPlaying}
                  showAccents={settings.showAccents}
                  providerLabel={lyrics.provider ?? 'LRCLIB'}
                  trackId={trackId}
                  emojiPlaySalt={emojiPlaySalt}
                />
              )}
            </>
          ) : (
            <StageMessage title={emptyState.title} detail={emptyState.detail} />
          )}
          <div className="stage-caption">
            <span className="caption-dot" />
            {theme === 'constellation'
              ? 'WORDS, ONE AT A TIME'
              : theme === 'thread'
                ? 'A CONVERSATION IN VERSE'
                : 'WORDS IN MOTION'}
            <span className="stage-caption-line" />
          </div>
        </div>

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
              open={controlsOpen}
              onToggle={() => setControlsOpen((prev) => !prev)}
              onClose={() => setControlsOpen(false)}
              settings={settings}
              onChange={updateSettings}
              accentOptions={ACCENT_OPTIONS}
            />
            <div className="mode-hint"><AudioLines size={14} /> SYNCED TO SPOTIFY</div>
          </div>
        </div>
      </section>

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
          <span className="quality-tag">
            {state === 'synced' ? (lyrics.hasWordSync ? 'WORD SYNC' : 'LRC SYNC') : state.toUpperCase()}
          </span>
        </div>
      </section>

      <footer className="footer">
        <span>MADE FOR THE MOMENT BETWEEN NOTES</span>
        <span>SONORA <i>•</i> LYRICS BY LRCLIB</span>
      </footer>
    </main>
  )
}

/**
 * The progress rail is the only thing on the page that moves every frame, so
 * it writes `transform` straight from the playback clock instead of going
 * through React state. `scaleX` keeps it on the compositor; `width` would
 * re-lay-out the player on every tick.
 */
const ProgressRail = memo(function ProgressRail({
  clock,
  durationMs,
}: {
  clock: PlaybackClock
  durationMs: number
}) {
  const fillRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let frame = 0
    let painted = -1
    const paint = () => {
      const progress = durationMs > 0
        ? Math.min(1, Math.max(0, clock.songTimeMs() / durationMs))
        : 0
      const fill = fillRef.current
      if (fill && Math.abs(progress - painted) > 0.0005) {
        painted = progress
        fill.style.transform = `scaleX(${progress})`
      }
      frame = requestAnimationFrame(paint)
    }
    frame = requestAnimationFrame(paint)
    return () => cancelAnimationFrame(frame)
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

const Constellation = memo(function Constellation({ cues, activeCueIndex }: {
  cues: WordCueView[]
  activeCueIndex: number
}) {
  // Show a rich 8-word constellation web + gentle camera drift toward the active star.
  const windowStart = activeCueIndex < 0 ? 0 : Math.max(0, activeCueIndex - 7)
  const windowEnd = activeCueIndex < 0 ? Math.min(cues.length, 8) : activeCueIndex + 1
  const stars = cues.slice(windowStart, windowEnd).map((cue, localIndex) => {
    const index = windowStart + localIndex
    return {
      cue,
      index,
      distance: activeCueIndex < 0
        ? index - windowStart + 1
        : activeCueIndex - index,
      position: constellationPosition(index),
    }
  })

  const activeStar = stars.find((s) => s.distance === 0) ?? stars[stars.length - 1]
  const panX = activeStar ? (50 - activeStar.position[0]) * 0.1 : 0
  const panY = activeStar ? (50 - activeStar.position[1]) * 0.08 : 0

  return (
    <div className="constellation-field" aria-live="off">
      <div
        className="constellation-camera"
        style={{ transform: `translate3d(${panX}%, ${panY}%, 0)` }}
      >
        <svg className="constellation-lines" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          {stars.slice(0, -1).map((node, i) => {
            const next = stars[i + 1]
            return (
              <line
                key={`${node.index}-${next.index}`}
                pathLength={1}
                x1={node.position[0]} y1={node.position[1]}
                x2={next.position[0]} y2={next.position[1]}
                className={node.distance === 1 ? 'star-line line-active' : 'star-line'}
              />
            )
          })}
        </svg>
        {stars.map(({ cue, index, distance, position: [x, y] }) => {
          const active = activeCueIndex >= 0 && distance === 0
          return (
            <div
              key={cue.key}
              data-word-key={cue.key}
              data-active-word={active ? 'true' : undefined}
              className={`star-word ${tierClass(cue.text)} star-dist-${Math.min(distance, 7)} ${
                x > 72 ? 'star-edge-right' : x < 24 ? 'star-edge-left' : ''
              } ${active ? 'star-active' : distance > 0 ? 'star-past' : 'star-future'}`}
              style={{
                left: `${x}%`,
                top: `${y}%`,
                '--star-phase': `${(index % 6) * -0.7}s`,
                '--star-scale': constellationScale(index),
              } as CSSProperties}
            >
              <span className="star-point" aria-hidden="true">
                <svg className="star-glyph" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M12 1L14.4 9.6L23 12L14.4 14.4L12 23L9.6 14.4L1 12L9.6 9.6L12 1Z" />
                </svg>
              </span>
              <span className="star-text">{cue.text}</span>
            </div>
          )
        })}
      </div>
      <div className="star-orbit orbit-one" />
      <div className="star-orbit orbit-two" />
      <span className="map-coordinate coordinate-one">LIVE · SPOTIFY</span>
      <span className="map-coordinate coordinate-two">WORD BY WORD</span>
    </div>
  )
})

function typedLineText(lyric: LyricLine, songTimeMs: number, nextLineTimeMs: number): { text: string; done: boolean } {
  const words = lyric.words?.length ? lyric.words : null
  if (words) {
    const hasEmbeddedSpaces = words.some((w) => /\s/.test(w.text))
    let out = ''
    let allDone = true
    for (let i = 0; i < words.length; i += 1) {
      const w = words[i]
      if (songTimeMs < w.startMs) {
        allDone = false
        break
      }
      const nextStart = words[i + 1]?.startMs ?? nextLineTimeMs
      const endMs = Math.max(w.startMs + 80, w.endMs ?? nextStart)
      const chars = Array.from(w.text)
      if (songTimeMs >= endMs) {
        out += w.text
      } else {
        allDone = false
        const progress = Math.min(1, Math.max(0, (songTimeMs - w.startMs) / (endMs - w.startMs)))
        const count = Math.max(1, Math.ceil(progress * chars.length))
        out += chars.slice(0, count).join('')
        break
      }
      if (!hasEmbeddedSpaces && i < words.length - 1 && words[i + 1].startMs <= songTimeMs) {
        out += ' '
      }
    }
    if (!out && words.length > 0) {
      const firstChars = Array.from(words[0].text)
      out = firstChars.slice(0, 1).join('')
      allDone = false
    }
    return { text: out, done: allDone }
  }

  const chars = Array.from(lyric.text)
  if (chars.length === 0) return { text: '', done: true }
  const spanMs = Math.max(400, nextLineTimeMs - lyric.timeMs)
  const typingDurationMs = Math.min(spanMs * 0.85, Math.max(900, chars.length * 55))
  const progress = Math.min(1, Math.max(0, (songTimeMs - lyric.timeMs) / typingDurationMs))
  const count = Math.max(1, Math.round(progress * chars.length))
  return {
    text: chars.slice(0, count).join(''),
    done: count >= chars.length,
  }
}

const MessageThread = memo(function MessageThread({
  lyrics,
  activeIndex,
  offset,
  songTimeMs,
  nextLineTimeMs,
  isPlaying,
  showAccents,
}: {
  lyrics: LyricLine[]
  activeIndex: number
  offset: number
  songTimeMs: number
  nextLineTimeMs: number
  isPlaying: boolean
  showAccents: boolean
}) {
  const listRef = useRef<HTMLDivElement>(null)
  useSlideIntoPlace(listRef)

  return (
    <div className="thread-view" aria-live="off">
      <div className="messages" ref={listRef}>
        {lyrics.map((lyric, localIndex) => {
          const index = offset + localIndex
          const current = index === activeIndex
          const past = index < activeIndex
          const outgoing = index % 2 === 1
          const typed = current ? typedLineText(lyric, songTimeMs, nextLineTimeMs) : null
          const placeLabel = showAccents && (current || past) ? detectLocationPlace(lyric.text) : null

          return (
            <div
              key={`${index}-${lyric.text}`}
              data-row-key={`${index}-${lyric.text}`}
              data-active-lyric={current}
              className={`message-row ${tierClass(lyric.text)} ${outgoing ? 'message-right' : 'message-left'} ${
                current ? 'message-current' : past ? 'message-old' : ''
              }`}
            >
              {placeLabel ? (
                <div className={`location-card ${current ? 'is-current' : ''}`}>
                  <div className="location-map" aria-hidden="true">
                    <div className="map-road road-a" />
                    <div className="map-road road-b" />
                    <div className="map-water" />
                    <div className="map-pin"><span>•</span></div>
                  </div>
                  <div className="location-info">
                    <span>MAPS</span>
                    <strong>{lyric.text}</strong>
                    <small>{placeLabel}</small>
                  </div>
                </div>
              ) : (
                <span className={`message-bubble ${tierClass(lyric.text)} ${outgoing ? 'bubble-outgoing' : 'bubble-incoming'}`}>
                  {current && typed ? (
                    <>
                      {typed.text}
                      {!typed.done ? <span className="typewriter-caret" aria-hidden="true" /> : null}
                    </>
                  ) : (
                    lyric.text
                  )}
                  <i className="bubble-tail" />
                </span>
              )}
            </div>
          )
        })}
      </div>
      <div className={`thread-cadence ${isPlaying ? 'is-playing' : ''}`} aria-hidden="true">
        <span /><span /><span />
      </div>
    </div>
  )
})

/**
 * The thread window slides by one bubble on every line, which would read as a
 * hard jump. Measure where each row was before the update and translate the
 * list back to it, then let it settle: one compositor-only animation for the
 * whole stack instead of re-layout or per-row motion.
 */
function useSlideIntoPlace(listRef: RefObject<HTMLDivElement | null>) {
  const previous = useRef<Map<string, number> | null>(null)

  useLayoutEffect(() => {
    const list = listRef.current
    if (!list) return

    // A running slide holds a transform that would skew the measurement.
    list.getAnimations().forEach((animation) => animation.cancel())

    const measured = new Map<string, number>()
    list.querySelectorAll<HTMLElement>('[data-row-key]').forEach((row) => {
      measured.set(row.dataset.rowKey ?? '', row.getBoundingClientRect().top)
    })
    const before = previous.current
    previous.current = measured
    if (!before || before.size === 0 || prefersReducedMotion()) return

    let delta = 0
    for (const [key, top] of measured) {
      const was = before.get(key)
      if (was !== undefined) {
        delta = was - top
        break
      }
    }
    if (Math.abs(delta) < 1) return

    list.animate(
      [{ transform: `translateY(${delta}px)` }, { transform: 'translateY(0px)' }],
      { duration: 480, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'none' },
    )
  })
}

const KineticLyrics = memo(function KineticLyrics({ lyrics, activeIndex, activeWord, isPlaying, showAccents, providerLabel, trackId, emojiPlaySalt }: {
  lyrics: LyricLine[]
  activeIndex: number
  activeWord: number
  isPlaying: boolean
  showAccents: boolean
  providerLabel: string
  trackId: string
  emojiPlaySalt: number
}) {
  // Focused 3-line editorial composition: previous context, active center-stage, next cue.
  const centerIdx = activeIndex >= 0 ? activeIndex : 0
  const windowStart = Math.max(0, centerIdx - 1)
  const windowEnd = Math.min(lyrics.length, centerIdx + 2)
  const display = lyrics.slice(windowStart, windowEnd)

  return (
    <div className="kinetic-view" aria-live="off">
      <div className="kinetic-meta"><span>LIVE LYRIC FEED</span><span>SPOTIFY <i>·</i> {providerLabel.toUpperCase()}</span></div>
      <div className="kinetic-stack">
        {display.map((lyric, localIndex) => {
          const index = windowStart + localIndex
          const active = index === activeIndex
          const future = index > activeIndex
          const wordCues = lyric.words?.length ? lyric.words : null
          const hasEmbeddedSpaces = wordCues ? wordCues.some((w) => /\s/.test(w.text)) : false
          const isSyllableStream = Boolean(
            wordCues && hasEmbeddedSpaces && wordCues.slice(0, -1).some((w) => !/\s$/.test(w.text)),
          )
          const tokens = wordCues
            ? wordCues.map((word) => word.text)
            : lyric.text.split(/\s+/).filter(Boolean)

          return (
            <div
              key={`${index}-${lyric.text}`}
              data-active-lyric={active}
              className={`kinetic-line ${tierClass(lyric.text)} ${active ? 'kinetic-active' : ''} ${future ? 'kinetic-future' : ''}`}
            >
              <span className={`kinetic-word ${isSyllableStream ? 'kinetic-word-syllables' : ''}`}>
                {tokens.map((token, tokenIndex) => {
                  const isCurrentWord = active && activeWord === tokenIndex
                  const isSung = active && (activeWord < 0 || tokenIndex <= activeWord)
                  const isUpcoming = active && activeWord >= 0 && tokenIndex > activeWord
                  const trimmed = token.trim()
                  const emoji = showAccents && active && trimmed
                    ? wordEmoji(trimmed, emojiSeedFor(trackId, emojiPlaySalt, index, tokenIndex))
                    : null
                  const editorial = active && trimmed ? isEditorialWord(trimmed) : false

                  return (
                    <span
                      key={`${token}-${tokenIndex}`}
                      style={{ '--token-index': tokenIndex } as CSSProperties}
                      className={`kinetic-token ${isCurrentWord ? 'token-highlight' : ''} ${
                        isSung ? 'token-sung' : ''
                      } ${isUpcoming ? 'token-upcoming' : ''} ${editorial ? 'token-editorial' : ''}`}
                      data-active-word={isCurrentWord ? 'true' : undefined}
                    >
                      {hasEmbeddedSpaces ? token.replace(/ +$/, '\u00A0') : token}
                      {emoji && isSung ? (
                        <span className="kinetic-emoji" aria-hidden="true">{emoji}</span>
                      ) : null}
                      {!hasEmbeddedSpaces && tokenIndex < tokens.length - 1 ? ' ' : ''}
                    </span>
                  )
                })}
              </span>
            </div>
          )
        })}
      </div>
      <div className="kinetic-bottom">
        <span>EVERY WORD FINDS ITS PLACE</span>
        <span className={`equalizer ${isPlaying ? '' : 'is-paused'}`} aria-hidden="true"><i /><i /><i /><i /><i /><i /><i /></span>
      </div>
    </div>
  )
})
