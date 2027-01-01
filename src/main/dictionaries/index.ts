import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readdir, rm, stat } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { inflateRawSync } from 'node:zlib'
import { move } from '../move'
import type { Frequency } from '@shared/anki'
import type { AddedDictionaries, Dictionary, GlossQuery, OwnEntry, OwnFound, OwnWord } from '@shared/types'
import { isKana, toHira, toKata } from '@engine/text/kana'
import { CancelledError, isCancelled, plainMessage, UserError } from '../errors'
import { readJson, writeJson } from '../store'
import { cleanDefinition, glossOf } from './content'
import type { Converted } from './collection'
import { readingKey, type DictionaryFacts } from './import'

/** Turns a .zip, or a whole collection from Yomitan, into searchable files in `dir`; the app does it on a thread of its own. */
export type Convert = (source: string, dir: string, onProgress: (share: number, now?: string) => void, signal: AbortSignal) => Promise<Converted>
/** How far adding is; without a name when nothing is being added any more. */
export interface AddProgress { name?: string; progress?: number; /** the dictionary of a collection that is being read */ now?: string }

const ENGLISH: Dictionary = { id: 'english', title: 'JMdict', enabled: true, builtIn: true, entries: 0, pitches: 0, bytes: 0 }
const MINE = 'mine'
const MAX_ENTRIES = 12
/** The same tables as in the files that import.ts makes. */
const TABLES = `CREATE TABLE term (id INTEGER PRIMARY KEY, term TEXT NOT NULL, reading TEXT NOT NULL, kana TEXT, score REAL NOT NULL, tags TEXT NOT NULL, defs BLOB NOT NULL);
  CREATE TABLE pitch (term TEXT NOT NULL, kana TEXT, accent INTEGER NOT NULL);
  CREATE TABLE tag (name TEXT PRIMARY KEY, note TEXT NOT NULL);
  CREATE TABLE image (path TEXT PRIMARY KEY, type TEXT NOT NULL, bytes BLOB NOT NULL)`
interface Mine { word: string; kana: string; text: string }
const short = (v: unknown, most: number): string => (typeof v === 'string' ? v.normalize('NFC').trim().slice(0, most) : '')

interface TermRow { id: number; term: string; reading: string; kana: string | null; tags: string; defs: string | Uint8Array }

/** The dictionaries the learner has added, next to the English meanings that come with the app, in the order they want them. */
export class Dictionaries {
  private all: Dictionary[] = [ENGLISH]
  private readonly open = new Map<string, DatabaseSync>()
  private adding?: AbortController
  private readonly listFile: string
  /** The definitions the learner wrote are kept as plain text, and searched in a copy in memory, so they work like any other dictionary. */
  private readonly mineFile: string
  private mine: Mine[] = []

  constructor(private readonly dir: string, private readonly convert: Convert, private readonly changed: (all: Dictionary[]) => void, private readonly progress: (p: AddProgress) => void) {
    this.listFile = join(dir, 'dictionaries.json')
    this.mineFile = join(dir, 'my-definitions.json')
  }

