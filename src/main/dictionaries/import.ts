import { rmSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { DatabaseSync } from 'node:sqlite'
import { deflateRawSync } from 'node:zlib'
import { openPromise, type Entry, type ZipFile } from 'yauzl'
import { splitMorae, toHira } from '@engine/text/kana'
import { UserError } from '../errors'

/** What a dictionary says about itself, and what was found in it. */
export interface DictionaryFacts { title: string; revision?: string; author?: string; about?: string; attribution?: string; entries: number; pitches: number; frequencies: number; counts?: boolean }

const MB = 1024 * 1024
/** Bigger than any real dictionary; a small file that unpacks to more than this was made to fill the disk. */
const MAX_TOTAL = 6000 * MB
const MAX_BANK = 400 * MB
export const MAX_IMAGE = 8 * MB
export const IMAGE_TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', svg: 'image/svg+xml' }

const NOT_ONE = "This isn't a Yomitan dictionary. Choose a .zip file made for Yomitan or Yomichan, and don't unpack it."

/** How a reading is compared: hiragana only. null when the file doesn't give one for a word with kanji. */
export function readingKey(reading: string, term: string): string | null {
  const kana = (s: string): string => toHira(s.normalize('NFKC')).replace(/[\s・‐\-－·]/g, '')
  const own = kana(reading)
  if (own) return own
  const word = kana(term)
  return /^[ぁ-ゖー]+$/.test(word) ? word : null
}

/** 0 = never falls, n = falls after kana n. Some files write the melody out: LHHL */
export function accentOf(position: unknown): number | null {
  if (Number.isInteger(position) && (position as number) >= 0 && (position as number) < 50) return position as number
  if (typeof position === 'string' && /^[HL]{1,50}$/.test(position)) return position.indexOf('HL') + 1
  return null
}

/** A number, a text like 1234㋕, or both. `value` is what can be compared; null when there is nothing in it to compare. */
export function frequencyOf(raw: unknown): { value: number | null; shown: string } | null {
  if (typeof raw === 'number') return Number.isFinite(raw) ? { value: raw, shown: String(raw) } : null
  if (typeof raw === 'string') {
    const digits = /\d+/.exec(raw)?.[0]
    // JPDB marks words it hasn't found with a cross.
    return raw.trim() ? { value: digits && !raw.includes('❌') ? Number(digits) : null, shown: raw.trim().slice(0, 100) } : null
  }
  if (!isObject(raw)) return null
  const shown = typeof raw.displayValue === 'string' && raw.displayValue.trim() ? raw.displayValue : undefined
  const own = frequencyOf(typeof raw.value === 'object' ? undefined : raw.value)
  if (!own) return shown ? frequencyOf(shown) : null
  return { value: shown?.includes('❌') ? null : own.value, shown: (shown?.trim() ?? own.shown).slice(0, 100) }
}

export const isText = (v: unknown): v is string => typeof v === 'string'
export const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const short = (v: unknown, max: number): string | undefined => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined)

/** The searchable file of one dictionary while it is being written. */
export interface Target {
  tag(name: unknown, note: unknown): void
  term(term: unknown, reading: unknown, tags: unknown, score: unknown, defs: unknown): void
  meta(term: unknown, kind: unknown, data: unknown): void
  image(path: string, type: string, bytes: Uint8Array): void
  /** whether anything in it can be shown */
  useful(): boolean
  /** index: what the dictionary says about itself */
  finish(title: string, index: Record<string, unknown>): DictionaryFacts
  close(): void
}

