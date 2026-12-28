import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, Check, Search, Tv } from 'lucide-react'
import type { JellyfinEntry, JellyfinHome, JellyfinPage as Listing, JellyfinStatus } from '@shared/types'
import { Button, IconButton, Progress } from '@/components/ui'
import { message, plural } from '@/lib/format'
import { useApp } from '@/store/app'

/** What the server showed last, so that coming back from a video is instant. */
let lastHome: JellyfinHome | null = null
type Path = { id: string; title: string }[]

function Tile({ entry, busy, open }: { entry: JellyfinEntry; busy: boolean; open: (e: JellyfinEntry) => void }) {
  const [broken, setBroken] = useState(false)
  return (
    <li className={`jf-tile ${entry.wide ? 'is-wide' : ''}`}>
      <button type="button" disabled={busy} onClick={() => open(entry)}>
        <span className="jf-picture">
          {entry.imageUrl && !broken ? <img src={entry.imageUrl} alt="" loading="lazy" onError={() => setBroken(true)} /> : <Tv size={30} aria-hidden />}
          {entry.watched && <span className="jf-watched" role="img" aria-label="Watched"><Check size={15} strokeWidth={3} /></span>}
          {!!entry.progress && <span className="continue-bar" aria-hidden><span style={{ width: `${entry.progress * 100}%` }} /></span>}
        </span>
        <strong lang="ja">{entry.title}</strong>
        {entry.about && <span className="quiet">{entry.about}</span>}
      </button>
    </li>
  )
}
function Shelf({ title, entries, ...rest }: { title: string; entries: JellyfinEntry[]; busy: boolean; open: (e: JellyfinEntry) => void }) {
  if (!entries.length) return null
  return <section aria-label={title}><h2>{title}</h2><ul className={`jf-grid ${entries[0].wide ? 'is-wide' : ''}`}>{entries.map((e) => <Tile key={e.id} entry={e} {...rest} />)}</ul></section>
}

/** The learner's own server: what was begun, what comes next, and everything else. */
export function JellyfinPage({ path = [] }: { path?: Path }) {
  const { go, fail, settings } = useApp()
  const [status, setStatus] = useState<JellyfinStatus | null>(null)
  const [home, setHome] = useState(lastHome)
  const [list, setList] = useState<Listing | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState('')
  const [busy, setBusy] = useState(false)
  const [again, setAgain] = useState(0)
  const page = useRef<HTMLElement>(null)
  const here = path[0]

  useEffect(() => { window.yokuyo.jellyfin.status().then(setStatus, fail); return window.yokuyo.jellyfin.onChange((s) => { lastHome = null; setStatus(s) }) }, [fail])
  useEffect(() => { const t = setTimeout(() => setSearch(query.trim()), 350); return () => clearTimeout(t) }, [query])
  useEffect(() => {
    if (!status?.signedIn) return
    let live = true
    setError(null)
    setList(null)
    page.current?.scrollTo(0, 0)
    const ask = search || here ? window.yokuyo.jellyfin.browse(search ? { search } : { parentId: here!.id }).then((l) => { if (live) setList(l) }) : window.yokuyo.jellyfin.home().then((h) => { lastHome = h; if (live) setHome(h) })
    ask.catch((e: unknown) => { if (live) setError(message(e)) })
    return () => { live = false }
  }, [status?.signedIn, status?.url, search, here?.id, again]) // eslint-disable-line react-hooks/exhaustive-deps

  const open = async (e: JellyfinEntry) => {
    if (e.kind === 'folder') { setQuery(''); setSearch(''); return go({ name: 'jellyfin', path: [{ id: e.id, title: e.title }, ...(search ? [] : path)] }) }
    setBusy(true)
    try {
      const item = await window.yokuyo.jellyfin.open(e.id)
      useApp.setState((s) => ({ items: s.items.some((i) => i.id === item.id) ? s.items.map((i) => (i.id === item.id ? item : i)) : [item, ...s.items] }))
      go(settings.watchMode ? { name: 'watch', mediaId: item.id } : { name: 'studio', mediaId: item.id })
    } catch (err) { fail(err) } finally { setBusy(false) }
  }
  const more = async () => {
    if (!list) return
    setBusy(true)
    try {
      const next = await window.yokuyo.jellyfin.browse({ ...(search ? { search } : { parentId: here!.id }), start: list.entries.length })
      setList({ ...list, entries: [...list.entries, ...next.entries.filter((n) => !list.entries.some((e) => e.id === n.id))] })
    } catch (e) { fail(e) } finally { setBusy(false) }
  }
  const back = () => (search ? setQuery('') : go(path.length ? { name: 'jellyfin', path: path.slice(1) } : { name: 'library' }))
  const empty = home && !home.libraries.length && !home.resume.length && !home.next.length
  return (
    <main className="page jellyfin-page" ref={page}>
      <header className="jf-head">
        <IconButton label={path.length || search ? 'Back' : 'Back to the library'} onClick={back}><ArrowLeft size={20} /></IconButton>
        <h1 lang={here && !search ? 'ja' : undefined}>{search ? `“${search}”` : here?.title ?? status?.server ?? 'Jellyfin'}</h1>
        {status?.signedIn && <label className="search"><Search size={16} aria-hidden /><span className="sr-only">Search Jellyfin</span><input type="search" value={query} placeholder="Search Jellyfin" onChange={(e) => setQuery(e.target.value)} /></label>}
      </header>
      {status && !status.signedIn && <div className="jf-note"><p>Sign in to your Jellyfin server once, and its videos appear here.</p><Button variant="solid" onClick={() => go({ name: 'settings', section: 'jellyfin' })}>Sign in</Button></div>}
      {error ? <div className="jf-note" role="alert"><p>{error}</p><Button onClick={() => setAgain(again + 1)}>Try again</Button></div>
        : status?.signedIn && (search || here ? (list
          ? (list.entries.length ? (
            <section>
              <ul className={`jf-grid ${list.entries.every((e) => e.wide) ? 'is-wide' : ''}`}>{list.entries.map((e) => <Tile key={e.id} entry={e} busy={busy} open={open} />)}</ul>
              {list.entries.length < list.total && <div className="jf-more"><Button disabled={busy} onClick={more}>Show more</Button><span className="quiet">{plural(list.total, 'title')} in all</span></div>}
            </section>
          ) : <p className="quiet">{search ? 'Nothing on your server has this name.' : 'There is nothing in here.'}</p>)
          : <Progress label="Asking the server" />)
          : home ? (
            <>
              <Shelf title="Continue watching" entries={home.resume} busy={busy} open={open} />
              <Shelf title="Next up" entries={home.next} busy={busy} open={open} />
              <Shelf title="Libraries" entries={home.libraries} busy={busy} open={open} />
              {empty && <p className="quiet">This account can’t see any libraries yet.</p>}
            </>
          ) : <Progress label="Asking the server" />)}
    </main>
  )
}
