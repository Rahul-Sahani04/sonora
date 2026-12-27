// Tabulate distance along the orbit once per resize. Advancing by angle would
// make fish accelerate across the long edges and stall at the ends of the pond.
export function pondOrbit(width: number, height: number) {
  // In portrait the words fill more of the width. Swim close to the banks
  // along the sides, rounding out the corners to keep tails clear of the line.
  const portrait = Math.min(1, Math.max(0, 2 - (1.55 * width) / height))
  const points = Array.from({ length: 257 }, (_, i) => {
    const a = (i * Math.PI) / 128
    const rx = 0.369 + portrait * (0.038 + 0.075 * Math.sin(a) ** 2)
    return { x: width * (0.5 + rx * Math.cos(a)), y: height * (0.5 + 0.363 * Math.sin(a)) }
  })
  const arc = [0]
  for (let i = 1; i < points.length; i++) {
    arc.push(arc[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y))
  }
  const length = arc[256]
  function at(distance: number) {
    const d = ((distance % length) + length) % length
    let lo = 0,
      hi = 256
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      if (arc[mid] <= d) lo = mid
      else hi = mid
    }
    const k = (d - arc[lo]) / (arc[hi] - arc[lo])
    return {
      x: points[lo].x + k * (points[hi].x - points[lo].x),
      y: points[lo].y + k * (points[hi].y - points[lo].y),
    }
  }
  return { at, length }
}

export type Orbit = ReturnType<typeof pondOrbit>

// Local coordinates in hundredths of a body length. Flexion increases toward
// the caudal peduncle. Derive the normal from the bent spine so markings follow it.
export function swim(orbit: Orbit, distance: number, size: number, phase: number, lane: number) {
  const unit = size / 100
  const spine = Array.from({ length: 105 }, (_, i) => {
    const s = i - 2
    const d = distance - s * unit
    const center = orbit.at(d)
    const ahead = orbit.at(d + unit * 3)
    const behind = orbit.at(d - unit * 3)
    const angle = Math.atan2(ahead.y - behind.y, ahead.x - behind.x)
    const bend = lane + (0.65 + 10 * (s / 100) ** 2) * Math.sin(phase - s * 0.072)
    return { x: center.x - Math.sin(angle) * unit * bend, y: center.y + Math.cos(angle) * unit * bend }
  })
  return (s: number, offset = 0) => {
    const i = Math.round(s) + 2
    const p = spine[i]
    const dx = spine[i - 1].x - spine[i + 1].x
    const dy = spine[i - 1].y - spine[i + 1].y
    const k = unit / Math.max(0.001, Math.hypot(dx, dy))
    return { x: p.x + k * (dx * (i - s - 2) - dy * offset), y: p.y + k * (dy * (i - s - 2) + dx * offset) }
  }
}
