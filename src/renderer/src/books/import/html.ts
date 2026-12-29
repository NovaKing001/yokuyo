import type { NewBook } from '@shared/books'
import { readCss } from './css'
import { all, line, parseHtml, readPage, tagOf } from './dom'
import { assemble, headings, resolveLinks, type Part } from './writer'

const NOISE = 'script, style, noscript, template, nav, footer, form, [hidden]'
/** How much there is to read: Japanese counts, everything else a little. Links are mostly menus. */
function amounts(body: Element): Map<Element, number> {
  const out = new Map<Element, number>()
  const noise = new Set(body.querySelectorAll(NOISE))
  const letters = (s: string): number => (s.match(/[\u3040-\u30ff\u3400-\u9fff]/g) ?? []).length + 0.2 * (s.match(/[a-z]/gi) ?? []).length
  const walk = (el: Element, depth: number): number => {
    if (noise.has(el) || depth > 400) return 0
    let n = 0
    for (const c of el.childNodes) n += c.nodeType === 3 ? letters(c.nodeValue ?? '') : c.nodeType === 1 ? walk(c as Element, depth + 1) : 0
    if (tagOf(el) === 'a') n *= 0.1
    out.set(el, n)
    return n
  }
  walk(body, 0)
  return out
}

/** The part of a saved web page that somebody came for. sure: false when it may have missed something */
export function articleOf(body: Element): { root: Element; sure: boolean } {
  const amount = amounts(body)
  const whole = amount.get(body) ?? 0
  const size = (el: Element): number => amount.get(el) ?? 0
  const named = [...body.querySelectorAll('article, main, [role="main"], [itemprop="articleBody"]')].sort((a, b) => size(b) - size(a))[0]
  let root = body
  if (named && size(named) >= Math.max(100, whole * 0.4)) root = named
  // Otherwise inwards for as long as nearly everything is in one place.
  else for (;;) {
    const best = [...root.children].sort((a, b) => size(b) - size(a))[0]
    if (!best || size(best) < size(root) * 0.7 || /^(?:p|h[1-6]|span|table|pre|ruby|a|b|em|strong|font)$/.test(tagOf(best))) break
    root = best
  }
  const n = size(root)
  return { root, sure: n >= 200 || n >= whole * 0.9 ? n >= whole * 0.5 : false }
}

export function htmlToBook(text: string, name: string, wholePage = false): { book: NewBook; sure: boolean } {
  const doc = parseHtml(text)
  const body = doc.body ?? doc.documentElement
  const rules = all(doc, 'style').flatMap((s) => readCss(s.textContent ?? ''))
  // Pictures of a saved page stay where they are; only a book in one file has its text here.
  const page = (root: Element, web: boolean): Part => readPage({ doc, root, rules, picture: () => null, web })
  const aozora = doc.querySelector('.main_text')
  const { root, sure } = aozora ? { root: aozora, sure: true } : wholePage ? { root: body, sure: true } : articleOf(body)
  let parts = [page(root, !aozora && !wholePage)]
  if (aozora) parts = byHeadings(parts[0])
  const { chapters, find } = assemble(parts)
  resolveLinks(parts, (i, href) => {
    if (/^https?:/i.test(href)) return href
    if (!href.startsWith('#')) return null
    let id = href.slice(1)
    try { id = decodeURIComponent(id) } catch { /* as it is */ }
    const at = parts.findIndex((p) => p.ids.has(id))
    return at < 0 ? null : find(at < 0 ? i : at, id)
  })
  const meta = (...names: string[]): string => names.map((n) => line(doc.querySelector(`meta[name="${n}"], meta[property="${n}"]`)?.getAttribute('content'))).find(Boolean) ?? ''
  const title = (aozora && line(doc.querySelector('h1.title, .title')?.textContent)) || meta('og:title', 'twitter:title') || line(doc.querySelector('head > title, title')?.textContent) || line(doc.querySelector('h1')?.textContent) || name
  const author = (aozora && line(doc.querySelector('h2.author, .author')?.textContent)) || meta('author', 'article:author')
  return { book: { title, author: /^https?:/.test(author) ? '' : author, kind: 'html', contents: headings(chapters, aozora ? 3 : 2), chapters }, sure }
}

/** A whole book on one page: each heading begins a chapter, unless another heading stands right before it. */
function byHeadings(part: Part): Part[] {
  const cuts = [0]
  let text = false
  part.blocks.forEach((b, i) => {
    const head = b.type === 'h' && b.level <= 2
    if ((head && text) || (b.type === 'break' && i > 0)) { cuts.push(b.type === 'break' ? i + 1 : i); text = false }
    if (b.type === 'p' && b.runs.length) text = true
  })
  return [...new Set(cuts)].map((from, k, all) => {
    const to = all[k + 1] ?? part.blocks.length
    const blocks = part.blocks.slice(from, to)
    while (blocks.at(-1)?.type === 'break') blocks.pop()
    return { blocks, ids: new Map([...part.ids].filter(([, s]) => s.block >= from && s.block < to).map(([id, s]) => [id, { ...s, block: s.block - from }])) }
  }).filter((p) => p.blocks.length)
}
