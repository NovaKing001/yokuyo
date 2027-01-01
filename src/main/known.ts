import { readFile, stat } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { AnkiThen, KnownChange, KnownLevel, KnownStatus, KnownWords, Settings } from '@shared/types'
import { parentsOf, type Parents } from '@shared/parents'
import { plain } from './anki'
import { AnkiAway, searchTerm, type AnkiCall } from './anki-connect'
import { guessWordFields } from './anki-fields'
import { UserError, plainMessage } from './errors'
import { JsonLines, readJson, writeJson } from './store'

const LEVELS = new Set([-1, 0, 1, 2, 3, 4, 5])
const isLevel = (v: unknown): v is KnownLevel => LEVELS.has(v as number)
/** Learnt for this many days counts as known well, as in asbplayer and Anki. */
const MATURE = 21
const GRADUATED = Math.ceil(MATURE / 2)
/** So that Anki stays usable meanwhile: it answers one request at a time, and its window waits for that. */
const NOTES_AT_ONCE = 200
/** Anki is asked again after this long, in ms. */
export const REFRESH = 5 * 60_000

type Levels = Map<string, KnownLevel>
const higher = (map: Levels, word: string, level: KnownLevel): void => {
  const had = map.get(word)
  if (had === undefined || level > had) map.set(word, level)
}
const clean = (word: unknown): string => (typeof word === 'string' ? word.normalize('NFKC').trim().slice(0, 60) : '')
const record = (map: Levels): Record<string, KnownLevel> => Object.fromEntries(map)

/** The words in a field that holds a word: 食[た]べる is 食べる, and 観る・見る are two. */
export function wordsIn(field: string): string[] {
  const text = plain(field.replace(/\[sound:[^\]]*\]/g, '').replace(/<(br|div|p|li)\b[^>]*>/gi, '、')).replace(/\[[^\]]*\]/g, '').normalize('NFKC')
  return [...new Set(text.split(/[、,・;/|]+/).map((w) => w.replace(/^[~〜～]|[~〜～]$|[(（【][^)）】]*[)）】]/g, '')).filter((w) => w.length > 0 && w.length <= 20 && /[\p{L}々]/u.test(w)))]
}

export const wordField = (names: string[]): string | undefined => Object.entries(guessWordFields(names)).find(([, s]) => s === 'word')?.[0]
  ?? names.find((n) => /^(vocab(ulary)?|word|expression)[\s_-]*(kanji|japanese|jp|ja)$/i.test(n))

export interface AsbWords { at: number; exact: Record<string, KnownLevel>; base: Record<string, KnownLevel> }
/** asbplayer's Export Words: a list of { profile, token, status, lemmas, states }, where state 0 means ignored. */
export function readAsb(raw: unknown): Pick<AsbWords, 'exact' | 'base'> | null {
  if (!Array.isArray(raw)) return null
  const exact: Levels = new Map()
  const base: Levels = new Map()
  for (const r of raw as { token?: unknown; status?: unknown; lemmas?: unknown; states?: unknown }[]) {
    if (typeof r?.token !== 'string' || !r.token.trim()) continue
    const ignored = Array.isArray(r.states) && r.states.includes(0)
    const level = ignored ? -1 : r.status
    if (!isLevel(level) || level === 0) continue // 0 is a word that was never collected
    const token = r.token.normalize('NFKC').trim()
    higher(exact, token, level)
    const lemmas = Array.isArray(r.lemmas) ? r.lemmas.filter((l): l is string => typeof l === 'string' && !!l.trim()) : []
    for (const l of lemmas) higher(base, l.normalize('NFKC').trim(), level)
  }
  return exact.size ? { exact: record(exact), base: record(base) } : null
}

interface ListWords { at: number; words: Record<string, KnownLevel> }
interface Cache { at: number; deck: string; fields: [string, string][]; /** note: when it changed, and its words */ notes: Record<string, [number, string[]]>; words: Record<string, KnownLevel> }

/** What a word had before its card was made. */
export interface MarkBefore { word: string; level: KnownLevel | null; rise?: string }
/** `rise`: the word whose cards may take the mark further up */
interface Mark { word: string; level: KnownLevel | null; rise?: string }

/** How well words are known: marked here, brought over from asbplayer, or read from Anki. Anki is only read, never changed. */
export class Known {
  private own: Levels = new Map()
  private readonly rising = new Map<string, string>()
  private list: ListWords | null = null
  private listBefore?: ListWords | null
  private asb: AsbWords | null = null
  private cache: Cache | null = null
  private error?: string
  private reading?: Promise<void>
  private again = false
  private timer?: NodeJS.Timeout
  private readonly marks: JsonLines<Mark>
  private readonly parents = new Map<string, string>()
  private readonly links: JsonLines<{ word: string; parent: string | null }>
  private readonly listFile: string
  private readonly asbFile: string
  private readonly ankiFile: string