export function openTarget(target: string): Target {
  // The file only counts once it is complete, so nothing has to survive a crash half way.
  rmSync(target, { force: true })
  const db = new DatabaseSync(target)
  db.exec(`PRAGMA journal_mode = OFF; PRAGMA synchronous = OFF; PRAGMA page_size = 8192;
    CREATE TABLE term (id INTEGER PRIMARY KEY, term TEXT NOT NULL, reading TEXT NOT NULL, kana TEXT, score REAL NOT NULL, tags TEXT NOT NULL, defs BLOB NOT NULL);
    CREATE TABLE pitch (term TEXT NOT NULL, kana TEXT, accent INTEGER NOT NULL);
    CREATE TABLE freq (term TEXT NOT NULL, kana TEXT, value REAL, shown TEXT NOT NULL);
    CREATE TABLE tag (name TEXT PRIMARY KEY, note TEXT NOT NULL);
    CREATE TABLE image (path TEXT PRIMARY KEY, type TEXT NOT NULL, bytes BLOB NOT NULL);
    CREATE TABLE facts (json TEXT NOT NULL);
    BEGIN`)
  const addTerm = db.prepare('INSERT INTO term (term, reading, kana, score, tags, defs) VALUES (?, ?, ?, ?, ?, ?)')
  const addPitch = db.prepare('INSERT INTO pitch (term, kana, accent) VALUES (?, ?, ?)')
  const addFrequency = db.prepare('INSERT INTO freq (term, kana, value, shown) VALUES (?, ?, ?, ?)')
  const addTag = db.prepare('INSERT OR IGNORE INTO tag (name, note) VALUES (?, ?)')
  const addImage = db.prepare('INSERT OR IGNORE INTO image (path, type, bytes) VALUES (?, ?, ?)')
  let entries = 0
  let pitches = 0
  let frequencies = 0
  return {
    tag(name, note) {
      if (isText(name) && isText(note) && note) addTag.run(name.slice(0, 60), note.slice(0, 200))
    },
    term(term, reading, tags, score, defs) {
      if (!isText(term) || !term || !Array.isArray(defs) || !defs.length) return
      const text = JSON.stringify(defs)
      const said = isText(reading) ? reading : ''
      addTerm.run(term, said, readingKey(said, term), Number.isFinite(score) ? (score as number) : 0, isText(tags) ? tags : '', text.length > 400 ? deflateRawSync(text, { level: 4 }) : text)
      entries++
    },
    meta(term, kind, data) {
      if (!isText(term) || !term) return
      if (kind === 'freq') {
        const inside = isObject(data) && 'frequency' in data
        const f = frequencyOf(inside ? data.frequency : data)
        if (!f) return
        // Without a reading it is about every word written like this.
        addFrequency.run(term, inside && isText(data.reading) ? readingKey(data.reading, term) : null, f.value, f.shown)
        frequencies++
        return
      }
      if (kind !== 'pitch' || !isObject(data) || !Array.isArray(data.pitches)) return
      const kana = readingKey(isText(data.reading) ? data.reading : '', term)
      const length = kana ? splitMorae(kana).length : 50
      for (const p of data.pitches) {
        const accent = isObject(p) ? accentOf(p.position) : null
        if (accent === null || accent > length) continue
        addPitch.run(term, kana, accent)
        pitches++
      }
    },
    image: (path, type, bytes) => void addImage.run(path, type, bytes),
    useful: () => entries + pitches + frequencies > 0,
    finish(title, index) {
      const facts: DictionaryFacts = { title, revision: short(index.revision, 100), author: short(index.author, 200), about: short(index.description, 2000), attribution: short(index.attribution, 4000), entries, pitches, frequencies, ...(index.frequencyMode === 'occurrence-based' ? { counts: true } : {}) }
      db.prepare('INSERT INTO facts (json) VALUES (?)').run(JSON.stringify(facts))
      db.exec(`COMMIT; CREATE INDEX term_term ON term (term, kana, score); CREATE INDEX term_kana ON term (kana, term, score); CREATE INDEX pitch_term ON pitch (term); CREATE INDEX freq_term ON freq (term)`)
      return facts
    },
    close: () => db.close(),
  }
}

export const fullDisk = (e: unknown): unknown =>
  /disk is full/i.test(String((e as Error)?.message)) || (e as NodeJS.ErrnoException)?.code === 'ENOSPC' ? new UserError('The disk is full. Free up some space and try again.') : e

async function read(zip: ZipFile, entry: Entry, max: number): Promise<Buffer> {
  if (entry.isEncrypted()) throw new UserError('This .zip file is locked with a password. Yokuyo can’t open those.')
  if (entry.uncompressedSize > max) throw new UserError('A part of this dictionary is too big to read.')
  const parts: Buffer[] = []
  let size = 0
  for await (const part of await zip.openReadStreamPromise(entry)) {
    size += (part as Buffer).length
    if (size > max) throw new UserError('A part of this dictionary is too big to read.')
    parts.push(part as Buffer)
  }
  return Buffer.concat(parts)
}

