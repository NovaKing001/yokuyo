import { useEffect, useState } from 'react'
import type { ComponentType, ReactNode } from 'react'
import { partOn, switchPart } from '@shared/parts'
import type { JimakuStatus } from '@shared/types'
import { Button, Switch } from '@/components/ui'
import { JimakuKey } from '@/jimaku/Key'
import { useApp } from '@/store/app'

export function JimakuSettings({ Section }: { Section: ComponentType<{ id: string; title: string; children: ReactNode }> }) {
  const { settings: s, set, fail } = useApp()
  const on = partOn(s, 'jimaku')
  const [status, setStatus] = useState<JimakuStatus | null>(null)
  useEffect(() => {
    window.yokuyo.jimaku.status().then(setStatus, fail)
    return window.yokuyo.jimaku.onChange(setStatus)
  }, [fail])
  return (
    <Section id="jimaku" title="Jimaku">
      <Switch label="Find subtitles on Jimaku" hint="Adds a button under Subtitles, in Watch and in Practice. It looks for Japanese subtitles for the anime or drama you have open. Only its title and episode are sent." checked={on} onChange={(v) => set(switchPart(useApp.getState().settings, 'jimaku', v))} />
      {on && status && (status.ready ? (
        <>
          <Switch label="Get them by itself" hint="When you open an episode or film without Japanese subtitles, from a file or Jellyfin, and Jimaku surely has it" checked={s.jimakuAuto} onChange={(v) => set({ jimakuAuto: v })} />
          <div className="tool">
            <div><strong>API key</strong><span className="quiet">{status.locked ? 'Saved, and encrypted with the password store of your desktop.' : 'Saved in a file that only your user account can read. It isn’t encrypted, because no password store such as GNOME Keyring or KWallet is running.'}</span></div>
            <Button variant="plain" onClick={() => window.yokuyo.jimaku.forgetKey().then(setStatus, fail)}>Remove</Button>
          </div>
        </>
      ) : <JimakuKey done={setStatus} />)}
    </Section>
  )
}
