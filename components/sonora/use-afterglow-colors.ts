'use client'

import { useEffect, useState } from 'react'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { coverPalette, gradients, type Palette } from '@/lib/playback/afterglow-palette'

async function sampleCover(trackId: string) {
  const bytes = await invoke<ArrayBuffer>('current_cover', { trackId })
  const url = URL.createObjectURL(new Blob([bytes]))
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 32
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    ctx.drawImage(img, 0, 0, 32, 32)
    return coverPalette(ctx.getImageData(0, 0, 32, 32).data)
  } finally {
    URL.revokeObjectURL(url)
  }
}

export const printColors: Palette = ['#1952fa', '#ff401c']

export function useAfterglowColors(trackId: string | undefined, manual: Palette | null, ink: boolean) {
  const [sample, setSample] = useState<{ trackId: string; colors: Palette | null }>()
  useEffect(() => {
    if (!trackId || manual || !isTauri() || sample?.trackId === trackId) return
    let current = true
    void sampleCover(trackId).catch(() => null).then(colors => {
      if (current) setSample({ trackId, colors })
    })
    return () => { current = false }
  }, [trackId, manual, sample?.trackId])
  const art = sample && sample.trackId === trackId ? sample.colors : null
  return { art, colors: manual ?? art ?? (ink ? printColors : gradients[0].colors), fromCover: !!art && !manual }
}
