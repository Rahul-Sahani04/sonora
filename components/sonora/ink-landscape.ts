// Screen-print layers move at different depths. Keep the grain fixed to the paper.
export const INK_LANDSCAPE = /* glsl */ `
  vec3 landscape(vec2 uv, vec2 p) {
    float paper = hash(floor(gl_FragCoord.xy)) - .5;
    float drift = sin(u_time * .16) * .08 + u_scene * .14;
    float tooth = noise(gl_FragCoord.xy * .37) - .5;
    vec3 pigment = mix(vec3(.035, .10, .57), vec3(.10, .32, .98), uv.y);
    vec2 sun = p - vec2(.22 * u_resolution.x / u_resolution.y + drift, .23 + u_scene * .095);
    float disc = length(sun) + tooth * .006;
    pigment = mix(pigment, vec3(1., .22, .095), 1. - smoothstep(.47, .474, disc));

    // Broken streaks of dry pigment across the sky.
    float fibres = noise(vec2(p.x * 5., p.y * 360.));
    float mist = fbm(vec2(p.x * 1.4 + drift, p.y * 19.));
    pigment += vec3(.25, .28, .34) * smoothstep(.52, .77, mist + fibres * .14);

    for (int i = 0; i < 3; i++) {
      float layer = float(i);
      float x = p.x + drift * (1.5 + layer) + 7. * layer;
      float ridge = fbm(vec2(x * 1.45, 8. + layer)) * .65 - .48 - layer * .21;
      ridge += .18 * sin(x * 2.1) + tooth * .016;
      vec3 rock = mix(vec3(.025, .085, .42), vec3(.018, .02, .045), layer * .5);
      float cuts = noise(vec2((x + p.y * .58) * 100., p.y * 5.));
      rock += vec3(.035, .045, .10) * smoothstep(.58, .94, cuts) * exp(-abs(ridge - p.y) * 11.);
      pigment = mix(pigment, rock, smoothstep(-.003, .003, ridge - p.y));
    }
    // Broken reflections carry the sun through the lower plane.
    float water = 1. - smoothstep(-.31, -.30, p.y + .025 * u_scene);
    float ripple = noise(vec2(p.x * 12. + u_time * .5, p.y * 175.));
    vec3 lake = mix(vec3(.018, .04, .19), vec3(.05, .14, .57), ripple);
    float reflection = exp(-abs(sun.x) * 5.) * smoothstep(.56, .78, ripple);
    lake += vec3(.95, .28, .12) * reflection;
    pigment = mix(pigment, lake, water);
    return pigment + paper * .082;
  }
`
