import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, Plus } from 'lucide-react'
import { PICTURE_SITES, pictureQuery } from '@shared/pictures'
import type { PictureSite } from '@shared/types'
import { Dialog, IconButton, Segmented } from '@/components/ui'
import { useApp } from '@/store/app'
import { givePicture, type PictureWord } from './store'

export interface Picking { word: PictureWord; site: PictureSite; text: string }

/** The picture search of a site. The site itself is laid over the empty part by the main process, see main/picture-web.ts. */
export function WebPicker({ word, site: first, text, onClose }: Picking & { onClose: () => void }) {
  const place = useRef<HTMLDivElement>(null)
  const [site, setSite] = useState(first)
  const [state, setState] = useState({ loading: true, back: false })
  const [note, setNote] = useState('')
  const { settings, set } = useApp()
  const [suffix, setSuffix] = useState(settings.pictureSuffix)
  const searched = useRef(settings.pictureSuffix)
  const close = useRef(onClose)
  close.current = onClose
  useLayoutEffect(() => {
    const el = place.current!
    const api = window.yokuyo.pictures
    const at = () => { const { x, y, width, height } = el.getBoundingClientRect(); return { x, y, width, height } }
    const off = api.onWeb((e) => {
      if (e.type === 'state') setState({ loading: e.loading, back: e.back })
      else if (e.type === 'close') close.current()
      else if (e.type === 'taking') setNote('Getting the picture')
      else if (e.type === 'error') setNote(e.message)
      else void givePicture(word, { bytes: e.bytes, type: e.mime }, e.url ? { url: e.url } : undefined).then((ok) => { if (ok) close.current(); else setNote('That picture could not be opened. Try another one.') })
    })
    // The dialog has to be open before there is a place to speak of.
    const frame = requestAnimationFrame(() => { void api.openWeb({ site: first, text: pictureQuery(first, text, settings.pictureSuffix), word: word.word, at: at() }) })
    const ro = new ResizeObserver(() => void api.placeWeb(at()))
    ro.observe(el)
    const moved = () => void api.placeWeb(at())
    addEventListener('resize', moved)
    return () => { cancelAnimationFrame(frame); ro.disconnect(); removeEventListener('resize', moved); off(); void api.closeWeb() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => { if (note && note !== 'Getting the picture') { const t = setTimeout(() => setNote(''), 8000); return () => clearTimeout(t) } }, [note])
  const go = (s: PictureSite) => { setSite(s); void window.yokuyo.pictures.goWeb(s, pictureQuery(s, text, searched.current)) }
  const search = () => {
    const pictureSuffix = suffix.trim()
    if (pictureSuffix === searched.current) return
    searched.current = pictureSuffix
    void set({ pictureSuffix })
    go(site)
  }
  return (
    <Dialog title={`Pick a picture for ${word.word}`} onClose={onClose} className="picture-web">
      <div className="picture-web-bar">
        <IconButton label="Back" disabled={!state.back} onClick={() => void window.yokuyo.pictures.backWeb()}><ArrowLeft size={18} /></IconButton>
        <Segmented label="Where to look" value={site} onChange={go} options={(Object.keys(PICTURE_SITES) as PictureSite[]).map((s) => ({ value: s, label: PICTURE_SITES[s].label }))} />
        {site !== 'irasutoya' && <form className="picture-suffix" onSubmit={(e) => { e.preventDefault(); search() }}>
          <Plus size={15} aria-hidden />
          <input type="text" lang="ja" aria-label="Add to the search" title="Comes after the word in every search. Yokuyo remembers it." maxLength={60} value={suffix} placeholder="Add a word" spellCheck={false} autoComplete="off" onChange={(e) => setSuffix(e.target.value)} onBlur={search} />
        </form>}
        <p role="status">{note || (state.loading ? 'Loading' : `Right-click a picture and choose “Use for ${word.word}”. Click it first for a sharper one.`)}</p>
      </div>
      <div ref={place} className="picture-web-page" />
    </Dialog>
  )
}
