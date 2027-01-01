import { useEffect, useState, type ComponentType, type ReactNode } from 'react'
import { Button, Switch } from '@/components/ui'
import type { AboutApp } from '@shared/types'
import { useApp } from '@/store/app'
import { openReleases } from './github'
import { checkNow, useUpdates } from './store'

function lastLook(at: number | undefined): string {
  if (!at) return 'Not checked yet'
  const d = new Date(at)
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  return `Checked ${d.toDateString() === new Date().toDateString() ? 'today' : d.toLocaleDateString('en-US', { month: 'long', day: 'numeric' })} at ${time}`
}

export function UpdatesSettings({ Section }: { Section: ComponentType<{ id: string; title: string; children: ReactNode }> }) {
  const { settings, set } = useApp()
  const s = useUpdates((u) => u.status)
  const [busy, setBusy] = useState(false)
  const newest = s?.news[0]
  const [about, setAbout] = useState<AboutApp | null>(null)
  useEffect(() => { window.yokuyo.about().then(setAbout, () => undefined) }, [])
  const check = async () => { setBusy(true); await checkNow(); setBusy(false) }
  return (
    <Section id="updates" title="About and updates">
      <div className="tool">
        <div><strong>Version {about?.version ?? s?.current}</strong><span className="quiet">{about && `Yokuyo on ${about.system}`}</span></div>
      </div>
      <div className="tool">
        <div><strong>{newest ? `Yokuyo ${newest.version} is here` : s?.checkedAt ? 'Yokuyo is up to date' : 'Updates'}</strong><span className="quiet">{lastLook(s?.checkedAt)}</span></div>
        <Button disabled={busy} onClick={check}>{busy ? 'Checking' : 'Check now'}</Button>
        {newest && <Button variant="solid" onClick={() => useUpdates.setState({ open: true })}>See what’s new</Button>}
      </div>
      <Switch label="Look for new versions" hint="Asks GitHub once a day while Yokuyo is open. Nothing about you is sent, and nothing is installed unless you say so." checked={settings.checkUpdates} onChange={(v) => set({ checkUpdates: v })} />
      <div className="row"><Button variant="plain" onClick={openReleases}>All versions on GitHub</Button></div>
    </Section>
  )
}
