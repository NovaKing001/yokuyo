import type { DefElement, DefNode, DefTag } from '@shared/types'

/**
 * Dictionaries come from strangers. What an entry holds is rebuilt here from a short list of harmless parts,
 * and the page builds its own elements from those: no HTML, scripts, addresses or styles of the file get through as they are.
 */
const TAGS = new Set<string>(['span', 'div', 'ol', 'ul', 'li', 'ruby', 'rt', 'rp', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th', 'details', 'summary'])
const MAX_NODES = 20_000
const MAX_DEPTH = 80

const KEYWORDS: Record<string, RegExp> = {
  fontStyle: /^(normal|italic)$/,
  fontWeight: /^(normal|bold)$/,
  fontSize: /^(0?\.[5-9]\d*|1(\.[0-5]\d*)?)em$|^([5-9]\d|1[0-5]\d)%$|^(x-small|small|smaller|medium|large|larger)$/,
  verticalAlign: /^(baseline|sub|super|text-top|text-bottom|middle|top|bottom)$/,
  textAlign: /^(start|end|left|right|center)$/,
  listStyleType: /^[a-z-]{1,40}$|^"[^"\\]{0,8}"$/,
  textDecorationLine: /^(none|underline|overline|line-through)$/,
}

type Raw = Record<string, unknown>
const isObject = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v)
const size = (v: unknown, max: number): number | undefined => (typeof v === 'number' && v > 0 && Number.isFinite(v) ? Math.min(v, max) : undefined)
const count = (v: unknown): number | undefined => (Number.isInteger(v) && (v as number) > 1 && (v as number) <= 50 ? (v as number) : undefined)

function styleOf(raw: unknown): Record<string, string> | undefined {
  if (!isObject(raw)) return undefined
  const out: Record<string, string> = {}
  for (const [k, test] of Object.entries(KEYWORDS)) {
    const v = raw[k]
    if (typeof v === 'string' && test.test(v)) out[k] = v
  }
  return Object.keys(out).length ? out : undefined
}

/** Where a link leads: a word of the dictionary, or a web page. Anything else is only text. */
function linkOf(href: unknown): { look: string } | { href: string } | null {
  if (typeof href !== 'string') return null
  if (href.startsWith('?')) {
    const look = new URLSearchParams(href).get('query')?.trim()
    return look ? { look: look.slice(0, 100) } : null
  }
  try {
    const u = new URL(href)
    return u.protocol === 'https:' || u.protocol === 'http:' ? { href: u.href } : null
  } catch {
    return null
  }
}

/** Dictionaries keep the characters that no font has as pictures, and call them gaiji. */
const GAIJI = /gaiji|外字/i
/** A sign that stands in the text like a letter. Its size is only in the styles of the file, which aren't used, so it shows in how the picture is named. */
function isSign(raw: Raw): boolean {
  const data = isObject(raw.data) ? raw.data : {}
  return GAIJI.test(String(raw.path).split('/').slice(0, -1).join('/')) || Object.entries(data).some(([k, v]) => GAIJI.test(k) || (k === 'class' && typeof v === 'string' && GAIJI.test(v)))
}

/** What a picture is called in its data. Signs often have a wrong name there, 〓 or that of another sign, so only one like ［参考］ counts. */
function named(raw: Raw, sign: boolean): unknown {
  const alt = isObject(raw.data) ? raw.data.alt : undefined
  return sign && !(typeof alt === 'string' && /^［[^］]{1,10}］$/.test(alt)) ? undefined : alt
}

function image(raw: Raw): DefElement | null {
  if (typeof raw.path !== 'string') return null
  const em = raw.sizeUnits === 'em'
  const height = size(raw.preferredHeight ?? raw.height, em ? 40 : 1200)
  const given = size(raw.preferredWidth ?? raw.width, em ? 40 : 1200)
  const sign = !given && !height && isSign(raw)
  // A drawing in SVG often has no size of its own and would fill the page. Yomitan takes 100 pixels then.
  const width = given ?? (!height && !sign && /\.svg$/i.test(raw.path) ? 100 : undefined)
  const alt = [raw.alt, raw.title, raw.description, named(raw, sign)].find((t): t is string => typeof t === 'string' && !!t.trim())
  return { tag: 'img', image: { path: raw.path, ...(width ? { width } : {}), ...(height ? { height } : {}), ...(em ? { em } : {}), ...(raw.appearance === 'monochrome' ? { mono: true } : {}), ...(sign ? { sign: true } : {}), alt: alt?.slice(0, 300) ?? '' } }
}

