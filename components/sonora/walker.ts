// Side view in a 64-unit figure space, origin on the pavement. Each half
// stride moves the road 24 units. The two sides exchange roles after 8 poses.
export const WALKER = /* glsl */ `
  float limb(vec2 p, vec2 a, vec2 b, float start, float endRadius) {
    vec2 axis = b-a;
    float along = clamp(dot(p-a, axis)/dot(axis,axis), 0., 1.);
    return length(p-a-along*axis) - mix(start, endRadius, along);
  }

  vec2 ankleAt(float phase) {
    if (phase < 8.) return vec2(12.-3.*phase, 3.);
    // Heel rises first, then the toe clears the ground as the knee leads.
    if (phase == 8.) return vec2(-12., 4.);
    if (phase == 9.) return vec2(-14., 8.);
    if (phase == 10.) return vec2(-12., 11.);
    if (phase == 11.) return vec2(-7., 10.);
    if (phase == 12.) return vec2(-1., 8.);
    if (phase == 13.) return vec2(5., 7.);
    if (phase == 14.) return vec2(9., 5.);
    return vec2(12., 4.);
  }

  void drawLeg(inout vec3 col, vec2 p, vec2 hip, float phase, vec3 pants, vec3 rim) {
    vec2 ankle = ankleAt(phase);
    vec2 axis = ankle-hip;
    // Solve the forward knee from two fixed-length segments.
    vec2 knee = (ankle+hip)*.5 + normalize(vec2(-axis.y,axis.x))
      * sqrt(max(0., 256.-dot(axis,axis)*.25));
    float tilt = phase >= 8. && phase <= 12. ? -.85*sin((phase-7.)*.52)
      : phase == 15. ? .28 : 0.;
    vec2 toe = ankle + vec2(5.*cos(tilt),5.*sin(tilt));
    vec2 sole = vec2(sin(tilt),-cos(tilt));
    toe.y = max(toe.y, 2.);
    vec2 shin = mix(ankle,knee,.69);
    float cloth = min(limb(p,hip,knee,5.,2.45),limb(p,knee,ankle,2.45,1.9));
    if (cloth<0.) {
      col = p.x<knee.x ? pants*.68 : pants;
      if (cloth>-.9) col+=rim*.38;
    }
    // Buckled calf boots with a low heel and a lit leading edge.
    float boot=min(limb(p,ankle,shin,2.1,3.),limb(p,ankle,toe,2.45,1.65));
    if (boot<0.) {
      col=pants*.52;
      if (boot> -1.) col+=rim*.52;
    }
    if (limb(p,shin,shin+vec2(0.,1.),3.2,3.)<0.) col=pants*.82;
    if (abs(p.y-shin.y)<.65 && abs(p.x-shin.x)<3.) col+=rim*.57;
    if (limb(p,ankle+sole*2.,toe+sole*1.35,.85,.8)<0.) col=vec3(.09,.065,.135);
  }

  void drawArm(inout vec3 col, vec2 p, vec2 shoulder, float swing, float light) {
    float a = swing*.51-.16;
    vec2 elbow = shoulder + 10.5*vec2(sin(a),-cos(a));
    float b = swing*.49+.32;
    vec2 wrist = elbow + 9.*vec2(sin(b),-cos(b));
    float fabric = min(limb(p,shoulder,elbow,2.45,1.7),limb(p,elbow,wrist,1.8,1.22));
    if (fabric<0.) col=light*(fabric>-.84 && p.x<elbow.x
      ? vec3(.48,.49,.65) : vec3(.8,.84,.91));
    if (length(p-shoulder)<2.7) col=light*vec3(.19,.19,.29);
    vec2 hand = wrist+vec2(sin(b),-cos(b))*2.6;
    if (length(p-hand)<1.55) col=light*vec3(1.,.7,.53);
    if (limb(p,wrist,mix(wrist,hand,.6),1.95,1.6)<0.) col=vec3(.115,.09,.16);
    if (length(p-wrist)<1.15) col=light*vec3(.26,.82,.77);
  }

  // The tie follows the crown. Each section swings later than the one
  // above it, keeping the tail attached even when playback jumps.
  void ponytail(inout vec3 col, vec2 q, float beat, vec3 rim) {
    if (q.x> -5. || q.y< -25.) return;
    vec2 tie=vec2(-6.,5.);
    vec2 crest=tie+vec2(-4.,1.6+.65*sin(beat));
    vec2 bend=crest+vec2(-4.+sin(beat-.8),-6.);
    vec2 mid=bend+vec2(-2.+1.4*sin(beat-1.6),-8.);
    vec2 end=mid+vec2(-4.+2.*sin(beat-2.4),-7.+cos(beat-2.4));
    vec2 tip=end+vec2(-6.,-2.+2.7*sin(beat-3.2));
    float d=min(limb(q,tie,crest,1.4,3.1),limb(q,crest,bend,3.1,4.1));
    d=min(d,limb(q,bend,mid,4.1,3.45));
    d=min(d,limb(q,mid,end,3.45,2.1));
    d=min(d,limb(q,end,tip,2.1,.55));
    if (d<0.) {
      col=vec3(.065,.045,.115);
      if (d> -2.3) col+=rim*.15;
      if (d> -1.) col+=rim*.48;
    }
  }

  vec3 walker(vec3 col, vec2 p, float frame, vec3 lamp) {
    if (p.x< -31. || p.x>21. || p.y>71. || p.y< -2.) return col;
    if (length(p*vec2(.055,.65))<1.) col=vec3(.035,.024,.09);
    float phase = mod(frame,16.);
    float cycle = phase*.392699;
    float beat = 2.*cycle-.785398;
    float swing = -cos(cycle);
    vec2 hip = vec2(0.,32.-cos(beat));
    vec2 shoulder = hip+vec2(1.+.45*swing,17.);
    vec2 q=p-vec2(3.,round(shoulder.y)+9.);
    vec3 rim=mix(vec3(.61,.54,.84),lamp,.32);
    vec3 skin=vec3(1.,.73,.57);
    vec3 jade=vec3(.19,.92,.81);
    vec3 black=vec3(.09,.071,.14);
    vec3 silver=vec3(.90,.92,.96);

    ponytail(col,q,beat,rim);
    drawArm(col,p,shoulder,-swing,.68);
    drawLeg(col,p,hip,mod(phase+8.,16.),vec3(.125,.095,.195),rim*.63);
    drawLeg(col,p,hip,phase,vec3(.235,.195,.31),rim);

    vec2 waist=hip+vec2(.3,6.);
    if (limb(p,hip,waist,4.75,3.5)<0. && p.y>hip.y) col=skin*.87;
    // A tapered white wrap jacket, dark yoke and high collar.
    float jacket=limb(p,waist,shoulder,3.55,4.65);
    if (jacket<0. && p.y>=waist.y-.5) {
      col=mix(silver*.68,silver,step(.5,p.x));
      if (p.y>shoulder.y-.54*p.x) col=black;
      if (abs(p.y-waist.y-2.-.48*p.x)<.72) col*=.78;
      if (jacket>-.9 && p.x>1.) col+=lamp*.23;
    }
    if (limb(p,shoulder+vec2(1.,1.),shoulder+vec2(1.,6.),2.25,1.8)<0.) col=black;
    if (limb(p,shoulder+vec2(3.,-3.),waist+vec2(3.,1.),.84,.55)<0.) col=jade;

    // Belt and split sash trail the hips by different fractions of a step.
    vec2 knot=hip+vec2(-2.,2.);
    if (abs(p.y-knot.y)<1.85 && abs(p.x)<5.3) col=black;
    if (length(p-knot)<1.9) col=vec3(.41,.38,.51);
    if (limb(p,knot,knot+vec2(-6.+2.*sin(beat-1.),-10.),1.5,.72)<0.) col=vec3(.31,.28,.41);
    if (limb(p,knot,knot+vec2(-3.+2.*sin(beat-2.),-13.),1.25,.45)<0.) col=vec3(.46,.43,.55);
    drawArm(col,p,shoulder-vec2(1.6,0.),swing,1.);

    // Profile, side-swept fringe, temple highlight and jade earring.
    if (length(q*vec2(.219,.19))<1. || length(q-vec2(4.,-.8))<1.28) col=skin;
    if (length(q-vec2(3.,.65))<.94) col=black;
    if (length(q-vec2(3.,-2.5))<.78) col=vec3(.65,.24,.28);
    float hair=min(length(q-vec2(-.8,1.45))-5.75,length(q-vec2(-3.,-1.))-3.8);
    if (hair<0. && (q.x<0. || q.y>3.9-.52*q.x)) {
      col=hair> -1.1 ? rim*.94 : black;
      if (abs(q.y-4.6-.37*q.x)<.69 && q.x<1.) col=vec3(.35,.29,.45);
    }
    if (limb(q,vec2(0.,2.),vec2(.4,-3.),.9,.42)<0.) col=black;
    if (length(q-vec2(-1.,-3.5))<1.) col=jade;
    if (limb(q,vec2(-7.,3.5),vec2(-5.,6.5),.96,.96)<0.) col=jade;
    return col;
  }
`
