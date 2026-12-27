import { useEffect, useState } from 'react'
import { Button, Dialog, Progress } from '@/components/ui'
import { fileSize } from '@/lib/format'
import { useApp } from '@/store/app'

/** Downloads the synthetic voice; the same on the sentence page and in Settings. */
export function VoiceSetup() {
  const { voice, voiceLoading, refreshVoice, fail, toast } = useApp()
  const [removing, setRemoving] = useState(false)
  useEffect(() => { void refreshVoice() }, [refreshVoice])
  const install = async () => {
    try {
      useApp.setState({ voice: await window.yokuyo.voice.install() })
      toast('The voice is ready', 'good')
    } catch (e) {
      if (!(e instanceof Error && /Cancelled$/.test(e.message))) fail(e)
      void refreshVoice()
    }
  }
  if (!voice) return <p className="quiet">Checking</p>
  if (!voice.ok) return <p>The program that runs the voice is missing from this build of Yokuyo. It works on Linux with an Intel or AMD processor.</p>
  return (
    <div className="tool">
      <div><strong>VOICEVOX Nemo</strong><span className="quiet">{voice.installed ? 'Downloaded. It runs on this computer, and what you type stays here.' : 'Five voices that run on this computer. What you type stays here.'}</span></div>
      {voice.installed ? <Button variant="plain" onClick={() => setRemoving(true)}>Remove</Button>
        : voiceLoading ? <Button variant="plain" onClick={() => window.yokuyo.voice.cancelInstall().catch(fail)}>Pause</Button>
          : <Button variant="solid" onClick={install}>{voice.partBytes ? 'Go on downloading' : 'Download'} {fileSize(voice.sizeBytes - voice.partBytes)}</Button>}
      {voiceLoading && <Progress value={voiceLoading.progress} label="Downloading the voice" />}
      {removing && (
        <Dialog title="Remove the voice?" className="dialog-small" onClose={() => setRemoving(false)} footer={
          <><Button onClick={() => setRemoving(false)}>Keep it</Button><Button variant="solid" onClick={() => { setRemoving(false); window.yokuyo.voice.remove().then((v) => useApp.setState({ voice: v }), fail) }}>Remove</Button></>
        }><p>Sentences it has said stay. For new ones you would have to download it again.</p></Dialog>
      )}
    </div>
  )
}
