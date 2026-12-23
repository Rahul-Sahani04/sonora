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
    ctx?.drawImage(img, 0, 0, 32, 32)
    const colors = ctx ? coverPalette(ctx.getImageData(0, 0, 32, 32).data) : null
    return { trackId, colors, url }
  } catch {
    URL.revokeObjectURL(url)
    return null
  }
}

export const printColors: Palette = ['#1952fa', '#ff401c']

export function useAfterglowColors(trackId: string | undefined, manual: Palette | null, ink: boolean) {
  const [sample, setSample] = useState<Awaited<ReturnType<typeof sampleCover>>>(null)
  useEffect(() => {
    if (!trackId || !isTauri()) return
    let disposed = false
    let url: string | undefined
    void sampleCover(trackId).catch(() => null).then(result => {
      if (disposed) {
        if (result) URL.revokeObjectURL(result.url)
        return
      }
      url = result?.url
      setSample(result)
    })
    return () => {
      disposed = true
      if (url) URL.revokeObjectURL(url)
      setSample(null)
    }
  }, [trackId])
  const cover = sample?.trackId === trackId ? sample : null
  const art = cover?.colors
  return { url: cover?.url, art, colors: manual ?? art ?? (ink ? printColors : gradients[0].colors), fromCover: !!art && !manual }
}