async function json(zip: ZipFile, entry: Entry, max = MAX_BANK): Promise<unknown> {
  const text = (await read(zip, entry, max)).toString('utf8').replace(/^\uFEFF/, '')
  try {
    return JSON.parse(text)
  } catch {
    throw new UserError(`This dictionary is damaged: “${entry.fileName.slice(0, 80)}” can't be read. Try downloading it again.`)
  }
}

/** Reads a Yomitan or Yomichan .zip into a file of its own, which can then be searched without loading it. */
export async function importDictionary(source: string, target: string, onProgress: (share: number) => void = () => undefined): Promise<DictionaryFacts> {
  let zip: ZipFile
  try {
    zip = await openPromise(source, { autoClose: false, lazyEntries: true })
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code) throw e
    throw new UserError(NOT_ONE)
  }
  let out: Target | undefined
  let ok = false
  try {
    const files = new Map<string, Entry>()
    let total = 0
    try {
      for await (const e of zip.eachEntry()) {
        files.set(e.fileName, e)
        total += e.uncompressedSize
        if (files.size > 500_000) break
      }
    } catch {
      throw new UserError('This .zip file is damaged. Try downloading it again.')
    }
    if (total > MAX_TOTAL || files.size > 500_000) throw new UserError('This dictionary is too big for Yokuyo.')
    const indexFile = files.get('index.json')
    if (!indexFile) throw new UserError(NOT_ONE)
    const index = await json(zip, indexFile, 4 * MB)
    const title = isObject(index) ? short(index.title, 200) : undefined
    if (!isObject(index) || !title) throw new UserError(NOT_ONE)
    const format = index.format ?? index.version
    if (format !== 1 && format !== 3) throw new UserError(`“${title}” is in a version of the format that Yokuyo doesn't know.`)

    const banks = (kind: string): Entry[] =>
      [...files].flatMap(([name, e]) => {
        const n = new RegExp(`^${kind}_bank_(\\d+)\\.json$`).exec(name)
        return n ? [{ n: Number(n[1]), e }] : []
      }).sort((a, b) => a.n - b.n).map(({ e }) => e)
    const terms = banks('term')
    const metas = banks('term_meta')
    if (!terms.length && !metas.length) throw new UserError(`“${title}” has no words in it, only something like single kanji. Yokuyo can't use that.`)
    const images = [...files].flatMap(([name, e]) => {
      const type = IMAGE_TYPES[name.split('.').pop()?.toLowerCase() ?? '']
      return type && !name.endsWith('/') && e.uncompressedSize <= MAX_IMAGE ? [{ name, type, e }] : []
    })

    out = openTarget(target)

    const work = [...terms, ...metas, ...images.map((i) => i.e)].reduce((n, e) => n + e.uncompressedSize, 0) || 1
    let done = 0
    const step = (e: Entry): void => onProgress(Math.min(1, (done += e.uncompressedSize) / work))
    const rows = async (e: Entry): Promise<unknown[][]> => {
      const bank = await json(zip, e)
      return Array.isArray(bank) ? bank.filter(Array.isArray) : []
    }

    for (const e of banks('tag')) {
      for (const [name, , , note] of await rows(e)) out.tag(name, note)
    }
    for (const e of terms) {
      for (const row of await rows(e)) {
        const [term, reading, tags, , score] = row
        // the first version of the format had the definitions at the end of the row, one by one
        const defs = format === 1 ? row.slice(5) : row[5]
        out.term(term, reading, tags, score, defs)
      }
      step(e)
    }
    for (const e of metas) {
      for (const [term, kind, data] of await rows(e)) out.meta(term, kind, data)
      step(e)
    }
    if (!out.useful()) throw new UserError(`“${title}” has no definitions, pitch accents or frequencies, so there is nothing in it that Yokuyo can show.`)
    for (const { name, type, e } of images) {
      out.image(name, type, await read(zip, e, MAX_IMAGE))
      step(e)
    }
    const facts = out.finish(title, index)
    ok = true
    return facts
  } catch (e) {
    throw fullDisk(e)
  } finally {
    out?.close()
    zip.close()
    if (!ok) await rm(target, { force: true }).catch(() => undefined)
  }
}