  async load(): Promise<void> {
    const names = await readdir(this.dir).catch((): string[] => [])
    await this.sweep()
    const files = new Set(names.flatMap((n) => (/^[0-9a-f-]{36}\.db$/.test(n) ? [n.slice(0, -3)] : [])))
    const saved = await readJson<{ dictionaries?: Partial<Dictionary>[] }>(this.listFile)
    const written = await readJson<{ definitions?: Partial<Mine>[] }>(this.mineFile)
    this.setMine((Array.isArray(written?.definitions) ? written.definitions : []).map((m) => ({ word: short(m?.word, 100), kana: short(m?.kana, 100), text: short(m?.text, 10_000) })).filter((m) => m.word && m.text))
    const seen = new Set<string>()
    this.all = []
    const take = async (id: string, enabled: boolean): Promise<void> => {
      if (seen.has(id)) return
      if (id === ENGLISH.id) this.all.push({ ...ENGLISH, enabled })
      else if (id === MINE) { if (!this.mine.length) return; this.all.push(this.mineFacts(enabled)) }
      else {
        const facts = files.has(id) ? this.factsOf(id) : null
        if (!facts) return
        this.all.push({ ...facts, id, enabled, bytes: (await stat(this.path(id))).size })
      }
      seen.add(id)
    }
    for (const d of Array.isArray(saved?.dictionaries) ? saved.dictionaries : []) if (typeof d?.id === 'string') await take(d.id, d.enabled !== false)
    if (!seen.has(MINE) && this.mine.length) { this.all.unshift(this.mineFacts(true)); seen.add(MINE) }
    // The files say themselves what they are, so none is lost with the list.
    for (const id of files) await take(id, true)
    await take(ENGLISH.id, true)
  }
  list = (): Dictionary[] => this.all
  /** Takes away what adding left half done. */
  private async sweep(): Promise<void> {
    for (const n of await readdir(this.dir).catch((): string[] => [])) if (n.endsWith('.part')) await rm(join(this.dir, n), { force: true }).catch(() => undefined)
  }

  private mineFacts = (enabled: boolean): Dictionary => ({ id: MINE, title: 'Your definitions', mine: true, enabled, entries: this.mine.length, pitches: 0, bytes: 0 })
  private setMine(all: Mine[]): void {
    this.close(MINE)
    this.mine = all
    if (!all.length) return
    const db = new DatabaseSync(':memory:')
    db.exec(TABLES)
    const add = db.prepare("INSERT INTO term (term, reading, kana, score, tags, defs) VALUES (?, ?, ?, 0, '', ?)")
    for (const m of all) add.run(m.word, m.kana, readingKey(m.kana, m.word), JSON.stringify([m.text]))
    this.open.set(MINE, db)
  }
  /** Writes a definition for a word, or takes it away when the text is empty. `was`: the reading it had until now, when there was one. */
  async define(word: string, kana: string, text: string, was?: string): Promise<void> {
    const next: Mine = { word: short(word, 100), kana: short(kana, 100), text: short(text, 10_000) }
    if (!next.word) throw new UserError('There is no word to write a definition for.')
    if (next.kana && !isKana(next.kana)) throw new UserError('Write the reading in hiragana or katakana.')
    const old = was === undefined ? undefined : short(was, 100)
    // Written anew while the old one was out of sight, in a list that is turned off: neither is lost.
    const hidden = old === undefined && next.text ? this.mine.find((m) => m.word === next.word && m.kana === next.kana) : undefined
    if (hidden && hidden.text !== next.text) next.text = `${hidden.text}\n${next.text}`
    const all = this.mine.filter((m) => m.word !== next.word || (m.kana !== next.kana && m.kana !== old))
    if (next.text) all.push(next)
    // First to the disk: what can't be saved must not look as if it was.
    await mkdir(this.dir, { recursive: true })
    await writeJson(this.mineFile, { version: 1, definitions: all })
    this.setMine(all)
    const had = this.all.find((d) => d.id === MINE)
    const rest = this.all.filter((d) => d !== had)
    // Whoever writes one wants to see it.
    const facts = this.mineFacts(had?.enabled || !!next.text)
    await this.put(!all.length ? rest : had ? this.all.map((d) => (d === had ? facts : d)) : [facts, ...rest])
  }

  private path = (id: string): string => join(this.dir, `${id}.db`)
  private db(id: string): DatabaseSync {
    let db = this.open.get(id)
    if (!db) this.open.set(id, (db = new DatabaseSync(this.path(id), { readOnly: true })))
    return db
  }
  private factsOf(id: string): DictionaryFacts | null {
    try {
      const row = this.db(id).prepare('SELECT json FROM facts').get() as { json: string } | undefined
      return row ? (JSON.parse(row.json) as DictionaryFacts) : null
    } catch (e) {
      console.error(`Could not open the dictionary ${id}`, e)
      this.close(id)
      return null
    }
  }
  private close(id: string): void {
    this.open.get(id)?.close()
    this.open.delete(id)
  }
  closeAll(): void {
    this.adding?.abort()
    for (const id of [...this.open.keys()]) this.close(id)
  }
  private async put(all: Dictionary[]): Promise<Dictionary[]> {
    this.all = all
    this.changed(all)
    await writeJson(this.listFile, { version: 1, dictionaries: all.map(({ id, title, enabled }) => ({ id, title, enabled })) })
    return this.all
  }

