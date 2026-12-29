import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { systemName } from '../../src/main/about'
import { classify } from '../../src/main/youtube/messages'
import { helpFor, PAGES, search, SECTIONS } from '../../src/renderer/src/help/docs'
import { parse, slug, type Block, type Inline } from '../../src/renderer/src/help/markdown'
import { reportText } from '../../src/renderer/src/help/report'
import { SETTINGS_SECTIONS } from '../../src/renderer/src/settings/sections'
import { useApp } from '../../src/renderer/src/store/app'

const inlines = (b: Block): Inline[] => (b.kind === 'text' || b.kind === 'quote' ? b.parts : b.kind === 'list' ? b.items.flat() : b.kind === 'table' ? [b.head, ...b.rows].flat(2) : [])
const all = PAGES.flatMap((page) => page.blocks.flatMap((b) => inlines(b).map((part) => ({ page, part }))))
const same = (s: string) => s.replaceAll("\\'", "'").replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
const source = same(readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f) && !f.includes('dev')).map((f) => readFileSync(join('src', f), 'utf8')).join('\n'))

describe('the help pages', () => {
  it('are all there, the overview first, and the overview leads to each', () => {
    expect(PAGES[0].id).toBe('README')
    const linked = all.flatMap(({ page, part }) => (page.id === 'README' && part.kind === 'link' ? [part.to] : []))
    for (const p of PAGES.slice(1)) expect(linked, p.id).toContain(`${p.id}.md`)
  })
  it('have no link that leads nowhere', () => {
    for (const { page, part } of all) {
      if (part.kind !== 'link' || /^https:/.test(part.to)) continue
      const [file, at] = part.to.split('#')
      const to = file ? PAGES.find((p) => `${p.id}.md` === file) : page
      expect(to, `${page.id}: ${part.to}`).toBeDefined()
      if (at) expect(SECTIONS.some((s) => s.page === to && s.id === at), `${page.id}: ${part.to}`).toBe(true)
    }
  })
  it('have no two headings on a page that a link could mix up', () => {
    for (const p of PAGES) { const ids = SECTIONS.filter((s) => s.page === p).map((s) => s.id); expect(new Set(ids).size, p.id).toBe(ids.length) }
  })
  it('only name sections of Settings that exist', () => {
    const names = all.flatMap(({ part }) => (part.kind === 'bold' && part.text.startsWith('Settings, ') ? [part.text.slice(10)] : []))
    expect(names.length).toBeGreaterThan(20)
    for (const n of names) expect(SETTINGS_SECTIONS.map(([, name]) => name), n).toContain(n)
  })
  it('only quote messages that the app still says', () => {
    const quotes = SECTIONS.flatMap((s) => s.quotes)
    expect(quotes.length).toBeGreaterThan(50)
    for (const q of quotes) expect(source.includes(same(q)), q).toBe(true)
  })
})

describe('finding help', () => {
  it('leads from an error to what to do about it', () => {
    expect(helpFor("Anki isn't running. Start it and try again.")).toEqual({ page: 'troubleshooting', at: 'yokuyo-cant-reach-anki' })
    expect(helpFor(classify('ERROR: [youtube] x: HTTP Error 403: Forbidden').message)).toEqual({ page: 'troubleshooting', at: 'a-download-fails' })
    expect(helpFor(classify("ERROR: [youtube] x: Sign in to confirm you're not a bot").message)).toEqual({ page: 'troubleshooting', at: 'youtube-wants-me-to-sign-in' })
    expect(helpFor('This isn’t anything we know.')).toBeUndefined()
  })
  it('takes any quotation marks and any order of words', () => {
    expect(search('running ANKI isn’t')[0].id).toBe('yokuyo-cant-reach-anki')
    expect(search('bluetooth')[0].id).toBe('bluetooth-sounds-bad-or-late')
    expect(search('  ')).toEqual([])
    expect(search('xyzzy')).toEqual([])
  })
  it('puts Help on an error message, and Help knows the way back', async () => {
    const { fail, go } = useApp.getState()
    go({ name: 'studio', mediaId: 'a' })
    fail(new Error("Anki isn't running. Start it and try again."))
    expect(useApp.getState().toasts.at(-1)?.text).toContain('Anki')
    await vi.waitFor(() => expect(useApp.getState().toasts.at(-1)?.action?.label).toBe('Help'))
    useApp.getState().toasts.at(-1)!.action!.run()
    expect(useApp.getState().route).toEqual({ name: 'help', page: 'troubleshooting', at: 'yokuyo-cant-reach-anki', back: { name: 'studio', mediaId: 'a' } })
  })
})

describe('reading Markdown', () => {
  it('names headings like GitHub does', () => {
    expect(slug("Lines and sound don't fit")).toBe('lines-and-sound-dont-fit')
    expect(slug('Say anything')).toBe('say-anything')
  })
  it('knows what the pages use, and takes HTML for text', () => {
    expect(parse('# A `b`\n\none\ntwo **x** [y](z.md#q)\n\n- a\n  more\n- b\n\n1. c\n\n> said\n\n```sh\nls | wc\n```\n\n| A | B |\n|---|---|\n| 1 | `2` |\n\n![pic](x.png)\n<b>no</b>')).toEqual([
      { kind: 'heading', level: 1, id: 'a-b', text: 'A b' },
      { kind: 'text', parts: [{ kind: 'text', text: 'one two ' }, { kind: 'bold', text: 'x' }, { kind: 'text', text: ' ' }, { kind: 'link', text: 'y', to: 'z.md#q' }] },
      { kind: 'list', ordered: false, items: [[{ kind: 'text', text: 'a more' }], [{ kind: 'text', text: 'b' }]] },
      { kind: 'list', ordered: true, items: [[{ kind: 'text', text: 'c' }]] },
      { kind: 'quote', parts: [{ kind: 'text', text: 'said' }] },
      { kind: 'code', text: 'ls | wc' },
      { kind: 'table', head: [[{ kind: 'text', text: 'A' }], [{ kind: 'text', text: 'B' }]], rows: [[[{ kind: 'text', text: '1' }], [{ kind: 'code', text: '2' }]]] },
      { kind: 'text', parts: [{ kind: 'text', text: '<b>no</b>' }] },
    ])
  })
})

describe('the details for a report', () => {
  it('say what is needed and nothing about the person', () => {
    expect(systemName('NAME="Arch Linux"\nPRETTY_NAME="Arch Linux"\nID=arch')).toBe('Arch Linux')
    const text = reportText({ version: '1.11.0', system: 'Arch Linux', kernel: 'Linux 7.0 x64' },
      { ytdlp: { ok: true, version: '2026.12.01', path: '/home/dana/yt-dlp', source: 'custom' }, ffmpeg: { ok: false } },
      { ok: true, custom: false, models: [], active: 'small', gpu: { state: 'on', name: 'Radeon' } })
    expect(text).toContain('yt-dlp: 2026.12.01 (custom)')
    expect(text).toContain('Radeon (on)')
    expect(text).not.toContain('dana')
  })
})
