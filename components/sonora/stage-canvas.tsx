'use client'

import { memo, useEffect, useRef } from 'react'
import * as THREE from 'three'
import type { Palette } from '@/lib/playback/afterglow-palette'
import type { PlaybackClock } from '@/lib/playback/clock'
import { activeLineIndex } from '@/lib/playback/clock'
import { point, camera, envelope, type Score } from '@/lib/playback/score'
import { INK_LANDSCAPE } from './ink-landscape'

export type StageTheme = 'constellation' | 'thread' | 'kinetic' | 'ink' | 'afterglow'
export type StageAccent = 'amber' | 'gold' | 'starlight' | 'rose'

interface StageCanvasProps {
  theme: StageTheme
  accent: StageAccent
  gradient: Palette
  score: Score
  playbackClock: PlaybackClock
  isPlaying: boolean
  edgeGlow?: number
  particleIntensity?: number
  motionSpeed?: number
}

const THEME_MODE: Record<StageTheme, number> = {
  constellation: 0,
  thread: 1,
  kinetic: 2,
  ink: 3,
  afterglow: 4,
}

const ACCENT_RGB: Record<StageAccent, [number, number, number]> = {
  amber: [1.0, 0.54, 0.17],      // #ff8a2b (Video 1 & 2 warm orange/amber)
  gold: [0.95, 0.79, 0.30],      // #f2c94c (Video 3 warm yellow/gold)
  starlight: [0.475, 0.643, 1.0], // #79a4ff (cool starlight blue)
  rose: [1.0, 0.37, 0.50],       // #ff5e7f (neon rose)
}

/** Deterministic PRNG (mulberry32) so particle fields reproduce cleanly. */
function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const BACKDROP_VERT = /* glsl */ `
  void main() {
    gl_Position = vec4(position, 1.0);
  }
`