  constructor(private readonly o: {
    dir: string
    call: AnkiCall
    settings: () => { on: boolean; anki: boolean; deck: string; fields: Record<string, string> }
    changed: (e: KnownChange) => void
  }) {
    this.marks = new JsonLines(join(o.dir, 'marks.jsonl'), (raw) => {
      const r = raw as { word?: unknown; level?: unknown; rise?: unknown } | null
      return typeof r?.word === 'string' && r.word && (r.level === null || isLevel(r.level)) ? { word: r.word, level: r.level, ...(typeof r.rise === 'string' && r.rise ? { rise: r.rise } : {}) } : null
    })
    this.links = new JsonLines(join(o.dir, 'parents.jsonl'), (raw) => {
      const r = raw as { word?: unknown; parent?: unknown } | null
      return typeof r?.word === 'string' && r.word && (r.parent === null || typeof r.parent === 'string') ? { word: r.word, parent: r.parent } : null
    })
    this.listFile = join(o.dir, 'list.json')
    this.asbFile = join(o.dir, 'asbplayer.json')
    this.ankiFile = join(o.dir, 'anki.json')
  }

  async load(): Promise<void> {
    for (const m of await this.marks.load()) this.put(m)
    for (const { word, parent } of await this.links.load()) if (parent === null) this.parents.delete(word); else this.parents.set(word, parent)
    const list = await readJson<ListWords>(this.listFile)
    if (list?.words) this.list = list
    const asb = await readJson<AsbWords>(this.asbFile)
    if (asb?.exact && asb.base) this.asb = asb
    const cache = await readJson<Cache>(this.ankiFile)
    if (cache?.notes && cache.words && Array.isArray(cache.fields)) this.cache = cache
    this.plan()
  }
  close(): void { clearTimeout(this.timer) }

  words = (): KnownWords => ({ own: this.marked(), list: this.list?.words ?? {}, asb: this.asb?.exact ?? {}, asbBase: this.asb?.base ?? {}, anki: this.o.settings().anki ? this.cache?.words ?? {} : {}, parents: this.linked() })
  private put({ word, level, rise }: Mark): void {
    if (level === null) this.own.delete(word); else this.own.set(word, level)
    if (level !== null && rise) this.rising.set(word, rise); else this.rising.delete(word)
  }
  /** The level of a mark, or the one that its card has reached since. */
  private reached(word: string): KnownLevel | null {
    const level = this.own.get(word) ?? null
    const rise = this.rising.get(word)
    const words = this.o.settings().anki ? this.cache?.words : undefined
    const card = rise && words && Object.hasOwn(words, rise) ? words[rise] : undefined
    return level !== null && card !== undefined && card > level ? card : level
  }
  private marked(): Record<string, KnownLevel> {
    const out = record(this.own)
    for (const w of this.rising.keys()) out[w] = this.reached(w)!
    return out
  }
  private linked = (): Parents => Object.fromEntries(this.parents)
  status = (): KnownStatus => ({
    own: this.own.size,
    list: this.list && { words: Object.keys(this.list.words).length, at: this.list.at },
    asb: this.asb && { words: Object.keys(this.asb.exact).length, at: this.asb.at },
    anki: this.cache || this.error ? { words: Object.keys(this.cache?.words ?? {}).length, at: this.cache?.at ?? 0, fields: this.cache?.fields ?? [], ...(this.error ? { error: this.error } : {}) } : null,
    busy: !!this.reading,
  })
  private tell(words: boolean): void { this.o.changed({ status: this.status(), ...(words ? { words: this.words() } : {}) }) }

  async mark(word: string, level: KnownLevel | null): Promise<void> {
    const w = clean(word)
    if (!w || !(level === null || isLevel(level))) throw new UserError('This word can’t be marked.')
    await this.set({ word: w, level })
  }
  private async set(m: Mark): Promise<void> {
    this.put(m)
    this.o.changed({ status: this.status(), mark: { word: m.word, level: this.reached(m.word) } })
    await this.marks.append(m)
  }
  /** The status of words whose card has just reached Anki. */
  async follow({ words, level, rise }: AnkiThen): Promise<MarkBefore[]> {
    const before: MarkBefore[] = []
    const from = clean(rise)
    for (const word of new Set((Array.isArray(words) ? words : []).map(clean).filter(Boolean))) {
      if (!isLevel(level)) break
      before.push({ word, level: this.own.get(word) ?? null, ...(this.rising.has(word) ? { rise: this.rising.get(word) } : {}) })
      await this.set({ word, level, ...(from ? { rise: from } : {}) })
    }
    return before
  }
  /** Undo. Whoever gave the word another status in the meantime keeps that. */
  async takeBack({ level }: AnkiThen, before: MarkBefore[]): Promise<void> {
    for (const m of before) if (this.own.get(m.word) === level) await this.set(m)
  }

