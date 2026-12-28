import { TriangleAlert } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { ComponentType, ReactNode } from 'react'
import type { WhisperGpu, WhisperModelId } from '@shared/types'
import { Button, Dialog, Progress, Switch } from '@/components/ui'
import { fileSize } from '@/lib/format'
import { useApp } from '@/store/app'

const ABOUT: Record<WhisperModelId, [string, string]> = {
  small: ['Small', 'The quickest. A good one to start with. Uses about 0.9 GB of memory.'],
  turbo: ['Large turbo', 'Writes more exactly, with punctuation, but takes several times as long as Small.'],
  medium: ['Medium', 'Between the two in quality, and a big download. Uses about 2.1 GB of memory.'],
}

function gpuHint(gpu?: WhisperGpu): string {
  switch (gpu?.state) {
    case 'on': return `Whisper runs on your ${gpu.name}. That is much faster than your processor.`
    case 'off': return `Recommended: your ${gpu.name} would make Whisper much faster than your processor does.`
    default: return 'Recommended. With a graphics card, Whisper is much faster.'
  }
}

/** Where Whisper is asked for subtitles, and in its settings. */
export function PhraseSwitch() {
  const { settings: s, set } = useApp()
  return <Switch label="Cut long lines into natural phrases" hint="Goes by the grammar and by the pauses in the voice, once Whisper is done." checked={s.whisperPhrases} onChange={(v) => set({ whisperPhrases: v })} />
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
  const useGpu = async (on: boolean) => { await set({ whisperGpu: on }); await refreshWhisper() }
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
      <Switch label="Use the graphics card (GPU)" hint={gpuHint(whisper?.gpu)} checked={s.whisperGpu} onChange={useGpu} />
      {whisper?.gpu?.state === 'none' && (
        <p className="notice" role="note"><TriangleAlert size={18} aria-hidden /><span><strong>No graphics card that Whisper can use.</strong> It works on your processor instead, which can take many times as long. A GPU with Vulkan drivers is recommended. Without one, Small is the best choice.</span></p>
      )}
      {whisper?.gpu?.state === 'failed' && (
        <p className="notice" role="note"><TriangleAlert size={18} aria-hidden /><span><strong>Your {whisper.gpu.name} couldn’t run Whisper.</strong> Its memory may be full. Whisper uses your processor until you restart Yokuyo, or turn this off and on again.</span></p>
      )}
      <PhraseSwitch />
      <Switch label="Show what Whisper heard in my takes" hint="Appears next to your score a few seconds after it, so you notice when you said other words. It never changes the score." checked={s.checkWords} disabled={!whisper?.active} onChange={(v) => set({ checkWords: v })} />
      <div className="tool">
        <div><strong>whisper.cpp</strong><span className="quiet">{!whisper ? 'Checking' : !whisper.ok ? 'This program can’t be started. Choose a whisper-cli program.' : whisper.custom ? 'Your own choice' : 'Comes with Yokuyo. You can choose your own build.'}</span></div>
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
