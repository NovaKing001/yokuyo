import type { BookRun } from '@shared/books'
import { looksOf, type Look, type Rule } from './css'
import { noted } from './aozora'
import { Writer, plainText, type Box, type Drawing, type Part, type Style } from './writer'

/** Everything here only reads documents made by DOMParser, which run no scripts and load nothing. New data is built from what is known;
 *  no HTML is ever kept. */

const VOID = /^(?:area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/i
const entities = new Map<string, string>()
function entity(name: string): string {
  let c = entities.get(name)
  if (c === undefined) entities.set(name, (c = new DOMParser().parseFromString(`&${name};`, 'text/html').body.textContent ?? ''))
  return c
}

/** A page of a book: read as XHTML, or as HTML when it isn't well-formed. */
export function parsePage(text: string): Document {
  const source = text.replace(/^[\ufeff\s]+/, '')
  // Named entities are only known to HTML. Without its DOCTYPE a file can't define any of its own either.
  const xml = source.replace(/<!DOCTYPE[^>[]{0,1000}(?:\[[^\]]{0,10000}\]\s*)?>/i, '').replace(/&([a-zA-Z][a-zA-Z0-9]{1,30});/g, (all, n: string) => {
    if (/^(?:amp|lt|gt|quot|apos)$/.test(n)) return all
    const c = entity(n)
    return c === `&${n};` ? `&amp;${n};` : c
  })
  const doc = new DOMParser().parseFromString(xml, 'application/xhtml+xml')
  if (doc.documentElement?.localName.toLowerCase() === 'html' && !doc.getElementsByTagName('parsererror').length) return doc
  return parseHtml(source)
}
/** HTML has no <p/>: it would leave the element open to the end of the page. */
export const parseHtml = (text: string): Document =>
  new DOMParser().parseFromString(text.replace(/<!DOCTYPE[^>[]{0,1000}\[[^\]]{0,10000}\]\s*>/i, '<!DOCTYPE html>').replace(/<([a-zA-Z][\w:-]*)((?:"[^"]{0,5000}"|'[^']{0,5000}'|[^"'<>]){0,200}?)\/>/g, (all, tag: string, rest: string) => (VOID.test(tag) ? all : `<${tag}${rest}></${tag}>`)), 'text/html')

export function parseXml(text: string): Document | null {
  const doc = new DOMParser().parseFromString(text.replace(/^[\ufeff\s]+/, '').replace(/<!DOCTYPE[^>[]{0,1000}(?:\[[^\]]{0,10000}\]\s*)?>/i, '').replace(/&(?!(?:amp|lt|gt|quot|apos|#\d{1,7}|#x[\da-fA-F]{1,6});)/g, '&amp;'), 'application/xml')
  return doc.getElementsByTagName('parsererror').length ? null : doc
}

export const tagOf = (el: Element): string => el.localName.toLowerCase()
export const all = (root: Document | Element, name: string): Element[] => [...root.getElementsByTagName('*')].filter((e) => tagOf(e) === name)
export const line = (s: string | null | undefined): string => (s ?? '').replace(/[\s\u3000]+/g, ' ').trim()

const BLOCK = new Set('address article aside blockquote body caption center dd details dialog dir div dl dt fieldset figcaption figure footer form header hgroup legend li main menu nav ol p pre section summary table tbody td tfoot th thead tr ul h1 h2 h3 h4 h5 h6'.split(' '))
const SKIP = new Set('script style template noscript iframe object embed applet audio video canvas input select textarea button area map head title rp math'.split(' '))
const JUNK = /(?:^|\s)(?:entry-|post-|article-)?(?:share|sns|social|related|recommend|breadcrumbs?|advert(?:isement)?|ads?|comments?|pager|pagination|toolbar|sidebar)(?:[_-]+(?:buttons?|links?|list|area|box|nav|posts?|articles?|entries|wrapper|container))?(?:$|\s)/i
const DEEP = 250

export interface PageSource {
  doc: Document
  root: Element
  rules: Rule[]
  /** the picture that an address in this file means */
  picture(src: string): Omit<Drawing, 'sign' | 'alt'> | null
  /** a page of the web, with menus and advertisements around the text */
  web?: boolean
}

class Walker {
  readonly w = new Writer()
  private look: (el: Element) => Look
  private box: Box = { type: 'p', level: 3, indent: 0 }
  private lists: { n: number | null }[] = []
  constructor(private readonly src: PageSource, look?: (el: Element) => Look) { this.look = look ?? looksOf(src.doc, src.rules) }

  private marks(el: Element): void {
    const id = el.getAttribute('id') ?? el.getAttribute('xml:id')
    if (id) this.w.id(id)
    const name = tagOf(el) === 'a' ? el.getAttribute('name') : null
    if (name && name !== id) this.w.id(name)
  }

  children(el: Element, style: Style, depth: number): void {
    for (const n of el.childNodes) {
      if (n.nodeType === 3 || n.nodeType === 4) this.w.text(n.nodeValue ?? '', style)
      else if (n.nodeType === 1) this.element(n as Element, style, depth + 1)
    }
  }

  element(el: Element, outer: Style, depth: number): void {
    const tag = tagOf(el)
    if (SKIP.has(tag)) return
    if (depth > DEEP) return this.w.text(el.textContent ?? '', outer)
    this.marks(el)
    const cls = el.getAttribute('class') ?? ''
    const kind = `${el.getAttribute('epub:type') ?? ''} ${el.getAttribute('role') ?? ''}`
    if (/\b(?:doc-)?pagebreak\b/.test(kind)) return
    if (this.src.web && el !== this.src.root && (/^(?:nav|aside|footer|form)$/.test(tag) || JUNK.test(cls) || JUNK.test(el.id) || el.getAttribute('aria-hidden') === 'true')) return
    const look = this.look(el)
    if ((look.hidden || el.hasAttribute('hidden')) && el !== this.src.root) return

    const style: Style = { ...outer }
    if (look.dots !== undefined || /sesame|bouten|(?:^|\s)em-(?:dot|circle|triangle|double-circle)/i.test(cls)) {
      style.dots = (look.dots ?? true) || undefined
    }
    if (tag === 'b' || tag === 'strong' || (tag === 'em' && !style.dots)) style.bold = true
    if (look.bold !== undefined) style.bold = look.bold || undefined
    if (style.dots && look.bold === undefined) style.bold = outer.bold
    const block = BLOCK.has(tag)
    if (look.tcy ?? (/(?:^|\s)(?:tcy|tate-?chu-?yoko|text-combine)(?:$|\s)/i.test(cls) || (!!look.flat && !block))) style.tcy = true

    if (look.fresh && (block || tag === 'hr')) { this.w.end(this.box); this.w.fresh() }
    switch (tag) {
      case 'br': return this.w.empty ? this.w.end(this.box, true) : this.box.type === 'h' ? this.w.text('\u3000', style, undefined, true) : this.w.end(this.box)
      case 'hr': this.w.end(this.box); return look.fresh ? undefined : this.w.rule()
      case 'img': return this.picture(el, el.getAttribute('src'), cls, look)
      case 'image': return this.picture(el, el.getAttribute('xlink:href') ?? el.getAttribute('href'), cls, {})
      // Only the pictures in it: a drawing with letters in it is no text to read.
      case 'svg': return all(el, 'image').forEach((i) => this.picture(i, i.getAttribute('xlink:href') ?? i.getAttribute('href'), '', {}, line(all(el, 'title')[0]?.textContent)))
      case 'ruby': return this.ruby(el, style, depth)
      case 'rt': case 'rtc': return // furigana without its word
      case 'wbr': return
      case 'a': { const to = el.getAttribute('href') ?? el.getAttribute('xlink:href'); if (to?.trim()) style.to = to.trim(); return this.children(el, style, depth) }
      case 'figure': return this.figure(el, style, depth)
      case 'table': if (this.table(el, style, depth)) return; break
      case 'pre': return this.pre(el, style)
    }
    // the notes of Aozora Bunko about its own signs
    if (/(?:^|\s)notes(?:$|\s)/.test(cls) && /^［＃/.test(el.textContent ?? '')) { if (/改(?:ページ|丁)/.test(el.textContent ?? '')) { this.w.end(this.box); this.w.fresh() } return }
    if (!block) return this.children(el, style, depth)

    const before = this.box
    this.w.end(before)
    const box: Box = { ...before }
    const h = /(?:^|\s)(?:mado-|dogyo-)?(o|naka|ko)-midashi/.exec(cls)?.[1]
    if (/^h[1-6]$/.test(tag) || h) { box.type = 'h'; box.level = h ? (h === 'o' ? 1 : h === 'naka' ? 2 : 3) : (Math.min(3, Number(tag[1])) as 1 | 2 | 3) }
    const inset = /(?:^|\s)(?:start-|jisage_|h-indent-)(\d{1,2})(?:em)?(?:$|\s)/.exec(cls)
    if (inset) box.indent = Math.min(20, Number(inset[1]))
    else if (tag === 'blockquote' || tag === 'dd') box.indent = Math.min(20, box.indent + 2)
    if (look.align) box.align = look.align === 'start' ? undefined : look.align
    else if (tag === 'center' || el.getAttribute('align') === 'center') box.align = 'center'
    else if (/(?:^|\s)(?:align-end|align-right|chitsuki_\d+)(?:$|\s)/.test(cls) || el.getAttribute('align') === 'right') box.align = 'end'
    else if (/(?:^|\s)align-center(?:$|\s)/.test(cls)) box.align = 'center'
    this.box = box
    if (tag === 'ul' || tag === 'ol') { this.lists.push({ n: tag === 'ol' ? Number(el.getAttribute('start') ?? 1) || 1 : null }); if (this.lists.length > 1) box.indent = Math.min(20, box.indent + 1) }
    if (tag === 'li') { const l = this.lists.at(-1); this.w.text(l && l.n !== null ? `${l.n++}. ` : '・', style) }
    this.children(el, style, depth)
    this.w.end(this.box)
    if (tag === 'ul' || tag === 'ol') this.lists.pop()
    this.box = before
  }

  private picture(el: Element, src: string | null, cls: string, look: Look, title = ''): void {
    const alt = line(el.getAttribute('alt')) || title
    const gaiji = /gaiji/i.test(cls) || /gaiji/i.test(src ?? '')
    // Aozora Bunko's own pages say in words what the picture is.
    const char = gaiji ? noted(alt) : null
    if (char) return this.w.text(char)
    const p = src ? this.src.picture(src) : null
    if (!p) return gaiji ? this.w.text(alt.length === 1 ? alt : '〓') : undefined
    const longest = Math.max(p.width, p.height)
    this.w.draw({ ...p, alt: alt.slice(0, 500), sign: gaiji || !!look.small || (longest <= 200 && this.withText(el)) })
  }
  /** Whether the paragraph of a picture says anything besides. */
  private withText(el: Element): boolean {
    let p = el.parentElement
    while (p && p !== this.src.root && !BLOCK.has(tagOf(p))) p = p.parentElement
    return !!p && !!line(p.textContent)
  }

  /** The runs of a small piece, apart from the page. */
  private apart(nodes: Node[], style: Style, depth: number): BookRun[] {
    const inner = new Walker(this.src, this.look)
    for (const n of nodes) {
      if (n.nodeType === 3 || n.nodeType === 4) inner.w.text(n.nodeValue ?? '', style)
      else if (n.nodeType === 1) inner.element(n as Element, style, depth + 1)
    }
    inner.w.end(inner.box)
    return inner.w.finish().blocks.flatMap((b) => ('runs' in b ? b.runs : []))
  }

  /** Base and reading in any order that HTML has had for them: <rb> or not, one pair or many, all readings at the end. */
  private ruby(el: Element, style: Style, depth: number): void {
    let bases: Node[][] = []
    let readings: string[] = []
    let open = false
    const flush = (): void => {
      const said = readings.map((r) => r.replace(/[\s\u3000]+/g, ' ').trim())
      const each = bases.length === said.length
      const groups = each ? bases : [bases.flat()]
      groups.forEach((nodes, i) => {
        const ruby = each ? said[i] : said.join('')
        const runs = this.apart(nodes, style, depth)
        // Dots were made with furigana before there was a style for them.
        const dots = /^[・﹅﹆●○◦•︑、\s]+$/.test(ruby)
        const text = plainText(runs)
        if (!text) return
        if (runs.some((r) => typeof r === 'object' && 'sign' in r)) {
          for (const r of runs) if (typeof r === 'object' && 'sign' in r) { const p = { image: r.sign, alt: r.alt, width: 0, height: 0, sign: true }; this.w.draw(p) } else this.w.text(typeof r === 'string' ? r : r.text, style)
        } else this.w.text(text, { ...style, ...(dots ? { dots: true } : {}), ...(runs.some((r) => typeof r === 'object' && 'text' in r && r.dots) ? { dots: true } : {}) }, dots ? undefined : ruby || undefined)
      })
      bases = []
      readings = []
      open = false
    }
    const read = (n: Element): string => [...n.childNodes].map((c) => (c.nodeType === 1 && /^(?:rp|script|style)$/.test(tagOf(c as Element)) ? '' : c.textContent ?? '')).join('')
    for (const n of el.childNodes) {
      const tag = n.nodeType === 1 ? tagOf(n as Element) : ''
      if (tag === 'rp' || n.nodeType === 8) continue
      if (tag === 'rt') { readings.push(read(n as Element)); open = false; continue }
      if (tag === 'rtc') {
        const rts = all(n as Element, 'rt')
        // A second row is a translation or another reading; the first one is the furigana.
        if (!readings.length) readings.push(...(rts.length ? rts.map(read) : [n.textContent ?? '']))
        continue
      }
      if (!n.textContent?.trim() && !(n.nodeType === 1 && (tag === 'img' || all(n as Element, 'img').length))) { if (n.nodeType === 1) this.marks(n as Element); continue }
      if (readings.length) flush()
      if (tag === 'rb') { bases.push([...n.childNodes]); open = false } else if (open) bases[bases.length - 1].push(n)
      else { bases.push([n]); open = true }
    }
    flush()
  }

  private figure(el: Element, style: Style, depth: number): void {
    this.w.end(this.box)
    const words = [...el.children].find((c) => tagOf(c) === 'figcaption')
    for (const n of el.childNodes) {
      if (n === words) continue
      if (n.nodeType === 3) this.w.text(n.nodeValue ?? '', style)
      else if (n.nodeType === 1) this.element(n as Element, style, depth + 1)
    }
    this.w.end(this.box)
    if (!words) return
    if (!this.w.caption(this.apart([...words.childNodes], style, depth))) { this.children(words, style, depth); this.w.end(this.box) }
  }

  /** A table becomes one line for each row. false: it only arranges the page, so its cells are read as they come. */
  private table(el: Element, style: Style, depth: number): boolean {
    const cells = [...el.getElementsByTagName('*')].filter((c) => /^t[dh]$/.test(tagOf(c)))
    if (cells.some((c) => [...c.getElementsByTagName('*')].some((x) => BLOCK.has(tagOf(x)) && tagOf(x) !== 'p')) || cells.some((c) => (c.textContent ?? '').length > 400)) return false
    this.w.end(this.box)
    for (const part of [...el.getElementsByTagName('*')]) {
      if (tagOf(part) === 'caption') { this.children(part, style, depth); this.w.end(this.box) }
      if (tagOf(part) !== 'tr') continue
      this.marks(part)
      ;[...part.children].filter((c) => /^t[dh]$/.test(tagOf(c))).forEach((c, i) => {
        if (i) this.w.text('\u3000', {}, undefined, true)
        for (const n of c.childNodes) if (n.nodeType === 1 && tagOf(n as Element) === 'p') this.children(n as Element, style, depth); else if (n.nodeType === 1) this.element(n as Element, style, depth + 1); else if (n.nodeType === 3) this.w.text(n.nodeValue ?? '', style)
      })
      this.w.end(this.box)
    }
    return true
  }

  private pre(el: Element, style: Style): void {
    this.w.end(this.box)
    for (const l of (el.textContent ?? '').split(/\r?\n/)) { this.w.text(l, style); this.w.end(this.box, true) }
  }
}

export function readPage(src: PageSource): Part {
  const walker = new Walker(src)
  walker.element(src.root, {}, 0)
  walker.w.end({ type: 'p', level: 3, indent: 0 })
  return walker.w.finish()
}