const BACKDROP_FRAG = /* glsl */ `
  precision highp float;

  uniform float u_time;
  uniform vec2 u_resolution;
  uniform float u_mode;
  uniform float u_pulse;
  uniform float u_playing;
  uniform vec3 u_accent;
  uniform float u_edgeGlow;
  uniform float u_scene;
  uniform sampler2D u_moon;
  uniform float u_dust;
  uniform vec3 u_inkStart;
  uniform vec3 u_inkEnd;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p = rot * p * 2.02;
      a *= 0.5;
    }
    return v;
  }

  ${INK_LANDSCAPE}

  void main() {
    vec2 uv = gl_FragCoord.xy / u_resolution.xy;
    vec2 p = uv * 2.0 - 1.0;
    p.x *= u_resolution.x / max(u_resolution.y, 1.0);

    if (u_mode > 3.5) {
      // Orthographic projection of NASA's LROC albedo map with a moving terminator.
      float aspect = u_resolution.x / max(u_resolution.y, 1.);
      vec2 q = p / min(1., aspect);
      q -= vec2(.23 * sin(u_time * .22), .12 + .06 * u_scene);
      float radius = .45 + .014 * u_pulse;
      float d = length(q);
      vec3 tint = mix(u_inkStart, u_inkEnd, smoothstep(-.9,.9,q.x));
      vec3 col = vec3(.007,.006,.019) + tint * .068 * exp(-2.2*d) * u_edgeGlow;
      if (d <= radius) {
        vec2 pos = q / radius;
        vec3 n = vec3(pos, sqrt(max(0.,1.-dot(pos,pos))));
        vec2 tex = vec2(.5 + atan(n.x, n.z) / 6.28318 + .09 * sin(.06*u_time), .5 + asin(n.y) / 3.14159);
        float lunar = texture2D(u_moon, tex).r;
        float light = max(0., dot(n, normalize(vec3(-.58,.8,.22 + .14*u_scene))));
        col = vec3(.008,.006,.017) + (.04 + .67 * light) * lunar * mix(vec3(1.),tint,.28);
      } else {
        vec2 grid = gl_FragCoord.xy / 48.;
        float k = hash(floor(grid));
        float dist = length(fract(grid) - vec2(.15 + .7*k,.15+.7*fract(k*61.)));
        col += step(.68,k) * (1.-smoothstep(.0,.026,dist)) * (.34+.18*sin(k*102.+u_time)) * u_dust;
      }
      col += (hash(gl_FragCoord.xy)-.5)*.029;
      gl_FragColor = vec4(col, 1.);
      return;
    }

    if (u_mode >= 2.999) {
      gl_FragColor = vec4(landscape(uv, p), 1.);
      return;
    }
    float t = u_time * .26;
    float radial = length(p);

    // Base deep obsidian canvas (#040508)
    vec3 baseCol = vec3(0.016, 0.019, 0.031);
    vec3 signalCol = u_accent;
    vec3 warmCol = mix(u_accent, vec3(0.95, 0.78, 0.45), 0.45);

    // A drifting band of dust behind the lyric path, with fine stationary stars.
    vec2 sky = p + vec2(.035 * t, 0.);
    float clouds = fbm(sky * 2.4);
    float detail = fbm(sky * 6. + 3. * clouds);
    float band = p.y - .44 * p.x + (clouds - .5) * .86;
    float haze = exp(-2.8 * band * band) * (.18 + detail * detail);
    vec3 col0 = vec3(.018,.024,.063) + vec3(.15,.24,.49) * haze;
    col0 += mix(vec3(.58,.33,.49), signalCol, .52)
      * smoothstep(.44,.86,detail) * exp(-7. * band * band) * (.32 + .12 * u_pulse);
    vec2 grid = gl_FragCoord.xy / 12.;
    float seed = hash(floor(grid));
    float d = length(fract(grid) - vec2(.1 + .8 * seed, .1 + .8 * fract(seed * 57.)));
    col0 += (1. - smoothstep(.0,.082,d)) * (.18 + .58 * seed) * (.42 + haze) * u_dust;
    col0 += (hash(gl_FragCoord.xy) - .5) * .036;

    // Mode 1: Messages — intimate late-night silk bokeh & warm-indigo bloom
    vec2 drift1 = vec2(sin(t * 0.7) * 0.25, cos(t * 0.5) * 0.18);
    float glowA = exp(-dot(p - vec2(-0.55, 0.25) - drift1, p - vec2(-0.55, 0.25) - drift1) * 1.4);
    float glowB = exp(-dot(p - vec2(0.58, -0.22) + drift1 * 0.8, p - vec2(0.58, -0.22) + drift1 * 0.8) * 1.5);
    float silk = fbm(p * 0.9 + vec2(0.0, -t * 0.22));
    vec3 col1 = baseCol
      + signalCol * (glowB * (0.09 + u_pulse * 0.05) + silk * 0.03)
      + warmCol * (glowA * (0.075 + u_pulse * 0.04));

    // Mode 2: Kinetic — domain-warped liquid ink + rhythmic rim energy
    vec2 kp = vec2(p.x * 0.75, p.y * 1.15);
    vec2 q2 = vec2(fbm(kp * 1.6 + t * 0.45), fbm(kp * 1.6 + vec2(3.1, 7.4) - t * 0.35));
    float warp = fbm(kp * 1.8 + 3.2 * q2);
    float crest = smoothstep(0.54, 0.82, warp);
    float rim = smoothstep(0.35, 1.35, radial) * (0.05 + u_pulse * 0.12);
    vec3 col2 = baseCol
      + mix(signalCol, warmCol, smoothstep(0.25, 0.85, q2.y)) * (crest * (0.085 + u_pulse * 0.075))
      + signalCol * rim * 0.45;

    // Smooth blend across the three modes
    float w0 = max(0.0, 1.0 - abs(u_mode - 0.0));
    float w1 = max(0.0, 1.0 - abs(u_mode - 1.0));
    float w2 = max(0.0, 1.0 - abs(u_mode - 2.0));
    float wSum = max(w0 + w1 + w2, 0.0001);
    vec3 col = (col0 * w0 + col1 * w1 + col2 * w2) / wSum;

    // Subtle vignette to keep center crisp
    float vignette = smoothstep(1.65, 0.35, radial);
    col *= mix(0.68, 1.0, vignette);

    // Beat-reactive luminous screen-edge aura (like ambilight / neon rim glow)
    float edgeDist = min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y));
    float edgeWave = fbm(vec2(uv.x * 3.2 + t * 0.6, uv.y * 3.2 - t * 0.45));
    float rimTight = exp(-edgeDist * (26.0 - u_pulse * 8.0));
    float rimSoft = exp(-edgeDist * (7.5 - u_pulse * 2.2)) * (0.45 + 0.55 * edgeWave);
    float beatBoost = (0.42 + u_pulse * 0.72 + 0.14 * u_playing) * u_edgeGlow;
    vec3 rimCol = mix(signalCol, warmCol, edgeWave * 0.5);
    col += rimCol * (rimTight * 0.52 + rimSoft * 0.24) * beatBoost * mix(.42, .12, w0);

    if (u_mode > 2.) col = mix(col, landscape(uv, p), smoothstep(2., 3., u_mode));
    gl_FragColor = vec4(col, 1.0);
  }
`

