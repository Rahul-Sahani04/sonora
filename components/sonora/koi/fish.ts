import { swim, type Orbit } from './swim'

type Paint = string | CanvasGradient
type Skin = 'kohaku' | 'sanke' | 'gold'

// Each coordinate pair is (distance from nose, signed distance from spine).
// The same moving skeleton carries the outline, pigment, fin rays and scales.
export function drawFish(
  ctx: CanvasRenderingContext2D,
  orbit: Orbit,
  distance: number,
  size: number,
  phase: number,
  lane: number,
  skin: Skin,
) {
  const point = swim(orbit, distance, size, phase, lane)
  const unit = size / 100
  const gold = skin === 'gold'
  const red = skin === 'kohaku' ? '#f44b22' : '#ea3615'
  const ivory = gold ? '#efad36' : '#fff2d6'
  function path(fill: Paint | null, stroke: string, width: number, ...coords: number[]) {
    const p = point(coords[0], coords[1])
    const shape = new Path2D()
    shape.moveTo(p.x, p.y)
    for (let i = 2; i < coords.length; i += 6) {
      const a = point(coords[i], coords[i + 1])
      const b = point(coords[i + 2], coords[i + 3])
      const c = point(coords[i + 4], coords[i + 5])
      shape.bezierCurveTo(a.x, a.y, b.x, b.y, c.x, c.y)
    }
    if (fill) {
      ctx.fillStyle = fill
      ctx.fill(shape)
    }
    if (width) {
      ctx.lineWidth = width * unit
      ctx.strokeStyle = stroke
      ctx.stroke(shape)
    }
    return shape
  }
  function dot(s: number, v: number, r: number, color: string) {
    const p = point(s, v)
    ctx.beginPath()
    ctx.arc(p.x, p.y, r * unit, 0, 2 * Math.PI)
    ctx.fillStyle = color
    ctx.fill()
  }
  ctx.save()
  ctx.lineCap = 'round'
  // Trace a soft submerged shadow, away from the overhead light.
  ctx.save()
  ctx.translate(size * 0.043, size * 0.074)
  for (const w of [14, 19, 25]) {
    path(null, '#00131839', w, 10, 0, 18, 0, 25, 0, 34, 0, 39, 0, 43, 0, 49, 0)
    path(null, '#00131824', w * 0.52, 47, 0, 60, 0, 66, 0, 78, 0)
  }
  ctx.restore()

  for (const side of [-1, 1]) {
    // Forked silk tail and translucent paired fins. Pectorals scull out of phase
    // with the rear body; their attachment to the gill plate stays fixed.
    const tip = side * (9.6 + Math.sin(phase - 1.9) * 1.5)
    const silk = gold ? '#ffc559a6' : '#ffefd6b5'
    path(
      silk, '#fff6cfb5', 0.28, 70, side,
      79, side * 2, 85, tip * 1.1, 100, tip,
      96, tip * 0.69, 94, tip * 0.26, 87, 0,
      84, -side, 76, -side, 70, side,
    )
    const fan = side * (17.8 + Math.cos(phase + side * 0.38) * 1.8)
    path(
      silk, '#fff6dfcc', 0.35, 16, side * 6,
      18, fan * 0.84, 23, fan, 31, fan,
      34, fan, 37, fan * 0.77, 36, fan * 0.67,
      30, fan * 0.64, 26, side * 7, 24, side * 6,
    )
    path(
      silk, '#fff6dfa0', 0.24, 43, side * 5,
      45, side * 10, 53, side * 12, 57, side * 10,
      53, side * 6, 51, side * 5, 49, side * 4,
    )
    for (let i = 1; i <= 8; i++) {
      const t = i / 9
      path(null, '#fffbe9b8', 0.24, 73, side, 79, tip * t * 0.11, 84, tip * t, 87 + t * 12, tip * t)
      path(
        null,
        '#fffbeabb',
        0.2,
        18,
        side * 8,
        20 + t * 4,
        fan * 0.72,
        25 + t * 6,
        fan * (1 - t * 0.21),
        28 + t * 8,
        fan * (1 - t * t * 0.28),
      )
    }
  }
  const body = path(
    ivory, '#e8ac74', 0.35, 0, 0,
    0, -5, 10, -8.2, 19, -9.2,
    26, -10.3, 35, -9.6, 43, -8,
    54, -6, 62, -3, 73, -2.1,
    76, -2, 76, 1.8, 73, 2.1,
    62, 3, 54, 6, 43, 8,
    35, 9.6, 26, 10.3, 19, 9.2,
    10, 8.2, 0, 5, 0, 0,
  )
  ctx.save()
  ctx.clip(body)
  if (!gold) {
    path(red, '', 0, 2, -1, 4, -6, 8, -4, 11, -6, 17, -7, 23, -2, 20, 1, 17, 4, 14, 2, 12, 5, 9, 7, 3, 5, 2, -1)
    path(
      red, '', 0, 19, -11,
      24, -8, 26, -6, 24, -3,
      22, 2, 31, 2, 28, 7,
      27, 10, 32, 11, 38, 11,
      42, 6, 36, 6, 40, 3,
      46, 1, 37, -3, 40, -6,
      44, -10, 43, -13, 40, -13,
    )
    path(
      red, '', 0, 46, -8,
      43, -4, 51, -5, 49, 0,
      46, 7, 55, 7, 62, 5,
      66, 0, 59, 2, 61, -5,
      60, -9, 53, -6, 46, -8,
    )
    dot(67, -2, 2.8, red)
    dot(22, 5, 1.6, red)
    if (skin === 'sanke') {
      const ink = '#20282b'
      path(ink, '', 0, 11, -7, 14, -6, 13, -2, 17, -4, 20, -5, 17, -8, 21, -10)
      path(ink, '', 0, 17, 10, 18, 5, 19, 2, 21, 4, 25, 3, 26, 7, 23, 11)
      path(ink, '', 0, 25, -11, 26, -7, 25, -2, 31, -3, 34, 1, 38, -2, 36, -4, 31, -5, 34, -8, 32, -11)
      path(ink, '', 0, 40, 10, 37, 4, 42, 4, 42, 1, 44, -2, 52, 4, 48, 6, 47, 8, 44, 6, 44, 9)
      path(ink, '', 0, 50, -8, 50, -6, 56, 1, 57, -3, 59, -4, 57, -5, 61, -7)
      dot(62, 2, 1.9, ink)
      dot(26, -2, 1, ink)
    }
  }
  // Small overlapping crescents catch light on the back.
  const scales = new Path2D()
  for (let s = 18; s < 70; s += 2.7) {
    for (let j = -3; j <= 3; j++) {
      const x = s + Math.abs(j % 2) * 1.35
      const a = point(x, j * 2.6 - 1.3),
        b = point(x + 2.4, j * 2.6),
        c = point(x, j * 2.6 + 1.3)
      scales.moveTo(a.x, a.y)
      scales.quadraticCurveTo(b.x, b.y, c.x, c.y)
    }
  }
  ctx.lineWidth = 0.23 * unit
  ctx.strokeStyle = '#fffdcc75'
  ctx.stroke(scales)
  for (const sign of [-1, 1]) {
    path(
      '#5d230e38', '', 0, 0, 0,
      6, sign * 7, 26, sign * 9, 45, sign * 6,
      59, sign * 4, 69, sign, 77, 0,
      74, sign * 9, 16, sign * 20, 0, 0,
    )
    path(null, '#87351973', 0.42, 10, sign * 3, 15, sign * 4, 17, sign * 6, 16, sign * 9)
  }
  path('#fffde22b', '', 0, 2, 0, 9, -6, 35, -8, 64, 0, 45, -2, 20, -3, 2, 0)
  path('#fff9e67a', '#fff6deb0', 0.28, 27, 0, 40, -2, 48, 2, 59, 0, 45, 0, 34, 2.3, 27, 0)
  ctx.restore()
  for (const side of [-1, 1]) {
    dot(7.8, side * 6, 1.55, '#c37b3d')
    dot(7.8, side * 6, 1.15, '#121f21')
    dot(7.45, side * 6, 0.38, '#ffffea')
    path(null, '#ffe1accc', 0.34, 1.7, side * 3, -0.5, side * 5, 3, side * 6, 2, side * 8)
  }
  path(null, '#aa4e31', 0.32, 0.9, -2, 0.2, -1, 0.2, 1, 0.9, 2)
  ctx.restore()
}
