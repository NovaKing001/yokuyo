import { useState } from 'react'
import type { JimakuStatus } from '@shared/types'
import { Button } from '@/components/ui'
import { message } from '@/lib/format'

export function JimakuKey({ done }: { done: (s: JimakuStatus) => void }) {
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const save = async () => {
    setBusy(true)
    setError(null)
    try { done(await window.yokuyo.jimaku.setKey(key)) } catch (e) { setError(message(e)); setBusy(false) }
  }
  return (
    <form className="jf-form" onSubmit={(e) => { e.preventDefault(); void save() }}>
      <p>Jimaku needs a free account. Sign up, generate an API key on your account page there, and paste it here.</p>
      <Button onClick={() => void window.yokuyo.openExternal('https://jimaku.cc/account')}>Open jimaku.cc</Button>
      <label className="field"><span className="field-label">API key</span><input type="password" value={key} autoComplete="off" spellCheck={false} data-autofocus onChange={(e) => setKey(e.target.value)} /></label>
      {error && <p role="alert" className="is-error">{error}</p>}
      <div className="row"><Button type="submit" variant="solid" disabled={busy || !key.trim()}>{busy ? 'Checking the key' : 'Save the key'}</Button></div>
    </form>
  )
}
