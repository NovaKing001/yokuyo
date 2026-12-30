import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { AutoPicture, WordRecording } from '@shared/types'
import type { Fetch } from './picture-search'
import { readJson, writeJson } from './store'

/** After this long it is looked for again, when nothing was there. */
const AGAIN = 30 * 24 * 3600_000
interface Kept { file: string | null; at: number; [more: string]: unknown }

/** What the web had for a word, or that it had nothing, so that each word is asked for once. */
export class WordCache {
  private all = new Map<string, Kept>()
  private readonly list: string
  constructor(private readonly dir: string, private readonly most: number) { this.list = join(dir, 'list.json') }

  async load(): Promise<void> {
    const saved = await readJson<Record<string, Kept>>(this.list)
    if (!saved || typeof saved !== 'object') return // without a list no file is touched
    this.all = new Map(Object.entries(saved).filter(([, k]) => k && typeof k.at === 'number' && (k.file === null || (typeof k.file === 'string' && this.isOurs(k.file)))))
    const used = new Set([...this.all.values()].map((k) => k.file))
    for (const f of await readdir(this.dir).catch(() => [] as string[])) if (this.isOurs(f) && !used.has(f)) await rm(join(this.dir, f), { force: true }).catch(() => undefined)
  }
  private isOurs = (file: string): boolean => /^web-[0-9a-f-]{36}\.\w{2,4}$/.test(file)
  path = (file: string): string | undefined => (this.isOurs(file) ? join(this.dir, file) : undefined)
  get(key: string): Kept | undefined {
    const k = this.all.get(key)
    return k && (k.file || k.never || Date.now() - k.at < AGAIN) ? k : undefined
  }
  async put(key: string, found: { bytes: Uint8Array; ext: string } | null, more: Record<string, unknown> = {}): Promise<Kept> {
    const kept: Kept = { ...more, file: found && `web-${randomUUID()}.${found.ext}`, at: Date.now() }
    await mkdir(this.dir, { recursive: true })
    if (found) await writeFile(join(this.dir, kept.file!), found.bytes)
    const gone = [this.all.get(key)?.file]
    this.all.delete(key)
    this.all.set(key, kept)
    // The oldest go first. What a word's own file was is replaced.
    const files = [...this.all].filter(([, k]) => k.file)
    for (const [k, { file }] of files.slice(0, Math.max(0, files.length - this.most))) { this.all.delete(k); gone.push(file) }
    await writeJson(this.list, Object.fromEntries(this.all))
    for (const f of gone) if (f) await rm(join(this.dir, f), { force: true }).catch(() => undefined)
    return kept
  }
}

const KANJI = /[\p{Script=Han}々]/u
const KATAKANA = /[\p{Script=Katakana}ー]/u
const toHira = (s: string): string => s.normalize('NFKC').replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
const clean = (s: unknown, most = 60): string => (typeof s === 'string' ? s.normalize('NFKC').trim().slice(0, most) : '')

// ───────── recordings ─────────
/** JapanesePod101 answers with this sound when it has none: a voice that says so. */
const NO_SOUND = 'ae6398b5a27bc8c0a771df6c907ade794be15518174773c58c7c7ddd17098906'
const isMp3 = (b: Uint8Array): boolean => (b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33) || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)
const isOgg = (b: Uint8Array): boolean => b[0] === 0x4f && b[1] === 0x67 && b[2] === 0x67 && b[3] === 0x53
const isWav = (b: Uint8Array): boolean => b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46
const soundType = (b: Uint8Array): string | null => (isMp3(b) ? 'mp3' : isOgg(b) ? 'ogg' : isWav(b) ? 'wav' : null)

/** The files that a page of Wiktionary has for this reading. A sound without a reading could be any of them, or Chinese. */
export function wiktionarySounds(wikitext: string, kana: string): string[] {
  const out: string[] = []
  for (const [, inside] of wikitext.matchAll(/\{\{ja-pron((?:[^{}]|\{\{[^{}]*\}\})*)\}\}/g)) {
    const parts = inside.replace(/\{\{[^{}]*\}\}/g, '').split('|').slice(1).map((p) => p.trim())
    const reading = parts.find((p) => !p.includes('=')) ?? ''
    if (toHira(reading.replace(/[\s.-]/g, '')) !== toHira(kana)) continue
    for (const p of parts) { const file = /^(?:a|audio)\d*\s*=\s*(.+\.(?:ogg|oga|wav|mp3))$/i.exec(p)?.[1]; if (file) out.push(file.replace(/^(File|Image):/i, '').trim()) }
  }
  return out
}

