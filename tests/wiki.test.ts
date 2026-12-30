import { describe, expect, it } from 'vitest'
// @ts-expect-error a plain script without types
import { buildWiki } from '../scripts/build-wiki.mjs'

const WIKI = 'https://github.com/NovaKing001/yokuyo/wiki/'
const pages: Record<string, string> = buildWiki({
  releases: [{ tag_name: 'v9.9.9', published_at: '2026-12-30T00:00:00Z', html_url: 'https://example.org', body: '## New\n\n- a\n\n**To run it:** x' }],
})
const slug = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}\p{M}_ -]/gu, '').replaceAll(' ', '-')

// buildWiki itself stops when a section in wiki/pages.mjs or a link in docs/ no longer exists.
describe('the wiki made from docs/', () => {
  it('has no empty page, and no link that leads nowhere', () => {
    for (const [name, text] of Object.entries(pages)) {
      expect(text.trim().length, name).toBeGreaterThan(60)
      expect(text, name).not.toMatch(/\]\((?!https:\/\/)/)
      for (const [, to] of text.matchAll(/\]\(([^)]+)\)/g)) {
        if (!to.startsWith(WIKI)) continue
        const [page, at] = to.slice(WIKI.length).split('#')
        expect(pages[`${page}.md`], `${name}: ${to}`).toBeDefined()
        if (at) expect([...pages[`${page}.md`].matchAll(/^#+ (.+)$/gm)].map((m) => slug(m[1])), `${name}: ${to}`).toContain(at)
      }
    }
  })
  it('has the keys of all three pages in one place', () => {
    for (const key of ['| R |', '| O |', '| Shift+K, Ctrl+Z |']) expect(pages['Shortcuts.md']).toContain(key)
  })
  it('shows release notes without the steps to run them', () => {
    expect(pages['Release-notes.md']).toBe('## 9.9.9\n\n2026-12-30 · [Download](https://example.org)\n\n### New\n\n- a\n')
  })
})
