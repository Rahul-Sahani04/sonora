'use client'

import { AudioLines } from 'lucide-react'
import { Fragment, memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, RefObject } from 'react'

import {
  activeLineIndex,
  activeWordIndex,
  lineProgressAt,
  progressBetween,
} from '@/lib/playback/clock'
import type { PlaybackClock } from '@/lib/playback/clock'
import {
  constellationPosition,
  constellationScale,
  detectLocationPlace,
  emojiSeedFor,
  isEditorialWord,
  kineticStickers,
  loadEmojiIndex,
  wordEmoji,
} from '@/lib/playback/lyric-accents'
import {
  DEFAULT_STAGE_SETTINGS,
  loadStageSettings,
  saveStageSettings,
  type StageSettings,
} from '@/lib/playback/stage-settings'
import {
  kineticTokenRotation,
  lengthTier,
  lyricContextFragment,
  tierClass,
  type WordCueView,
} from '@/lib/playback/word-cues'
import type { LyricLine } from '@/lib/playback/types'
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

/** Shared with the CSS motion layer (`--ease-out` in globals.css). */
const EASE_OUT = 'cubic-bezier(0.23, 1, 0.32, 1)'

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

function prefersReducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export function LyricStudio() {
  // Live Spotify playback + LRCLIB lyrics come from the Rust backend.
  const { snapshot, lyrics, songTimeMs, connected, clock, lines, wordCues, setOffset } = usePlayback()
  const [theme, setTheme] = useState<Theme>('constellation')
  const [settings, setSettings] = useState<StageSettings>(DEFAULT_STAGE_SETTINGS)
  const [controlsOpen, setControlsOpen] = useState(false)
  const [accentsReady, setAccentsReady] = useState(false)
  const [playSalt] = useState(() => Math.floor(Math.random() * 0x100000000))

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

  const activeIndex = useMemo(() => activeLineIndex(lines, songTimeMs), [lines, songTimeMs])

  const activeLine = lines[activeIndex]
  const stickers = useMemo(() => {
    if (!settings.showAccents || !activeLine) return new Map<number, string>()
    const seed = emojiSeedFor(lyrics.trackId, playSalt, activeIndex, 0)
    return kineticStickers(wholeWords(activeLine), seed)
  }, [activeLine, activeIndex, lyrics.trackId, playSalt, settings.showAccents, accentsReady])

  // Constellation runs on its own word queue; Messages & Kinetic also use it
  // when exact word-level sync isn't provided by the lyric source.
  const activeCueIndex = useMemo(
    () => activeLineIndex(wordCues, songTimeMs),
    [wordCues, songTimeMs],
  )

  // Word timings aligned to the active line's rendered tokens: exact
  // Lyricsfile words when present, otherwise the weighted synthesized cues.
  // Every theme consumes these, so all three stay in vocal agreement.
  const activeLineTimings = useMemo(() => {
    if (activeIndex < 0) return undefined
    const line = lines[activeIndex]
    const nextTimeMs = lines[activeIndex + 1]?.timeMs ?? (durationMs || line.timeMs + 3000)
    if (line.words?.length) {
      const words = line.words
      return words.map((word, i) => ({
        startMs: word.startMs,
        endMs: word.endMs ?? words[i + 1]?.startMs ?? nextTimeMs,
      }))
    }
    const cues = wordCues.filter((cue) => cue.lineIndex === activeIndex)
    return cues.length > 0
      ? cues.map((cue) => ({ startMs: cue.timeMs, endMs: cue.endMs }))
      : undefined
  }, [activeIndex, lines, wordCues, durationMs])

  const activeWord = useMemo(() => {
    if (!activeLineTimings) return -1
    return activeWordIndex(activeLineTimings, songTimeMs)
  }, [activeLineTimings, songTimeMs])

  // Continuous progress (not just indices) so highlights can sweep and the
  // next line can anticipate instead of popping in on its timestamp.
  const activeWordProgress = useMemo(() => {
    const timing = activeWord >= 0 ? activeLineTimings?.[activeWord] : undefined
    return timing ? progressBetween(timing.startMs, timing.endMs, songTimeMs) : 0
  }, [activeLineTimings, activeWord, songTimeMs])

  const lineProgress = lineProgressAt(lines, activeIndex, songTimeMs, durationMs)
  const nextLineTimeMs =
    activeIndex >= 0
      ? (lines[activeIndex + 1]?.timeMs ?? (durationMs || lines[activeIndex].timeMs + 3000))
      : 0
  const activeLineEndMs =
    activeLineTimings && activeLineTimings.length > 0
      ? activeLineTimings[activeLineTimings.length - 1].endMs
      : undefined
  // Interlude: the sung words are done but the next line is still >1 s away.
  // Themes render a quiet "…" instead of freezing the finished line.
  const isInterlude = Boolean(
    snapshot?.isPlaying &&
      activeIndex >= 0 &&
      activeLineEndMs !== undefined &&
      songTimeMs >= activeLineEndMs &&
      nextLineTimeMs - activeLineEndMs > 1800 && songTimeMs < nextLineTimeMs,
  )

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
  const previousStars = useMemo(() => {
    const first = wordCues.findIndex((cue) => cue.lineIndex === activeIndex)
    let count = 0
    while (count < 8 && first > count && wordCues[first - count - 1].lineIndex === activeIndex - 1) {
      count++
    }
    return { first, count }
  }, [activeIndex, wordCues])
  const pulseKey = activeIndex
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

        <div className={`stage stage-${theme}`} data-paused={!isPlaying} data-interlude={isInterlude}>
          <StageCanvas
            theme={theme}
            accent={settings.accent}
            pulseKey={pulseKey}
            playbackClock={clock}
            previousStarCount={activeCueIndex === previousStars.first ? previousStars.count : 0}
            cueIndex={activeCueIndex}
            cueStart={wordCues[activeCueIndex]?.timeMs ?? 0}
            cueEnd={wordCues[activeCueIndex]?.endMs ?? 0}
            isPlaying={isPlaying}
            edgeGlow={settings.edgeGlow}
            particleIntensity={settings.particles}
            motionSpeed={settings.motionSpeed}
          />
          <div className="stage-grid" aria-hidden="true" />
          {hasSong && hasLyrics ? (
            <>
              {theme === 'constellation' && (
                <Constellation
                  cues={wordCues}
                  activeCueIndex={activeCueIndex}
                  cueProgress={activeWordProgress}
                  isInterlude={isInterlude}
                />
              )}
              {theme === 'thread' && (
                <MessageThread
                  lyrics={stage.rows}
                  activeIndex={activeIndex}
                  offset={stage.offset}
                  activeWord={activeWord}
                  showAccents={settings.showAccents}
                />
              )}
              {theme === 'ink' && (
                <InkLyrics line={lines[activeIndex]} activeWord={activeWord} />
              )}
              {theme === 'kinetic' && (
                <KineticLyrics
                  stickers={stickers}
                  lyrics={lines}
                  activeIndex={activeIndex}
                  activeWord={activeWord}
                  songTimeMs={songTimeMs}
                  lineProgress={lineProgress}
                  isInterlude={isInterlude}
                  activeLineTimings={activeLineTimings}
                  isPlaying={isPlaying}
                  showAccents={settings.showAccents}
                  kineticFill={settings.kineticFill}
                  providerLabel={lyrics.provider ?? 'LRCLIB'}
                />
              )}
            </>
          ) : (
            <StageMessage title={emptyState.title} detail={emptyState.detail} />
          )}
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
            {state === 'synced' ? (lyrics.hasWordSync ? 'WORD SYNC' : 'LRC SYNC') : state.toUpperCase()}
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

const Constellation = memo(function Constellation({ cues, activeCueIndex, cueProgress = 0, isInterlude = false }: {
  cues: WordCueView[]
  activeCueIndex: number
  cueProgress?: number
  isInterlude?: boolean
}) {
  // Build a new sky for each sung phrase. Keep the camera anchored while reading.
  const currentCue = cues[activeCueIndex]
  const windowEnd = currentCue ? activeCueIndex + 1 : 0
  let windowStart = windowEnd
  while (windowStart > 0 && windowEnd - windowStart < 8 &&
    cues[windowStart - 1].lineIndex === currentCue?.lineIndex) {
    windowStart--
  }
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

  return (
    <div className="constellation-field" aria-live="off">
      <div className="constellation-camera">
        <svg className="constellation-lines" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          {stars.slice(0, -1).map((node, i) => {
            const next = stars[i + 1]
            return (
              <line
                key={`${node.index}-${next.index}`}
                pathLength={1}
                style={{ '--beam-duration': `${Math.min(320, Math.max(75, next.cue.endMs - next.cue.timeMs))}ms` } as CSSProperties}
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
              } ${active ? 'star-active' : distance > 0 ? 'star-past' : 'star-future'} ${
                active && isInterlude ? 'star-interlude' : ''
              }`}
              style={{
                left: `${x}%`,
                top: `${y}%`,
                '--star-phase': `${(index % 6) * -0.7}s`,
                '--star-scale': constellationScale(index),
                ...(active ? { '--cue-progress': cueProgress } : {}),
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
    </div>
  )
})

// A provider may split a sung word into syllables. Reveal the complete
// written word at its first cue, keeping the remaining words in layout.
function wholeWords(lyric: LyricLine) {
  const cues = lyric.words
  if (!cues?.length || !cues.some((cue) => /\s/.test(cue.text))) {
    return (cues?.length ? cues.map((cue) => cue.text) : lyric.text.trim().split(/\s+/))
      .map((text, index) => ({ text, index }))
  }

  const words: { text: string; index: number }[] = []
  let boundary = true
  cues.forEach((cue, index) => {
    for (const part of cue.text.split(/(\s+)/)) {
      if (!part) continue
      if (/\s/.test(part)) {
        boundary = true
        continue
      }
      if (boundary) words.push({ text: part, index })
      else words[words.length - 1].text += part
      boundary = false
    }
  })
  return words
}

const InkLyrics = memo(function InkLyrics({ line, activeWord }: {
  line?: LyricLine
  activeWord: number
}) {
  const words = line ? wholeWords(line) : []
  const current = words.findLastIndex((word) => word.index <= activeWord)
  const start = Math.max(0, Math.floor(current / 4) * 4)
  return (
    <div className="ink-view">
      {line && /\b(sea|ocean|river|sail|shore|tide|waves?|water)\b/i.test(line.text) ? (
        <div className="ink-boat" aria-hidden="true" />
      ) : (
        <div className="ink-flight" aria-hidden="true">
          <i /><i /><i />
        </div>
      )}
      {line && (
        <div className="ink-phrase" key={`${line.timeMs}-${start}`}>
          {words.slice(start, start + 4).map(({ text, index }, i) => (
            <span key={i} data-visible={index <= activeWord} data-current={start + i === current}>
              {text}
            </span>
          ))}
        </div>
      )}
    </div>
  )
})

const MessageThread = memo(function MessageThread({
  lyrics,
  activeIndex,
  offset,
  activeWord,
  showAccents,
}: {
  lyrics: LyricLine[]
  activeIndex: number
  offset: number
  activeWord: number
  showAccents: boolean
}) {
  const listRef = useRef<HTMLDivElement>(null)
  useSlideIntoPlace(listRef, lyrics, activeWord)

  return (
    <div className="thread-view" aria-live="off">
      <div className="messages" ref={listRef}>
        {lyrics.map((lyric, localIndex) => {
          const index = offset + localIndex
          const current = index === activeIndex
          const past = index < activeIndex
          const outgoing = index % 2 === 1
          const content = current
            ? wholeWords(lyric).filter((word) => word.index <= activeWord).map(({ text }, i) => (
                <Fragment key={i}>
                  {i > 0 && ' '}
                  <span className="bubble-word">{text}</span>
                </Fragment>
              ))
            : lyric.text
          const reaction = showAccents && past && index === activeIndex - 1
            ? lyric.text.split(/\s+/).map((word) => wordEmoji(word)).find(Boolean)
            : null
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
                    <strong>{content}</strong>
                    <small>{placeLabel}</small>
                  </div>
                </div>
              ) : (
                <span className={`message-bubble ${tierClass(lyric.text)} ${outgoing ? 'bubble-outgoing' : 'bubble-incoming'}`}>
                  {content}
                  <i className="bubble-tail" />
                  {reaction && <span className="message-reaction" aria-hidden="true">{reaction}</span>}
                </span>
              )}
            </div>
          )
        })}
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
function useSlideIntoPlace(listRef: RefObject<HTMLDivElement | null>, rows: LyricLine[], activeWord: number) {
  const bubbleSize = useRef<{ element: HTMLElement; width: number } | null>(null)
  const previous = useRef<Map<string, number> | null>(null)

  useLayoutEffect(() => {
    const list = listRef.current
    if (!list) return

    const bubble = list.querySelector<HTMLElement>('.message-current .message-bubble')
    const previousBubble = bubbleSize.current
    const width = bubble?.offsetWidth ?? 0
    bubbleSize.current = bubble ? { element: bubble, width } : null
    const reduced = prefersReducedMotion()
    if (!reduced && bubble && previousBubble?.element === bubble && width > previousBubble.width) {
      // Use the independent scale property so the entrance can finish during growth.
      bubble.animate(
        [{ scale: `${Math.max(.84, previousBubble.width / width)} 1` }, { scale: '1 1' }],
        { duration: 155, easing: EASE_OUT },
      )
    }

    // Measure layout positions without the running slide's visual transform.
    const measured = new Map<string, number>()
    list.querySelectorAll<HTMLElement>('[data-row-key]').forEach((row) => {
      measured.set(row.dataset.rowKey ?? '', row.offsetTop)
    })
    const before = previous.current
    previous.current = measured
    if (!before || before.size === 0 || reduced) return

    let delta = 0
    for (const [key, top] of measured) {
      const was = before.get(key)
      if (was !== undefined) {
        delta = was - top
        break
      }
    }
    if (Math.abs(delta) < 1) return

    const running = list.getAnimations()
    if (running.length) {
      const transform = getComputedStyle(list).transform
      if (transform !== 'none') delta += new DOMMatrixReadOnly(transform).m42
      running.forEach((animation) => animation.cancel())
    }
    list.animate(
      [
        { transform: `translateY(${delta}px)` },
        { transform: `translateY(${-delta * .025}px)`, offset: .72 },
        { transform: 'translateY(0px)' },
      ],
      { duration: 320, easing: EASE_OUT, fill: 'none' },
    )
  }, [listRef, rows, activeWord])
}

const KineticLyrics = memo(function KineticLyrics({
  stickers,
  lyrics,
  activeIndex,
  activeWord,
  songTimeMs,
  lineProgress,
  isInterlude,
  activeLineTimings,
  isPlaying,
  showAccents,
  kineticFill,
  providerLabel,
}: {
  lyrics: LyricLine[]
  activeIndex: number
  activeWord: number
  songTimeMs: number
  lineProgress: number
  isInterlude: boolean
  activeLineTimings?: { startMs: number; endMs: number }[]
  isPlaying: boolean
  showAccents: boolean
  kineticFill: boolean
  providerLabel: string
  stickers: ReadonlyMap<number, string>
}) {
  // Kinetic poster composition: the sung line is the huge focal phrase;
  // neighbouring lines appear only as small fragments around it (previous
  // flipped, next leaning in) instead of three competing full lines. Words
  // pop in one by one on their vocal cue (upcoming words hold their place
  // invisibly) and settle at a slight tilt. Stickers sit outside the text flow.
  const centerIdx = activeIndex >= 0 ? activeIndex : 0
  const windowStart = Math.max(0, centerIdx - 1)
  const windowEnd = Math.min(lyrics.length, centerIdx + 2)
  const display = lyrics.slice(windowStart, windowEnd)

  // Lock the current word's fill sweep when the word becomes active.
  // The CSS animation then runs the full word duration on the compositor
  // clock (no 50 ms React-stepping), with a negative delay so a seek into
  // the middle of a word lands at the right place. Keyed by word identity
  // so re-renders during the word never restart or shift the sweep.
  const currentTiming =
    activeIndex >= 0 && activeWord >= 0 ? activeLineTimings?.[activeWord] : undefined
  const currentWordKey = currentTiming
    ? `${activeIndex}:${activeWord}:${currentTiming.startMs}:${isPlaying}`
    : ''
  const wordFill = useMemo(() => {
    if (!currentTiming) return null
    const durationMs = Math.max(1, currentTiming.endMs - currentTiming.startMs)
    const elapsedMs = Math.min(durationMs, Math.max(0, songTimeMs - currentTiming.startMs))
    return { durationMs, delayMs: -elapsedMs }
    // Deliberately locked per word; songTimeMs is read only at activation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentWordKey])

  // Reserve a slot for the interlude dots only when the gap to the next
  // sung line is long, so the dots fade in without shifting the stack.
  const activeDisplayIndex = activeIndex - windowStart
  const gapAfterActiveMs =
    activeDisplayIndex >= 0 && display[activeDisplayIndex + 1]
      ? display[activeDisplayIndex + 1].timeMs - display[activeDisplayIndex].timeMs
      : 0
  const showInterludeSlot = gapAfterActiveMs > 2800 || isInterlude

  // The next line starts leaning in during the last third of the current
  // one instead of popping at its timestamp; the previous line recedes.
  const anticipation = Math.min(1, Math.max(0, (lineProgress - 0.65) / 0.35))

  return (
    <div className="kinetic-view" aria-live="off" data-paused={!isPlaying ? 'true' : 'false'}>
      <div className="kinetic-meta"><span>LIVE LYRIC FEED</span><span>{providerLabel.toUpperCase()}</span></div>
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

          // Poster composition: only the sung line is shown whole. Neighbours
          // are small fragments — the previous line flipped (supporting type),
          // the next line upright and leaning in via `anticipation`.
          const contextText = lyricContextFragment(lyric.text, future ? 'next' : 'prev')
          const editorialIndex =
            active && showAccents
              ? tokens.findIndex((token) => isEditorialWord(token))
              : -1

          const keywordTokenIndex = editorialIndex >= 0 || !active || !showAccents || isSyllableStream
            ? editorialIndex
            : tokens.reduce((best, token, i) => token.trim().length > tokens[best].trim().length ? i : best, 0)

          const lineStyle: CSSProperties | undefined =
            future && index === activeIndex + 1
              ? {
                  opacity: 0.35 + anticipation * 0.45,
                }
              : !active && !future && index === activeIndex - 1
                ? { opacity: 0.55 - lineProgress * 0.2 }
                : undefined

          return (
            <Fragment key={`${index}-${lyric.text}`}>
            <div
              data-active-lyric={active}
              style={lineStyle}
              className={`kinetic-line ${active ? tierClass(lyric.text) : 'kinetic-context'} ${
                active ? 'kinetic-active' : future ? 'kinetic-context-next' : 'kinetic-context-prev'
              } ${future ? 'kinetic-future' : ''}`}
            >
              {active ? (
                <span
                  key={index}
                  data-composition={isSyllableStream || tokens.length > 8 ? 0 : index % 3}
                  className={`kinetic-word ${isSyllableStream ? 'kinetic-word-syllables' : ''}`}
                >
                  {tokens.map((token, tokenIndex) => {
                    const isCurrentWord = active && activeWord === tokenIndex
                    const isSung = active && activeWord >= 0 && tokenIndex < activeWord
                    const isUpcoming = active && tokenIndex > activeWord
                    const trimmed = token.trim()
                    const editorial = active && trimmed ? isEditorialWord(trimmed) : false
                    const sticker = !isUpcoming ? stickers.get(tokenIndex) : undefined
                    const keyword = tokenIndex === keywordTokenIndex
                    // Words pop in one by one on their cue and settle at a
                    // small deterministic tilt (poster set-type feel). The
                    // keyword stays upright so the eye lands on it.
                    const rotation = keyword ? 0 : kineticTokenRotation(index, tokenIndex)

                    const fillStyle: CSSProperties | undefined =
                      kineticFill && isCurrentWord && wordFill
                        ? ({
                            '--word-dur': `${wordFill.durationMs}ms`,
                            '--word-delay': `${wordFill.delayMs}ms`,
                          } as CSSProperties)
                        : undefined

                    // State classes (pop-in, sung/upcoming visibility) are
                    // always on; the gradient fill classes are opt-in via
                    // Customize > Kinetic Word Fill. With fill off the
                    // current word reads via the accent highlight instead.
                    const stateClass = isCurrentWord
                      ? 'word-current'
                      : isSung
                        ? 'word-sung'
                        : isUpcoming
                          ? 'word-upcoming'
                          : ''
                    const fillClass = !kineticFill
                      ? ''
                      : isCurrentWord
                        ? 'fill-current'
                        : isSung
                          ? 'fill-sung'
                          : isUpcoming
                            ? 'fill-upcoming'
                            : ''

                    return (
                      <span
                        key={`${token}-${tokenIndex}`}
                        style={
                          {
                            '--token-index': tokenIndex,
                            '--token-rot': `${rotation}deg`,
                            transform: `rotate(${rotation}deg)`,
                          } as CSSProperties
                        }
                        className={`kinetic-token ${isCurrentWord ? 'token-highlight' : ''} ${
                          isSung ? 'token-sung' : ''
                        } ${stateClass} ${fillClass} ${
                          editorial ? 'token-editorial' : ''
                        } ${keyword ? 'token-keyword' : ''}`}
                        data-active-word={isCurrentWord ? 'true' : undefined}
                      >
                        <span className="kinetic-word-text" style={fillStyle}>
                          {hasEmbeddedSpaces ? token.replace(/ +$/, '\u00A0') : token}
                        </span>
                        {sticker && <span aria-hidden="true" className="poster-sticker" data-side={tokenIndex % 2}>{sticker}</span>}
                        {!hasEmbeddedSpaces && tokenIndex < tokens.length - 1 ? ' ' : ''}
                      </span>
                    )
                  })}
                </span>
              ) : (
                <span className="kinetic-context-text">{contextText}</span>
              )}
            </div>
            {active && showInterludeSlot ? (
              <div
                className={`kinetic-interlude ${isInterlude ? 'is-active' : ''}`}
                aria-hidden="true"
              >
                <span /><span /><span />
              </div>
            ) : null}
            </Fragment>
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