const PARTICLES_VERT = /* glsl */ `
  uniform vec2 u_origins[8];
  uniform int u_originCount;
  uniform vec2 u_to;
  uniform float u_travel;
  uniform float u_density;
  attribute float aTrail;
  attribute float aSeed;
  attribute float aSize;
  attribute float aColorMix;

  uniform float u_time;
  uniform float u_mode;
  uniform float u_pulse;
  uniform float u_playing;
  uniform float u_dpr;
  uniform vec3 u_accent;
  uniform float u_particleGlow;

  varying float vAlpha;
  varying float vColorMix;
  varying float vSoftness;
  varying vec3 vAccent;

  void main() {
    // Stable seeds preserve each particle across successive vocal cues.
    if (aTrail > .5) {
      float phase = smoothstep(0., 1., clamp(u_travel * 1.45 - .45 * aSeed, 0., 1.));
      int origin = int(aColorMix * float(u_originCount));
      vec2 center = mix(u_origins[min(origin, 7)], u_to, phase);
      if (u_originCount > 1) {
        center.y += .14 * sin(phase * 3.14159) * sin(aSeed * 6.28318);
      }
      float flight = sin(phase * 3.14159);
      float theta = 6.28318 * aColorMix + u_time * .42 + phase * 3.;
      float radius = (.007 + .083 * aSeed * aSeed) * (1. + flight * 1.8);
      vec3 dust = vec3(cos(theta), sin(theta), sin(theta * 2.)) * radius;
      dust.y += flight * (.08 + position.y * .019);
      dust.z += flight * position.z * .16;
      vec4 projected = projectionMatrix * modelViewMatrix * vec4(dust * 2.2, 1.);
      projected.xy += center * projected.w;
      gl_Position = projected;
      gl_PointSize = u_dpr * (.55 + aSize * .19 + flight * .45);
      vAlpha = (.14 + .22 * flight) * u_particleGlow * u_density;
      vAccent = mix(vec3(.96, .95, .93), u_accent, step(.52, aSeed));
      vSoftness = .06;
      vColorMix = 0.;
      return;
    }
    vec3 pos = position;
    float t = u_time * .8;

    // Mode 0: gentle orbital parallax & radial pulse on word cue
    vec3 p0 = pos;
    float angle0 = t * (0.05 + aSeed * 0.04);
    float cs = cos(angle0);
    float sn = sin(angle0);
    p0.xz = mat2(cs, -sn, sn, cs) * p0.xz;
    p0.y += sin(t * 0.7 + aSeed * 6.2831) * 0.14;
    p0 += normalize(p0 + vec3(0.0001)) * (u_pulse * 0.12 * aSeed);

    // Mode 1: slow upward bokeh drift
    vec3 p1 = pos;
    p1.y = mod(pos.y + 3.5 + t * (0.12 + aSeed * 0.15), 7.0) - 3.5;
    p1.x += sin(t * 0.4 + aSeed * 12.0) * 0.22;

    // Mode 2: crisp kinetic horizontal/diagonal ember stream
    vec3 p2 = pos;
    p2.x = mod(pos.x + 6.0 + t * (0.35 + aSeed * 0.55) + u_pulse * 0.18, 12.0) - 6.0;
    p2.y += cos(t * 0.8 + aSeed * 9.0) * 0.12;

    float w0 = max(0.0, 1.0 - abs(u_mode - 0.0));
    float w1 = max(0.0, 1.0 - abs(u_mode - 1.0));
    float w2 = max(0.0, 1.0 - abs(u_mode - 2.0));
    float wSum = max(w0 + w1 + w2, 0.0001);
    vec3 finalPos = (p0 * w0 + p1 * w1 + p2 * w2) / wSum;

    vec4 mvPosition = modelViewMatrix * vec4(finalPos, 1.0);
    float twinkle = 0.55 + 0.45 * sin(u_time * (1.2 + aSeed * 2.2) + aSeed * 20.0);

    float modeSize = mix(1.0 - .38 * w0, 2.2, w1); // larger soft bokeh in thread mode
    float pulseBoost = 1.0 + u_pulse * 0.42;
    gl_PointSize = clamp(aSize * modeSize * pulseBoost * u_dpr * (8.5 / max(-mvPosition.z, 1.0)), 1.5, 28.0);
    gl_Position = projectionMatrix * mvPosition;

    float modeAlpha = (0.62 * w0 + 0.34 * w1 + 0.46 * w2) / wSum;
    vAlpha = twinkle * modeAlpha * (0.8 + u_pulse * 0.35) * u_particleGlow * (1. - smoothstep(2., 3., u_mode));
    vColorMix = aColorMix;
    vSoftness = mix(0.45, 0.12, w1);
    vAccent = mix(u_accent, vec3(.84,.89,1.), w0 * step(.36, aSeed));
  }
`