  /** One after another. A file that fails doesn't stop the others. */
  async add(paths: string[]): Promise<AddedDictionaries> {
    if (this.adding) throw new UserError('Another dictionary is still being added. Wait until it is done.')
    const control = (this.adding = new AbortController())
    const result: AddedDictionaries = { added: [], failed: [] }
    try {
      await mkdir(this.dir, { recursive: true })
      for (const path of paths) {
        const name = basename(path)
        try {
          this.progress({ name })
          const { made, unusable, collection } = await this.convert(path, this.dir, (progress, now) => this.progress({ name, progress, now }), control.signal)
          if (control.signal.aborted) throw new CancelledError()
          let all = this.all
          const dropped: string[] = []
          for (const { file, facts } of made) {
            // The same dictionary again is a newer edition of it, and takes its place.
            const old = all.find((d) => !d.builtIn && !d.mine && nameOf(d.title) === nameOf(facts.title))
            // Nobody picks what is in a collection one by one, so it doesn't push out what is just as good.
            if (old && collection && !improves(facts, old)) {
              await rm(file, { force: true })
              result.same = (result.same ?? 0) + 1
              continue
            }
            const id = randomUUID()
            await move(file, this.path(id))
            const now: Dictionary = { ...facts, id, enabled: old?.enabled ?? true, bytes: (await stat(this.path(id))).size }
            // Somebody who adds a dictionary wants to see it, so it goes before the English meanings.
            const at = all.findIndex((d) => d.builtIn)
            all = old ? all.map((d) => (d === old ? now : d)) : [...all.slice(0, at), now, ...all.slice(at)]
            if (old) { dropped.push(old.id); result.replaced = (result.replaced ?? 0) + 1 }
            result.added.push(now)
          }
          if (all !== this.all) await this.put(all)
          for (const id of dropped) await this.drop(id)
          if (unusable.length) result.unusable = [...(result.unusable ?? []), ...unusable]
        } catch (e) {
          await this.sweep()
          if (isCancelled(e) || control.signal.aborted) break
          if (!(e instanceof UserError)) console.error('Could not add a dictionary', e)
          result.failed.push({ name, error: plainMessage(e) })
        }
      }
      return result
    } finally {
      this.adding = undefined
      this.progress({})
    }
  }
  cancelAdd(): void {
    this.adding?.abort()
  }

  async enable(id: string, enabled: boolean): Promise<Dictionary[]> {
    return this.put(this.all.map((d) => (d.id === id ? { ...d, enabled } : d)))
  }
  async move(id: string, by: number): Promise<Dictionary[]> {
    const from = this.all.findIndex((d) => d.id === id)
    if (from < 0) return this.all
    const rest = this.all.filter((d) => d.id !== id)
    rest.splice(Math.max(0, Math.min(rest.length, from + Math.trunc(by))), 0, this.all[from])
    return this.put(rest)
  }
  async remove(id: string): Promise<Dictionary[]> {
    if (id === ENGLISH.id || !this.all.some((d) => d.id === id)) return this.all
    if (id === MINE) {
      await writeJson(this.mineFile, { version: 1, definitions: [] })
      this.setMine([])
    }
    await this.put(this.all.filter((d) => d.id !== id))
    if (id !== MINE) await this.drop(id)
    return this.all
  }
  private async drop(id: string): Promise<void> {
    this.close(id)
    await rm(this.path(id), { force: true })
  }

