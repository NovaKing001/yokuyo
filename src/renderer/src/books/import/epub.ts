import type { BookSource } from '@shared/types'
import type { NewBook } from '@shared/books'
import { readCss, type Rule } from './css'
import { all, line, parsePage, parseXml, readPage, tagOf } from './dom'
import { assemble, headings, plainText, resolveLinks, type Part } from './writer'

type Epub = Extract<BookSource, { kind: 'epub' }>
type Contents = { title: string; level: number; href: string }[]

const DAMAGED = 'This EPUB file is damaged or incomplete, so Yokuyo can’t find the text in it.'
const decoded = (s: string): string => { try { return decodeURIComponent(s) } catch { return s } }
const isUrl = (s: string): boolean => /^[a-z][a-z\d+.-]*:/i.test(s)

/** Files of a book by the address that another one uses for them. Never leads out of the book. */
class Names {
  private readonly names = new Map<string, string>()
  constructor(names: string[]) {
    for (const n of names) this.names.set(this.key(n), n)
    for (const n of names) this.names.set(n, n)
  }
  private key = (n: string): string => n.normalize('NFC').toLowerCase()
  find(from: string, href: string): { name: string; id: string } | null {
    if (isUrl(href)) return null
    const [path, id = ''] = href.split('#', 2)
    if (!path.trim()) return { name: from, id: decoded(id) }
    for (const p of [decoded(path.replace(/\?.*$/, '')), path]) {
      const parts = p.startsWith('/') ? [] : from.split('/').slice(0, -1)
      for (const s of p.trim().replace(/\\/g, '/').split('/')) if (s === '..') parts.pop(); else if (s && s !== '.') parts.push(s)
      const full = parts.join('/')
      const name = this.names.get(full) ?? this.names.get(this.key(full))
      if (name) return { name, id: decoded(id) }
    }
    return null
  }
}

/** Lets the window answer in between: a long book takes a second or two. */
let rested = 0
const rest = async (): Promise<void> => {
  if (performance.now() - rested < 40) return
  await new Promise((r) => setTimeout(r))
  rested = performance.now()
}

const attr = (el: Element, name: string): string => el.getAttribute(name)?.trim() ?? ''

function people(opf: Document): string {
  const metas = all(opf, 'meta')
  const refined = (id: string, property: string): string => line(metas.find((m) => id && attr(m, 'refines') === `#${id}` && attr(m, 'property') === property)?.textContent)
  const makers = all(opf, 'creator').map((c, i) => {
    const id = attr(c, 'id')
    return { name: line(c.textContent), role: c.getAttribute('opf:role') ?? refined(id, 'role'), order: Number(refined(id, 'display-seq')) || i + 1 }
  }).filter((c) => c.name).sort((a, b) => a.order - b.order)
  const authors = makers.filter((c) => c.role === 'aut')
  return [...new Set((authors.length ? authors : makers).map((c) => c.name))].slice(0, 4).join('、')
}

function titleOf(opf: Document): string {
  const titles = all(opf, 'title').filter((t) => line(t.textContent))
  const main = titles.find((t) => attr(t, 'id') && all(opf, 'meta').some((m) => attr(m, 'refines') === `#${attr(t, 'id')}` && attr(m, 'property') === 'title-type' && line(m.textContent) === 'main'))
  return line((main ?? titles[0])?.textContent)
}

function readNav(doc: Document): Contents {
  const navs = all(doc, 'nav')
  const nav = navs.find((n) => /\btoc\b/.test(attr(n, 'epub:type')) || attr(n, 'role') === 'doc-toc') ?? navs[0]
  const out: Contents = []
  const walk = (list: Element, level: number): void => {
    for (const li of [...list.children].filter((c) => tagOf(c) === 'li')) {
      const sub = [...li.children].filter((c) => /^[ou]l$/.test(tagOf(c)))
      const own = [...li.children].filter((c) => !sub.includes(c))
      const a = own.flatMap((c) => (tagOf(c) === 'a' ? [c] : all(c, 'a')))[0]
      const label = a ?? own[0]
      // Furigana would double the words.
      const title = label ? line([...label.childNodes].map(function text(n: Node): string { return n.nodeType === 3 ? n.nodeValue ?? '' : n.nodeType === 1 && !/^r[tp]$/.test(tagOf(n as Element)) ? [...n.childNodes].map(text).join('') || attr(n as Element, 'alt') : '' }).join('')) : ''
      if (title) out.push({ title, level, href: a ? attr(a, 'href') : '' })
      if (level < 6) for (const s of sub) walk(s, title ? level + 1 : level)
    }
  }
  const first = nav && [...nav.children].find((c) => /^[ou]l$/.test(tagOf(c)))
  if (first) walk(first, 1)
  return out
}

