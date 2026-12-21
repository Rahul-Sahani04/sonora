'use client'

import { isTauri } from '@tauri-apps/api/core'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  attachPlayback,
  fetchCandidates,
  fetchLyrics,
  persistOffset,
  selectCandidate,
} from './bridge'
import { previewLyrics, previewSnapshot } from './preview'
import { PlaybackClock } from './clock'
import {
  EMPTY_LYRICS,
  type LyricCandidate,
  type LyricPayload,
  type PlaybackSnapshot,
} from './types'

/**
 * React binding for the backend decoder. The clock lives in a ref so the
 * render loop can read `clock.songTimeMs()` every frame without re-rendering;
 * `songTimeMs` state is throttled for ordinary UI (time labels).
 */
export function usePlayback() {
  const clockRef = useRef<PlaybackClock | null>(null)
  if (!clockRef.current) clockRef.current = new PlaybackClock()

  const [snapshot, setSnapshot] = useState<PlaybackSnapshot | null>(null)
  const [lyrics, setLyrics] = useState<LyricPayload>(EMPTY_LYRICS)
  const [songTimeMs, setSongTimeMs] = useState(0)
  const [candidates, setCandidates] = useState<LyricCandidate[]>([])
  const [connected, setConnected] = useState(false)

  const durationMs = snapshot?.durationMs ?? 0
  const lines = useMemo(() => {
    if (lyrics.state !== 'unsynced' || !lyrics.lines.length) return lyrics.lines
    const step = durationMs / lyrics.lines.length || 3200
    return lyrics.lines.map((line, index) => ({ ...line, timeMs: Math.round(index * step) }))
  }, [lyrics.lines, lyrics.state, durationMs])

  const clock = clockRef.current
  useEffect(() => {
    let second = -1
    return clock.subscribe(() => {
      const time = clock.positionMs()
      if (second === Math.floor(time / 1000)) return
      second = Math.floor(time / 1000)
      setSongTimeMs(time)
    })
  }, [clock])

  useEffect(() => {
    let cancelled = false
    let detach: (() => void) | undefined

    if (!isTauri()) {
      setSnapshot(clock.preview(previewSnapshot, 0, true))
      if (process.env.NODE_ENV === 'development' && new URLSearchParams(location.search).has('stickers')) {
        const lines = [...previewLyrics.lines]
        lines[2] = { timeMs: 6400, text: 'I need to feel the pain' }
        lines[3] = { timeMs: 9600, text: 'Sad songs tonight' }
        setLyrics({ ...previewLyrics, lines })
        setSnapshot(clock.preview(previewSnapshot, 6400, true))
      } else setLyrics(previewLyrics)
    } else {
      void attachPlayback(clockRef.current!, {
        onSnapshot: (next) => {
          if (cancelled) return
          setSnapshot(next)
        },
        onLyrics: (next) => {
          if (!cancelled) setLyrics(next)
        },
        onOffset: (event) => {
          if (!cancelled) setLyrics((previous) => ({ ...previous, offsetMs: event.offsetMs }))
        },
      }).then((unlisten) => {
        if (cancelled) unlisten()
        else {
          detach = unlisten
          setConnected(isTauri())
        }
      })
    }

    return () => {
      cancelled = true
      detach?.()
    }
  }, [clock])

  const setOffset = useCallback(
    async (offsetMs: number) => {
      if (!snapshot) return
      const clamped = Math.max(-60_000, Math.min(60_000, Math.round(offsetMs)))
      await persistOffset(snapshot.trackId, clamped)
      const clock = clockRef.current!
      if (clock.getSnapshot()?.trackId !== snapshot.trackId) return
      clock.setUserOffsetMs(clamped)

      setLyrics((previous) => ({ ...previous, offsetMs: clamped }))
    },
    [snapshot],
  )

  const refreshLyrics = useCallback(async () => {
    if (!snapshot) return
    const payload = await fetchLyrics(snapshot)
    if (payload && payload.trackId === clock.getSnapshot()?.trackId) {
      clockRef.current!.setUserOffsetMs(payload.offsetMs ?? 0)
      setLyrics(payload)
    }
  }, [snapshot])

  const refreshCandidates = useCallback(async () => {
    if (!snapshot) return
    const next = await fetchCandidates(snapshot)
    if (snapshot.trackId === clock.getSnapshot()?.trackId) setCandidates(next)
  }, [snapshot])

  const chooseCandidate = useCallback(
    async (recordId: number) => {
      if (!snapshot) return
      const payload = await selectCandidate(snapshot.trackId, recordId)
      if (payload && payload.trackId === clock.getSnapshot()?.trackId) {
        clockRef.current!.setUserOffsetMs(payload.offsetMs ?? 0)
        setLyrics(payload)
      }
    },
    [snapshot],
  )

  return {
    transport: (position: number, playing: boolean, rate: number) => {
      if (!isTauri()) setSnapshot(clock.preview(previewSnapshot, position, playing, rate))
    },
    /** Live snapshot from the Rust detector. */
    snapshot,
    /** Normalized lyric payload from the Rust LRCLIB client/cache. */
    lyrics,
    lines,
    /** Throttled position for React-rendered UI. */
    songTimeMs,
    /** Use `clock.songTimeMs()` inside the WebGL rAF loop instead. */
    clock: clockRef.current,
    candidates,
    connected,
    setOffset,
    refreshLyrics,
    refreshCandidates,
    chooseCandidate,
  }
}
