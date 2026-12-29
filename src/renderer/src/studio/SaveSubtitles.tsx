import { useState } from 'react'
import { Download } from 'lucide-react'
import { Button } from '@/components/ui'
import { useApp } from '@/store/app'

/** Saves a track as it is on screen: split, joined and corrected lines, and the timing. */
export function SaveSubtitles({ mediaId, trackId, disabled }: { mediaId: string; trackId: string; disabled?: boolean }) {
  const { fail, toast } = useApp()
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true)
    try {
      const path = await window.yokuyo.subtitles.saveFile(mediaId, trackId)
      if (path) toast(`Saved “${path.split(/[\\/]/).pop()}”`, 'good', { label: 'Show in folder', run: () => { window.yokuyo.subtitles.showFile(path).catch(fail) } })
    } catch (e) { fail(e) } finally { setBusy(false) }
  }
  return <Button disabled={disabled || busy} onClick={save}><Download size={17} aria-hidden />Save as .srt file</Button>
}
