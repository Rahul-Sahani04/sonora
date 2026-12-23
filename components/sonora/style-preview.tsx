import type { StageTheme } from './stage-canvas'

const stars = [[23, 50], [76, 24], [124, 49], [172, 20], [217, 38]]

export function StylePreview({ theme }: { theme: StageTheme }) {
  return <div className={`sample sample-${theme}`} aria-hidden>
    {theme === 'afterglow' ? <div className="sample-moon" /> :
      theme === 'vinyl' ? <div className="platter"><div className="lp-label" /><div className="spindle" /></div> :
      theme === 'polaroid' ? <div className="mini-photo" /> :
      <svg viewBox="0 0 240 80">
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
        {theme === 'ocean' && <>
          <circle cx="120" cy="36" r="15" fill="#fff5ca" />
          <path fill="#144879" d="M-80 43H320V94H-80Z" />
          <path fill="#09244e" stroke="var(--signal)" strokeWidth="2"
            d="M-80 52Q-20 40 24 51T110 54T188 52T320 48V96H-80Z" />
          <path stroke="#ffcc86" strokeWidth="2" d="M102 45h36m-29 4h23m-31 5h35m-24 6h20" />
        </>}
        {theme === 'ink' && <>
          <circle cx="141" cy="39" r="27" fill="#ff552d" />
          <path fill="#142891" d="M-120 56L30 26l24 13 19-5 42 22 48-7 29-17 36 8 27-17 125 25v70h-500Z" />
          <path fill="#080e3b" d="M-120 27L17 45l19-4 49 16 17-3 39 10 43-12 36-7 160 12v60h-500Z" />
          <path stroke="#ff774d" d="M118 66h44m-39 4h28m-20 4h21" />
        </>}
      </svg>}
  </div>
}