const PARTICLES_FRAG = /* glsl */ `
  precision highp float;

  varying float vAlpha;
  varying float vColorMix;
  varying float vSoftness;
  varying vec3 vAccent;

  void main() {
    float d = length(gl_PointCoord - 0.5);
    if (d > 0.5) discard;

    float core = smoothstep(0.5, vSoftness, d);
    vec3 signalCol = vAccent;
    vec3 warmCol = mix(vAccent, vec3(0.96, 0.84, 0.62), 0.55);
    vec3 starCol = vec3(0.97, 0.96, 0.94);

    vec3 tint = mix(signalCol, warmCol, vColorMix);
    vec3 col = mix(tint, starCol, smoothstep(0.25, 0.0, d) * 0.65);

    gl_FragColor = vec4(col, core * vAlpha);
  }
`

export const StageCanvas = memo(function StageCanvas({
  theme,
  accent,
  gradient,
  score,
  playbackClock,
  isPlaying,
  edgeGlow = 1,
  particleIntensity = 1,
  motionSpeed = 1,
}: StageCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const redraw = useRef<(() => void) | null>(null)
  const ink = useRef([new THREE.Color(), new THREE.Color()])
  useEffect(() => {
    gradient.forEach((hex, i) => ink.current[i].set(hex).convertLinearToSRGB())
    redraw.current?.()
  }, [gradient])
  const targetModeRef = useRef<number>(THEME_MODE[theme])
  const targetAccentRef = useRef<[number, number, number]>(ACCENT_RGB[accent])
  const targetPlayingRef = useRef<number>(isPlaying ? 1 : 0)
  const targetEdgeGlowRef = useRef<number>(edgeGlow)
  const targetParticleRef = useRef<number>(particleIntensity)
  const targetSpeedRef = useRef<number>(motionSpeed)
  const scoreRef = useRef(score)
  useEffect(() => { scoreRef.current = score }, [score])

  useEffect(() => {
    targetModeRef.current = THEME_MODE[theme]
  }, [theme])

  useEffect(() => {
    targetAccentRef.current = ACCENT_RGB[accent]
  }, [accent])

  useEffect(() => {
    targetEdgeGlowRef.current = edgeGlow
  }, [edgeGlow])

  useEffect(() => {
    targetParticleRef.current = particleIntensity
  }, [particleIntensity])

  useEffect(() => {
    targetSpeedRef.current = motionSpeed
  }, [motionSpeed])

  useEffect(() => {
    targetPlayingRef.current = isPlaying ? 1 : 0
  }, [isPlaying])

  useEffect(() => {
    redraw.current?.()
  }, [theme, accent, isPlaying, edgeGlow, particleIntensity, score, motionSpeed])

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    const media = window.matchMedia('(prefers-reduced-motion: reduce)')

    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: false,
        alpha: true,
        powerPreference: 'high-performance',
      })
    } catch {
      // Gracefully degrade to the CSS stage backdrop if WebGL is unavailable.
      return
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 1.5)
    renderer.setPixelRatio(dpr)
    renderer.domElement.className = 'stage-webgl'
    renderer.domElement.setAttribute('aria-hidden', 'true')
    container.appendChild(renderer.domElement)

    const bgScene = new THREE.Scene()
    const bgCamera = new THREE.Camera()
    const initialAccent = ACCENT_RGB[accent]
    const bgUniforms = {
      u_time: { value: 0 },
      u_resolution: { value: new THREE.Vector2(1, 1) },
      u_mode: { value: targetModeRef.current },
      u_pulse: { value: 0 },
      u_playing: { value: targetPlayingRef.current },
      u_accent: { value: new THREE.Vector3(initialAccent[0], initialAccent[1], initialAccent[2]) },
      u_edgeGlow: { value: targetEdgeGlowRef.current },
      u_scene: { value: 0 },
      u_moon: { value: null as THREE.Texture | null },
      u_dust: { value: particleIntensity },
      u_inkStart: { value: ink.current[0] },
      u_inkEnd: { value: ink.current[1] },
    }
    const bgGeo = new THREE.PlaneGeometry(2, 2)
    const bgMat = new THREE.ShaderMaterial({
      uniforms: bgUniforms,
      vertexShader: BACKDROP_VERT,
      fragmentShader: BACKDROP_FRAG,
      depthTest: false,
      depthWrite: false,
    })
    bgScene.add(new THREE.Mesh(bgGeo, bgMat))

    const ptScene = new THREE.Scene()
    const ptCamera = new THREE.PerspectiveCamera(52, 1, 0.1, 40)
    ptCamera.position.set(0, 0, 7.5)

    const ambientCount = 420
    const count = 40000
    const trails = new Float32Array(count)
    trails.fill(1, ambientCount)
    const rand = mulberry32(42019)
    const positions = new Float32Array(count * 3)
    const seeds = new Float32Array(count)
    const sizes = new Float32Array(count)
    const colorMix = new Float32Array(count)

    for (let i = 0; i < count; i++) {
      positions[i * 3] = (rand() - 0.5) * 12
      positions[i * 3 + 1] = (rand() - 0.5) * 7
      positions[i * 3 + 2] = (rand() - 0.5) * 6.5
      seeds[i] = rand()
      sizes[i] = 1.4 + Math.pow(rand(), 2) * 3.8
      colorMix[i] = rand()
    }

    const ptGeo = new THREE.BufferGeometry()
    ptGeo.setDrawRange(0, ambientCount)
    ptGeo.setAttribute('aTrail', new THREE.BufferAttribute(trails, 1))
    ptGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    ptGeo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1))
    ptGeo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1))
    ptGeo.setAttribute('aColorMix', new THREE.BufferAttribute(colorMix, 1))

    const ptUniforms = {
      u_origins: { value: Array.from({ length: 8 }, () => new THREE.Vector2()) },
      u_originCount: { value: 1 },
      u_to: { value: new THREE.Vector2() },
      u_travel: { value: 1 },
      u_density: { value: 0 },
      u_time: { value: 0 },
      u_mode: { value: targetModeRef.current },
      u_pulse: { value: 0 },
      u_playing: { value: targetPlayingRef.current },
      u_dpr: { value: dpr },
      u_accent: { value: new THREE.Vector3(initialAccent[0], initialAccent[1], initialAccent[2]) },
      u_particleGlow: { value: targetParticleRef.current },
    }
    const ptMat = new THREE.ShaderMaterial({
      uniforms: ptUniforms,
      vertexShader: PARTICLES_VERT,
      fragmentShader: PARTICLES_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
    ptScene.add(new THREE.Points(ptGeo, ptMat))

    renderer.autoClear = false

    const syncSize = () => {
      const width = Math.max(container.clientWidth, 1)
      const height = Math.max(container.clientHeight, 1)
      const currentDpr = Math.min(window.devicePixelRatio || 1, 1.5)
      renderer.setPixelRatio(currentDpr)
      renderer.setSize(width, height, false)
      bgUniforms.u_resolution.value.set(width * currentDpr, height * currentDpr)
      ptUniforms.u_dpr.value = currentDpr
      ptCamera.aspect = width / height
      ptCamera.updateProjectionMatrix()
    }

    syncSize()
    const resizeObserver = new ResizeObserver(() => {
      syncSize()
      redraw.current?.()
    })
    resizeObserver.observe(container)

    let budget = 10000
    let frameAverage = 1 / 60
    let sampleCount = 0
    let lastTime = -1
    let lastFrame = 0
    const draw = (time: number, frame: number) => {
      const dt = Math.min((frame - lastFrame) / 1000, .1)
      lastFrame = frame
      if (lastTime >= 0 && (media.matches || time === lastTime)) return
      lastTime = time
      const elapsed = media.matches ? 0 : time * .001 * targetSpeedRef.current
      const { tokens, phrases } = scoreRef.current
      const index = activeLineIndex(tokens, time)
      const cue = tokens[index]
      const tracing = !media.matches && targetModeRef.current === 0 && cue &&
        time < cue.endMs + 1000 && targetParticleRef.current > 0
      if (tracing) {
        frameAverage += (dt - frameAverage) * .05
        if (++sampleCount >= 90) {
          sampleCount = 0
          if (frameAverage > .020) budget = Math.max(2500, budget / 2)
          else if (frameAverage < .0175) budget = Math.min(count, budget * 2)
        }
        const [dx, dy] = camera(tokens, time)
        const project = (i: number, dest: THREE.Vector2) => {
          const [x, y] = point(Math.max(0, i))
          dest.set((x + dx) / 50 - 1, 1 - (y + dy) / 50)
        }
        ptUniforms.u_originCount.value = 1
        project(index - 1, ptUniforms.u_origins.value[0])
        project(index, ptUniforms.u_to.value)
        const duration = Math.max(1, Math.min(320, cue.endMs - cue.timeMs))
        ptUniforms.u_travel.value = THREE.MathUtils.clamp((time - cue.timeMs) / duration, 0, 1)
        ptUniforms.u_density.value = 480 / budget
      }
      ptGeo.setDrawRange(0, tracing ? budget : ambientCount)

      bgUniforms.u_mode.value = ptUniforms.u_mode.value = targetModeRef.current
      if (targetModeRef.current === 4 && !bgUniforms.u_moon.value) {
        bgUniforms.u_moon.value = new THREE.TextureLoader().load('/afterglow/moon.jpg', () => redraw.current?.())
      }
      bgUniforms.u_dust.value = targetParticleRef.current
      bgUniforms.u_playing.value = ptUniforms.u_playing.value = targetPlayingRef.current
      bgUniforms.u_edgeGlow.value = targetEdgeGlowRef.current
      ptUniforms.u_particleGlow.value = targetParticleRef.current
      bgUniforms.u_accent.value.set(...targetAccentRef.current)
      ptUniforms.u_accent.value.copy(bgUniforms.u_accent.value)
      const pulse = media.matches ? 0 : envelope(phrases, time)
      ptCamera.position.x = Math.sin(elapsed * .17) * .14
      ptCamera.position.y = Math.sin(elapsed * .13) * .08
      ptCamera.lookAt(0, 0, 0)
      bgUniforms.u_time.value = elapsed
      bgUniforms.u_scene.value = Math.sin(elapsed * .21)
      bgUniforms.u_pulse.value = pulse
      ptUniforms.u_time.value = elapsed
      ptUniforms.u_pulse.value = pulse

      renderer.clear()
      renderer.render(bgScene, bgCamera)
      if (targetModeRef.current !== 4) renderer.render(ptScene, ptCamera)
    }
    const refresh = () => {
      lastTime = -1
      draw(playbackClock.songTimeMs(), performance.now())
    }
    redraw.current = refresh
    refresh()
    media.addEventListener('change', refresh)
    const stop = playbackClock.subscribe(draw)
    return () => {
      stop()
      media.removeEventListener('change', refresh)
      redraw.current = null
      resizeObserver.disconnect()
      bgGeo.dispose()
      bgMat.dispose()
      bgUniforms.u_moon.value?.dispose()
      ptGeo.dispose()
      ptMat.dispose()
      renderer.dispose()
      renderer.forceContextLoss?.()
      renderer.domElement.remove()
    }
  }, [playbackClock])

  return <div className="stage-canvas" ref={containerRef} aria-hidden="true" />
})