  async link(word: string, parent: string | null): Promise<void> {
    const [w, p] = [clean(word), parent === null ? null : clean(parent)]
    if (!w || (parent && !p)) throw new UserError('This word can’t be linked.')
    if (p && (p === w || parentsOf(this.linked(), [p]).includes(w))) throw new UserError(`${p} already follows ${w}.`)
    if (p === null) this.parents.delete(w); else this.parents.set(w, p)
    this.o.changed({ status: this.status(), link: { word: w, parent: p } })
    await this.links.append({ word: w, parent: p })
  }

  // ───────── lists that the user pasted or chose ─────────
  /** Kept as they came; what they mean for a line is found out where it is shown. */
  async addList(words: [string, KnownLevel][]): Promise<{ words: number; fresh: number }> {
    const list = new Map<string, KnownLevel>()
    for (const [word, level] of Array.isArray(words) ? words : []) { const w = clean(word); if (w && isLevel(level) && level !== 0) list.set(w, level) }
    if (!list.size) throw new UserError('There are no words in this list.')
    const before = this.list
    await this.putList({ at: Date.now(), words: { ...before?.words, ...record(list) } })
    this.listBefore = before
    return { words: list.size, fresh: [...list.keys()].filter((w) => !before || !Object.hasOwn(before.words, w)).length }
  }
  async undoList(): Promise<void> {
    if (this.listBefore === undefined) return
    await this.putList(this.listBefore)
    this.listBefore = undefined
  }
  async forgetList(): Promise<void> {
    const before = this.list
    await this.putList(null)
    this.listBefore = before
  }
  private async putList(list: ListWords | null): Promise<void> {
    await writeJson(this.listFile, list)
    this.list = list
    this.tell(true)
  }

  // ───────── asbplayer ─────────
  async importAsb(path: string): Promise<{ words: number; fresh: number }> {
    if ((await stat(path)).size > 200e6) throw new UserError('This file is too large to be a list of words.')
    let raw: unknown
    try {
      raw = JSON.parse(await readFile(path, 'utf8'))
    } catch (e) {
      if (e instanceof SyntaxError) throw new UserError(`“${basename(path)}” isn’t a list of words from asbplayer. In asbplayer, open the settings, go to Annotation, and press Export Words.`)
      throw e
    }
    const found = readAsb(raw)
    if (!found) throw new UserError(Array.isArray(raw) ? `“${basename(path)}” has no marked words in it.` : `“${basename(path)}” isn’t a list of words from asbplayer. In asbplayer, open the settings, go to Annotation, and press Export Words.`)
    const before = this.asb
    const words = Object.keys(found.exact)
    // What the file says counts; words from an earlier file that it doesn't have stay.
    this.asb = { at: Date.now(), exact: { ...before?.exact, ...found.exact }, base: { ...before?.base, ...found.base } }
    await writeJson(this.asbFile, this.asb)
    this.tell(true)
    return { words: words.length, fresh: words.filter((w) => !before || !Object.hasOwn(before.exact, w)).length }
  }
  async forgetAsb(): Promise<void> {
    this.asb = null
    await writeJson(this.asbFile, null)
    this.tell(true)
  }

  // ───────── Anki ─────────
  settingsChanged(before: Pick<Settings, 'knownDeck' | 'knownFields' | 'knownFromAnki'>): void {
    const { anki, deck, fields } = this.o.settings()
    if (anki !== before.knownFromAnki) this.tell(true)
    if (deck !== before.knownDeck || JSON.stringify(fields) !== JSON.stringify(before.knownFields)) this.touched()
    else this.plan()
  }
  /** Reads when it is wanted and was long ago, and goes on doing so. */
  private plan(): void {
    clearTimeout(this.timer)
    const { on, anki, deck } = this.o.settings()
    if (!on || !anki) return
    const due = this.cache?.deck === deck ? Math.max(0, this.cache.at + REFRESH - Date.now()) : 0
    this.timer = setTimeout(() => void this.refreshAnki().catch(() => undefined).finally(() => {
      clearTimeout(this.timer)
      this.timer = setTimeout(() => this.plan(), this.error ? 60_000 : REFRESH)
      this.timer.unref?.()
    }), Math.min(due, REFRESH))
    this.timer.unref?.()
  }
  /** Soon, because cards have changed. */
  touched(): void {
    const { on, anki } = this.o.settings()
    if (!on || !anki) return
    clearTimeout(this.timer)
    this.timer = setTimeout(() => void this.refreshAnki().catch(() => undefined).finally(() => this.plan()), 1500)
    this.timer.unref?.()
  }

