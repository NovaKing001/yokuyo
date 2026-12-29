import { parse, textOf, type Block } from './markdown'

/** The pages of docs/, as they are on GitHub. A new file there shows up by itself; this list only puts them in order. */
const ORDER = ['README', 'getting-started', 'troubleshooting', 'practice', 'watching', 'reading', 'words', 'lessons', 'your-data']

export interface Page { id: string; title: string; blocks: Block[] }
/** A heading and what stands under it, up to the next one. */
export interface Section { page: Page; id: string; title: string; text: string; /** without the messages it quotes */ about: string; quotes: string[] }

const files = import.meta.glob<string>('../../../../docs/*.md', { query: '?raw', import: 'default', eager: true })
const place = (id: string) => (ORDER.includes(id) ? ORDER.indexOf(id) : ORDER.length)
export const PAGES: Page[] = Object.entries(files)
  .map(([path, source]) => {
    const id = /([^/]+)\.md$/.exec(path)![1]
    const blocks = parse(source)
    const title = blocks.find((b) => b.kind === 'heading')
    return { id, title: title ? textOf(title) : id, blocks }
  })
  .sort((a, b) => place(a.id) - place(b.id) || a.title.localeCompare(b.title))

export const SECTIONS: Section[] = PAGES.flatMap((page) => {
  const out: Section[] = []
  for (const b of page.blocks) {
    if (b.kind === 'heading') { out.push({ page, id: b.id, title: b.text, text: '', about: '', quotes: [] }); continue }
    const now = out.at(-1)
    if (!now) continue
    now.text += `${textOf(b)} `
    if (b.kind === 'quote') now.quotes.push(textOf(b)); else now.about += `${textOf(b)} `
  }
  return out
})

/** Upper case, and the two ways to write a quotation mark, make no difference. */
const norm = (s: string) => s.toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"')

export function search(query: string): Section[] {
  const words = norm(query).split(/\s+/).filter(Boolean)
  if (!words.length) return []
  return SECTIONS
    .map((s) => {
      const [title, text] = [norm(s.title), norm(s.text)]
      const points = words.map((w) => (title.includes(w) ? 3 : 0) + (text.includes(w) ? 1 : 0))
      return { s, points: points.includes(0) ? 0 : points.reduce((a, b) => a + b, 0) + (text.includes(norm(query.trim())) ? 2 : 0) }
    })
    .filter((x) => x.points > 0)
    .sort((a, b) => b.points - a.points)
    .map((x) => x.s)
}

/** The section that quotes this error message. The longest quote wins, as it says the most. */
export function helpFor(message: string): { page: string; at: string } | undefined {
  const said = norm(message)
  let best: Section | undefined, length = 0
  for (const s of SECTIONS) for (const q of s.quotes) if (q.length > length && said.includes(norm(q))) { best = s; length = q.length }
  return best && { page: best.page.id, at: best.id }
}
