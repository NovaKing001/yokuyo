// Makes the pages of the GitHub wiki from docs/, so that nothing is written twice.
// Which section goes on which page is in wiki/pages.mjs.
//
//   node scripts/build-wiki.mjs [folder] [releases.json]
//
// releases.json is the answer of GitHub's /repos/…/releases. Without it, that page only links there.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { GROUPS } from '../wiki/pages.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const REPO = 'https://github.com/NovaKing001/yokuyo'
const IMAGES = 'https://raw.githubusercontent.com/NovaKing001/yokuyo/main/docs/images'
const PAGES = GROUPS.flatMap(([, pages]) => pages)

const slug = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}\p{M}_ -]/gu, '').replaceAll(' ', '-')
const url = (title, at) => `${REPO}/wiki/${title.replaceAll(' ', '-')}${at ? `#${at}` : ''}`

/** Runs `change` on every line outside of code blocks. */
function eachLine(text, change) {
  let code = false
  return text.split('\n').map((line) => {
    if (line.startsWith('```')) { code = !code; return line }
    return code ? line : change(line)
  }).join('\n')
}

/** Cuts a file at its "## " headings. The first part is what stands before them, without the title. */
function cut(text) {
  const parts = [{ name: '', lines: [] }]
  let code = false
  for (const line of text.split('\n')) {
    if (line.startsWith('```')) code = !code
    if (!code && line.startsWith('# ')) continue
    if (!code && line.startsWith('## ')) parts.push({ name: line.slice(3).trim(), lines: [] })
    else parts.at(-1).lines.push(line)
  }
  return parts.map(({ name, lines }) => ({ name, text: lines.join('\n').trim() }))
}

const headings = (text) => {
  const found = []
  eachLine(text, (line) => { const m = /^#{2,6} (.+)/.exec(line); if (m) found.push(slug(m[1])); return line })
  return found
}

export function buildWiki({ read = (f) => readFileSync(join(ROOT, f), 'utf8'), releases } = {}) {
  const files = {}
  for (const name of new Set(PAGES.flatMap((p) => p.from ?? []))) files[name] = cut(read(`docs/${name}.md`))

  // Where each heading of docs/ ends up: "words#pictures" → the page and the place on it.
  const places = new Map()
  const bodies = new Map()
  for (const page of PAGES.filter((p) => p.from)) {
    const taken = PAGES.flatMap((p) => (p !== page && p.from === page.from && p.sections) || [])
    const parts = page.sections
      ? page.sections.map((s) => files[page.from].find((f) => f.name === s) ?? fail(`docs/${page.from}.md has no section "${s}" anymore. Change it in wiki/pages.mjs too.`))
      : files[page.from].filter((f) => !taken.includes(f.name))
    if (!page.sections) places.set(`${page.from}#`, { title: page.title })
    // A heading that says the same as the title of the page is left out. If it is the only one, what is below it moves up.
    const alone = parts.filter((p) => p.name).length === 1
    const body = parts.map((p) => {
      const bare = p.name === page.title || (alone && page.sections)
      if (p.name) places.set(`${page.from}#${slug(p.name)}`, { title: page.title, at: bare ? '' : slug(p.name) })
      for (const at of headings(p.text)) places.set(`${page.from}#${at}`, { title: page.title, at })
      const text = alone ? eachLine(p.text, (l) => l.replace(/^#(#{2,})/, '$1')) : p.text
      return p.name && !bare ? `## ${p.name}\n\n${text}` : text
    }).filter(Boolean).join('\n\n')
    bodies.set(page.title, { from: page.from, body })
  }

  const links = (from, text) => eachLine(text, (line) => line
    .replace(/\]\(images\//g, `](${IMAGES}/`)
    .replace(/\]\((?!https?:)([^)#]*?)(?:\.md)?(?:#([^)]*))?\)/g, (_, file, at = '') => {
      const place = places.get(`${file || from}#${at}`) ?? fail(`docs/${from}.md links to ${file}#${at}, which isn't there.`)
      return `](${url(place.title, place.at)})`
    }))

  const out = {}
  for (const [title, { from, body }] of bodies) out[title] = links(from, body)
  for (const page of PAGES.filter((p) => p.shortcuts)) {
    out[page.title] = 'All of them can be changed in **Settings, Shortcuts**. On a Mac, press Command (⌘) in place of Ctrl.\n\n' + page.shortcuts.map(([name, from]) => {
      const table = /^#{2,3} Shortcuts\n+((?:\|.*(?:\n|$))+)/m.exec(read(`docs/${from}.md`))?.[1] ?? fail(`docs/${from}.md has no table of shortcuts.`)
      return `## ${name}\n\n${links(from, table.trim())}`
    }).join('\n\n')
  }
  for (const page of PAGES.filter((p) => p.releases)) out[page.title] = releaseNotes(releases)

  const list = (line) => GROUPS.map(([name, pages]) => `### ${name}\n\n${pages.map(line).join('\n')}`).join('\n\n')
  out.Home = `${links('home', read('wiki/home.md').trim())}\n\n${list((p) => `- [${p.title}](${url(p.title)}): ${p.about}`)}`
  out._Sidebar = `**[Home](${REPO}/wiki)**\n\n${list((p) => `- [${p.title}](${url(p.title)})`)}\n\n**[Download](${REPO}/releases/latest)**`
  out._Footer = `This wiki describes the newest released version. The same guide is in the app: press the question mark at the top right. Something wrong or missing here? [Tell us](${REPO}/issues).`
  return Object.fromEntries(Object.entries(out).map(([title, text]) => [`${title.replaceAll(' ', '-')}.md`, `${text}\n`]))
}

function releaseNotes(releases) {
  const shown = (releases ?? []).filter((r) => !r.draft && !r.prerelease)
  if (!shown.length) return `See [Releases](${REPO}/releases).`
  return shown.map((r) => {
    const body = (r.body ?? '').replaceAll('\r', '').split('\n').filter((l) => !l.startsWith('**To run it')).join('\n').trim()
    return `## ${r.tag_name.replace(/^v/, '')}\n\n${r.published_at.slice(0, 10)} · [Download](${r.html_url})\n\n${eachLine(body, (l) => l.replace(/^(#{1,4}) /, (_, h) => `${'#'.repeat(Math.max(3, h.length + 1))} `))}`
  }).join('\n\n')
}

function fail(message) { throw new Error(message) }

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [folder = 'dist/wiki', file] = process.argv.slice(2)
  const pages = buildWiki({ releases: file && JSON.parse(readFileSync(file, 'utf8')).flat() })
  mkdirSync(folder, { recursive: true })
  for (const [name, text] of Object.entries(pages)) writeFileSync(join(folder, name), text)
  console.log(`${Object.keys(pages).length} pages in ${folder}`)
}
