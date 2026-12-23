// Perspective water plane. Sampling nearby heights gives
// small moving facets for the sunset reflection and luminous wave crests.
export const OCEAN = /* glsl */ `
  float swell(vec2 q, float t) {
    float swellA = sin(q.y * 3. + t + 1.3 * sin(q.x * 1.7 + t * .37));
    float swellB = sin(q.y * 5. - q.x * 2. + t * 1.45);
    return .28 * swellA + .17 * swellB + fbm(q * vec2(2., 5.) + vec2(t*.23,t)) * 1.3;
  }
  vec3 ocean(vec2 uv, vec2 p) {
    float t = u_time * .78;
    float h = uv.y - .435;
    float x = p.x * .5;
    vec3 sunset = mix(vec3(1.,.52,.34), u_accent, .56);
    float altitude = abs(h);
    vec3 col;
    if (h > 0.) {
      vec3 sky = vec3(.018,.045,.135);
      col = mix(sky, vec3(.16,.27,.50), exp(-altitude * 6.));
      float cloud = fbm(vec2(x*2. + .05*t, altitude*13.));
      col += sunset * (.44 + cloud * .65) * exp(-altitude * 11.);
      float radius = length(vec2(x,h-.058));
      col += sunset * exp(-radius * 8.) * .83 * u_edgeGlow;
      col += vec3(1.,.9,.68) * (1. - smoothstep(.048,.050,radius));
      vec2 grid = gl_FragCoord.xy / 24.;
      float seed = hash(floor(grid));
      float star = length(fract(grid) - vec2(.12+.76*seed, .12+.76*fract(seed*38.)));
      col += u_dust * smoothstep(.1,.42,h) * seed * (1.-smoothstep(.0,.055,star));
    } else {
      float depth = .04 + altitude;
      vec2 q = vec2(x * 2., 1.) / depth;
      float wave = swell(q,t);
      float slope = (swell(q + vec2(0.,.022),t) - wave) * 6.;
      float glitter = noise(q * vec2(35.,78.) + t);
      float beam = exp(-abs(x + .08*(glitter-.5)) * 14.);
      float mirror = smoothstep(-.2,.55,slope + .35*glitter);
      col = mix(vec3(.003,.024,.086),vec3(.035,.28,.4),wave*.45);
      col += sunset * (.11 + mirror*.45) * exp(-altitude * 8.);
      col += vec3(1.,.89,.68) * beam * mirror * (glitter+.42);
      float crest = smoothstep(1.12,1.46,wave + glitter*.12);
      // Tint the crest itself so the blue water doesn't wash out warm presets.
      float glow = crest * u_dust;
      col *= 1. - .65 * min(glow, 1.);
      col += u_accent * glow * (.70 + u_pulse*.46 + glitter*.32);
      // Fade sub-pixel ripples into the haze at the horizon.
      col = mix(sunset * .68 + vec3(.17,.21,.30), col, smoothstep(.0,.047,altitude));
    }
    return col + (hash(gl_FragCoord.xy)-.5)*.029;
  }
`
