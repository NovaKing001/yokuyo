import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, ChevronRight, FileArchive, FileText, FileX, Search } from 'lucide-react'
import type { JimakuEntry, JimakuFile, JimakuFiles, JimakuFound } from '@shared/types'
import { Button, Dialog, Progress } from '@/components/ui'
import { fileSize, message, plural } from '@/lib/format'
import { JimakuKey } from './Key'
import { closeJimaku, tellAdded } from './open'

const kind = (e: JimakuEntry) => (e.anime ? (e.movie ? 'Anime film' : 'Anime') : e.movie ? 'Film' : 'Drama')
const names = (e: JimakuEntry) => [...new Set([e.romaji, e.english].filter(Boolean))].join(', ')
const day = (at: number) => new Date(at).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })

function Files({ list, episode, busy, onUse }: { list: JimakuFiles; episode?: number; busy: string | null; onUse: (f: JimakuFile) => void }) {
  const [all, setAll] = useState(false)
  const { files, fitting } = list
  const some = fitting > 0 && fitting < files.length
  const shown = some && !all ? files.slice(0, fitting) : files
  if (!files.length) return <p>There are no files for this title yet.</p>
  return (
    <>
      {!fitting && episode !== undefined && <p className="quiet">No file says that it is for episode {episode}. Here are all of them.{files.some((f) => f.kind === 'zip') && ' It may be inside an archive.'}</p>}
      <ul className="jm-files">
        {shown.map((f, i) => {
          const best = i === 0 && f.fits && f.kind !== 'other' && fitting > 0 && shown.length > 1
          const Icon = f.kind === 'zip' ? FileArchive : f.kind === 'other' ? FileX : FileText
          return (
            <li key={f.name}>
              <Icon size={18} aria-hidden />
              <div><span lang="ja">{f.name}</span><small>{[best && 'Best match', f.kind === 'zip' && 'Archive', f.kind === 'other' && 'Yokuyo can’t open this kind of file', fileSize(f.size), f.changed > 0 && day(f.changed)].filter(Boolean).join(', ')}</small></div>
              {f.kind !== 'other' && <Button variant={best || shown.length === 1 ? 'solid' : 'soft'} disabled={!!busy} aria-label={`Use ${f.name}`} onClick={() => onUse(f)}>{busy === f.name ? 'Fetching' : f.kind === 'zip' ? 'Open' : 'Use'}</Button>}
            </li>
          )
        })}
      </ul>
      {some && <Button variant="plain" onClick={() => setAll(!all)}>{all ? `Only episode ${episode}` : `Show all ${plural(files.length, 'file')}`}</Button>}
    </>
  )
}

