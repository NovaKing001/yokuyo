import { createElement, Fragment, useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import type { DefElement, DefNode, DictWord, OwnEntry, OwnFound } from '@shared/types'
import { Button } from '@/components/ui'
import { PatternName } from '@/components/PatternName'
import { useApp } from '@/store/app'
import { KanaMarks } from './KanaMarks'
import { englishPlace } from './own'
import { wordPattern } from './words'

/** the meaning that comes with the app is one definition */
export const ENGLISH = 'english/0/0'
type Look = (word: string) => void

function Picture({ id, image }: { id: string; image: NonNullable<DefElement['image']> }) {
  const [gone, setGone] = useState(false)
  const url = `media://dict/${id}/${encodeURIComponent(image.path)}`
  const unit = image.em ? 'em' : 'px'
  const size: CSSProperties = { ...(image.width ? { width: `${image.width}${unit}` } : {}), ...(image.height ? { height: `${image.height}${unit}` } : {}) }
  if (gone) return image.alt ? <span data-no-count>[{image.alt}]</span> : null
  // A sign drawn in black would vanish on the dark theme, so its shape is filled with the colour of the text.
  if (image.mono) return <span className="def-sign" role="img" aria-label={image.alt} style={{ ...size, maskImage: `url("${url}")` }} />
  return <img className="def-picture" src={url} alt={image.alt} loading="lazy" style={image.width && image.height ? { width: size.width, aspectRatio: `${image.width} / ${image.height}` } : size} onError={() => setGone(true)} />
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
function Entry({ entry, id, at, look, word, alone }: { entry: OwnEntry; id: string; at: number; look: Look; word: DictWord; alone: boolean }) {
  const same = entry.term === word.word && (!entry.reading || entry.reading === word.kana || entry.reading === entry.term)
  const tags = entry.tags.filter((t) => t.note)
  return (
    <div className="def-entry">
      {(!alone || !same) && <p className="def-head"><strong>{entry.term}</strong>{entry.reading && entry.reading !== entry.term && <span>{entry.reading}</span>}</p>}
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

/** What each dictionary says about a word, in the order the learner has chosen. */
export function Definitions({ word, found, look }: { word: DictWord; found: OwnFound[] | undefined; look: Look }) {
  const dictionaries = useApp((s) => s.dictionaries)
  const [english, setEnglish] = useState(false)
  const place = englishPlace(dictionaries)
  if (!found) return null
  const meaning = word.meaning && place !== 'head' ? word.meaning : ''
  const sections = dictionaries.flatMap((d): ReactNode[] => {
    if (!d.enabled) return []
    if (d.builtIn) return meaning ? [<section key={d.id} className="def-source"><h3>English<span className="quiet">{d.title}</span></h3><p data-def={ENGLISH}>{meaning}</p></section>] : []
    const f = found.find((x) => x.id === d.id)
    if (!f) return []
    return [
      <section key={d.id} className="def-source">
        <h3 lang="ja">{f.title}</h3>
        {f.accents.length > 0 && word.morae.length > 0 && (
          <p className="def-accents">{f.accents.filter((a) => a <= word.morae.length).map((a) => <span key={a}><KanaMarks word={word} accent={a} /><PatternName id={wordPattern(word, a)} /></span>)}</p>
        )}
        {f.entries.length > 0 && <Folded><div lang="ja" className="def-entries" data-scan="hover">{f.entries.map((e, i) => <Entry key={i} at={i} entry={e} id={d.id} look={look} word={word} alone={f.entries.length === 1} />)}</div></Folded>}
      </section>,
    ]
  })
  const missing = place === 'off' && !found.some((f) => f.entries.length) && !!word.meaning
  if (!sections.length && !missing) return null
  return (
    <div className="definitions">
      {sections}
      {missing && (english ? <p>{word.meaning}</p> : <p className="quiet">Your dictionaries don’t have this word. <Button variant="plain" onClick={() => setEnglish(true)}>Show the English meaning</Button></p>)}
    </div>
  )
}
