import type { PondLight } from '@/lib/playback/stage-settings'

const turn = Math.PI * 2

// The lyric sits over deep water. Brighter sky colors catch the ripples at the banks.
export const pondColors = {
  Day: {
    deep: [4, 39, 49], shallow: [20, 123, 108], sky: '#9bf4da', highlight: '#92ffda',
    petal: '#ffb1ab', tint: '#03b8a008', pollen: '#fff1ad',
  },
  Afternoon: {
    deep: [11, 38, 45], shallow: [46, 91, 60], sky: '#ffbf50', highlight: '#ffda72',
    petal: '#ffae75', tint: '#ffab2814', pollen: '#fff5ad',
  },
  Evening: {
    deep: [40, 19, 51], shallow: [107, 47, 74], sky: '#ff8b64', highlight: '#ffa78d',
    petal: '#ff96b6', tint: '#a831561f', pollen: '#ffd4a3',
  },
  Night: {
    deep: [4, 9, 31], shallow: [24, 55, 108], sky: '#81bfff', highlight: '#99dfff',
    petal: '#d6c8ff', tint: '#0c1e5c58', pollen: '#a1faff',
  },
} as const

function randomFrom(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0
    return (seed >>> 0) / 4294967296
  }
}

function layer(width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width))
  canvas.height = Math.max(1, Math.round(height))
  return canvas.getContext('2d')!
}

// Pigment pools and broken reflections are painted once, independent of frame rate.
export function water(width: number, height: number, light: PondLight) {
  const { deep, shallow, sky, pollen } = pondColors[light]
  const random = randomFrom(113)
  const scale = Math.min(1, 940 / Math.max(width, height))
  const c = layer(width * scale, height * scale)
  const { width: w, height: h } = c.canvas
  const grid = Float32Array.from({ length: 256 * 256 }, random)
  function noise(x: number, y: number) {
    const a = Math.floor(x),
      b = Math.floor(y)
    const u = x - a,
      v = y - b
    const i = (a & 255) + (b & 255) * 256
    return (
      (grid[i] * (1 - u) + grid[(i + 1) & 65535] * u) * (1 - v) +
      (grid[(i + 256) & 65535] * (1 - u) + grid[(i + 257) & 65535] * u) * v
    )
  }
  const img = c.createImageData(w, h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const u = x / w - 0.5,
        v = y / h - 0.5
      const a = x / Math.min(w, h),
        b = y / Math.min(w, h)
      const fog = noise(a * 4, b * 4)
      const curl = noise(a * 11 + fog * 3, b * 14 + fog)
      const grain = noise(a * 62, b * 75 + curl * 3)
      const edge = Math.min(1, (u * u + v * v) * 4)
      const depth = edge * (0.15 + fog * 0.56 + curl * 0.28 + grain * 0.13)
      const glitter = (random() - 0.5) * 9
      const glint = 16 * Math.max(0, 1 - 16 * Math.abs(curl - 0.5)) * edge
      const i = (x + y * w) * 4
      // Low sunlight warms one bank, leaving cool shadows across the pond.
      const sun = depth * Math.max(0, .46 + u * .8 - v + (curl - .5) * .45)
      const warm = light === 'Afternoon' ? sun : light === 'Evening' ? sun * .86 : 0
      img.data[i] = deep[0] + depth * shallow[0] + glitter + glint + 155 * warm
      img.data[i + 1] = deep[1] + depth * shallow[1] + glitter + glint + 52 * warm
      img.data[i + 2] = deep[2] + depth * shallow[2] + glitter + glint - 29 * warm
      img.data[i + 3] = 255
    }
  c.putImageData(img, 0, 0)
  // Long, broken strokes follow the currents along the shore.
  for (let i = 0; i < 440; i++) {
    const a = random() * turn,
      r = 0.41 + random() * 0.27
    c.beginPath()
    c.ellipse(w * 0.5, h * 0.5, w * r, h * (r - 0.025), 0.08, a, a + 0.035 + random() * 0.38)
    c.lineWidth = random() * 1.4
    c.strokeStyle = i % 8 ? sky + '1a' : pollen + '4a'
    c.stroke()
  }
  return c.canvas
}

