'use client'

import { AudioLines } from 'lucide-react'
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, RefObject } from 'react'

import { activeLineIndex, activeWordIndex } from '@/lib/playback/clock'
import type { PlaybackClock } from '@/lib/playback/clock'
import { buildWordCues, lengthTier, tierClass, type WordCueView } from '@/lib/playback/word-cues'
import type { LyricLine } from '@/lib/playback/types'
import { usePlayback } from '@/lib/playback/use-playback'

type Theme = 'constellation' | 'thread' | 'kinetic'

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

  const durationMs = snapshot?.durationMs ?? 0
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
  const activeWord = activeLine?.words
    ? activeWordIndex(activeLine.words, songTimeMs)
    : -1

  // Constellation runs on its own word queue; other themes animate whole lines.
  const wordCues = useMemo(() => buildWordCues(lines, durationMs), [lines, durationMs])
  const activeCueIndex = useMemo(() => {
    let index = -1
    for (let i = 0; i < wordCues.length; i += 1) {
      if (wordCues[i].timeMs <= songTimeMs) index = i
      else break
    }
    return index
  }, [wordCues, songTimeMs])

  // Long lines wrap, so show fewer neighbours. Kept stable per line so the
  // themed views below are not re-rendered on every position tick.
  const stage = useMemo(() => {
    if (activeIndex < 0) return { offset: 0, rows: lines.slice(0, Math.min(lines.length, 7)) }
    const tier = lengthTier(lines[activeIndex].text)
    const context = tier === 'short' ? 3 : tier === 'medium' ? 2 : 1
    const offset = Math.max(0, activeIndex - context)
    return { offset, rows: lines.slice(offset, Math.min(lines.length, activeIndex + context + 1)) }
  }, [lines, activeIndex])

  const hasSong = Boolean(
    snapshot &&
      snapshot.status !== 'spotify_not_running' &&
      snapshot.status !== 'stopped' &&
      snapshot.status !== 'ad_or_unknown',
  )
  const hasLyrics = lines.length > 0 && (state === 'synced' || state === 'unsynced')

  const emptyState = describeState(connected, snapshot?.status, state, lyrics.message, snapshot)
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
    <main className="sonora-shell">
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
                />
              )}
              {theme === 'kinetic' && (
                <KineticLyrics
                  lyrics={stage.rows}
                  activeIndex={activeIndex}
                  offset={stage.offset}
                  activeWord={activeWord}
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
          <div className="mode-hint"><AudioLines size={14} /> SYNCED TO SPOTIFY</div>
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
  const positions = [
    [18, 30], [33, 19], [54, 28], [73, 17], [83, 43], [64, 52],
    [43, 43], [24, 58], [13, 77], [38, 78], [61, 76], [79, 69],
  ]

  // A queue of the 5 previous words plus the current one. Older stars drop
  // off the end as new words enter, so the field never fills up.
  const windowStart = activeCueIndex < 0 ? 0 : Math.max(0, activeCueIndex - 5)
  const windowEnd = activeCueIndex < 0 ? Math.min(cues.length, 6) : activeCueIndex + 1
  const stars = cues.slice(windowStart, windowEnd).map((cue, localIndex) => {
    const index = windowStart + localIndex
    return {
      cue,
      index,
      distance: activeCueIndex < 0
        ? index - windowStart + 1
        : activeCueIndex - index,
      position: positions[index % positions.length],
    }
  })

  return (
    <div className="constellation-field" aria-live="off">
      <svg className="constellation-lines" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        {stars.slice(0, -1).map((node, i) => {
          const next = stars[i + 1]
          return (
            <line
              key={`${node.index}-${next.index}`}
              x1={node.position[0]} y1={node.position[1]}
              x2={next.position[0]} y2={next.position[1]}
              className={node.distance === 1 ? 'star-line line-active' : 'star-line'}
            />
          )
        })}
      </svg>
      {stars.map(({ cue, distance, position: [x, y] }) => {
        const active = activeCueIndex >= 0 && distance === 0
        return (
          <div
            key={cue.key}
            data-word-key={cue.key}
            data-active-word={active ? 'true' : undefined}
            className={`star-word ${tierClass(cue.text)} star-dist-${Math.min(distance, 6)} ${
              x > 70 ? 'star-edge-right' : x < 25 ? 'star-edge-left' : ''
            } ${active ? 'star-active' : distance > 0 ? 'star-past' : 'star-future'}`}
            style={{ left: `${x}%`, top: `${y}%` } as CSSProperties}
          >
            <span className="star-point" />
            <span className="star-text">{cue.text}</span>
          </div>
        )
      })}
      <div className="star-orbit orbit-one" />
      <div className="star-orbit orbit-two" />
      <span className="map-coordinate coordinate-one">LIVE · SPOTIFY</span>
      <span className="map-coordinate coordinate-two">WORD BY WORD</span>
    </div>
  )
})