/** Real people saying a word, from JapanesePod101 or else Wiktionary. Kept, so each word is asked for once. */
export class Recordings {
  private readonly now = new Map<string, Promise<WordRecording | null>>()
  constructor(private readonly cache: WordCache, private readonly fetch: Fetch) {}
  load = (): Promise<void> => this.cache.load()

  /** null when nobody has recorded it, or the sites can't be reached. */
  find(rawWord: string, rawKana: string, /** other spellings: ありがとう is only there as 有難う */ also: string[] = []): Promise<WordRecording | null> {
    const [word, kana] = [clean(rawWord), clean(rawKana)]
    if (!word || !kana) return Promise.resolve(null)
    const key = `${word}|${kana}`
    let job = this.now.get(key)
    if (!job) this.now.set(key, (job = this.look([...new Set([word, ...(Array.isArray(also) ? also : []).map((w) => clean(w)).filter(Boolean)])].slice(0, 4), kana, key).finally(() => this.now.delete(key))))
    return job
  }
  private async look(words: string[], kana: string, key: string): Promise<WordRecording | null> {
    const had = this.cache.get(key)
    if (had?.file) {
      const bytes = await readFile(this.cache.path(had.file)!).catch(() => null)
      if (bytes) return { bytes: new Uint8Array(bytes).buffer, from: String(had.from) }
    } else if (had) return null
    let sure = true // only when both have answered is it certain that there is none
    for (const [from, ask, word] of [...words.map((w) => ['JapanesePod101', this.pod, w] as const), ['Wiktionary', this.wiktionary, words[0]] as const]) {
      try {
        const bytes = await ask(word, kana)
        const ext = bytes && soundType(bytes)
        if (!bytes || !ext) continue
        await this.cache.put(key, { bytes, ext }, { from }).catch(() => undefined)
        return { bytes: new Uint8Array(bytes).buffer, from }
      } catch { sure = false }
    }
    if (sure) await this.cache.put(key, null).catch(() => undefined)
    return null
  }
  private async bytes(url: string, ms = 8000): Promise<Uint8Array | null> {
    const res = await this.fetch(url, { signal: AbortSignal.timeout(ms) })
    if (res.status === 404) return null
    if (!res.ok) throw new Error(String(res.status))
    const b = new Uint8Array(await res.arrayBuffer())
    return b.length && b.length < 5e6 ? b : null
  }
  private pod = async (word: string, kana: string): Promise<Uint8Array | null> => {
    const q = new URLSearchParams(toHira(word) === toHira(kana) ? { kana: word } : { kanji: word, kana })
    const b = await this.bytes(`https://assets.languagepod101.com/dictionary/japanese/audiomp3.php?${q}`)
    return b && createHash('sha256').update(b).digest('hex') !== NO_SOUND ? b : null
  }
  private wiktionary = async (word: string, kana: string): Promise<Uint8Array | null> => {
    const q = new URLSearchParams({ action: 'parse', prop: 'wikitext', format: 'json', formatversion: '2', redirects: '1', page: word })
    const res = await this.fetch(`https://en.wiktionary.org/w/api.php?${q}`, { signal: AbortSignal.timeout(8000) })
    if (!res.ok) throw new Error(String(res.status))
    const text = ((await res.json()) as { parse?: { wikitext?: unknown } }).parse?.wikitext
    const [file] = typeof text === 'string' ? wiktionarySounds(text, kana) : []
    return file ? this.bytes(`https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file)}`) : null
  }
}