/** Finds the title and the episode by itself where it can; everything it took for granted can be changed at the top. */
export function JimakuDialog({ mediaId }: { mediaId: string }) {
  const api = window.yokuyo.jimaku
  const [ready, setReady] = useState<boolean | null>(null)
  const [query, setQuery] = useState('')
  const [episode, setEpisode] = useState('')
  const [found, setFound] = useState<JimakuFound | null>(null)
  const [entry, setEntry] = useState<JimakuEntry | null>(null)
  const [files, setFiles] = useState<JimakuFiles | null>(null)
  const [zip, setZip] = useState<{ name: string; list: JimakuFiles } | null>(null)
  const [looking, setLooking] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  /** answers to an older question are dropped */
  const turn = useRef(0)
  const no = /^\d{1,4}$/.test(episode.trim()) ? Number(episode) : undefined

  const ask = useCallback(async (f: (current: () => boolean) => Promise<void>) => {
    const own = ++turn.current
    const current = () => turn.current === own
    setLooking(true)
    setError(null)
    try { await f(current) } catch (e) { if (current()) setError(message(e)) } finally { if (current()) setLooking(false) }
  }, [])
  const open = useCallback((e: JimakuEntry, ep?: number) => ask(async (current) => {
    setEntry(e)
    setFiles(null)
    setZip(null)
    const list = await api.files(mediaId, e.id, e.movie ? undefined : ep)
    if (current()) setFiles(list)
  }), [api, ask, mediaId])
  const find = useCallback(async (typed?: string, ep?: number) => {
    let next: { e: JimakuEntry; ep?: number } | undefined
    await ask(async (current) => {
      setEntry(null)
      setFiles(null)
      setZip(null)
      const f = await api.find(mediaId, typed)
      if (!current()) return
      setFound(f)
      if (typed === undefined) { setQuery(f.guess.query); setEpisode(f.guess.episode === undefined ? '' : String(f.guess.episode)) }
      const e = f.entries.find((x) => x.id === f.sure)
      if (e) next = { e, ep: typed === undefined ? f.guess.episode : ep }
    })
    if (next) await open(next.e, next.ep)
  }, [api, ask, mediaId, open])

  useEffect(() => {
    let live = true
    api.status().then((s) => { if (!live) return; setReady(s.ready); if (s.ready) void find() }, (e: unknown) => live && setError(message(e)))
    return () => { live = false; turn.current++ }
  }, [api, find])

  const use = async (f: JimakuFile) => {
    if (!entry) return
    setBusy(f.name)
    setError(null)
    try {
      const done = await api.add(mediaId, { entry: entry.id, ...(zip ? { name: zip.name, inside: f.name } : { name: f.name }), ...(no !== undefined && !entry.movie ? { episode: no } : {}) })
      if ('inside' in done) setZip({ name: f.name, list: done.inside })
      else { closeJimaku(); tellAdded(done) }
    } catch (e) { setError(message(e)) } finally { setBusy(null) }
  }
  const back = () => { if (zip) return setZip(null); turn.current++; setLooking(false); setError(null); setEntry(null); setFiles(null) }
  const list = zip?.list ?? files

  return (
    <Dialog title="Subtitles from Jimaku" onClose={closeJimaku} className="jm-dialog">
      {ready === false ? <JimakuKey done={() => { setReady(true); void find() }} /> : (
        <>
          <form className="jm-search" onSubmit={(e) => { e.preventDefault(); if (query.trim()) void find(query, no) }}>
            <label className="field"><span className="field-label">Title</span><input type="text" lang="ja" value={query} spellCheck={false} autoComplete="off" onChange={(e) => setQuery(e.target.value)} /></label>
            <label className="field jm-episode"><span className="field-label">Episode</span><input type="text" inputMode="numeric" value={episode} placeholder="Any" autoComplete="off" onChange={(e) => setEpisode(e.target.value)} /></label>
            <Button type="submit" disabled={!query.trim() || !!busy}><Search size={17} aria-hidden />Search</Button>
          </form>
          {error && <p role="alert" className="is-error">{error}</p>}
          {looking && <div className="whisper-work"><p role="status">{entry ? 'Getting the files' : 'Looking on Jimaku'}</p><Progress label="Looking on Jimaku" /></div>}
          {entry ? (
            <section className="jm-entry">
              <div className="jm-title">
                <div><h3 lang="ja">{entry.name}</h3><small>{[kind(entry), names(entry)].filter(Boolean).join(', ')}</small></div>
                {(zip || (found && found.entries.length > 0)) && <Button variant="plain" disabled={!!busy} onClick={back}><ArrowLeft size={17} aria-hidden />{zip ? 'All files' : 'Other titles'}</Button>}
              </div>
              {zip && <p className="quiet">These are in “{zip.name}”.</p>}
              {list && !looking && <Files key={zip?.name ?? ''} list={list} episode={entry.movie ? undefined : no} busy={busy} onUse={(f) => void use(f)} />}
            </section>
          ) : found && !looking && !error && (found.entries.length > 0 ? (
            <ul className="jm-entries" aria-label="Titles">
              {found.entries.map((e) => (
                <li key={e.id}><button type="button" onClick={() => void open(e, no)}><span><strong lang="ja">{e.name}</strong><small>{[kind(e), names(e)].filter(Boolean).join(', ')}</small></span><ChevronRight size={18} aria-hidden /></button></li>
              ))}
            </ul>
          ) : <p>Jimaku has nothing by this name. Try the Japanese title, or fewer words.</p>)}
        </>
      )}
    </Dialog>
  )
}
