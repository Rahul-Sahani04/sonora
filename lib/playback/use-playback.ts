'use client'

import { isTauri } from '@tauri-apps/api/core'
import { useCallback, useEffect, useRef, useState } from 'react'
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
 * `songTimeMs` state is throttled for ordinary UI (time labels, lyric index).
 */
export function usePlayback() {
  const clockRef = useRef<PlaybackClock | null>(null)
  if (!clockRef.current) clockRef.current = new PlaybackClock()

  const [snapshot, setSnapshot] = useState<PlaybackSnapshot | null>(null)
  const [lyrics, setLyrics] = useState<LyricPayload>(EMPTY_LYRICS)
  const [songTimeMs, setSongTimeMs] = useState(0)
  const [candidates, setCandidates] = useState<LyricCandidate[]>([])
  const [connected, setConnected] = useState(false)

  useEffect(() => {
    let cancelled = false
    let detach: (() => void) | undefined

    if (!isTauri()) {
      const startPreview = () => {
        const sample = { ...previewSnapshot, capturedAtMs: performance.now() }
        clockRef.current!.ingest(sample)
        setSnapshot(sample)
        setLyrics(previewLyrics)
        setSongTimeMs(0)
      }
      startPreview()
      const loop = window.setInterval(startPreview, previewSnapshot.durationMs)
      detach = () => window.clearInterval(loop)
    } else {
      void attachPlayback(clockRef.current!, {
        onSnapshot: (next) => {
          if (cancelled) return
          setSnapshot(next)
          setSongTimeMs(clockRef.current!.songTimeMs())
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

    let raf = 0
    let lastPaint = 0
    const tick = (now: number) => {
      if (now - lastPaint >= 50) {
        lastPaint = now
        setSongTimeMs(clockRef.current!.songTimeMs())
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)

    return () => {
      cancelled = true
      detach?.()
      cancelAnimationFrame(raf)
    }
  }, [])

  const setOffset = useCallback(
    async (offsetMs: number) => {
      if (!snapshot) return
      const clamped = Math.max(-60_000, Math.min(60_000, Math.round(offsetMs)))
      clockRef.current!.setUserOffsetMs(clamped)
      setLyrics((previous) => ({ ...previous, offsetMs: clamped }))
      await persistOffset(snapshot.trackId, clamped)
    },
    [snapshot],
  )

  const refreshLyrics = useCallback(async () => {
    if (!snapshot) return
    const payload = await fetchLyrics(snapshot)
    if (payload) {
      clockRef.current!.setUserOffsetMs(payload.offsetMs ?? 0)
      setLyrics(payload)
    }
  }, [snapshot])

  const refreshCandidates = useCallback(async () => {
    if (!snapshot) return
    setCandidates(await fetchCandidates(snapshot))
  }, [snapshot])

  const chooseCandidate = useCallback(
    async (recordId: number) => {
      if (!snapshot) return
      const payload = await selectCandidate(snapshot.trackId, recordId)
      if (payload) {
        clockRef.current!.setUserOffsetMs(payload.offsetMs ?? 0)
        setLyrics(payload)
      }
    },
    [snapshot],
  )

  return {
    /** Live snapshot from the Rust detector. */
    snapshot,
    /** Normalized lyric payload from the Rust LRCLIB client/cache. */
    lyrics,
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
