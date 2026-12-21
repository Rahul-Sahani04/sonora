'use client'

import { isTauri } from '@tauri-apps/api/core'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { useCallback, useEffect, useRef, useState } from 'react'

type Mode = 'window' | 'browser' | 'desktop' | 'focus'

export function useStageFullscreen(closeControls: () => void) {
  const stage = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const [mode, setMode] = useState<Mode>('window')
  const [showExit, setShowExit] = useState(false)
  const busy = useRef(false)
  const active = mode !== 'window'

  const toggle = useCallback(async () => {
    if (!stage.current || busy.current) return
    busy.current = true
    try {
      if (mode !== 'window') {
        if (mode === 'desktop') await getCurrentWindow().setFullscreen(false)
        if (mode === 'browser' && document.fullscreenElement === stage.current) await document.exitFullscreen()
        setMode('window')
        return
      }
      closeControls()
      setShowExit(false)
      if (isTauri()) {
        const win = getCurrentWindow()
        // Preserve fullscreen if the user already entered it via the OS.
        if (await win.isFullscreen()) setMode('focus')
        else {
          await win.setFullscreen(true)
          setMode('desktop')
        }
      } else if (document.fullscreenEnabled && stage.current.requestFullscreen) {
        await stage.current.requestFullscreen()
        setMode(document.fullscreenElement === stage.current ? 'browser' : 'focus')
      } else setMode('focus')
    } catch {
      // Restricted WebViews can still devote the whole viewport to lyrics.
      setMode(mode === 'window' ? 'focus' : 'window')
    } finally {
      busy.current = false
    }
  }, [mode, closeControls])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.repeat || event.altKey || event.ctrlKey || event.metaKey || event.defaultPrevented) return
      if (event.target instanceof HTMLElement &&
          (event.target.isContentEditable || event.target.matches('input, textarea, select'))) return
      if (event.key.toLowerCase() === 'f' || (active && event.key === 'Escape')) {
        event.preventDefault()
        void toggle()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [active, toggle])

  useEffect(() => {
    if (!active) return
    stage.current?.focus({ preventScroll: true })
    let disposed = false
    const button = trigger.current
    const sync = () => {
      if (mode === 'browser' && document.fullscreenElement !== stage.current) setMode('window')
      if (mode === 'desktop') {
        void getCurrentWindow().isFullscreen().then(full => {
          if (!disposed && !full) setMode('window')
        }).catch(() => {})
      }
    }
    document.addEventListener('fullscreenchange', sync)
    window.addEventListener('resize', sync)
    return () => {
      disposed = true
      document.removeEventListener('fullscreenchange', sync)
      window.removeEventListener('resize', sync)
      button?.focus({ preventScroll: true })
    }
  }, [active, mode])

  useEffect(() => {
    if (!active || !showExit) return
    const timer = window.setTimeout(() => setShowExit(false), 2400)
    return () => window.clearTimeout(timer)
  }, [active, showExit])

  return { stage, trigger, active, toggle, showExit, revealExit: () => setShowExit(true) }
}