  refreshAnki(): Promise<void> {
    if (this.reading) { this.again = true; return this.reading }
    this.reading = this.read().then(() => { this.error = undefined }, (e: unknown) => {
      this.error = e instanceof AnkiAway && this.cache ? undefined : plainMessage(e)
      throw e
    }).finally(() => {
      this.reading = undefined
      this.tell(true)
      if (this.again) { this.again = false; this.touched() }
    })
    this.tell(false)
    return this.reading
  }

  private async read(): Promise<void> {
    const { call } = this.o
    const { deck, fields: chosen } = this.o.settings()
    const fields: [string, string][] = []
    for (const type of await call<string[]>('modelNames')) {
      const names = await call<string[]>('modelFieldNames', { modelName: type })
      const field = Object.hasOwn(chosen, type) ? chosen[type] : wordField(names)
      if (field && names.includes(field)) fields.push([type, field])
    }
    const same = JSON.stringify(fields) === JSON.stringify(this.cache?.fields)
    const before = same ? this.cache!.notes : {}
    if (!fields.length) return this.save({ at: Date.now(), deck, fields, notes: {}, words: {} })
    const scope = `${deck ? `${searchTerm('deck', deck)} ` : ''}(${fields.map(([type, f]) => `(${searchTerm('note', type)} "${f.replace(/[\\"*_:]/g, '\\$&')}:_*")`).join(' OR ')})`

    // Which cards are how far along: Anki's own search says it without sending the cards.
    const find = (what: string): Promise<number[]> => call<number[]>('findNotes', { query: `${what} ${scope}`.trim() })
    const level = new Map<number, KnownLevel>()
    const put = (ids: number[], l: KnownLevel): void => { for (const id of ids) if ((level.get(id) ?? 0) < l) level.set(id, l) }
    put(await find(''), 1)
    put(await find('is:learn'), 2)
    // With FSRS a card has a stability; the others only have an interval.
    const fsrs = await find('prop:s>=0').catch((e: unknown) => { if (e instanceof AnkiAway) throw e; return [] as number[] })
    const rest = fsrs.length ? '-prop:s>=0 ' : ''
    for (const [test, only] of [...(fsrs.length ? [['prop:s', '']] : []), ['prop:ivl', rest]]) {
      const learnt = `-is:new -is:learn ${only}`
      put(await find(learnt + `${test}<${GRADUATED}`), 3)
      put(await find(learnt + `${test}>=${GRADUATED} ${test}<${MATURE}`), 4)
      put(await find(learnt + `${test}>=${MATURE}`), 5)
    }

    // Only notes that are new or have changed are read whole.
    const ids = [...level.keys()]
    const changedAt = new Map<number, number>()
    for (let i = 0; i < ids.length; i += 5000) for (const n of await call<{ noteId: number; mod: number }[]>('notesModTime', { notes: ids.slice(i, i + 5000) })) changedAt.set(n.noteId, n.mod)
    const notes: Cache['notes'] = {}
    const wanted: number[] = []
    for (const id of ids) {
      const had = before[id]
      if (had && had[0] === changedAt.get(id)) notes[id] = had
      else wanted.push(id)
    }
    const fieldOf = new Map(fields)
    for (let i = 0; i < wanted.length; i += NOTES_AT_ONCE) {
      for (const n of await call<{ noteId?: number; mod: number; modelName: string; fields: Record<string, { value: string }> }[]>('notesInfo', { notes: wanted.slice(i, i + NOTES_AT_ONCE) })) {
        if (n.noteId) notes[n.noteId] = [n.mod, wordsIn(n.fields[fieldOf.get(n.modelName) ?? '']?.value ?? '')]
      }
    }
    const words: Levels = new Map()
    for (const [id, l] of level) for (const w of notes[id]?.[1] ?? []) {
      higher(words, w, l)
      // 勉強する on a card is 勉強 in a line
      if (w.length > 3 && w.endsWith('する')) higher(words, w.slice(0, -2), l)
    }
    await this.save({ at: Date.now(), deck, fields, notes, words: record(words) })
  }
  private async save(cache: Cache): Promise<void> {
    this.cache = cache
    await writeJson(this.ankiFile, cache)
  }
}