  /** Asks each dictionary that is in use. One that can't be read is left out and doesn't spoil the rest. */
  private ask<T>(run: (db: DatabaseSync, d: Dictionary) => T): { d: Dictionary; found: T }[] {
    return this.all.flatMap((d) => {
      if (d.builtIn || !d.enabled || (!d.mine && !existsSync(this.path(d.id)))) return []
      try {
        return [{ d, found: run(this.db(d.id), d) }]
      } catch (e) {
        console.error(`Could not read the dictionary “${d.title}”`, e)
        return []
      }
    })
  }

  /** words: every spelling of it. Tries the exact word first, and only then what is close to it. sure: no guesses */
  private rows(db: DatabaseSync, words: string[], reading: string, limit: number, sure = false): TermRow[] {
    const kana = toHira(reading)
    const get = (where: string, ...args: string[]): TermRow[] => db.prepare(`SELECT id, term, reading, kana, tags, defs FROM term WHERE ${where} ORDER BY score DESC, id LIMIT ${limit}`).all(...args) as unknown as TermRow[]
    const any = words.map(() => '?').join(', ')
    if (!kana) return get(`term IN (${any})`, ...words)
    const exact = get(`term IN (${any}) AND (kana = ? OR kana IS NULL)`, ...words, kana)
    if (exact.length) return exact
    // Anything further is a good guess, and the entry then shows its own spelling and reading. 橋 is also きょう, and きょう alone is 今日.
    if (sure && !words.every(isKana)) return []
    // にほん and にっぽん: the dictionary may only know the other reading
    const other = get(`term IN (${any})`, ...words)
    if (other.length) return other
    // 綺麗 stands under きれい in many dictionaries, and the other way round
    const inKana = get('term IN (?, ?) AND kana = ?', kana, toKata(kana), kana)
    if (inKana.length) return inKana
    return words.every(isKana) ? get('kana = ?', kana) : []
  }

  private static defs(row: TermRow): unknown[] {
    const text = typeof row.defs === 'string' ? row.defs : inflateRawSync(row.defs, { maxOutputLength: 64e6 }).toString('utf8')
    const defs = JSON.parse(text) as unknown
    return Array.isArray(defs) ? defs : []
  }

  lookup(words: string[], reading: string): OwnFound[] {
    const own = spellings(words)
    if (!own.length) return []
    const kana = toHira(reading)
    return this.ask((db): Omit<OwnFound, 'id' | 'title'> => {
      const note = db.prepare('SELECT note FROM tag WHERE name = ?')
      const entries = this.rows(db, own, kana, MAX_ENTRIES).flatMap((r): OwnEntry[] => {
        const defs = Dictionaries.defs(r).map(cleanDefinition).filter((d) => d.length)
        const tags = r.tags.split(/\s+/).filter(Boolean).slice(0, 8).map((name) => ({ name, note: (note.get(name) as { note: string } | undefined)?.note }))
        return defs.length ? [{ term: r.term, reading: r.reading, defs, tags }] : []
      })
      const said = db.prepare(`SELECT DISTINCT accent FROM pitch WHERE term IN (${own.map(() => '?').join(', ')}) AND (kana = ? OR kana IS NULL OR ? = '') LIMIT 6`).all(...own, kana, kana) as { accent: number }[]
      return { entries, accents: said.map((r) => r.accent) }
    }).flatMap(({ d, found }) => (found.entries.length || found.accents.length ? [{ id: d.id, title: d.title, ...found }] : []))
  }

  /** How common a word is, in the order of the dictionaries. Its usual spelling goes first; the others only count when a dictionary doesn't have that. */
  frequencies(words: string[], reading: string): Frequency[] {
    const own = spellings(words)
    const kana = toHira(reading)
    return this.ask((db, d) => {
      if (!d.frequencies) return []
      const get = db.prepare("SELECT DISTINCT value, shown FROM freq WHERE term = ? AND (kana = ? OR kana IS NULL OR ? = '') ORDER BY rowid LIMIT 6")
      for (const w of own) { const rows = get.all(w, kana, kana) as { value: number | null; shown: string }[]; if (rows.length) return rows }
      return []
    }).flatMap(({ d, found }) => found.map(({ value, shown }) => ({ title: d.title, shown, value, ...(d.counts ? { counts: true } : {}) })))
  }