function readNcx(doc: Document): Contents {
  const out: Contents = []
  const walk = (el: Element, level: number): void => {
    for (const p of [...el.children].filter((c) => tagOf(c) === 'navpoint')) {
      const own = (name: string): Element | undefined => [...p.children].find((c) => tagOf(c) === name)
      const title = line(own('navlabel')?.textContent)
      const href = own('content')?.getAttribute('src') ?? ''
      if (title) out.push({ title, level, href })
      if (level < 6) walk(p, level + 1)
    }
  }
  const map = all(doc, 'navmap')[0]
  if (map) walk(map, 1)
  return out
}

export async function epubToBook(source: Epub): Promise<NewBook> {
  const files = new Map(Object.entries(source.files))
  const images = new Map(Object.entries(source.images))
  const names = new Names([...files.keys()])
  const pictures = new Names([...images.keys()])
  const picture = (from: string, src: string): { image: string; width: number; height: number } | null => {
    const at = pictures.find(from, src)
    const size = at && images.get(at.name)
    return at && size ? { image: at.name, ...size } : null
  }

  const container = files.get('META-INF/container.xml')
  const roots = container ? all(parseXml(container) ?? parsePage(container), 'rootfile').map((r) => names.find('', attr(r, 'full-path'))?.name) : []
  const base = roots.find((n) => n && /\.opf$/i.test(n)) ?? [...files.keys()].find((n) => /\.opf$/i.test(n))
  const opf = base ? parseXml(files.get(base)!) : null
  if (!base || !opf) throw new Error(DAMAGED)

  const manifest = all(opf, 'item').map((el) => ({ id: attr(el, 'id'), href: attr(el, 'href'), type: attr(el, 'media-type').toLowerCase(), props: attr(el, 'properties').split(/\s+/) }))
  const byId = new Map(manifest.map((m) => [m.id, m]))
  const fileOf = (href: string | undefined): string | undefined => (href ? names.find(base, href)?.name : undefined)
  const spineEl = all(opf, 'spine')[0]
  const spine = all(opf, 'itemref').flatMap((r) => {
    const item = byId.get(attr(r, 'idref'))
    const name = fileOf(item?.href)
    return item && name && !/\.(css|opf|ncx)$/i.test(name) ? [{ name, linear: attr(r, 'linear') !== 'no', nav: item.props.includes('nav') }] : []
  }).filter((s, i, a) => a.findIndex((x) => x.name === s.name) === i)
  if (!spine.length) throw new Error(DAMAGED)

  const navFile = fileOf(manifest.find((m) => m.props.includes('nav'))?.href)
  const ncxFile = fileOf(byId.get(spineEl ? attr(spineEl, 'toc') : '')?.href) ?? fileOf(manifest.find((m) => m.type === 'application/x-dtbncx+xml')?.href) ?? [...files.keys()].find((n) => /\.ncx$/i.test(n))

  // Style sheets are shared by the pages, so each is read once.
  const sheets = new Map<string, Rule[]>()
  const sheet = (name: string): Rule[] => {
    let rules = sheets.get(name)
    if (!rules) {
      sheets.set(name, []) // in case two of them import each other
      rules = readCss(files.get(name) ?? '', (href) => { const at = names.find(name, href); return at ? sheet(at.name) : [] }).slice(0, 5000)
      sheets.set(name, rules)
    }
    return rules
  }
  const read = (name: string): Part => {
    const doc = parsePage(files.get(name)!)
    const rules = [...doc.getElementsByTagName('*')].flatMap((el): Rule[] => {
      if (tagOf(el) === 'style') return readCss(el.textContent ?? '')
      if (tagOf(el) !== 'link' || !/(?:^|\s)stylesheet(?:$|\s)/i.test(attr(el, 'rel')) || /alternate/i.test(attr(el, 'rel'))) return []
      const at = names.find(name, attr(el, 'href'))
      return at && /\.css$/i.test(at.name) ? sheet(at.name) : []
    })
    return readPage({ doc, root: all(doc, 'body')[0] ?? doc.documentElement, rules, picture: (src) => picture(name, src) })
  }

  const order: string[] = []
  const parts: Part[] = []
  const add = async (name: string): Promise<void> => {
    order.push(name)
    parts.push(read(name))
    await rest()
  }
  for (const s of spine) if (s.linear && !s.nav) await add(s.name)
  // What is outside the usual order, such as notes, comes last when something leads to it.
  const wanted = new Set(parts.flatMap(({ blocks }, i) => blocks.flatMap((b) => ('runs' in b ? b.runs : []).flatMap((r) => (typeof r === 'object' && 'text' in r && typeof r.to === 'string' ? names.find(order[i], r.to)?.name ?? [] : [])))))
  for (const s of spine) if (!order.includes(s.name) && s.name !== navFile && (wanted.has(s.name) || !parts.length)) await add(s.name)

  const { chapters, find } = assemble(parts)
  if (!chapters.some((c) => c.blocks.some((b) => 'runs' in b && plainText(b.runs).trim()))) throw new Error('This book has no text in it, only pictures. Yokuyo needs a book with text.')
  const placeOf = (from: string, href: string): ReturnType<typeof find> => {
    const at = names.find(from, href)
    const part = at ? order.indexOf(at.name) : -1
    return part < 0 ? null : find(part, at!.id)
  }
  resolveLinks(parts, (i, href) => (/^https?:/i.test(href) ? href : placeOf(order[i], href)))

  const contentsOf = (name: string | undefined, how: (d: Document) => Contents): NewBook['contents'] => {
    const text = name && files.get(name)
    const doc = !text ? null : how === readNcx ? parseXml(text) : parsePage(text)
    if (!doc) return []
    const list = how(doc).slice(0, 5000).map((c) => ({ title: c.title, level: c.level, place: c.href ? placeOf(name!, c.href) : null }))
    // A title without a link of its own stands for what is under it.
    for (let i = list.length - 2; i >= 0; i--) if (!list[i].place && list[i + 1].level > list[i].level) list[i].place = list[i + 1].place
    return list.flatMap((c) => (c.place ? [{ ...c, place: c.place }] : []))
  }
  let contents = contentsOf(navFile, readNav)
  if (!contents.length) contents = contentsOf(ncxFile, readNcx)
  if (!contents.length) contents = headings(chapters, 2)

  const coverIn = (name: string | undefined): string | undefined => {
    if (!name) return undefined
    const i = order.indexOf(name)
    const b = (i >= 0 ? parts[i] : files.has(name) ? read(name) : null)?.blocks.find((x) => x.type === 'image')
    return b?.type === 'image' ? b.image : undefined
  }
  const imageOf = (href: string | undefined): string | undefined => (href ? picture(base, href)?.image ?? coverIn(fileOf(href)) : undefined)
  const named = all(opf, 'meta').filter((m) => attr(m, 'name').toLowerCase() === 'cover').map((m) => attr(m, 'content'))[0]
  const guide = all(opf, 'reference').find((r) => /cover/i.test(attr(r, 'type')))
  const front = parts[0]?.blocks
  const cover = imageOf(manifest.find((m) => m.props.includes('cover-image'))?.href)
    ?? (named ? imageOf(byId.get(named)?.href ?? named) : undefined)
    ?? imageOf(guide ? attr(guide, 'href') : undefined)
    ?? imageOf(manifest.find((m) => m.type.startsWith('image/') && /cover|hyoshi|hyousi/i.test(`${m.id} ${m.href}`))?.href)
    ?? (front?.length === 1 && front[0].type === 'image' ? front[0].image : undefined)

  return { title: titleOf(opf) || source.name.replace(/\.epub$/i, ''), author: people(opf), kind: 'epub', contents, chapters, ...(cover ? { cover } : {}) }
}
