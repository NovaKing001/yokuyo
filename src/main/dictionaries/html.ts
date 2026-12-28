import type { DefNode } from '@shared/types'

const escape = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/\n/g, '<br>')
const PLAIN = new Set(['span', 'div', 'ol', 'ul', 'li', 'ruby', 'rt', 'rp', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th'])

function node(n: DefNode): string {
  if (typeof n === 'string') return escape(n)
  if (n.tag === 'br') return '<br>'
  // Pictures live in the dictionary, not in Anki. Their description stands for them.
  if (n.tag === 'img') return escape(n.image?.alt ?? '')
  const inside = (n.content ?? []).map(node).join('')
  if (!inside) return ''
  // Links and folding parts would lead nowhere on a card.
  const tag = PLAIN.has(n.tag) ? n.tag : n.tag === 'details' || n.tag === 'summary' ? 'div' : 'span'
  const span = [n.colSpan ? ` colspan="${Number(n.colSpan)}"` : '', n.rowSpan ? ` rowspan="${Number(n.rowSpan)}"` : ''].join('')
  return `<${tag}${span}>${inside}</${tag}>`
}

/** Definitions of one entry as plain HTML for a card. */
export function defsToHtml(defs: DefNode[][]): string {
  const all = defs.map((d) => d.map(node).join('')).filter(Boolean)
  return all.length > 1 ? `<ol>${all.map((d) => `<li>${d}</li>`).join('')}</ol>` : (all[0] ?? '')
}
