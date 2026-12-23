import { useRef, useState } from 'react'
import { Check, Plus, Trash2, Upload } from 'lucide-react'
import { themeOptions, type StageSettings } from '@/lib/playback/stage-settings'
import { alignments, animations, cases, defaults, effects, faces, family, sceneFaces, styles, typeFor, type Typography } from '@/lib/playback/typography'
import type { useLocalFonts } from './local-fonts'

export interface TypeProps {
  fonts: ReturnType<typeof useLocalFonts>
  sample: string
  settings: StageSettings
  onChange: (next: StageSettings) => void
}

export function TypographyPanel({ fonts, sample, settings, onChange }: TypeProps) {
  const [name, setName] = useState('')
  const [message, setMessage] = useState('')
  const latest = useRef({ settings, onChange })
  latest.current = { settings, onChange }
  const [busy, setBusy] = useState(false)
  const upload = useRef<HTMLInputElement>(null)
  const { theme, presets } = settings
  const value = typeFor(settings)
  const mode = themeOptions.find(o => o.id === theme)!.label
  const auto = sceneFaces[theme]
  const current = value.face === 'auto' ? auto : value.face
  const choices = [...Object.entries(faces).map(([id, [name]]) => ({ id, name })), ...fonts.list]
  function apply(patch: Partial<Typography>, notice = '') {
    const state = latest.current.settings
    latest.current.onChange({ ...state, typography: { ...state.typography, [theme]: { ...value, ...patch } } })
    setMessage(notice)
  }
  function select(key: keyof Typography, title: string, options: readonly string[]) {
    return <label>{title}<select value={value[key]} onChange={e => apply({ [key]: e.target.value })}>
      {options.map(item => <option key={item}>{item}</option>)}
    </select></label>
  }
  function slider(key: 'scale' | 'weight' | 'tracking' | 'leading' | 'width' | 'slant',
    label: string, min: number, max: number, step: number, suffix = '') {
    const display = !value[key] && (key === 'weight' || key === 'leading') ? 'Auto'
      : Math.round(value[key] * (key === 'scale' ? 100 : 1)) + suffix
    return <label className="controls-slider-label">
      <span className="controls-row-label">{label}<span className="controls-value">{display}</span></span>
      <input aria-label={label} type="range" value={key === 'leading' && !value.leading ? 85 : value[key]}
        aria-valuetext={display} min={min} max={max} step={step}
        onChange={e => apply({ [key]: key === 'leading' && e.target.valueAsNumber === 85 ? 0 : e.target.valueAsNumber })} />
    </label>
  }
  async function removeFont(id: string) {
    setBusy(true)
    if (await fonts.remove(id)) {
      const clear = (v: Typography) => ({ ...v, face: v.face === id ? 'auto' : v.face,
        emphasis: v.emphasis === id ? 'auto' : v.emphasis })
      const state = latest.current.settings
      latest.current.onChange({ ...state, typography: Object.fromEntries(Object.entries(state.typography).map(([k,v]) => [k, clear(v)])),
        presets: state.presets.map(p => ({ ...p, value: clear(p.value) })) })
      setMessage('Font removed. Affected styles now use Auto.')
    }
    setBusy(false)
  }
  return <div className="type-panel">
    <div className="controls-row-label">
      <strong>{mode}</strong>
      <button type="button" onClick={() => apply(defaults, 'Restored ' + mode + ' typography.')}>Reset typography</button>
    </div>
    <div className="type-proof" dir="auto" aria-hidden>{sample}</div>
    <label>Typeface
      <select value={value.face} onChange={e => apply({ face: e.target.value })}>
        <option value="auto">Auto · {faces[auto][0]}</option>
        {choices.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
      </select>
    </label>
    {slider('scale', 'Size', .7, 1.4, .05, '%')}
    {slider('weight', 'Weight', 0, 900, 100)}
    <details className="font-browser">
      <summary>Preview all fonts ({choices.length})</summary>
    <div className="type-library" role="group" aria-label="Font previews">
      {choices.map(f => <button type="button" key={f.id} aria-pressed={value.face === f.id}
        aria-label={f.name} onClick={() => apply({ face: f.id })}>
        <span style={{ fontFamily: family(f.id) }} dir="auto">{sample}</span>
        <small>{f.name}</small>
      </button>)}
    </div>
    </details>
    <input ref={upload} hidden type="file" accept=".ttf,.otf,.woff2" aria-label="Local font file"
      onChange={async e => {
        const file = e.target.files?.[0]
        e.target.value = ''
        if (!file) return
        setBusy(true)
        const id = await fonts.add(file)
        if (id) apply({ face: id }, 'Imported on this device.')
        setBusy(false)
      }} />
    <div className="type-actions">
      <button type="button" disabled={busy} onClick={() => upload.current?.click()}><Upload size={14}/> Import font</button>
      {current.startsWith('local-') && <button type="button" disabled={busy} onClick={() => removeFont(current)}>
        <Trash2 size={14}/> Remove font</button>}
    </div>
    {fonts.error && <div role="alert">{fonts.error}</div>}
    <label>Emphasis font
      <select value={value.emphasis} onChange={e => apply({ emphasis: e.target.value })}>
        <option value="auto">Auto</option>
        {choices.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
      </select>
    </label>
    <small>Available weights depend on the font. Roboto Flex also supports width and slant.</small>
    {current === 'flex' && <>
      {slider('width', 'Width', 60, 140, 5, '%')}
      {slider('slant', 'Slant', 0, 10, 1, '°')}
    </>}
    {slider('tracking', 'Letter spacing', -4, 12, 1, '%')}
    {slider('leading', 'Line height', 85, 160, 5, '%')}
    <div className="type-grid">
      {select('style', 'Style', styles)}
      {select('casing', 'Case', cases)}
      {select('align', 'Alignment', alignments)}
      {select('effect', 'Effect', effects)}
    </div>
    {select('animation', 'Word animation', animations)}
    <div role="status">{message}</div>
    <button className="type-apply" type="button" onClick={() => {
      onChange({ ...settings, typography: Object.fromEntries(themeOptions.map(o => [o.id, value])) })
      setMessage('Applied to all modes. Auto follows each scene.')
    }}>Apply to all modes</button>
    <form onSubmit={e => {
      e.preventDefault()
      if (!name.trim()) return
      onChange({ ...settings, presets: [...presets.filter(p => p.name !== name.trim()), { name: name.trim(), value }] })
      setMessage('Saved ' + name.trim() + '.')
      setName('')
    }}>
      <label>Presets
        <span className="type-actions">
          <input placeholder="Preset name" maxLength={40} aria-label="Preset name" value={name}
            onChange={e => setName(e.target.value)} />
          <button disabled={!name.trim()}><Plus size={14}/>{presets.some(p => p.name === name.trim()) ? 'Replace' : 'Save'}</button>
        </span>
      </label>
    </form>
    {presets.map(p => <div className="type-actions" key={p.name}>
      <button type="button" onClick={() => apply(p.value, 'Applied ' + p.name + '.')}>
        {JSON.stringify(value) === JSON.stringify(p.value) && <Check size={14}/>}{p.name}
      </button>
      <button type="button" aria-label={'Delete ' + p.name} onClick={() => {
        onChange({ ...settings, presets: presets.filter(item => item !== p) })
        setMessage('Deleted ' + p.name + '.')
      }}><Trash2 size={14}/></button>
    </div>)}
  </div>
}