  /** Words that begin like this, for those the pitch accent dictionary doesn't have. */
  search(text: string, limit = 40): OwnWord[] {
    const q = String(text).normalize('NFKC').trim().slice(0, 60)
    if (!q) return []
    const column = isKana(q) ? 'kana' : 'term'
    const from = column === 'kana' ? toHira(q) : q
    // Thousands of words begin with し, and none of them is what a single letter asks for.
    const to = [...from].length > 1 || column === 'term' ? `${from}\u{10FFFF}` : `${from}\u0001`
    const n = Math.max(1, Math.min(200, Math.trunc(limit) || 40))
    const out = new Map<string, OwnWord>()
    for (const { found } of this.ask((db) => db.prepare(`SELECT term, kana, MAX(score) AS s FROM term WHERE ${column} >= ? AND ${column} < ? GROUP BY term, kana ORDER BY length(${column}), s DESC, term LIMIT ${n}`).all(from, to) as unknown as { term: string; kana: string | null }[])) {
      for (const { term, kana } of found) {
        const key = `${term}|${kana ?? ''}`
        if (!out.has(key)) out.set(key, { word: term, kana: isKana(term) ? term : (kana ?? '') })
      }
    }
    const length = (w: OwnWord): number => (column === 'kana' ? w.kana : w.word).length
    return [...out.values()].sort((a, b) => length(a) - length(b)).slice(0, n)
  }

  /** Which of these words any of them explains. */
  known(words: string[]): string[] {
    const wanted = spellings((Array.isArray(words) ? words : []).slice(0, 40), 40)
    if (!wanted.length) return []
    const rows = this.ask((db) => db.prepare(`SELECT DISTINCT term FROM term WHERE term IN (${wanted.map(() => '?').join(', ')})`).all(...wanted) as { term: string }[])
    return [...new Set(rows.flatMap(({ found }) => found.map((r) => r.term)))]
  }

  /** The start of the meaning, from the first dictionary in the order that has the word. */
  glosses(list: GlossQuery[]): string[] {
    return (Array.isArray(list) ? list.slice(0, 500) : []).map(({ words, kana, meaning }) => {
      const own = spellings(words)
      for (const d of this.all) {
        if (!d.enabled) continue
        if (d.builtIn) {
          if (meaning) return String(meaning)
          continue
        }
        try {
          const [row] = this.rows(this.db(d.id), own, String(kana ?? ''), 1, true)
          const gloss = row && glossOf(Dictionaries.defs(row).flatMap(cleanDefinition), [...own, row.reading, row.term])
          if (gloss) return gloss
        } catch (e) {
          console.error(`Could not read the dictionary “${d.title}”`, e)
        }
      }
      return ''
    })
  }

  image(id: string, path: string): { type: string; bytes: Uint8Array } | null {
    if (!this.all.some((d) => d.id === id && !d.builtIn)) return null
    try {
      return (this.db(id).prepare('SELECT type, bytes FROM image WHERE path = ?').get(path) as { type: string; bytes: Uint8Array } | undefined) ?? null
    } catch {
      return null
    }
  }
}

/** Some dictionaries carry the date of their edition in the title: Jitendex.org [2026-11-23] */
const nameOf = (title: string): string => title.replace(/\s*[[(（][\d.\-/ ]+[\])）]\s*$/, '')
const spellings = (words: unknown, most = 20): string[] => [...new Set((Array.isArray(words) ? words : []).filter((w): w is string => typeof w === 'string' && !!w).slice(0, most))]
const byNumber = new Intl.Collator('en', { numeric: true })
/** Whether a dictionary is a newer edition than the one that is there, or has something that one was added without. */
function improves(next: DictionaryFacts, old: Dictionary): boolean {
  const newer = byNumber.compare(next.revision ?? '', old.revision ?? '')
  return newer > 0 || (newer === 0 && (next.entries > old.entries || next.pitches > old.pitches || next.frequencies > (old.frequencies ?? 0)))
}
