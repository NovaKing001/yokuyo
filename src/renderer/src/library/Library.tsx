import { useEffect, useMemo, useRef, useState } from 'react'
import { AppWindow, Captions, FileAudio, FileVideo, FolderOpen, Play, Search, Trash2, Tv, X } from 'lucide-react'
import { partOn } from '@shared/parts'
import type { MediaItem } from '@shared/types'
import { Button, Dialog, IconButton, Select } from '@/components/ui'
import { useApp } from '@/store/app'
import { useLocal } from '@/lib/hooks'
import { findYoutubeUrl } from '@/lib/youtube'
import { ago, clock, duration, gradeFor, langName, plural } from '@/lib/format'
import { LinkSheet } from './LinkSheet'
import { FolderBrowser } from './FolderBrowser'
import { Jobs } from './Jobs'
import { Artwork } from './Artwork'

type Sort = 'recent' | 'added' | 'title' | 'score' | 'length'
type Filter = 'all' | 'video' | 'audio' | 'subs'

const realSubs = (m: MediaItem) => m.subtitles.filter((s) => s.origin !== 'generated')

export function filterItems(items: MediaItem[], query: string, filter: Filter, sort: Sort): MediaItem[] {
  const q = query.trim().toLowerCase()
  const by: Record<Sort, (a: MediaItem, b: MediaItem) => number> = {
    recent: (a, b) => (b.lastOpenedAt ?? b.addedAt) - (a.lastOpenedAt ?? a.addedAt),
    added: (a, b) => b.addedAt - a.addedAt,
    title: (a, b) => a.title.localeCompare(b.title, 'ja'),
    score: (a, b) => (b.bestScore ?? -1) - (a.bestScore ?? -1),
    length: (a, b) => a.durationSec - b.durationSec,
  }
  return items
    .filter((m) => filter === 'all' || (filter === 'subs' ? realSubs(m).length > 0 : m.kind === filter))
    .filter((m) => !q || m.title.toLowerCase().includes(q) || (m.source.type === 'youtube' && m.source.channel?.toLowerCase().includes(q)))
    .sort(by[sort])
}

function sourceText(m: MediaItem) {
  if (m.missing) return m.source.type === 'youtube' ? 'The downloaded file is gone' : 'The file has moved or was deleted'
  if (m.source.type === 'youtube') return m.source.channel ?? 'YouTube'
  if (m.source.type === 'sample') return 'Starter lesson'
  if (m.source.type === 'asbplayer') return 'Lines from asbplayer'
  if (m.source.type === 'jellyfin') return 'Jellyfin'
  return 'From your computer'
}
function subsText(m: MediaItem) {
  const langs = [...new Set(realSubs(m).map((s) => langName(s.lang)))]
  if (langs.length) return langs.slice(0, 2).join(' and ') + (langs.length > 2 ? ` and ${langs.length - 2} more` : '')
  return m.subtitles.length ? 'Phrases found by pauses' : 'No subtitles'
}

/** What happens to the thing itself. */
const REMOVED: Record<MediaItem['source']['type'], string> = {
  youtube: 'The downloaded file is deleted. You can download it again later.',
  asbplayer: 'The lines recorded from your browser are deleted.',
  jellyfin: 'It stays on your Jellyfin server.',
  sample: 'The starter lesson comes with Yokuyo, so you can add it again.',
  voice: 'You can make it again on the Say anything page.',
  local: 'The original file on your computer stays where it is.',
}

