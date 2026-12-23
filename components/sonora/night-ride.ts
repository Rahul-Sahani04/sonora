import { WALKER } from './walker'

// One fragment per art pixel. Every moving layer uses integer world coordinates,
// so a paused seek restores the same windows, masts and track lights.
export const NIGHT_RIDE = /* glsl */ `
  ${WALKER}
  vec3 nightRide(vec2 uv) {
    float h = u_resolution.y;
    vec2 px = floor(gl_FragCoord.xy);
    float t = u_time;
    vec3 lamp = mix(u_accent, vec3(1.,.92,.68), .63);
    float dusk = floor(26.*exp(-abs(uv.y-.35)*5.))/26.;
    vec3 sky = mix(vec3(.055,.048,.18),vec3(.53,.32,.63),dusk);
    sky += u_accent * .62 * dusk*dusk;
    float star = hash(px);
    if (star > .9985 && uv.y > .48)
      sky += lamp * u_dust * (.63+.29*sin(3.*t+star*12500.));

    vec2 moon = px - floor(u_resolution*vec2(.78,.595));
    float r = length(moon)/h;
    sky += lamp * floor(12.*exp(-r*11.))*.035*u_edgeGlow;
    if (r < .064) sky = mix(lamp,vec3(1.),.52);
    // Thin horizontal cloud banks interrupt the disc at its lower edge.
    float cloud = noise(vec2((px.x+floor(t*2.))*.015, floor(px.y/3.)*.35));
    if (uv.y < .57 && uv.y > .39 && cloud > .66)
      sky = mix(sky,vec3(.93,.52,.64),.46);

    for(int i=0; i<3; i++) {
      float layer = float(i);
      float w = floor(h*(.064+.039*layer));
      float x = px.x + floor(t*(2.+layer*layer*3.)) + layer*317.;
      float block = floor(x/w);
      float local = mod(x,w);
      float seed = hash(vec2(block,layer));
      float roof = floor(h*(.32-.077*layer + seed*.16));
      float y = px.y-roof;
      vec3 wall = mix(vec3(.32,.235,.48),vec3(.059,.056,.16),layer*.5);
      bool mast = seed>.59 && local==floor(w*.55);
      if (mast && y==9.) sky = vec3(1.,.23,.32);
      if ((mast && y<9.) || (y<3. && local>w*.32 && local<w*.75)) sky=wall;
      if (y>=0. || local==0.) continue;
      sky = wall * (local < floor(w*.25) ? .82 : 1.);
      if (y == -1.) sky += lamp*.15;
      vec2 tile = vec2(local,-y);
      vec2 gap = vec2(3.+layer,4.+layer);
      vec2 cell = floor(tile/gap);
      float light = hash(cell+vec2(block*45.,layer));
      if (local>1. && local<w-1. && y< -2. && mod(tile.x,gap.x)<gap.x-2. && mod(tile.y,gap.y)<2.) {
        sky += light>.78 ? lamp*(.32+.31*layer+.12*u_pulse) : vec3(.09,.09,.22)*light;
      }
    }
    // Track the pedestrian. The rail and lane marks share the planted
    // foot's exact three-unit displacement, including on paused seeks.
    float unit = max(1.,floor(h/210.+.5));
    float frame = floor(t*16.);
    float roadX = px.x/unit+frame*3.;
    float curb = floor(h*.10);
    float rail = curb+12.*unit;
    if (mod(roadX,39.)<3. && px.y<rail) sky=vec3(.029,.025,.09);
    if (abs(px.y-rail)<=unit) sky=vec3(.095,.075,.18);
    if (px.y==rail+unit) sky=lamp*.53;
    if (px.y<curb) {
      sky=vec3(.105,.079,.195);
      if (px.y>=curb-unit) sky=vec3(.38,.25,.43);
      if (px.y<curb-2.*unit && px.y>=curb-4.*unit) sky*=.54;
      if (mod(roadX,68.)<21. && abs(px.y-floor(h*.016))<unit) sky=lamp*.72;
      if (hash(floor(vec2(roadX*.17,px.y/unit)))>.95) sky+=vec3(.046,.024,.05);
    }
    vec2 origin=floor(u_resolution*vec2(.42,.047));
    return walker(sky, floor((px-origin)/unit), frame, lamp);
  }
`
