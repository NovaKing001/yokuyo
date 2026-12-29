/** The few things that matter in the styles of a book. All others, colors and fonts above all, are the reader's own. */
export interface Look {
  tcy?: boolean
  dots?: boolean
  bold?: boolean
  /** written from left to right; next to vertical text that is 縦中横 as well */
  flat?: boolean
  align?: 'start' | 'center' | 'end'
  hidden?: boolean
  /** begins a new page */
  fresh?: boolean
  /** a picture that is no higher than the letters around it */
  small?: boolean
}
export interface Rule { selector: string; look: Look }

const MAX_CSS = 2_000_000
const MAX_RULES = 5000

/** Without comments; goes through the text once. */
function bare(css: string): string {
  let out = ''
  for (let at = 0; ;) {
    const from = css.indexOf('/*', at)
    if (from < 0) return out + css.slice(at)
    out += css.slice(at, from)
    const to = css.indexOf('*/', from + 2)
    if (to < 0) return out
    at = to + 2
  }
}

export function readLook(declarations: string): Look | null {
  const look: Look = {}
  for (const d of declarations.split(';')) {
    const colon = d.indexOf(':')
    if (colon < 0) continue
    const name = d.slice(0, colon).trim().toLowerCase().replace(/^-(?:epub|webkit|ms|moz)-/, '')
    const value = d.slice(colon + 1).replace(/!\s*important/i, '').trim().toLowerCase()
    if (name === 'text-combine-upright' || name === 'text-combine' || name === 'text-combine-horizontal') look.tcy = value === 'all' || value === 'horizontal'
    else if (name === 'text-emphasis' || name === 'text-emphasis-style') look.dots = !!value && !/^(none|initial|unset)\b/.test(value)
    else if (name === 'writing-mode') look.flat = /^(horizontal|lr)/.test(value)
    else if (name === 'font-weight') look.bold = value === 'bold' || value === 'bolder' || Number(value) >= 600
    else if (name === 'text-align') look.align = value === 'center' ? 'center' : value === 'right' || value === 'end' ? 'end' : 'start'
    else if (name === 'display') look.hidden = value === 'none'
    else if (name === 'page-break-before' || name === 'break-before') look.fresh = /^(always|page|left|right|recto|verso)$/.test(value)
    else if (name === 'height' || name === 'width') { const em = /^([\d.]+)r?em$/.exec(value); if (em) look.small = Number(em[1]) <= 2 }
  }
  return Object.keys(look).length ? look : null
}

/** `load`: the text of a style sheet that this one imports */
export function readCss(css: string, load: (href: string) => Rule[] = () => []): Rule[] {
  const text = bare(css.slice(0, MAX_CSS))
  const rules: Rule[] = []
  let at = 0
  while (at < text.length && rules.length < MAX_RULES) {
    const open = text.indexOf('{', at)
    const semi = text.indexOf(';', at)
    if (text.slice(at, at + 200).trimStart().startsWith('@') && semi >= 0 && (open < 0 || semi < open)) {
      const url = /^\s*@import\s+(?:url\(\s*)?["']?([^"')\s;]+)/i.exec(text.slice(at, Math.min(semi, at + 1000)))
      if (url) rules.push(...load(url[1]))
      at = semi + 1
      continue
    }
    if (open < 0) break
    const head = text.slice(at, open).trim()
    let end = text.indexOf('}', open)
    if (end < 0) end = text.length
    if (head.startsWith('@')) {
      // A block for other devices, or a font: over it, with everything inside.
      let depth = 1
      let i = open + 1
      for (; i < text.length && depth; i++) if (text[i] === '{') depth++; else if (text[i] === '}') depth--
      at = i
      continue
    }
    const look = head.length < 4000 ? readLook(text.slice(open + 1, end)) : null
    if (look) for (const s of head.split(',')) if (s.trim() && s.length < 200) rules.push({ selector: s.trim(), look })
    at = end + 1
  }
  return rules
}

const count = (s: string, re: RegExp): number => (s.match(re) ?? []).length
const weight = (s: string): number => count(s, /#/g) * 10_000 + count(s, /[.[:]/g) * 100 + count(s, /(?:^|[\s>+~])[a-z]/gi)

/** What the rules say about each element of a page. */
export function looksOf(doc: Document, rules: Rule[]): (el: Element) => Look {
  const looks = new Map<Element, Look>()
  for (const { selector, look } of [...rules].sort((a, b) => weight(a.selector) - weight(b.selector))) {
    let found: Iterable<Element> = []
    try { found = doc.querySelectorAll(selector) } catch { /* not a selector that this browser knows */ }
    for (const el of found) looks.set(el, { ...looks.get(el), ...look })
  }
  return (el) => {
    const style = el.getAttribute('style')
    const own = style ? readLook(style) : null
    const sheet = looks.get(el)
    return own ? { ...sheet, ...own } : sheet ?? {}
  }
}
