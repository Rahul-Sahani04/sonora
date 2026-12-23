'use client'

import { useEffect, useState } from 'react'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { Activity, Download, Trash2 } from 'lucide-react'
import './lyric-diagnostics.css'

type Attempt = { provider: string; result: string; ms: number }
type Action = 'check_providers' | 'export_diagnostics' | 'clear_diagnostics'

export function LyricDiagnostics() {
  const [desktop, setDesktop] = useState(false)
  const [pending, setPending] = useState<Action>()
  const [results, setResults] = useState<Attempt[]>([])
  const [notice, setNotice] = useState('')
  const [confirmClear, setConfirmClear] = useState(false)
  useEffect(() => setDesktop(isTauri()), [])

  async function run(action: Action) {
    setPending(action)
    setNotice('')
    setConfirmClear(false)
    try {
      if (action === 'check_providers') {
        setResults([])
        setResults(await invoke<Attempt[]>(action))
      } else if (action === 'export_diagnostics') {
        const filename = await invoke<string>(action)
        setNotice('Saved in Downloads as ' + filename)
      } else {
        await invoke(action)
        setResults([])
        setNotice('History cleared. Exported files are unchanged.')
      }
    } catch (error) {
      setNotice(typeof error === 'string' ? error : 'Could not complete the request.')
    } finally {
      setPending(undefined)
    }
  }

  if (!desktop) return null
  return <details className="lyric-diagnostics">
    <summary>Lyrics diagnostics</summary>
    <p>Play the affected song and wait for the result. Sonora keeps the last 100 lookups and checks on this device, without song names or lyrics.</p>
    <div className="diagnostic-actions">
      <button type="button" disabled={!!pending} onClick={() => run('check_providers')}>
        <Activity size={15} aria-hidden />{pending === 'check_providers' ? 'Checking…' : 'Check providers'}
      </button>
      <button type="button" disabled={!!pending} onClick={() => run('export_diagnostics')}>
        <Download size={15} aria-hidden />Export report
      </button>
    </div>
    <div role="status">
      {results.length > 0 && <>
        <ul>{results.map(({provider, result, ms}) => <li key={provider}>
          <strong>{provider}</strong><span>{result}</span><span>{ms} ms</span>
        </li>)}</ul>
        <p>HTTP means a server replied. Some providers reject test requests. The report also shows what happened during actual song lookups.</p>
      </>}
      {notice && <p>{notice}</p>}
    </div>
    <p>The JSON report includes timestamps, platform, app version, provider results and timings. Nothing is uploaded automatically.</p>
    <div className="diagnostic-actions">
      <button type="button" disabled={!!pending}
        onClick={() => confirmClear ? run('clear_diagnostics') : setConfirmClear(true)}>
        <Trash2 size={14} aria-hidden />{confirmClear ? 'Confirm clear' : 'Clear history'}
      </button>
      {confirmClear && <button type="button" onClick={() => setConfirmClear(false)}>Cancel</button>}
    </div>
  </details>
}