const MessageThread = memo(function MessageThread({ lyrics, activeIndex, offset }: {
  lyrics: LyricLine[]
  activeIndex: number
  offset: number
}) {
  const listRef = useRef<HTMLDivElement>(null)
  useSlideIntoPlace(listRef)

  return (
    <div className="thread-view" aria-live="off">
      <div className="messages" ref={listRef}>
        {lyrics.map((lyric, localIndex) => {
          const index = offset + localIndex
          const current = index === activeIndex
          return (
            <div
              key={`${index}-${lyric.text}`}
              data-row-key={`${index}-${lyric.text}`}
              data-active-lyric={current}
              className={`message-row ${tierClass(lyric.text)} ${localIndex % 2 === 0 ? 'message-left' : 'message-right'} ${
                current ? 'message-current' : index < activeIndex ? 'message-old' : ''
              }`}
            >
              <span className={`message-bubble ${tierClass(lyric.text)} ${localIndex % 2 === 0 ? 'bubble-incoming' : 'bubble-outgoing'}`}>
                {lyric.text}
                <i className="bubble-tail" />
              </span>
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
      { duration: 460, easing: EASE_OUT, fill: 'none' },
    )
  })
}

const KineticLyrics = memo(function KineticLyrics({ lyrics, activeIndex, offset, activeWord }: {
  lyrics: LyricLine[]
  activeIndex: number
  offset: number
  activeWord: number
}) {
  const display = lyrics.slice(-5)
  const start = offset + Math.max(0, lyrics.length - display.length)

  return (
    <div className="kinetic-view" aria-live="off">
      <div className="kinetic-meta"><span>LIVE LYRIC FEED</span><span>SPOTIFY <i>·</i> LRCLIB</span></div>
      <div className="kinetic-stack">
        {display.map((lyric, localIndex) => {
          const index = start + localIndex
          const active = index === activeIndex
          const future = index > activeIndex
          const wordCues = active && lyric.words?.length ? lyric.words : null
          const tokens = wordCues
            ? wordCues.map((word) => word.text)
            : lyric.text.split(' ')

          return (
            <div
              key={`${index}-${lyric.text}`}
              data-active-lyric={active}
              className={`kinetic-line ${tierClass(lyric.text)} ${active ? 'kinetic-active' : ''} ${future ? 'kinetic-future' : ''}`}
            >
              <span className="kinetic-word">
                {tokens.map((token, tokenIndex) => (
                  <span
                    key={`${token}-${tokenIndex}`}
                    className={`kinetic-token ${wordCues && tokenIndex === activeWord ? 'token-highlight' : ''}`}
                    data-active-word={wordCues && tokenIndex === activeWord ? 'true' : undefined}
                  >
                    {token}
                    {tokenIndex < tokens.length - 1 && !/\s$/.test(token) ? ' ' : ''}
                  </span>
                ))}
              </span>
            </div>
          )
        })}
      </div>
      <div className="kinetic-bottom">
        <span>EVERY WORD FINDS ITS PLACE</span>
        <span className="equalizer" aria-hidden="true"><i /><i /><i /><i /><i /><i /><i /></span>
      </div>
    </div>
  )
})
