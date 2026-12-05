'use client'

import { createTimeline, spring } from 'animejs'
import { AudioLines } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'

import { activeLineIndex, activeWordIndex } from '@/lib/playback/clock'
import type { LyricLine } from '@/lib/playback/types'
import { usePlayback } from '@/lib/playback/use-playback'

type Theme = 'constellation' | 'thread' | 'kinetic'

const themeOptions: { id: Theme; label: string; sub: string }[] = [
  { id: 'constellation', label: 'Star map', sub: '01' },
  { id: 'thread', label: 'Messages', sub: '02' },
  { id: 'kinetic', label: 'Kinetic type', sub: '03' },
]

function formatTime(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

type LengthTier = 'short' | 'medium' | 'long' | 'xlarge'

/** Long lyric lines need fewer neighbours and smaller type to stay readable. */
function lengthTier(text: string): LengthTier {
  const size = text.trim().length
  if (size <= 28) return 'short'
  if (size <= 48) return 'medium'
  if (size <= 72) return 'long'
  return 'xlarge'
}

const tierClass = (text: string) => `lyric-tier-${lengthTier(text)}`

export function LyricStudio() {
  // Live Spotify playback + LRCLIB lyrics come from the Rust backend.
  const { snapshot, lyrics, songTimeMs, connected } = usePlayback()
  const [theme, setTheme] = useState<Theme>('constellation')
  const paintKey = useRef('')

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

  // Animate only when the active lyric or word actually changes.
  useEffect(() => {
    const key = `${activeIndex}:${activeWord}:${theme}`
    if (paintKey.current === key) return
    paintKey.current = key
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return

    const target = document.querySelector('[data-active-lyric="true"]')
    const word = document.querySelector('[data-active-word="true"]')
    if (!target) return

    const timeline = createTimeline({
      defaults: { duration: 720, ease: spring({ stiffness: 170, damping: 24 }) },
    })
    timeline.add(
      target,
      theme === 'constellation'
        ? { opacity: [0.4, 1] }
        : { opacity: [0.4, 1], translateY: [14, 0], scale: [0.97, 1] },
    )
    if (word) timeline.add(word, { scale: [0.92, 1], opacity: [0.6, 1] }, 80)
  }, [activeIndex, activeWord, theme])

  // Keep the active line in focus: long lines wrap, so show fewer neighbours.
  const context = activeLine
    ? lengthTier(activeLine.text) === 'short'
      ? 3
      : lengthTier(activeLine.text) === 'medium'
        ? 2
        : 1
    : 3
  const visibleOffset = Math.max(0, activeIndex - context)
  const visibleLines = lines.slice(
    visibleOffset,
    Math.min(lines.length, activeIndex + context + 1),
  )

  const hasSong = Boolean(
    snapshot &&
      snapshot.status !== 'spotify_not_running' &&
      snapshot.status !== 'stopped' &&
      snapshot.status !== 'ad_or_unknown',
  )
  const hasLyrics = lines.length > 0 && (state === 'synced' || state === 'unsynced')

  const emptyState = describeState(connected, snapshot?.status, state, lyrics.message, snapshot)
  const progress = durationMs > 0 ? Math.min(100, (songTimeMs / durationMs) * 100) : 0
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
                <Constellation lyrics={lines} activeIndex={activeIndex} />
              )}
              {theme === 'thread' && (
                <MessageThread
                  lyrics={visibleLines}
                  activeIndex={activeIndex}
                  offset={visibleOffset}
                />
              )}
              {theme === 'kinetic' && (
                <KineticLyrics
                  lyrics={visibleLines}
                  activeIndex={activeIndex}
                  offset={visibleOffset}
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
              ? 'A SONG, MAPPED IN LIGHT'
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
                onClick={() => {
                  paintKey.current = ''
                  setTheme(option.id)
                }}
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
          <div className="progress-rail" aria-hidden="true">
            <div className="progress-fill" style={{ width: `${progress}%` }} />
          </div>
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

function StageMessage({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="stage-message">
      <span className="stage-message-mark">SONORA</span>
      <strong>{title}</strong>
      <span>{detail}</span>
    </div>
  )
}

function Constellation({ lyrics, activeIndex }: { lyrics: LyricLine[]; activeIndex: number }) {
  const positions = [
    [18, 30], [33, 19], [54, 28], [73, 17], [83, 43], [64, 52],
    [43, 43], [24, 58], [13, 77], [38, 78], [61, 76], [79, 69],
  ]
  const start = Math.max(0, activeIndex - 3)
  const stars = lyrics.slice(start, start + 7).map((lyric, localIndex) => {
    const index = start + localIndex
    return { lyric, index, position: positions[index % positions.length] }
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
              className={i === Math.min(3, activeIndex - start) ? 'star-line line-active' : 'star-line'}
            />
          )
        })}
      </svg>
      {stars.map(({ lyric, index, position: [x, y] }) => (
        <div
          key={`${index}-${lyric.text}`}
          data-active-lyric={index === activeIndex}
          className={`star-word ${tierClass(lyric.text)} ${x > 70 ? 'star-edge-right' : x < 25 ? 'star-edge-left' : ''} ${
            index === activeIndex ? 'star-active' : index < activeIndex ? 'star-past' : 'star-future'
          }`}
          style={{ left: `${x}%`, top: `${y}%`, '--distance': Math.abs(index - activeIndex) } as React.CSSProperties}
        >
          <span className="star-point" />
          <span className="star-text">{lyric.text}</span>
        </div>
      ))}
      <div className="star-orbit orbit-one" />
      <div className="star-orbit orbit-two" />
      <span className="map-coordinate coordinate-one">LIVE · SPOTIFY</span>
      <span className="map-coordinate coordinate-two">LRCLIB SYNC</span>
    </div>
  )
}

function MessageThread({ lyrics, activeIndex, offset }: {
  lyrics: LyricLine[]
  activeIndex: number
  offset: number
}) {
  return (
    <div className="thread-view" aria-live="off">
      <div className="messages">
        {lyrics.map((lyric, localIndex) => {
          const index = offset + localIndex
          const current = index === activeIndex
          return (
            <div
              key={`${index}-${lyric.text}`}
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
}

function KineticLyrics({ lyrics, activeIndex, offset, activeWord }: {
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
}