// ───────── pictures ─────────
/** How well the title of a drawing fits a word, 0 best; null when it is about something else. 時 is not in 時計, and パン not in パンダ. */
export function titleFits(rawTitle: string, word: string): number | null {
  const title = rawTitle.normalize('NFKC').replace(/\s+/g, '')
  if (/イラスト文字|文字のイラスト|フレーム|ライン素材/.test(title)) return null
  const name = title.replace(/の?イラスト.*$/, '').replace(/^(いろいろ|色々|いろんな|様々|さまざま)(な|の)?/, '')
  if (name === word) return 0
  const kind = [KANJI, KATAKANA].find((k) => k.test(word))
  let best: number | null = null
  for (let at = name.indexOf(word); at >= 0; at = name.indexOf(word, at + 1)) {
    const [before, after] = [name[at - 1] ?? '', name[at + word.length] ?? '']
    const joined = (inside: string, outside: string): boolean => [KANJI, KATAKANA].some((k) => k.test(inside) && k.test(outside))
    if (joined(word[0], before) || joined(word.at(-1)!, after)) continue
    // 時 is not in 時そば, and 雨 not in 雨どい.
    if (KANJI.test(word.at(-1)!) && /^[ぁ-ゖ]$/.test(after) && !/[のをがとにでへもやはなか]/.test(after)) continue
    // Kana alone say little: かみ is also in かみなり.
    if (!kind && (at > 0 || !/^[のをがとにでは]?$/.test(after))) continue
    const rank = at + word.length === name.length ? 1 : at === 0 ? 2 : 3
    if (best === null || rank < best) best = rank
  }
  return best
}
interface FeedEntry { title?: { $t?: string }; media$thumbnail?: { url?: string }; link?: { rel?: string; href?: string }[] }
/** The drawing from a search on いらすとや that is about the word. */
export function pickDrawing(raw: unknown, word: string): { title: string; image: string; url: string } | null {
  const entries = (raw as { feed?: { entry?: FeedEntry[] } } | null)?.feed?.entry
  if (!Array.isArray(entries)) return null
  const fits = entries.flatMap((e, i) => {
    const title = e.title?.$t ?? ''
    const thumb = e.media$thumbnail?.url ?? ''
    const rank = titleFits(title, word)
    // Feeds hand out a tiny square; the same address has every size.
    return rank === null || !/^https:\/\/[\w-]+\.(bp\.blogspot|googleusercontent)\.com\/.*\/s\d+(-c)?\//.test(thumb) ? []
      : [{ rank, size: title.length, i, title, image: thumb.replace(/\/s\d+(-c)?\//, '/s400/'), url: e.link?.find((l) => l.rel === 'alternate')?.href ?? '' }]
  })
  const [best] = fits.sort((a, b) => a.rank - b.rank || a.size - b.size || a.i - b.i)
  return best ? { title: best.title, image: best.image, url: best.url } : null
}
const pictureType = (b: Uint8Array): string | null => (b[0] === 0xff && b[1] === 0xd8 ? 'jpg' : b[0] === 0x89 && b[1] === 0x50 ? 'png' : null)

/** A drawing for a word that has no picture, from いらすとや. */
export class Drawings {
  private readonly now = new Map<string, Promise<AutoPicture | null>>()
  constructor(private readonly cache: WordCache, private readonly fetch: Fetch) {}
  load = (): Promise<void> => this.cache.load()
  path = (file: string): string | undefined => this.cache.path(file)
  /** Only one that was found before. */
  pathFor(word: string): string | undefined { const k = this.cache.get(clean(word)); return k?.file ? this.cache.path(k.file) : undefined }

  find(rawWord: string): Promise<AutoPicture | null> {
    const word = clean(rawWord)
    if (!word) return Promise.resolve(null)
    let job = this.now.get(word)
    if (!job) this.now.set(word, (job = this.look(word).finally(() => this.now.delete(word))))
    return job
  }
  /** This one isn't what the word means. None is looked for again. */
  async never(word: string): Promise<void> { if (clean(word)) await this.cache.put(clean(word), null, { never: true }) }
  private async look(word: string): Promise<AutoPicture | null> {
    const had = this.cache.get(word)
    if (had) return had.file ? { file: had.file, from: { title: String(had.title ?? ''), by: 'いらすとや', url: String(had.url ?? '') } } : null
    try {
      const res = await this.fetch(`https://www.irasutoya.com/feeds/posts/summary?${new URLSearchParams({ alt: 'json', 'max-results': '30', q: word })}`, { signal: AbortSignal.timeout(10_000) })
      if (!res.ok) return null
      const pick = pickDrawing(await res.json(), word)
      if (!pick) { await this.cache.put(word, null); return null }
      const file = await this.fetch(pick.image, { signal: AbortSignal.timeout(10_000) })
      const bytes = file.ok ? new Uint8Array(await file.arrayBuffer()) : null
      const ext = bytes && pictureType(bytes)
      if (!ext || bytes.length > 5e6) return null
      const kept = await this.cache.put(word, { bytes, ext }, { title: pick.title, url: pick.url })
      return { file: kept.file!, from: { title: pick.title, by: 'いらすとや', url: pick.url } }
    } catch { return null } // nobody asked for it, so nothing is said when the site can't be reached
  }
}
