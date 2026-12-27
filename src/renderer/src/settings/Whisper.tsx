import { useEffect, useState } from 'react'
import type { ComponentType, ReactNode } from 'react'
import type { WhisperModelId } from '@shared/types'
import { Button, Dialog, Progress, Switch } from '@/components/ui'
import { fileSize } from '@/lib/format'
import { useApp } from '@/store/app'

const ABOUT: Record<WhisperModelId, [string, string]> = {
  small: ['Small', 'The quickest. A good one to start with. Uses about 0.9 GB of memory.'],
  turbo: ['Large turbo', 'Writes more exactly, with punctuation, but takes several times as long as Small.'],
  medium: ['Medium', 'Between the two in quality, and a big download. Uses about 2.1 GB of memory.'],
}

export function WhisperSettings({ Section }: { Section: ComponentType<{ id: string; title: string; children: ReactNode }> }) {
  const { settings: s, set, whisper, whisperLoading: loading, refreshWhisper, fail, toast } = useApp()
  const [removing, setRemoving] = useState<WhisperModelId | null>(null)
  useEffect(() => { void refreshWhisper() }, [refreshWhisper])
  const install = async (id: WhisperModelId) => {
    try {
      const next = await window.yokuyo.whisper.install(id)
      useApp.setState((a) => ({ whisper: next, settings: { ...a.settings, whisperModel: id } }))
      toast('Whisper is ready', 'good')
    } catch (e) {
      if (!(e instanceof Error && /Cancelled$/.test(e.message))) fail(e)
      void refreshWhisper()
    }
  }
  const use = async (id: WhisperModelId) => { await set({ whisperModel: id }); await refreshWhisper() }
  const program = async (path?: string) => { await set({ whisperPath: path }); await refreshWhisper() }
  return (
    <Section id="whisper" title="Whisper">
      <p>Whisper listens to Japanese on this computer. It writes subtitles for recordings that have none, times each word, and shows what it heard in your takes. Nothing you say leaves your computer.</p>
      <ul className="models">
        {whisper?.models.map((m) => {
          const [name, about] = ABOUT[m.id]
          const busy = loading?.model === m.id
          const active = whisper.active === m.id
          return (
            <li key={m.id} className="tool">
              <div><strong>{name}{active && <span className="model-active">In use</span>}</strong><span className="quiet">{about}</span></div>
              {m.installed ? (
                <>
                  {!active && <Button onClick={() => use(m.id)}>Use this one</Button>}
                  <Button variant="plain" onClick={() => setRemoving(m.id)}>Remove</Button>
                </>
              ) : busy ? <Button variant="plain" onClick={() => window.yokuyo.whisper.cancelInstall().catch(fail)}>Pause</Button>
                : <Button variant={m.id === 'small' && !whisper.active ? 'solid' : 'soft'} disabled={!!loading} onClick={() => install(m.id)}>{m.partBytes ? 'Go on downloading' : 'Download'} {fileSize(m.sizeBytes - m.partBytes)}</Button>}
              {busy && <Progress value={loading.progress} label={`Downloading ${name}`} />}
            </li>
          )
        })}
      </ul>
      <Switch label="Show what Whisper heard in my takes" hint="Appears next to your score a few seconds after it, so you notice when you said other words. It never changes the score." checked={s.checkWords} disabled={!whisper?.active} onChange={(v) => set({ checkWords: v })} />
      <div className="tool">
        <div><strong>whisper.cpp</strong><span className="quiet">{!whisper ? 'Checking' : !whisper.ok ? 'This program can’t be started. Choose a whisper-cli program.' : whisper.custom ? 'Your own choice' : 'Comes with Yokuyo. Choose your own build if you have one that uses your graphics card.'}</span></div>
        {s.whisperPath ? <Button variant="plain" onClick={() => program()}>Use the default</Button>
          : <Button variant="plain" onClick={async () => { try { const p = await window.yokuyo.dialogs.pickExecutable(); if (p) await program(p) } catch (e) { fail(e) } }}>Choose another</Button>}
      </div>
      {removing && (
        <Dialog title="Remove this model?" className="dialog-small" onClose={() => setRemoving(null)} footer={
          <><Button onClick={() => setRemoving(null)}>Keep it</Button><Button variant="solid" onClick={() => { const id = removing; setRemoving(null); window.yokuyo.whisper.remove(id).then((next) => useApp.setState({ whisper: next }), fail) }}>Remove</Button></>
        }><p>Subtitles it has written stay. To use it again you would have to download it again.</p></Dialog>
      )}
    </Section>
  )
}
