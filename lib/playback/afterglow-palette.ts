export type Palette = readonly [string, string]

export const gradients = [
  { name: 'Neon', colors: ['#ff62cb', '#53c1ff'] },
  { name: 'Sunset', colors: ['#ff695f', '#ffd780'] },
  { name: 'Lagoon', colors: ['#54efbc', '#60a2ff'] },
  { name: 'Orchid', colors: ['#c095ff', '#ff8269'] },
] as const

// Quantize the 32px cover once. Favor vivid, frequently occurring colors,
// then choose a second swatch that is visually distant from the first.
export function coverPalette(pixels: Uint8ClampedArray): Palette | null {
  const bins = new Map<number, { rgb: number[]; weight: number }>()
  for (let i = 0; i < pixels.length; i += 4) {
    const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2]
    const bright = Math.max(r, g, b)
    if (pixels[i + 3] < 128 || bright < 20) continue
    const chroma = bright - Math.min(r, g, b)
    const key = (r >> 5) * 64 + (g >> 5) * 8 + (b >> 5)
    const bucket = bins.get(key) ?? { rgb: [r, g, b], weight: 0 }
    bucket.weight += .08 + chroma / 110
    bins.set(key, bucket)
  }
  const sorted = [...bins.values()].sort((a, b) => b.weight - a.weight)
  if (!sorted.length) return null
  const first = sorted[0].rgb
  const distance = (rgb: number[]) => Math.hypot(...rgb.map((v, i) => v - first[i]))
  const rank = (bin: typeof sorted[number]) => distance(bin.rgb) * Math.cbrt(bin.weight)
  const other = sorted.slice(1).sort((a, b) => rank(b) - rank(a))[0]
  function ink(rgb: number[]) {
    const lift = Math.max(0, 216 - Math.max(...rgb))
    const [r, g, b] = rgb
    const brightness = .213 * r + .715 * g + .072 * b + lift
    // Mix saturated blues and reds toward white for contrast on the dark stage.
    const tint = brightness < 135 ? (135 - brightness) / (255 - brightness) : 0
    return rgb.map(c => Math.round((c + lift) * (1 - tint) + 255 * tint))
  }
  const hex = (rgb: number[]) => '#' + rgb.map(c => c.toString(16).padStart(2, '0')).join('')
  const start = ink(first)
  const end = other && ink(other.rgb)
  const distinct = end && Math.hypot(...end.map((v, i) => v - start[i])) >= 55
  const highlight = Math.min(...start) > 175 ? '#8ebaff' : '#ffffff'
  return [hex(start), distinct ? hex(end) : highlight]
}