export function Library() {
  const { items: all, jobs, pendingLink, go, fail, toast, settings } = useApp()
  const watchable = (m: MediaItem) => settings.watchMode && m.kind === 'video' && !m.missing
  // Something that was only watched so far goes on that way.
  const open = (m: MediaItem) => go({ name: m.watchOnly && watchable(m) ? 'watch' : 'studio', mediaId: m.id })
  // typed sentences have a page of their own
  const items = useMemo(() => all.filter((m) => m.source.type !== 'voice'), [all])
  const [field, setField] = useState('')
  const [link, setLink] = useState<string | null>(null)
  const [folder, setFolder] = useState<string | null>(null)
  const [removing, setRemoving] = useState<MediaItem | null>(null)
  const [query, setQuery] = useState('')
  const [sort, setSort] = useLocal<Sort>('yokuyo.sort', 'recent')
  const [filter, setFilter] = useState<Filter>('all')
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!pendingLink) return
    setField(pendingLink)
    setLink(pendingLink)
    useApp.setState({ pendingLink: null })
  }, [pendingLink])

  const submit = (text: string) => {
    const url = findYoutubeUrl(text)
    if (url) setLink(url)
    else if (text.trim()) toast('That doesn’t look like a YouTube link. Copy the address of a video, short or playlist.', 'info')
  }
  const openFiles = async () => {
    try {
      const paths = await window.yokuyo.dialogs.pickMedia()
      if (paths.length) await window.yokuyo.library.importLocal(paths)
    } catch (e) { fail(e) }
  }
  const findAgain = (m: MediaItem) => window.yokuyo.library.findAgain(m.id).then((found) => { if (found) toast(`Found “${m.title}”`, 'good') }, fail)
  const addSample = () => void window.yokuyo.library.addSample().catch(fail)
  const browse = async () => {
    try {
      const dir = await window.yokuyo.dialogs.pickFolder()
      if (dir) setFolder(dir)
    } catch (e) { fail(e) }
  }

  const last = useMemo(() => items.filter((m) => m.lastOpenedAt).sort((a, b) => b.lastOpenedAt! - a.lastOpenedAt!)[0], [items])
  const shown = useMemo(() => filterItems(items, query, filter, sort), [items, query, filter, sort])
  const onlySample = items.every((m) => m.source.type === 'sample')

  return (
    <main className="library">
      <section className="intake" aria-label="Add something to practice">
        <h1>Bring something to say</h1>
        <form className="intake-row" onSubmit={(e) => { e.preventDefault(); submit(field) }}>
          <div className="link-field">
            <input
              ref={input} type="text" value={field} aria-label="YouTube link" placeholder="Paste a YouTube link" spellCheck={false} autoComplete="off"
              onChange={(e) => { setField(e.target.value); if (!e.target.value) setLink(null) }}
              onPaste={(e) => {
                const url = findYoutubeUrl(e.clipboardData.getData('text'))
                if (url) { e.preventDefault(); setField(url); setLink(url) }
              }}
            />
            {field && <IconButton label="Clear" onClick={() => { setField(''); setLink(null); input.current?.focus() }}><X size={18} /></IconButton>}
            <Button type="submit" variant="solid" disabled={!field.trim()}>Look it up</Button>
          </div>
          <Button onClick={openFiles}><FileVideo size={18} aria-hidden />Open files</Button>
          <Button onClick={browse}><FolderOpen size={18} aria-hidden />Browse a folder</Button>
          {settings.jellyfin && <Button onClick={() => go({ name: 'jellyfin' })}><Tv size={18} aria-hidden />Jellyfin</Button>}
          {partOn(settings, 'asbplayer') && <Button onClick={() => go({ name: 'asbplayer' })} tip="Lines from the video you are watching in your browser"><AppWindow size={18} aria-hidden />asbplayer</Button>}
        </form>
        {link && <LinkSheet key={link} url={link} onClose={() => { setLink(null); setField('') }} />}
      </section>

      <Jobs jobs={jobs} />

      {last && (
        <section className="continue" aria-label="Continue where you left off">
          <button type="button" className="continue-main" onClick={() => open(last)}>
            <Artwork item={last} />
            <span className="continue-text">
              <small>Continue where you left off</small>
              <strong lang="ja">{last.title}</strong>
              <span className="continue-meta">
                <span>{sourceText(last)}</span>
                <span className="continue-pos">{clock(last.lastPositionSec ?? 0)} of {clock(last.durationSec)}</span>
              </span>
              <span className="continue-bar" aria-hidden><span style={{ width: `${Math.min(100, ((last.lastPositionSec ?? 0) / Math.max(1, last.durationSec)) * 100)}%` }} /></span>
            </span>
          </button>
          {watchable(last) && !last.watchOnly && <Button className="continue-watch" onClick={() => go({ name: 'watch', mediaId: last.id })}><Play size={17} aria-hidden />Watch</Button>}
        </section>
      )}

      <section className="shelf" aria-labelledby="shelf-title">
        <div className="shelf-head">
          <h2 id="shelf-title">Your library</h2>
          {items.length > 1 && (
            <div className="shelf-tools">
              <label className="search"><Search size={16} aria-hidden /><span className="sr-only">Search the library</span>
                <input type="search" placeholder="Search" value={query} onChange={(e) => setQuery(e.target.value)} />
              </label>
              <Select hideLabel label="Show" value={filter} onChange={(v) => setFilter(v as Filter)} options={[
                { value: 'all', label: 'Everything' }, { value: 'video', label: 'Videos' }, { value: 'audio', label: 'Audio' }, { value: 'subs', label: 'With subtitles' }]} />
              <Select hideLabel label="Sort by" value={sort} onChange={(v) => setSort(v as Sort)} options={[
                { value: 'recent', label: 'Last opened' }, { value: 'added', label: 'Newest first' }, { value: 'title', label: 'Title' }, { value: 'score', label: 'Best score' }, { value: 'length', label: 'Shortest first' }]} />
            </div>
          )}
        </div>
        {shown.length > 0 ? (
          <ul className="shelf-list">
            {shown.map((m) => (
              <li key={m.id} className={`shelf-item ${m.missing ? 'is-missing' : ''}`}>
                <button type="button" className="shelf-open" onClick={() => open(m)}>
                  <Artwork item={m} />
                  <span className="shelf-text">
                    <strong lang="ja" title={m.title}>{m.title}</strong>
                    <span className="shelf-meta"><span>{sourceText(m)}</span><span>{duration(m.durationSec)}</span>{m.lastOpenedAt && <span>{ago(m.lastOpenedAt)}</span>}</span>
                    <span className="shelf-subs"><Captions size={14} aria-hidden />{subsText(m)}</span>
                  </span>
                  {m.bestScore !== undefined && (
                    <span className="best" aria-label={`Best score ${Math.round(m.bestScore)}, grade ${gradeFor(m.bestScore)}, ${plural(m.takeCount, 'take')}`}>
                      <b>{Math.round(m.bestScore)}</b><small>{plural(m.takeCount, 'take')}</small>
                    </span>
                  )}
                </button>
                <span className="shelf-actions">
                  {watchable(m) && !m.watchOnly && <Button variant="plain" onClick={() => go({ name: 'watch', mediaId: m.id })}><Play size={16} aria-hidden />Watch</Button>}
                  {watchable(m) && m.watchOnly && <Button variant="plain" onClick={() => go({ name: 'studio', mediaId: m.id })}>Practice</Button>}
                  {m.missing && m.source.type === 'local' && <Button onClick={() => findAgain(m)}>Find it again</Button>}
                  {m.source.type !== 'sample' && m.source.type !== 'jellyfin' && !m.missing && <IconButton label="Show in folder" onClick={() => window.yokuyo.library.showInFolder(m.id).catch(fail)}><FolderOpen size={17} /></IconButton>}
                  <IconButton label="Remove from library" onClick={() => setRemoving(m)}><Trash2 size={17} /></IconButton>
                </span>
              </li>
            ))}
          </ul>
        ) : items.length ? (
          <p className="quiet">Nothing here matches. <Button variant="plain" onClick={() => { setQuery(''); setFilter('all') }}>Show everything</Button></p>
        ) : (
          <p className="quiet">Your library is empty. Paste a YouTube link above, or open a file from your computer. <Button variant="plain" onClick={addSample}>Add the starter lesson</Button></p>
        )}
        {onlySample && items.length > 0 && (
          <p className="quiet shelf-hint"><FileAudio size={18} aria-hidden />“First lines” is eight short sentences to try the stage with. Anything you add above appears next to it.</p>
        )}
      </section>

      {folder && <FolderBrowser dir={folder} onClose={() => setFolder(null)} onChangeDir={browse} />}
      {removing && (
        <Dialog title="Remove from library?" onClose={() => setRemoving(null)} className="dialog-small" footer={
          <>
            <Button onClick={() => setRemoving(null)}>Keep it</Button>
            <Button variant="solid" onClick={() => {
              const m = removing
              setRemoving(null)
              window.yokuyo.library.remove(m.id).then(() => toast(`Removed “${m.title}”`, 'info', m.source.type === 'sample' ? { label: 'Add it again', run: addSample } : undefined), fail)
            }}>Remove</Button>
          </>
        }>
          <p><strong lang="ja">{removing.title}</strong></p>
          <p>{REMOVED[removing.source.type]}</p>
          {removing.takeCount > 0 && <p>The recordings you made with it are deleted. Your scores stay in your progress.</p>}
        </Dialog>
      )}
    </main>
  )
}
