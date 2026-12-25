import { X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { activeLineIndex, type PlaybackClock } from '@/lib/playback/clock'
import type { LyricLine } from '@/lib/playback/types'

interface LyricsPanelProps {
  trackId?: string
  clock: PlaybackClock
  lines?: LyricLine[]
  synced: boolean
  emptyMessage: string
  onClose: () => void
}

const noActiveLine = () => -1
const scrollKeys = ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ']

// The current-line highlight and scroll tracking are inspired by React Bits Animated List.
export function LyricsPanel({ trackId, clock, lines, synced, emptyMessage, onClose }: LyricsPanelProps) {
  const [following, setFollowing] = useState(true)
  const scroll = useRef<HTMLDivElement>(null)
  const current = useRef<HTMLLIElement>(null)
  const canFollow = Boolean(synced && lines?.length)

  const subscribe = useCallback((notify: () => void) => canFollow ? clock.subscribe(notify) : () => {}, [canFollow, clock])
  const getActiveLine = useCallback(() => synced && lines ? activeLineIndex(lines, clock.songTimeMs()) : -1,
    [clock, lines, synced])
  const active = useSyncExternalStore(subscribe, getActiveLine, noActiveLine)

  useEffect(() => { scroll.current?.focus() }, [])
  // A provider may upgrade the lyrics mid-song while the user is reading ahead.
  useEffect(() => { if (scroll.current) scroll.current.scrollTop = 0 }, [trackId])

  useEffect(() => {
    const container = scroll.current
    if (!canFollow || !following || !container) return
    const centerLine = () => {
      const line = current.current
      const top = line ? line.offsetTop - (container.clientHeight - line.offsetHeight) / 2 : 0
      container.scrollTo({ top, behavior: 'instant' })
    }
    centerLine()
    const observer = new ResizeObserver(centerLine)
    observer.observe(container)
    // A native scroll may still be settling when Follow is turned back on.
    container.addEventListener('scrollend', centerLine)
    return () => {
      observer.disconnect()
      container.removeEventListener('scrollend', centerLine)
    }
  }, [active, canFollow, following, lines, trackId])

  const stopFollowing = () => {
    const container = scroll.current
    if (container && container.scrollHeight > container.clientHeight) setFollowing(false)
  }

  return (
    <section id="lyrics-panel" className="lyrics-panel" aria-labelledby="lyrics-heading" onKeyDown={event => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        onClose()
      }
    }}>
      <header className="lyrics-header">
        <h2 id="lyrics-heading">Lyrics</h2>
        {canFollow && <button type="button" className={`controls-seg-btn ${following ? 'is-active' : ''}`} aria-pressed={following}
          onClick={() => setFollowing(value => !value)}>Follow playback</button>}
        <button type="button" className="controls-icon-btn" aria-label="Close lyrics" title="Close lyrics" onClick={onClose}>
          <X size={16} aria-hidden />
        </button>
      </header>
      <div className="lyrics-scroll" ref={scroll} tabIndex={0} role="group" aria-label="Lyric lines"
        onWheel={stopFollowing} onTouchMove={stopFollowing}
        onPointerDown={event => {
          const container = event.currentTarget
          if (event.pointerType === 'mouse' && event.target === container &&
              event.nativeEvent.offsetX >= container.clientWidth) stopFollowing()
        }}
        onKeyDown={event => { if (scrollKeys.includes(event.key)) stopFollowing() }}>
        {lines?.length ? (
          <>
            {!synced && <p className="lyrics-status">Lyrics have no timestamps.</p>}
            <ol role="list" className="lyrics-lines">
              {lines.map(({ timeMs, text }, index) => (
                <li key={`${index}-${timeMs}`} ref={index === active ? current : undefined}
                  dir="auto" aria-current={index === active ? 'true' : undefined}>{text}</li>
              ))}
            </ol>
          </>
        ) : <p className="lyrics-status" role="status">{emptyMessage}</p>}
      </div>
    </section>
  )
}