export function pad(seed: number) {
  const c = layer(320, 320)
  const random = randomFrom(seed + 23)
  c.translate(160, 160)
  c.scale(1, 0.91)
  const grad = c.createRadialGradient(-45, -35, 3, 0, 0, 145)
  grad.addColorStop(0, seed % 2 ? '#88a755' : '#58946a')
  grad.addColorStop(0.65, seed % 2 ? '#427b55' : '#216860')
  grad.addColorStop(1, '#104943')
  const leaf = new Path2D()
  leaf.moveTo(-8, 0)
  for (let k = 0; k <= 160; k++) {
    const a = 0.13 + ((turn - 0.33) * k) / 160
    const r = 136 + Math.sin(a * 5) * 3 + Math.cos(21 * a) * 2 + random() * 3 - (random() > 0.95 ? 8 : 0)
    leaf.lineTo(r * Math.cos(a), r * Math.sin(a))
  }
  leaf.closePath()
  c.fillStyle = grad
  c.shadowColor = '#001812b0'
  c.shadowBlur = 12
  c.shadowOffsetY = 13
  c.fill(leaf)
  c.shadowColor = 'transparent'
  c.strokeStyle = '#e5d085ab'
  c.lineWidth = 1.65
  c.stroke(leaf)
  c.clip(leaf)
  for (let j = 0; j < 22; j++) {
    const a = (turn * j) / 22 + 0.07 * random()
    c.save()
    c.rotate(a)
    c.beginPath()
    c.moveTo(0, 0)
    c.quadraticCurveTo(80, 12, 144, 2)
    c.strokeStyle = '#dcd67c6b'
    c.lineWidth = 1.25
    c.stroke()
    for (let k = 0; k < 15; k++) {
      const x = 18 + random() * 100
      c.beginPath()
      c.moveTo(x, 5)
      c.lineTo(x + 30, 5 + (k % 2 ? 1 : -1) * x * 0.16)
      c.strokeStyle = '#ceefad2d'
      c.lineWidth = 0.8
      c.stroke()
    }
    c.restore()
  }
  for (let i = 0; i < 460; i++) {
    c.fillStyle = i % 3 ? '#071f2626' : '#eacc7454'
    c.fillRect(random() * 300 - 150, random() * 300 - 150, 1 + random() * 4, 1 + random() * 2)
  }
  for (const [x, y, r] of [
    [-50, 29, 10],
    [-36, 44, 4],
    [54, -73, 6],
    [33, -60, 3],
  ]) {
    c.beginPath()
    c.arc(x, y, r, 0, turn)
    c.fillStyle = '#18353270'
    c.fill()
    c.strokeStyle = '#b4f5c4aa'
    c.lineWidth = 1
    c.stroke()
    c.fillStyle = '#fffddd'
    c.fillRect(x - r * 0.4, y - r * 0.5, r * 0.48, r * 0.38)
  }
  return c.canvas
}

export function lily() {
  const c = layer(320, 320)
  c.translate(160, 160)
  const random = randomFrom(12)
  for (let ring = 0; ring < 3; ring++) {
    const count = 11 - ring * 2
    for (let i = 0; i < count; i++) {
      c.save()
      c.rotate((turn * (i + 0.55 * ring)) / count + random() * 0.13)
      c.scale(1 - ring * 0.18, 1 - ring * 0.22 - random() * 0.1)
      const g = c.createLinearGradient(0, -144, 0, -5)
      g.addColorStop(0, ring ? '#fffbed' : '#ffa697')
      g.addColorStop(0.46, ring ? '#ffd7c7' : '#fa8b88')
      g.addColorStop(1, '#c63c4e')
      c.beginPath()
      c.moveTo(0, 0)
      c.bezierCurveTo(-52, -40, -23, -115, 3, -145)
      c.bezierCurveTo(22, -89, 55, -65, 0, 0)
      c.shadowColor = '#6f25266b'
      c.shadowBlur = 9
      c.fillStyle = g
      c.fill()
      c.shadowColor = 'transparent'
      c.strokeStyle = '#fff1cfb3'
      c.lineWidth = 2
      c.stroke()
      c.beginPath()
      c.moveTo(0, 0)
      c.quadraticCurveTo(-5, -65, 3, -144)
      c.stroke()
      c.restore()
    }
  }
  for (let i = 0; i < 66; i++) {
    const a = i * 2.4,
      r = 3.5 * Math.sqrt(i)
    c.beginPath()
    c.arc(Math.sin(a) * r, Math.cos(a) * r, 4, 0, turn)
    c.fillStyle = ['#ffe195', '#ffb62f', '#fff4b3'][i % 3]
    c.fill()
  }
  return c.canvas
}
