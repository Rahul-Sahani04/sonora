import type { StageTheme } from './stage-canvas'
import type { Palette } from '@/lib/playback/afterglow-palette'

const stars = [[23, 50], [76, 24], [124, 49], [172, 20], [217, 38]]

export function StylePreview({ theme, colors }: { theme: StageTheme; colors?: Palette }) {
  return <div className={`sample sample-${theme}`} aria-hidden
    style={theme === 'ink' && colors ? { backgroundColor: colors[0] } : undefined}>
    {theme === 'afterglow' ? <div className="sample-moon" /> :
      theme === 'vinyl' ? <div className="platter"><div className="lp-label" /><div className="spindle" /></div> :
      theme === 'polaroid' ? <div className="mini-photo" /> :
      <svg viewBox="0 0 240 80">
        {theme === 'koi' && <>
          <g fill="none" stroke="#b1e3c5" strokeOpacity=".45">
            <ellipse cx="82" cy="42" rx="61" ry="33" />
            <ellipse cx="82" cy="42" rx="74" ry="40" />
          </g>
          <g transform="translate(12 -4) rotate(-9 110 40)">
            <path fill="#f7e4c5" d="M80 40Q67 20 93 12L99 40M80 54Q90 80 110 66L100 50M153 42Q171 14 199 22L181 31 192 42Q171 38 153 46"/>
            <path fill="#ffefd6" d="M46 54C46 34 86 23 117 32S150 40 172 28C143 71 46 80 46 54"/>
            <path fill="#ef4723" d="M51 47Q60 33 73 37T78 53Q61 60 51 47M91 30L111 31 104 42 127 53 108 60 89 49 96 39ZM132 36L151 37 142 48 127 45Z"/>
            <circle fill="#322c24" cx="60" cy="59" r="3" />
          </g>
        </>}
        {theme === 'constellation' && <>
          <polyline points={stars.join(' ')} fill="none" stroke="#ffe3bb" />
          {stars.map(([x, y], i) =>
            <path key={x} transform={`translate(${x} ${y}) scale(${i === 2 ? 1.3 : .68})`}
              d="M0 -11Q1 -1 10 0Q1 1 0 11Q-1 1 -10 0Q-1 -1 0 -11" fill="currentColor" />)}
        </>}
        {theme === 'thread' && <>
          <path fill="#616377" d="M70 13h43a14 14 0 0 1 0 28H70q-6 0-8-2l-10 2 5-8a14 14 0 0 1 13-20" />
          <path fill="#338cff" d="M124 34h46a14 14 0 0 1 13 20l5 8-10-2q-2 2-8 2h-46a14 14 0 0 1 0-28" />
          {[79,91,103].map(x => <circle key={x} cx={x} cy="27" r="3" fill="#fff" />)}
          <rect x="125" y="46" width="43" height="4" rx="2" fill="#daeaff" />
        </>}
        {theme === 'kinetic' &&
          <text x="120" y="58" textAnchor="middle" transform="rotate(-8 120 40)" fill="currentColor"
            fontSize="62" fontWeight="900" letterSpacing="-5">Aa</text>}
        {theme === 'ride' && <g shapeRendering="crispEdges">
          <circle cx="171" cy="24" r="14" fill="#ffe7be" />
          <path fill="#443264" d="M-120 48H14V35H31V47H47V30H73V44H99V38H120V52H140V45H178V39H210V45H360V90H-120Z" />
          <path fill="#141032" d="M-120 55H32V48H63V60H84V44H108V54H130V62H162V48H188V55H222V42H360V90H-120Z" />
          <path stroke="#ffd498" strokeWidth="4" strokeDasharray="5 4" d="M36 54h23m29-4h18m-18 8h12m66-4h16m-53 14h28" />
        </g>}
        {theme === 'aurora' && <>
          <defs>
            <linearGradient id="curtain" x2="0" y2="1">
              <stop stopColor={colors?.[0]} stopOpacity="0" />
              <stop offset="1" stopColor={colors?.[1]} />
            </linearGradient>
          </defs>
          <path fill="url(#curtain)" d="M-120-24H360V35Q188 0 122 41T-120 8Z" />
          <path fill="url(#curtain)" d="M-120-24H360V18Q180 89 113 36T-120 20Z" />
          <path fill="#081224" d="M-120 66L55 45l48 22 26-13 18 7 40-20 173 20v49H-120Z" />
        </>}
        {theme === 'ocean' && <>
          <circle cx="120" cy="36" r="15" fill="#fff5ca" />
          <path fill="#144879" d="M-80 43H320V94H-80Z" />
          <path fill="#09244e" stroke="var(--signal)" strokeWidth="2"
            d="M-80 52Q-20 40 24 51T110 54T188 52T320 48V96H-80Z" />
          <path stroke="#ffcc86" strokeWidth="2" d="M102 45h36m-29 4h23m-31 5h35m-24 6h20" />
        </>}
        {theme === 'ink' && <>
          <circle cx="141" cy="39" r="27" fill={colors?.[1]} />
          <path fill="#142891" d="M-120 56L30 26l24 13 19-5 42 22 48-7 29-17 36 8 27-17 125 25v70h-500Z" />
          <path fill="#080e3b" d="M-120 27L17 45l19-4 49 16 17-3 39 10 43-12 36-7 160 12v60h-500Z" />
          <path stroke="#ff774d" d="M118 66h44m-39 4h28m-20 4h21" />
        </>}
      </svg>}
  </div>
}
