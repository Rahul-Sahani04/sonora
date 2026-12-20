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
import { activeLineIndex, PlaybackClock } from './clock'
import { buildWordCues } from './word-cues'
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

  const durationMs = snapshot?.durationMs ?? 0
  const lines = useMemo(() => {
    if (lyrics.state !== 'unsynced' || !durationMs || !lyrics.lines.length) return lyrics.lines
    const step = durationMs / lyrics.lines.length
    return lyrics.lines.map((line, index) => ({ ...line, timeMs: Math.round(index * step) }))
  }, [lyrics.lines, lyrics.state, durationMs])
  const wordCues = useMemo(() => buildWordCues(lines, durationMs), [lines, durationMs])

  // Read the clock each frame. Commit cue crossings immediately, including
  // backwards seeks, while keeping continuous progress updates throttled.
  useEffect(() => {
    let frame = 0
    let lastTime = -1
    let lastWord = -1
    let lastLine = -1
    const tick = () => {
      const time = clockRef.current!.songTimeMs()
      const word = activeLineIndex(wordCues, time)
      const line = activeLineIndex(lines, time)
      if (word !== lastWord || line !== lastLine || Math.abs(time - lastTime) >= 50 || time < lastTime) {
        lastTime = time
        lastWord = word
        lastLine = line
        setSongTimeMs(time)
      }
      frame = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(frame)
  }, [lines, wordCues, lyrics.offsetMs])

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

    return () => {
      cancelled = true
      detach?.()
    }
  }, [])

  const setOffset = useCallback(
    async (offsetMs: number) => {
      if (!snapshot) return
      const clamped = Math.max(-60_000, Math.min(60_000, Math.round(offsetMs)))
      await persistOffset(snapshot.trackId, clamped)
      const clock = clockRef.current!
      if (clock.getSnapshot()?.trackId !== snapshot.trackId) return
      clock.setUserOffsetMs(clamped)
      setSongTimeMs(clock.songTimeMs())
      setLyrics((previous) => ({ ...previous, offsetMs: clamped }))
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
    lines,
    wordCues,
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
