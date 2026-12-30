import type { DefNode } from '@shared/types'

const escape = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/\n/g, '<br>')
const PLAIN = new Set(['span', 'div', 'ol', 'ul', 'li', 'ruby', 'rt', 'rp', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th'])
/** Loose text here is no part of the page, so it isn't counted either (Definitions.tsx). */
const ROWS = /^(table|thead|tbody|tfoot|tr)$/

export type Bold = { from: number; to: number }[]

/** The text of a definition, with some of its characters in bold. Pieces of text are counted in the order they are shown. */
function writer(bold: Bold): (n: DefNode, loose?: boolean) => string {
  let at = 0
  const text = (s: string): string => {
    const start = at
    at += s.length
    const edges = [...new Set([0, s.length, ...bold.flatMap((b) => [b.from - start, b.to - start]).filter((x) => x > 0 && x < s.length)])].sort((a, b) => a - b)
    return edges.slice(1).map((to, i) => {
      const from = edges[i]
      const piece = escape(s.slice(from, to))
      return bold.some((b) => b.from - start <= from && b.to - start >= to) ? `<b>${piece}</b>` : piece
    }).join('')
  }
  const node = (n: DefNode, loose = false): string => {
    if (typeof n === 'string') return loose ? escape(n) : text(n)
    if (n.tag === 'br') return '<br>'
    // Pictures live in the dictionary, not in Anki. Their description stands for them.
    if (n.tag === 'img') return escape(n.image?.alt ?? '')
    const inside = (n.content ?? []).map((c) => node(c, ROWS.test(n.tag))).join('')
    if (!inside) return ''
    if (n.tag === 'a' && n.href) return `<a href="${escape(n.href)}">${inside}</a>`
    // Links to other words and folding parts would lead nowhere on a card.
    const tag = PLAIN.has(n.tag) ? n.tag : n.tag === 'details' || n.tag === 'summary' ? 'div' : 'span'
    const heavy = n.style?.fontWeight === 'bold' ? ' style="font-weight: bold"' : ''
    const span = [n.colSpan ? ` colspan="${Number(n.colSpan)}"` : '', n.rowSpan ? ` rowspan="${Number(n.rowSpan)}"` : ''].join('')
    return `<${tag}${span}${heavy}>${inside}</${tag}>`
  }
  return node
}

/** Definitions of one entry as plain HTML for a card. `bold`: the characters of a definition to be bold */
export function defsToHtml(defs: DefNode[][], bold: (def: number) => Bold = () => []): string {
  const all = defs.map((d, i) => { const write = writer(bold(i)); return d.map((n) => write(n)).join('').replace(/<\/b><b>/g, '') }).filter(Boolean)
  return all.length > 1 ? `<ol>${all.map((d) => `<li>${d}</li>`).join('')}</ol>` : (all[0] ?? '')
}
