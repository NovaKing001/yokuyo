import { createContext, createElement, Fragment, useContext, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { Check, ChevronLeft, ChevronRight, ImagePlus } from 'lucide-react'
import { isDrawing } from '@shared/pictures'
import type { DefElement, DefNode, Dictionary, DictWord, OwnEntry, OwnFound } from '@shared/types'
import { Button, IconButton } from '@/components/ui'
import { PatternName } from '@/components/PatternName'
import { askImage, onlyShape, standsAlone } from '@/pictures/shrink'
import { givePicture, usePicture } from '@/pictures/store'
import { useApp } from '@/store/app'
import { KanaMarks } from './KanaMarks'
import { englishPlace } from './own'
import { wordPattern } from './words'

/** the meaning that comes with the app is one definition */
export const ENGLISH = 'english/0/0'
type Look = (word: string) => void
/** The word that a picture in a definition can be given to, and the name of the dictionary. */
const Takes = createContext<{ word: DictWord; title: string } | null>(null)

/** A picture in a definition, with a button that makes it the picture of the word. */
function Drawing({ url, children }: { url: string; children: ReactNode }) {
  const takes = useContext(Takes)
  const had = usePicture(takes?.word ?? { word: '', kana: '' })
  const on = useApp((s) => s.settings.wordPictures)
  const [busy, setBusy] = useState(false)
  if (!takes || !on) return children
  const used = had?.from?.url === url
  const use = async () => {
    setBusy(true)
    try { await givePicture(takes.word, await (await fetch(url)).blob(), { title: takes.title, url }) } catch (e) { useApp.getState().fail(e) } finally { setBusy(false) }
  }
  // The word shows it already, and twice would only take room.
  return (
    <span className="def-drawing">
      {!used && children}
      {used ? <span className="def-used" data-no-count data-no-scan><Check size={14} aria-hidden />Used as the word’s picture</span>
        : <button type="button" className="def-use" data-no-count data-no-scan disabled={busy} onClick={() => void use()}><ImagePlus size={14} aria-hidden />Use this picture</button>}
    </span>
  )
}

/** A sign in the text, such as ▷ or a rare kanji: as large as the letters around it, and in their color if it is black. */
function Sign({ url, alt, onGone }: { url: string; alt: string; onGone: () => void }) {
  const [look, setLook] = useState<{ shape: boolean; clear: boolean; tall: boolean }>()
  return (
    <span className="def-gaiji" data-shape={look?.shape || undefined} data-clear={look?.clear || undefined} data-tall={look?.tall || undefined} style={look?.shape ? { maskImage: `url("${url}")` } : undefined}>
      <img crossOrigin="anonymous" src={url} alt={alt} draggable={false} onError={onGone}
        onLoad={({ currentTarget: i }) => setLook({ shape: askImage(i, onlyShape), clear: askImage(i, standsAlone), tall: i.naturalHeight > i.naturalWidth * 1.6 })} />
    </span>
  )
}

function Picture({ id, image }: { id: string; image: NonNullable<DefElement['image']> }) {
  const [gone, setGone] = useState(false)
  const [clear, setClear] = useState(true)
  const url = `media://dict/${id}/${encodeURIComponent(image.path)}`
  const unit = image.em ? 'em' : 'px'
  const size: CSSProperties = { ...(image.width ? { width: `${image.width}${unit}` } : {}), ...(image.height ? { height: `${image.height}${unit}` } : {}) }
  if (gone) return image.alt ? <span data-no-count>[{image.alt}]</span> : null
  if (image.sign) return <Sign url={url} alt={image.alt} onGone={() => setGone(true)} />
  // A sign drawn in black would vanish on the dark theme, so its shape is filled with the colour of the text.
  if (image.mono) return <span className="def-sign" role="img" aria-label={image.alt} style={{ ...size, maskImage: `url("${url}")` }} />
  const img = <img className="def-picture" data-clear={clear || undefined} crossOrigin="anonymous" onLoad={(e) => setClear(askImage(e.currentTarget, standsAlone))} src={url} alt={image.alt} loading="lazy" style={image.width && image.height ? { width: size.width, aspectRatio: `${image.width} / ${image.height}` } : size} onError={() => setGone(true)} />
  return isDrawing(image) ? <Drawing url={url}>{img}</Drawing> : img
}

/** Builds the page's own elements: nothing of the file is used as HTML. */
function Content({ nodes, id, look }: { nodes: DefNode[]; id: string; look: Look }): ReactNode {
  return nodes.map((n, i) => {
    if (typeof n === 'string') return <Fragment key={i}>{n}</Fragment>
    if (n.tag === 'br') return <br key={i} />
    if (n.tag === 'img') return n.image && <Picture key={i} id={id} image={n.image} />
    const inside = n.content?.length ? <Content nodes={n.content} id={id} look={look} /> : undefined
    if (n.tag === 'a') return <button key={i} type="button" className="text-link" lang={n.lang} onClick={() => (n.look ? look(n.look) : n.href && window.yokuyo.openExternal(n.href).catch(useApp.getState().fail))}>{inside}</button>
    const cell = n.tag === 'td' || n.tag === 'th' ? { colSpan: n.colSpan, rowSpan: n.rowSpan } : {}
    // React doesn't take loose text or spaces right inside a table
    const content = /^(table|thead|tbody|tfoot|tr)$/.test(n.tag) ? <Content nodes={(n.content ?? []).filter((c) => typeof c !== 'string')} id={id} look={look} /> : inside
    return createElement(n.tag, { key: i, lang: n.lang, style: n.style as CSSProperties | undefined, ...cell }, content)
  })
}

/** `data-def` says which definition a text is, for what is highlighted in it (popup/picked.ts). */
function Entry({ entry, terms, id, at, look, word, alone, quiet }: { entry: OwnEntry; /** the spellings that this very text stands under */ terms: string[]; id: string; at: number; look: Look; word: DictWord; alone: boolean; quiet?: boolean }) {
  const same = entry.term === word.word && (!entry.reading || entry.reading === word.kana || entry.reading === entry.term)
  // Right under the word there is no need to say it again.
  const named = quiet ? !alone && !same : !alone || !same
  const tags = entry.tags.filter((t) => t.note)
  return (
    <div className="def-entry">
      {named && <p className="def-head"><strong>{terms.join('・')}</strong>{entry.reading && entry.reading !== entry.term && <span>{entry.reading}</span>}</p>}
      {tags.length > 0 && <p className="def-tags">{tags.map((t) => <span key={t.name} data-tip={t.note}>{t.name}</span>)}</p>}
      {entry.defs.length === 1 ? <div className="def-text" data-def={`${id}/${at}/0`}><Content nodes={entry.defs[0]} id={id} look={look} /></div>
        : <ol className="def-list">{entry.defs.map((d, i) => <li key={i} className="def-text" data-def={`${id}/${at}/${i}`}><Content nodes={d} id={id} look={look} /></li>)}</ol>}
    </div>
  )
}

/** A long article is cut short, so that the next dictionary stays in reach. */
function Folded({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const [long, setLong] = useState(false)
  const [open, setOpen] = useState(false)
  useLayoutEffect(() => {
    const el = box.current!
    const inner = el.firstElementChild!
    const check = () => setLong(inner.scrollHeight > 330)
    check()
    const ro = new ResizeObserver(check)
    ro.observe(inner)
    return () => ro.disconnect()
  }, [])
  return (
    <>
      <div ref={box} className={`def-fold ${long && !open ? 'is-cut' : ''}`} onFocus={(e) => { if (long && !open && e.target !== box.current) setOpen(true) }}><div>{children}</div></div>
      {long && <Button variant="plain" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Show less' : 'Show all of it'}</Button>}
    </>
  )
}

/** A dictionary has one row for each spelling, so 有難う and 有り難う bring the same text twice. `at`: the first of its rows, by which its text is found again. */
export function mergeEntries(entries: OwnEntry[]): { entry: OwnEntry; at: number; terms: string[] }[] {
  const out = new Map<string, { entry: OwnEntry; at: number; terms: string[] }>()
  entries.forEach((entry, at) => {
    const key = JSON.stringify([entry.reading === entry.term ? '' : entry.reading, entry.defs])
    const had = out.get(key)
    if (!had) out.set(key, { entry, at, terms: [entry.term] })
    else if (!had.terms.includes(entry.term)) had.terms.push(entry.term)
  })
  return [...out.values()]
}

/** One dictionary with what it says about the word. */
export interface Source { id: string; name: string; /** only where the pitch falls */ bare?: boolean; node: ReactNode }
/** In the order the learner has chosen. `quiet`: right under the word, so it isn't named again; `whole`: long articles aren't cut short */
export function sourcesOf({ dictionaries, word, found, look, quiet, whole }: { dictionaries: Dictionary[]; word: DictWord; found: OwnFound[]; look: Look; quiet?: boolean; whole?: boolean }): Source[] {
  const meaning = word.meaning && englishPlace(dictionaries) !== 'head' ? word.meaning : ''
  return dictionaries.flatMap((d): Source[] => {
    if (!d.enabled) return []
    if (d.builtIn) return meaning ? [{ id: d.id, name: 'English', node: <section className="def-source"><h3>English<span className="quiet">{d.title}</span></h3><p data-def={ENGLISH}>{meaning}</p></section> }] : []
    const f = found.find((x) => x.id === d.id)
    if (!f) return []
    const entries = mergeEntries(f.entries)
    const rows = <div lang="ja" className="def-entries" data-scan="hover">{entries.map(({ entry, at, terms }) => <Entry key={at} at={at} entry={entry} terms={terms} id={d.id} look={look} word={word} alone={entries.length === 1} quiet={quiet} />)}</div>
    return [{
      id: d.id, name: f.title, bare: !entries.length,
      node: (
        <section className="def-source">
          <h3 lang="ja">{f.title}</h3>
          {f.accents.length > 0 && word.morae.length > 0 && (
            <p className="def-accents">{f.accents.filter((a) => a <= word.morae.length).map((a) => <span key={a}><KanaMarks word={word} accent={a} /><PatternName id={wordPattern(word, a)} /></span>)}</p>
          )}
          {entries.length > 0 && <Takes value={{ word, title: f.title }}>{whole ? <div className="def-fold">{rows}</div> : <Folded>{rows}</Folded>}</Takes>}
        </section>
      ),
    }]
  })
}

/** Which dictionary is shown, with a way to the others. */
export function DictBar({ sources, at, go }: { sources: Source[]; at: number; go: (n: number) => void }) {
  const by = (d: number) => go((at + d + sources.length) % sources.length)
  const many = sources.length > 1
  return (
    <div className="dict-bar" role="group" aria-label="Dictionary" data-no-scan>
      {many && <IconButton label="Dictionary before" onClick={() => by(-1)}><ChevronLeft size={17} aria-hidden /></IconButton>}
      <strong lang="ja" title={sources[at].name} aria-live="polite">{sources[at].name}</strong>
      {many && <span className="quiet">{at + 1}/{sources.length}</span>}
      {many && <IconButton label="Next dictionary" onClick={() => by(1)}><ChevronRight size={17} aria-hidden /></IconButton>}
    </div>
  )
}

/** What each dictionary says about a word. `sources`: only these */
export function Definitions({ word, found, look, sources: chosen }: { word: DictWord; found: OwnFound[] | undefined; look: Look; sources?: Source[] }) {
  const dictionaries = useApp((s) => s.dictionaries)
  const [english, setEnglish] = useState(false)
  const all = useMemo(() => chosen ?? (found ? sourcesOf({ dictionaries, word, found, look }) : []), [chosen, dictionaries, word, found, look])
  if (!found) return null
  const missing = englishPlace(dictionaries) === 'off' && !found.some((f) => f.entries.length) && !!word.meaning
  if (!all.length && !missing) return null
  const list = all.map((s) => <Fragment key={s.id}>{s.node}</Fragment>)
  return (
    <div className="definitions">
      {list}
      {missing && (english ? <p>{word.meaning}</p> : <p className="quiet">Your dictionaries don’t have this word. <Button variant="plain" onClick={() => setEnglish(true)}>Show the English meaning</Button></p>)}
    </div>
  )
}
