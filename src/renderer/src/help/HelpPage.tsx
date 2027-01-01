import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Copy, ExternalLink, Search } from 'lucide-react'
import { Button, IconButton } from '@/components/ui'
import { openIssue } from '@/updates/github'
import { SETTINGS_SECTIONS } from '@/settings/sections'
import { useApp, type Route } from '@/store/app'
import { PAGES, search, type Section } from './docs'
import type { Block, Inline } from './markdown'
import { report } from './report'

const GITHUB = 'https://github.com/NovaKing001/yokuyo/blob/main/docs/'
type Open = (page: string, at?: string) => void

function Parts({ parts, page, open }: { parts: Inline[]; page: string; open: Open }) {
  const go = useApp((s) => s.go)
  return parts.map((p, i) => {
    if (p.kind === 'code') return <code key={i}>{p.text}</code>
    if (p.kind === 'bold') {
      const section = SETTINGS_SECTIONS.find(([, name]) => p.text === `Settings, ${name}`)?.[0]
      return section ? <button key={i} type="button" className="text-link" onClick={() => go({ name: 'settings', section })}>{p.text}</button> : <strong key={i}>{p.text}</strong>
    }
    if (p.kind === 'link') {
      const [, file, at] = /^(?:([\w-]+)\.md)?(?:#(.+))?$/.exec(p.to) ?? []
      const inside = file || at
      return <button key={i} type="button" className="text-link" onClick={() => { if (inside) open(file ?? page, at); else window.yokuyo.openExternal(new URL(p.to, GITHUB).href).catch(useApp.getState().fail) }}>{p.text}</button>
    }
    return p.text
  })
}

function Code({ text }: { text: string }) {
  const toast = useApp((s) => s.toast)
  return (
    <div className="help-code">
      <pre>{text}</pre>
      <IconButton label="Copy" onClick={() => navigator.clipboard.writeText(text).then(() => toast('Copied', 'good'), () => toast('This could not be copied.', 'error'))}><Copy size={16} /></IconButton>
    </div>
  )
}

function Report() {
  const { fail, toast } = useApp()
  const [text, setText] = useState<string | null>(null)
  const make = async () => {
    try {
      const r = await report()
      setText(r)
      await navigator.clipboard.writeText(r)
      toast('Copied. Paste it into your report', 'good')
    } catch (e) { fail(e) }
  }
  return (
    <div className="help-report">
      <Button onClick={() => void openIssue('bug')}><ExternalLink size={16} aria-hidden />Report a problem on GitHub</Button>
      <p className="quiet">Opens a form with your version and system filled in. Everyone can read it, and you send it there yourself.</p>
      <Button onClick={make}><Copy size={16} aria-hidden />Copy details about this computer</Button>
      <p className="quiet">Versions and what Yokuyo can use here. No names, files or recordings.</p>
      {text && <pre>{text}</pre>}
    </div>
  )
}

export function One({ block: b, page, open }: { block: Block; page: string; open: Open }) {
  const parts = (p: Inline[]) => <Parts parts={p} page={page} open={open} />
  switch (b.kind) {
    case 'heading': {
      const H = `h${b.level}` as 'h1' | 'h2' | 'h3'
      return <><H id={`help-${b.id}`}>{b.text}</H>{b.id === 'reporting-a-problem' && <Report />}</>
    }
    case 'text': return <p>{parts(b.parts)}</p>
    case 'quote': return <blockquote>{parts(b.parts)}</blockquote>
    case 'code': return <Code text={b.text} />
    case 'list': {
      const items = b.items.map((x, i) => <li key={i}>{parts(x)}</li>)
      return b.ordered ? <ol>{items}</ol> : <ul>{items}</ul>
    }
    case 'table': return (
      <table>
        <thead><tr>{b.head.map((c, i) => <th key={i} scope="col">{parts(c)}</th>)}</tr></thead>
        <tbody>{b.rows.map((r, i) => <tr key={i}>{r.map((c, k) => <td key={k}>{parts(c)}</td>)}</tr>)}</tbody>
      </table>
    )
  }
}

function Results({ found, open }: { found: Section[]; open: Open }) {
  if (!found.length) return <p className="quiet">Nothing found. Try fewer or other words, such as part of the message you see.</p>
  return (
    <ul className="help-results">
      {found.slice(0, 30).map((s) => (
        <li key={`${s.page.id}#${s.id}`}><button type="button" onClick={() => open(s.page.id, s.id)}>
          <strong>{s.title}</strong><small>{s.page.title}</small><span className="quiet">{s.about.slice(0, 160)}{s.about.length > 160 && '…'}</span>
        </button></li>
      ))}
    </ul>
  )
}

const BACK: Partial<Record<Route['name'], string>> = { studio: 'Back to practice', watch: 'Back to the video', settings: 'Back to Settings', library: 'Back to the library' }

/** The pages of docs/, readable without the internet. */
export function HelpPage({ page: id = 'README', at, back }: { page?: string; at?: string; back?: Route }) {
  const go = useApp((s) => s.go)
  const [query, setQuery] = useState('')
  const box = useRef<HTMLElement>(null)
  const page = PAGES.find((p) => p.id === id) ?? PAGES[0]
  const found = useMemo(() => search(query), [query])
  const searching = !!query.trim()
  const scroll = (to?: string) => {
    const el = to && document.getElementById(`help-${to}`)
    if (el) el.scrollIntoView(); else box.current?.scrollTo(0, 0)
  }
  useEffect(() => { if (!searching) scroll(at) }, [page, at, searching])
  const open: Open = (to, there) => {
    setQuery('')
    if (to === page.id && there === at) scroll(there) // the same place again: nothing changes, so nothing would move
    go({ name: 'help', page: to, at: there, back })
  }
  return (
    <main className="page help-page" ref={box}>
      <aside>
        {back && <Button variant="plain" onClick={() => go(back)}><ArrowLeft size={16} aria-hidden />{BACK[back.name] ?? 'Back'}</Button>}
        <label className="search"><Search size={16} aria-hidden /><span className="sr-only">Search the help</span><input type="search" value={query} placeholder="Search the help" onChange={(e) => setQuery(e.target.value)} /></label>
        <nav aria-label="Help pages" className="settings-nav">
          {PAGES.map((p) => (
            <div key={p.id}>
              <button type="button" aria-current={(p === page && !searching) || undefined} onClick={() => open(p.id)}>{p.id === 'README' ? 'Overview' : p.title}</button>
              {p === page && p.id !== 'README' && !searching && p.blocks.map((b) => b.kind === 'heading' && b.level === 2 && <button key={b.id} type="button" className="help-sub" onClick={() => open(p.id, b.id)}>{b.text}</button>)}
            </div>
          ))}
        </nav>
      </aside>
      <article className="help-text">
        {searching ? <><h1>Search</h1><Results found={found} open={open} /></> : page.blocks.map((b, i) => <One key={`${page.id}${i}`} block={b} page={page.id} open={open} />)}
      </article>
    </main>
  )
}
