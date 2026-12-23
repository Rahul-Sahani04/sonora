// Folded ribbons above a glacial lake. Reflect the same sky coordinates
// below the shoreline and break them up with horizontal wavelets.
export const AURORA = /* glsl */ `
  vec3 aurora(vec2 uv, vec2 p) {
    float t = u_time*.24;
    float shore = uv.y-.18;
    float x = p.x*.5;
    float y = abs(shore);
    float ripple = 0.;
    if (shore<0.) {
      ripple = noise(vec2(x*24.+t,y*330.))-.5;
      x += ripple*y*.56;
      y = y*2.6+ripple*.056;
    }
    vec3 sky = mix(vec3(.075,.19,.29),vec3(.006,.012,.061),smoothstep(.0,.62,y));
    float stars = hash(floor(gl_FragCoord.xy/1.4));
    if(shore>0. && stars>.9988) sky += u_dust*(.38+.29*sin(t*5.+stars*18000.));
    for(int i=0; i<2; i++){
      float layer = float(i);
      float s = x*(3.2+layer)+t*.65+layer*3.8;
      float fold = s + .86*sin(s*1.7+t) + .21*sin(4.*s-t);
      float base = .49 + .10*sin(fold) + .05*cos(s*2.1) - .17*layer;
      float d = y-base;
      float rays = noise(vec2((s+.65*d)*38., t));
      float veil = smoothstep(-.035,.015,d)*exp(-max(d,0.)*7.);
      vec3 dye = mix(u_inkStart,u_inkEnd,.5+.5*sin(fold+4.*d+layer));
      sky += dye * veil*(.24+.67*rays)*(.78+.19*u_pulse)*(.55+.45*u_edgeGlow);
    }
    // Keep the lyric band quiet and reserve the sharpest contrast for the ridges.
    sky *= .50+.50*smoothstep(.0,.32,abs(y-.34)+.25*abs(x));
    for(int i=0; i<2; i++) {
      float layer=float(i);
      float a=x+layer*18.;
      float ridge=.036+.13*abs(sin(3.*a))+.14*(fbm(vec2(a*6.,4.))-.42)-layer*.065;
      float cuts = noise(vec2(a*76.-y*54.,y*23.));
      float snow = smoothstep(.045,.12,y)*smoothstep(.21,.68,cuts)*exp(-abs(y-ridge)*29.);
      vec3 rock = mix(vec3(.045,.084,.16),vec3(.008,.018,.05),layer);
      if(y<ridge) sky=rock + snow*vec3(.22,.29,.34)*(1.-layer);
    }
    if(shore<0.) sky = sky*.61+vec3(.035,.082,.12)*(.5+ripple);
    return sky+(hash(gl_FragCoord.xy)-.5)*.019;
  }
`