/** One definition as the file has it, made safe. */
export function cleanDefinition(raw: unknown): DefNode[] {
  let left = MAX_NODES
  const walk = (node: unknown, depth: number): DefNode[] => {
    if (--left < 0 || depth > MAX_DEPTH) return []
    if (typeof node === 'string') return node ? [node] : []
    if (Array.isArray(node)) {
      const out: DefNode[] = []
      for (const n of node) {
        if (left < 0) break
        out.push(...walk(n, depth + 1))
      }
      return out
    }
    if (!isObject(node)) return []
    if (node.tag === 'br') return [{ tag: 'br' }]
    if (node.tag === 'img') {
      const img = image(node)
      return img ? [img] : []
    }
    const content = walk(node.content, depth + 1)
    const lang = typeof node.lang === 'string' && /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8}){0,3}$/.test(node.lang) ? { lang: node.lang } : {}
    if (node.tag === 'a') {
      const link = linkOf(node.href)
      return link ? [{ tag: 'a', content, ...lang, ...link }] : content
    }
    if (typeof node.tag !== 'string' || !TAGS.has(node.tag)) return content
    const style = styleOf(node.style)
    const colSpan = count(node.colSpan)
    const rowSpan = count(node.rowSpan)
    return [{ tag: node.tag as DefTag, content, ...lang, ...(style ? { style } : {}), ...(colSpan ? { colSpan } : {}), ...(rowSpan ? { rowSpan } : {}) }]
  }
  if (isObject(raw)) {
    if (raw.type === 'text') return walk(raw.text, 0)
    if (raw.type === 'image') return walk({ ...raw, tag: 'img' }, 0)
    if (raw.type === 'structured-content') return walk(raw.content, 0)
    return []
  }
  // [word, [rules]] only says which other word this is a form of
  return typeof raw === 'string' ? walk(raw, 0) : []
}

const BLOCKS = new Set(['div', 'li', 'ol', 'ul', 'table', 'tr', 'details', 'summary'])
/** The words of a definition, with a line for each block. Furigana is left out. */
export function plainText(nodes: DefNode[]): string {
  let out = ''
  const walk = (list: DefNode[]): void => {
    for (const n of list) {
      if (typeof n === 'string') out += n
      else if (n.tag === 'br') out += '\n'
      else if (n.tag !== 'rt' && n.tag !== 'rp') {
        const block = BLOCKS.has(n.tag)
        if (block) out += '\n'
        walk(n.content ?? [])
        if (block) out += '\n'
      }
    }
  }
  walk(nodes)
  return out
}

/** The first sense of an article that is laid out as a list, however deep it lies below word classes and the like. */
function firstSense(nodes: DefNode[]): DefNode[] | null {
  const lists = (list: DefNode[]): DefElement | undefined => {
    for (const n of list) {
      if (typeof n === 'string') continue
      const found = n.tag === 'ol' || n.tag === 'ul' ? n : lists(n.content ?? [])
      if (found) return found
    }
    return undefined
  }
  const first = lists(nodes)?.content?.find((n): n is DefElement => typeof n !== 'string' && n.tag === 'li')?.content
  if (!first) return null
  const at = first.findIndex((n) => typeof n !== 'string' && lists([n]))
  if (at < 0) return first
  // What stands before a list inside is the sense itself, or only a word class like "noun".
  const before = first.slice(0, at)
  const text = plainText(before).trim()
  return text.length > 24 || text.includes('。') ? before : (firstSense(first) ?? first)
}
/** Without what is folded away (origins, examples) and links to the source. */
const essence = (nodes: DefNode[]): DefNode[] =>
  nodes.flatMap((n): DefNode[] => (typeof n === 'string' ? [n] : n.tag === 'details' || n.href ? [] : [{ ...n, ...(n.content ? { content: essence(n.content) } : {}) }]))

/** The start of a definition, for a list. Many files repeat the headword on the first line: はし【橋】 */
export function glossOf(nodes: DefNode[], words: string[]): string {
  const main = essence(nodes)
  const lines = plainText(firstSense(main) ?? main).split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean)
  const bare = (s: string): string => s.replace(/[\s・‐\-－·。、]/g, '')
  const isHead = (l: string): boolean => /^[^。]{0,40}【[^】]*】[^。]{0,20}$/.test(l) || words.some((w) => bare(l) === bare(w))
  while (lines.length > 1 && isHead(lines[0])) lines.shift()
  const text = lines.join(' ')
  return text.length > 120 ? `${text.slice(0, 119)}…` : text
}
