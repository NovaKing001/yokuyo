/** The part of Markdown that the pages in docs/ use. There is no HTML in it, and none is made of it. */
export type Inline = { kind: 'text' | 'code' | 'bold'; text: string } | { kind: 'link'; text: string; to: string }
export type Block =
  | { kind: 'heading'; level: 1 | 2 | 3; id: string; text: string }
  | { kind: 'text' | 'quote'; parts: Inline[] }
  | { kind: 'list'; ordered: boolean; items: Inline[][] }
  | { kind: 'table'; head: Inline[][]; rows: Inline[][][] }
  | { kind: 'code'; text: string }

/** The name GitHub gives a heading, so that a link works in both places. */
export const slug = (heading: string): string => heading.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').trim().replace(/\s/g, '-')

export function inline(text: string): Inline[] {
  const out: Inline[] = []
  let at = 0
  for (const m of text.matchAll(/`([^`]+)`|\*\*([^*]+)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g)) {
    if (m.index > at) out.push({ kind: 'text', text: text.slice(at, m.index) })
    out.push(m[1] !== undefined ? { kind: 'code', text: m[1] } : m[2] !== undefined ? { kind: 'bold', text: m[2] } : { kind: 'link', text: m[3], to: m[4] })
    at = m.index + m[0].length
  }
  if (at < text.length) out.push({ kind: 'text', text: text.slice(at) })
  return out
}
export const plain = (parts: Inline[]): string => parts.map((p) => p.text).join('')

const LIST = /^(-|\d+\.) /
const cells = (row: string): Inline[][] => row.trim().replace(/^\||\|$/g, '').split('|').map((c) => inline(c.trim()))

export function parse(source: string): Block[] {
  const lines = source.split(/\r?\n/)
  const out: Block[] = []
  const starts = (l: string) => !l.trim() || /^(#{1,3} |```|> |\||!\[)/.test(l) || LIST.test(l)
  for (let i = 0; i < lines.length;) {
    const line = lines[i]
    const heading = /^(#{1,3}) (.+)$/.exec(line)
    if (heading) {
      const text = plain(inline(heading[2]))
      out.push({ kind: 'heading', level: heading[1].length as 1 | 2 | 3, id: slug(text), text })
      i++
    } else if (line.startsWith('```')) {
      const from = ++i
      while (i < lines.length && !lines[i].startsWith('```')) i++
      out.push({ kind: 'code', text: lines.slice(from, i).join('\n') })
      i++
    } else if (line.startsWith('> ')) {
      out.push({ kind: 'quote', parts: inline(line.slice(2)) })
      i++
    } else if (line.startsWith('|')) {
      const from = i
      while (lines[i]?.startsWith('|')) i++
      out.push({ kind: 'table', head: cells(lines[from]), rows: lines.slice(from + 2, i).map(cells) })
    } else if (LIST.test(line)) {
      const items: string[] = []
      const ordered = line[0] !== '-'
      for (; i < lines.length && (LIST.test(lines[i]) || !starts(lines[i])); i++) {
        if (LIST.test(lines[i])) items.push(lines[i].replace(LIST, ''))
        else items.push(`${items.pop()} ${lines[i].trim()}`)
      }
      out.push({ kind: 'list', ordered, items: items.map(inline) })
    } else if (!line.trim() || line.startsWith('![')) i++ // pictures are for GitHub: here the app itself is in front of you
    else {
      const text = [line.trim()]
      while (++i < lines.length && !starts(lines[i])) text.push(lines[i].trim())
      out.push({ kind: 'text', parts: inline(text.join(' ')) })
    }
  }
  return out
}

export function textOf(b: Block): string {
  switch (b.kind) {
    case 'heading': case 'code': return b.text
    case 'text': case 'quote': return plain(b.parts)
    case 'list': return b.items.map(plain).join(' ')
    case 'table': return [b.head, ...b.rows].map((r) => r.map(plain).join(' ')).join(' ')
  }
}
