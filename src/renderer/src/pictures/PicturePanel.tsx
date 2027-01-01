import { useEffect, useRef, useState } from 'react'
import { ClipboardPaste, Film, FolderOpen, ImageOff, Search, Trash2 } from 'lucide-react'
import { PICTURE_SITES } from '@shared/pictures'
import type { FoundPicture, PictureSite, WordPicture } from '@shared/types'
import { Button } from '@/components/ui'
import { mainKey } from '@/lib/system'
import { message } from '@/lib/format'
import { useApp } from '@/store/app'
import { dropPicture, givePicture, notThisPicture, type PictureWord } from './store'
import { frameOf, videoHere } from './shrink'

export type PictureStep = 'menu' | 'search'
interface Props {
  word: PictureWord
  /** the English one, to search by */
  meaning?: string
  had?: WordPicture
  /** it shows one that was found by itself */
  auto?: boolean
  step: PictureStep
  onStep: (s: PictureStep) => void
  onDone: () => void
  /** opens the picture search of a site */
  onWeb: (site: PictureSite, text: string) => void
}

/** Where the picture of a word can come from. */
export function PicturePanel(p: Props) {
  return <div className="picture-panel" data-no-scan>{p.step === 'search' ? <PictureSearch {...p} /> : <Menu {...p} />}</div>
}

function Menu({ word, had, auto, onStep, onDone }: Props) {
  const { toast, fail } = useApp.getState()
  const file = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const run = async (f: () => Promise<boolean>) => {
    if (busy) return
    setBusy(true)
    try { if (await f()) return onDone() } catch (e) { fail(e) }
    setBusy(false)
  }
  const paste = () => run(async () => {
    const got = await window.yokuyo.pictures.clipboard()
    if (!got) toast('The clipboard has no picture. Copy one first, then press this again.')
    return !!got && givePicture(word, got)
  })
  const video = videoHere()
  return (
    <>
      <div className="picture-menu" role="group" aria-label={`Picture of ${word.word}`}>
        <button type="button" disabled={busy} onClick={() => void paste()}><ClipboardPaste size={17} aria-hidden />Paste a picture<kbd>{mainKey()}V</kbd></button>
        <button type="button" disabled={busy} onClick={() => onStep('search')}><Search size={17} aria-hidden />Search for a picture</button>
        {video && <button type="button" disabled={busy} onClick={() => void run(async () => givePicture(word, { bytes: await frameOf(video), type: 'image/jpeg' }))}><Film size={17} aria-hidden />Use this moment of the video</button>}
        <button type="button" disabled={busy} onClick={() => file.current?.click()}><FolderOpen size={17} aria-hidden />Choose a file</button>
        {had && <button type="button" disabled={busy} onClick={() => void run(async () => { await dropPicture(word, had); return true })}><Trash2 size={17} aria-hidden />Remove the picture</button>}
        {auto && !had && <button type="button" disabled={busy} onClick={() => void run(async () => { await notThisPicture(word); return true })}><ImageOff size={17} aria-hidden />Not this picture, and no other by itself</button>}
      </div>
      <p className="picture-drop">or drop a picture here</p>
      <input ref={file} type="file" accept="image/*" hidden onChange={(e) => { const [f] = e.target.files ?? []; e.target.value = ''; if (f) void run(() => givePicture(word, f)) }} />
    </>
  )
}

function PictureSearch({ word, meaning, onDone, onWeb }: Props) {
  const [text, setText] = useState(word.word)
  const [asked, setAsked] = useState(word.word)
  const [found, setFound] = useState<FoundPicture[] | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  useEffect(() => {
    let live = true
    setFound(null)
    setError('')
    window.yokuyo.pictures.search(asked, asked === word.word ? meaning : undefined).then((f) => { if (live) setFound(f) }, (e) => { if (live) setError(message(e)) })
    return () => { live = false }
  }, [asked, word.word, meaning])
  const use = async (f: FoundPicture) => {
    if (busy) return
    setBusy(f.large)
    try { if (await givePicture(word, await window.yokuyo.pictures.fetch(f.large), f.from)) return onDone() } catch (e) { useApp.getState().fail(e) }
    setBusy('')
  }
  return (
    <>
      <form className="picture-query" role="search" onSubmit={(e) => { e.preventDefault(); if (text.trim()) setAsked(text.trim()) }}>
        <Search size={16} aria-hidden /><input type="text" autoFocus aria-label="Search for a picture" spellCheck={false} maxLength={100} value={text} onChange={(e) => setText(e.target.value)} />
      </form>
      {error ? <p className="quiet" role="alert">{error}</p> : !found ? <p className="quiet" role="status">Looking for pictures</p> : !found.length ? <p className="quiet">Wikimedia Commons has no pictures called that. Try another word, or one of the sites below.</p> : (
        <div className="picture-grid">
          {found.map((f) => <button key={f.large} type="button" aria-label={f.from.title || 'Picture'} data-tip={[f.from.title, f.from.license].filter(Boolean).join(', ')} data-busy={busy === f.large || undefined} disabled={!!busy} onClick={() => void use(f)}><img src={f.thumb} alt="" draggable={false} /></button>)}
        </div>
      )}
      <div className="picture-more">
        {!!found?.length && <span className="quiet">Free pictures from Wikimedia Commons</span>}
        <span>{(Object.keys(PICTURE_SITES) as PictureSite[]).map((s) => <Button key={s} onClick={() => onWeb(s, text.trim() || word.word)}>{PICTURE_SITES[s].label}</Button>)}</span>
      </div>
    </>
  )
}
