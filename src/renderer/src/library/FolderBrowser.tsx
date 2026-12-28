import { useEffect, useMemo, useState } from 'react'
import { Captions, FileAudio, FileVideo, FolderOpen, Search } from 'lucide-react'
import type { FolderEntry } from '@shared/types'
import { Button, Dialog } from '@/components/ui'
import { useApp } from '@/store/app'
import { fileSize, message, plural } from '@/lib/format'

export function FolderBrowser({ dir, onClose, onChangeDir }: { dir: string; onClose: () => void; onChangeDir: () => void }) {
  const { go, fail, toast } = useApp()
  const [entries, setEntries] = useState<FolderEntry[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [query, setQuery] = useState('')
  useEffect(() => {
    let live = true
    setEntries(null)
    setError(null)
    setPicked(new Set())
    window.yokuyo.library.scanFolder(dir).then((e) => live && setEntries(e), (e: unknown) => live && setError(message(e)))
    return () => { live = false }
  }, [dir])
  const shown = useMemo(() => (entries ?? []).filter((e) => e.name.toLowerCase().includes(query.trim().toLowerCase())), [entries, query])
  const fresh = shown.filter((e) => !e.mediaId)
  const allPicked = fresh.length > 0 && fresh.every((e) => picked.has(e.path))
  const add = async () => {
    try {
      await window.yokuyo.library.importLocal([...picked])
      toast(`Adding ${plural(picked.size, 'file')} to your library`)
      onClose()
    } catch (e) { fail(e) }
  }
  return (
    <Dialog title="Choose what to practice with" onClose={onClose} className="folder-dialog" footer={
      <>
        <Button onClick={onChangeDir}><FolderOpen size={17} aria-hidden />Another folder</Button>
        <Button variant="solid" disabled={!picked.size} onClick={add}>{picked.size ? `Add ${plural(picked.size, 'file')}` : 'Add to library'}</Button>
      </>
    }>
      <p className="quiet folder-path" title={dir}>{dir}</p>
      {error && <p role="alert">{error}</p>}
      {!entries && !error && <p className="quiet" role="status">Looking for videos and audio</p>}
      {entries && !entries.length && <p>There are no video or audio files in this folder. Try another one.</p>}
      {entries && entries.length > 0 && (
        <>
          <div className="row folder-tools">
            <label className="search"><Search size={16} aria-hidden /><span className="sr-only">Search this folder</span><input type="search" placeholder="Search this folder" value={query} onChange={(e) => setQuery(e.target.value)} /></label>
            {fresh.length > 0 && <Button variant="plain" onClick={() => setPicked(new Set(allPicked ? [] : fresh.map((e) => e.path)))}>{allPicked ? 'Select none' : 'Select all'}</Button>}
          </div>
          <ul className="folder-list">
            {shown.map((e) => (
              <li key={e.path}>
                <label className="check">
                  <input type="checkbox" disabled={!!e.mediaId} checked={!!e.mediaId || picked.has(e.path)} onChange={() => {
                    const next = new Set(picked)
                    if (!next.delete(e.path)) next.add(e.path)
                    setPicked(next)
                  }} />
                  {e.kind === 'video' ? <FileVideo size={18} aria-label="Video" /> : <FileAudio size={18} aria-label="Audio" />}
                  <span lang="ja" className="folder-name">{e.name}</span>
                </label>
                {e.sidecarSubtitles.length > 0 && <span className="sub-badge" data-tip={e.sidecarSubtitles.map((s) => s.split(/[\\/]/).pop()).join(', ')}><Captions size={14} aria-hidden />Subtitles</span>}
                {e.mediaId ? <Button variant="plain" onClick={() => go({ name: 'studio', mediaId: e.mediaId! })}>Open</Button> : <span className="time">{fileSize(e.sizeBytes)}</span>}
              </li>
            ))}
          </ul>
          {!shown.length && <p className="quiet">No file name matches.</p>}
        </>
      )}
    </Dialog>
  )
}
