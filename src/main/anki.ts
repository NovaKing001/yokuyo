import { randomUUID } from 'node:crypto'
import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { BOLD_SENTENCE, fillTemplate, markersIn, oneFrequency, readMarker, type Frequency, type MarkerGroup, type Read } from '@shared/anki'
import type { AnkiBookRequest, AnkiDuplicates, AnkiMeaning, AnkiRequest, AnkiResult, AnkiSettings, AnkiThen, AnkiWaiting, AnkiWord, VoiceWord } from '@shared/types'
import { AnkiAway, ankiConnect, searchTerm, type AnkiCall } from './anki-connect'
import { guessFields, isWordField, sameOnAll } from './anki-fields'
import { OWN_DECK, OWN_FIELDS, OWN_TYPE, ownNoteType } from './anki-note-type'
import type { Dictionaries } from './dictionaries'
import { defsToHtml } from './dictionaries/html'
import { UserError, isCancelled } from './errors'
import type { MarkBefore } from './known'
import type { Library } from './library'
import type { Ffmpeg } from './media/ffmpeg'
import { readJson, writeJson } from './store'

export const escapeHtml = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>')
/** The same to read on the page: a row for each part, and no readings above the words. */
export const readable = (html: string): string => html.replace(/<r[tp]\b[^>]*>.*?<\/r[tp]>/gis, '').replace(/<(br|\/(div|p|li|tr|h\d))\b[^>]*>/gi, '\n').replace(/<[^>]*>/g, '')
  .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/[ \t]*\n\s*/g, '\n').trim()
/** What is left of a field without its HTML. */
export const plain = (html: string): string => html.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s/g, '')

type At = AnkiWord['at']
/** Where the word that is in bold on a card stands in a new sentence, when that has it too. */
export function boldIn(existing: string, sentence: string): At {
  const word = /<b\b[^>]*>(.*?)<\/b>/is.exec(existing)?.[1]
  const bare = word && plain(word.replace(/\[[^\]]*\]/g, ''))
  const from = bare ? sentence.indexOf(bare) : -1
  return from < 0 ? undefined : [from, from + bare!.length]
}
/** The sentence before the word, the word, and what comes after it. Without a word it is all before. */
export function cloze(sentence: string, at: At): [string, string, string] {
  const [from, to] = at ?? [0, 0]
  if (!(from >= 0 && to > from && to <= sentence.length)) return [sentence, '', '']
  return [sentence.slice(0, from), sentence.slice(from, to), sentence.slice(to)]
}
/** The word in bold in a sentence with furigana in Anki's way: 雨[あめ]が 降[ふ]る. A group of kanji that it only covers in part is bold as a whole. */
export function boldFurigana(furigana: string, sentence: string, at: At): string {
  const [before, word] = cloze(sentence, at)
  if (!word) return escapeHtml(furigana)
  const [from, to] = [before.length, before.length + word.length]
  const pieces = furigana.match(/ ?[^ [\]]+\[[^\]]*\]|[^]/gu) ?? []
  let n = 0
  let read = ''
  let out = ''
  let open = false
  for (const p of pieces) {
    const text = p.includes('[') && p.length > 1 ? p.replace(/^ |\[[^\]]*\]$/g, '') : p
    // The space that parts a reading from the kana before it isn't in the sentence.
    const size = text === ' ' && sentence[n] !== ' ' ? 0 : text.length
    const inside: boolean = size ? n < to && n + size > from : open
    if (inside !== open) out += inside ? '<b>' : '</b>'
    open = inside
    out += escapeHtml(p)
    n += size
    if (size) read += text
  }
  return read === sentence ? out + (open ? '</b>' : '') : escapeHtml(furigana)
}
/** 雨[あめ] as HTML, for cards that don't do this themselves. */
const ruby = (furigana: string): string => furigana.replace(/ ?([^ [\]<>]+)\[([^\]]*)\]/g, '<ruby>$1<rt>$2</rt></ruby>')

const clock = (seconds: number): string => {
  const at = Math.floor(seconds)
  const two = (n: number): string => String(n).padStart(2, '0')
  return `${at >= 3600 ? `${Math.floor(at / 3600)}:${two(Math.floor((at % 3600) / 60))}` : Math.floor(at / 60)}:${two(at % 60)}`
}

type Clip = 'sentenceAudio' | 'picture' | 'wordPicture' | 'wordAudio'
type Clips = Partial<Record<Clip, string>>
interface Note { noteId: number; tags: string[]; fields: Record<string, { value: string; order: number }> }
/** What one dictionary says about the word. `picked`: the learner highlighted something in it */
interface Said { id: string; title: string; builtIn?: boolean; picked?: boolean; items: string[] }
/** All that a card needs, so that it can be made later without the video. */
interface Draft {
  /** also in the names of its files, by which the card is found again */
  id: string
  at: number
  req: AnkiRequest
  text: { title: string; source: string; said: Said[]; /** missing when there is no frequency dictionary */ common?: Frequency[] }
  /** files on this computer; missing until they are made */
  clips?: Clips
  /** Anki was asked to add it and didn't answer, so it may be there already */
  asked?: boolean
  /** Notes that looked the same before that. Only for a card without files, which has no other sign of its own */
  before?: number[]
  problem?: string
  duplicate?: boolean
}
const clipsOf = (names: string[]): Set<Clip> => new Set(names.flatMap((n) => CLIP_OF.get(n) ?? []))
/** Definitions in the shape that note types made for Yomitan look for: Kiku and Lapis part them by their dictionary. */
function glossary(said: Said[], nameless: boolean): string {
  if (!said.length) return ''
  const attr = (s: string): string => escapeHtml(s).replace(/"/g, '&quot;')
  // The English one that comes with the app needs no name and no number when it is alone.
  const alone = said.length === 1 && said[0].builtIn
  const rows = said.flatMap((s) => s.items.map((html) => `<li data-dictionary="${attr(s.title)}">${nameless || alone ? '' : `<i>(${escapeHtml(s.title)})</i> `}${html}</li>`))
  return `<div style="text-align: left;" class="yomitan-glossary"><ol${alone ? ' style="list-style: none; padding-left: 0;"' : ''}>${rows.join('')}</ol></div>`
}
type Undo = { noteId: number; added: true; files: string[]; /** the statuses that came with the card */ then?: { of: AnkiThen; before: MarkBefore[] } } | { noteId: number; added: false; fields: Record<string, string>; tags: string[] }

const EXTENSION: Record<Clip, string> = { sentenceAudio: 'mp3', picture: 'jpg', wordPicture: 'jpg', wordAudio: 'mp3' }
const SUFFIX: Partial<Record<Clip, string>> = { wordPicture: '_word', wordAudio: '_said' }
const fileName = (id: string, s: Clip): string => `yokuyo_${id}${SUFFIX[s] ?? ''}.${EXTENSION[s]}`
const CLIPS = Object.keys(EXTENSION) as Clip[]
const CLIP_OF = new Map<string, Clip>(Object.entries({ 'sentence-audio': 'sentenceAudio', screenshot: 'picture', 'word-picture': 'wordPicture', audio: 'wordAudio' }))
/** How often a waiting card is tried again, in ms. */
const RETRY = 15_000
/** Words that are looked for in Anki, in all and in one search. */
const MOST_ASKED = 1000
const ASKED_AT_ONCE = 50
/** Cards that can be taken back; many can be made in one go. */
const MOST_UNDOS = 250

export class Anki {
  readonly call: AnkiCall
  private drafts: Draft[] = []
  private undos = new Map<string, Undo>()
  private turn: Promise<unknown> = Promise.resolve()
  private timer?: NodeJS.Timeout
  private readonly waitDir: string
  private readonly listFile: string

  constructor(
    private readonly settings: () => AnkiSettings, private readonly library: Library, private readonly ff: Ffmpeg, private readonly tmpDir: string,
    private readonly more: {
      dictionaries: Pick<Dictionaries, 'list' | 'lookup' | 'frequencies'>
      /** an address from which ffmpeg can read something that isn't on this computer */
      remote: (mediaId: string) => Promise<string>
      /** a sentence of a book as the synthetic voice says it, as a WAV file; null when there is no voice */
      say?: (text: string) => Promise<Buffer | null>
      /** a word as someone or the synthetic voice says it; null when there is neither */
      sayWord?: (word: Omit<VoiceWord, 'accent'> & { accent?: number; also?: string[] }) => Promise<Buffer | null>
      /** the picture the learner gave this word */
      picture?: (word: string, kana: string) => string | undefined
      /** a folder for cards that wait for Anki */
      dir: string
      changed?: (e: { waiting: AnkiWaiting[]; sent: number }) => void
      /** a card was added, changed or taken back */
      touched?: () => void
      /** gives words their status, and says what they had */
      then?: (then: AnkiThen) => Promise<MarkBefore[]>
      back?: (then: AnkiThen, before: MarkBefore[]) => Promise<void>
    }) {
    this.call = ankiConnect(settings)
    this.waitDir = more.dir
    this.listFile = join(more.dir, 'waiting.json')
  }

  async load(): Promise<void> {
    const list = await readJson<Draft[]>(this.listFile)
    this.drafts = Array.isArray(list) ? list.filter((d) => typeof d?.id === 'string' && !!d.req && !!d.text) : []
    // Cards that have waited since before 1.14.3 hold their text in another shape.
    for (const d of this.drafts) if (!Array.isArray(d.text.said)) d.text = { title: d.text.title ?? d.text.source ?? '', source: d.text.source ?? '', said: this.said(d.req.word), common: this.common(d.req.word) }
    this.schedule()
  }
  close(): void { clearTimeout(this.timer) }

  // ───────── asking Anki ─────────
  async ping(): Promise<{ ok: boolean; error?: string }> {
    try {
      const version = await this.call<number>('version')
      if (version < 6) return { ok: false, error: 'This version of AnkiConnect is too old. Update the add-on in Anki.' }
      await this.call('deckNames') // version also answers while no profile is open
      return { ok: true }
    } catch (e) {
      return { ok: false, error: (e as Error).message }
    }
  }
  decks = async (): Promise<string[]> => (await this.call<string[]>('deckNames')).sort((a, b) => a.localeCompare(b, 'ja'))
  noteTypes = async (): Promise<string[]> => (await this.call<string[]>('modelNames')).sort((a, b) => a.localeCompare(b, 'ja'))
  fields = (noteType: string): Promise<string[]> => this.call<string[]>('modelFieldNames', { modelName: noteType })
  async suggestFields(noteType: string): Promise<Record<string, string>> {
    const guess = guessFields(await this.fields(noteType))
    // A card's design may look for a mark that no name gives away. The cards that are there have it. Ours are left out: they are what is being set up.
    const ours = this.settings().tags.map((t) => ` -${searchTerm('tag', t)}`).join('')
    const ids = await this.call<number[]>('findNotes', { query: searchTerm('note', noteType) + ours }).catch((): number[] => [])
    const newest = ids.sort((a, b) => b - a).slice(0, 30)
    const notes = newest.length ? await this.call<Note[]>('notesInfo', { notes: newest }).catch((): Note[] => []) : []
    return { ...guess, ...sameOnAll(notes.flatMap((n) => (n.fields ? [n.fields] : [])), guess) }
  }

  async check(): Promise<string[]> {
    const { deck, noteType, fields: templates } = this.settings()
    const [decks, types] = await Promise.all([this.decks(), this.noteTypes()])
    const out: string[] = []
    if (deck && !decks.includes(deck)) out.push(`The deck “${deck}” is no longer in Anki. Choose another one, or new cards can’t be added.`)
    if (!noteType) return out
    if (!types.includes(noteType)) return [...out, `The note type “${noteType}” is no longer in Anki. Choose another one, or new cards can’t be added.`]
    const fields = await this.fields(noteType)
    const gone = Object.entries(templates).filter(([f, t]) => t && !fields.includes(f)).map(([f]) => `“${f}”`)
    if (gone.length) out.push(`“${noteType}” no longer has the ${gone.length === 1 ? 'field' : 'fields'} ${gone.join(', ')}, so ${gone.length === 1 ? 'it is' : 'they are'} left out.`)
    return out
  }

  async setUp(): Promise<{ deck: string; noteType: string; fields: Record<string, string> }> {
    if (!(await this.noteTypes()).includes(OWN_TYPE)) await this.call('createModel', ownNoteType)
    const fields = await this.fields(OWN_TYPE)
    if (!OWN_FIELDS.every((f) => fields.includes(f))) throw new UserError(`Anki already has another note type called “${OWN_TYPE}”. Rename it in Anki, or choose it below and set its fields.`)
    await this.call('createDeck', { deck: OWN_DECK })
    return { deck: OWN_DECK, noteType: OWN_TYPE, fields: guessFields(fields) }
  }

  async show(noteId: number): Promise<void> {
    if (!Number.isInteger(noteId) || noteId <= 0) return
    await this.call('guiBrowse', { query: `nid:${noteId}` })
  }

  /** The newest card of a word, in any note type that has the same field for it. Nothing is said when Anki is closed: this is asked for each word that is opened. */
  async find(words: string[]): Promise<number | null> {
    const cfg = this.settings()
    const list = [...new Set((Array.isArray(words) ? words : []).filter((w) => typeof w === 'string' && w.trim()).map((w) => w.trim()))].slice(0, 6)
    if (!cfg.enabled || !cfg.noteType || !list.length) return null
    try {
      const { query } = this.wordSearch(await this.fields(cfg.noteType), list)
      if (!query.length) return null
      const found = await this.call<number[]>('findNotes', { query: `(${query.join(' OR ')})` })
      return found.length ? found.reduce((a, b) => Math.max(a, b)) : null
    } catch { return null }
  }

  /** The fields that hold nothing but the word, and what to search for to find the cards of these words. */
  private wordSearch(fields: string[], words: string[]): { own: string[]; query: string[] } {
    const cfg = this.settings()
    const filled = Object.entries(cfg.fields).some(([, t]) => t) ? Object.entries(cfg.fields).filter(([f]) => fields.includes(f)) : Object.entries(guessFields(fields))
    const own = filled.filter(([, t]) => /^\s*\{expression\}\s*$/.test(t)).map(([f]) => f)
    // On Anki's own "Basic" the word is in bold in front, with its sentence below.
    const query = own.length ? own.flatMap((f) => words.map((w) => searchTerm(f, escapeHtml(w)))) : fields[0] ? words.map((w) => `${searchTerm(fields[0], `<div><b>${escapeHtml(w)}</b></div>`).slice(0, -1)}*"`) : []
    return { own, query }
  }
  /** Those of these words that have a card. null when Anki can't be asked. A search for many words at once reads the collection only once, so Anki hardly notices. */
  async findAll(words: string[]): Promise<string[] | null> {
    const cfg = this.settings()
    const list = [...new Set((Array.isArray(words) ? words : []).filter((w) => typeof w === 'string' && w.trim()))].slice(0, MOST_ASKED)
    if (!cfg.enabled || !cfg.noteType) return null
    try {
      const fields = await this.fields(cfg.noteType)
      const out = new Set<string>()
      for (let i = 0; i < list.length; i += ASKED_AT_ONCE) {
        const some = list.slice(i, i + ASKED_AT_ONCE)
        const { own, query } = this.wordSearch(fields, some)
        if (!query.length) return []
        const ids = await this.call<number[]>('findNotes', { query: `(${query.join(' OR ')})` })
        const notes = ids.length ? await this.call<Note[]>('notesInfo', { notes: ids }) : []
        // The search doesn't say which word it found.
        for (const { fields: has } of notes) for (const f of has ? (own.length ? own : [fields[0]]) : []) {
          const html = has[f]?.value ?? ''
          const text = plain(own.length ? html : /<b>(.*?)<\/b>/s.exec(html)?.[1] ?? '')
          for (const w of some) if (text === plain(escapeHtml(w))) out.add(w)
        }
      }
      return [...out]
    } catch { return null }
  }

  // ───────── sound and picture ─────────
  /** The synthetic voice, for a sentence nobody has recorded. A card without sound is still a card. */
  private async speech(id: string, { sentence, book }: AnkiBookRequest, dir: string): Promise<Clips> {
    return this.spoken(id, 'sentenceAudio', dir, this.more.say?.(book.spoken || sentence))
  }
  private async spoken(id: string, clip: Clip, dir: string, sound?: Promise<Buffer | null>): Promise<Clips> {
    const said = await sound?.catch((e) => { if (isCancelled(e)) throw e; return null })
    if (!said) return {}
    const file = join(dir, fileName(id, clip))
    const wav = `${file}.sound` // a WAV or MP3 file; ffmpeg sees which
    const out: Clips = { [clip]: file }
    try {
      await mkdir(dir, { recursive: true })
      await writeFile(wav, said)
      await this.ff.exec(['-i', wav, '-map_metadata', '-1', '-c:a', 'libmp3lame', '-q:a', '3', '-ar', '44100', file])
      return out
    } catch (e) {
      await this.discard(out)
      throw e
    } finally {
      await rm(wav, { force: true }).catch(() => undefined)
    }
  }
  private async clip(id: string, req: AnkiRequest, wanted: (s: Clip) => boolean, dir = this.tmpDir): Promise<Clips> {
    const out = await this.cut(id, req, wanted, dir)
    const own = req.word && wanted('wordPicture') && this.more.picture?.(req.word.word, req.word.kana)
    if (own) {
      const file = join(dir, fileName(id, 'wordPicture').replace(/\.jpg$/, extname(own)))
      await copyFile(own, file).then(() => { out.wordPicture = file }, () => undefined) // a card without a picture is still a card
    }
    const { word, kana, accents } = req.word ?? { accents: [] }
    if (word && kana && wanted('wordAudio')) Object.assign(out, await this.spoken(id, 'wordAudio', dir, this.more.sayWord?.({ word, kana, accent: accents[0], particle: false, also: req.word?.spellings })))
    return out
  }
  private async cut(id: string, req: AnkiRequest, wanted: (s: Clip) => boolean, dir: string): Promise<Clips> {
    if (req.book) return wanted('sentenceAudio') ? this.speech(id, req, dir) : {}
    const media = this.library.playable(req.mediaId)
    const own = await this.library.shotOf(req.mediaId, req.start, req.end)
    const input = media.path ? ['-i', media.path] : ['-http_proxy', '', '-i', await this.more.remote(req.mediaId)]
    const out: Clips = {}
    const file = (s: Clip): string => (out[s] = join(dir, fileName(id, s)))
    const pad = (ms: number): number => Math.min(2000, Math.max(0, ms || 0)) / 1000
    const { padBefore, padAfter } = this.settings()
    try {
      if (wanted('sentenceAudio')) {
        const from = Math.max(0, req.start - pad(padBefore))
        await this.ff.exec(['-ss', from.toFixed(3), '-t', (req.end + pad(padAfter) - from).toFixed(3), ...input, '-map', `0:a:${media.audio ?? 0}`, '-vn', '-sn', '-map_metadata', '-1', '-c:a', 'libmp3lame', '-q:a', '3', '-ar', '44100', file('sentenceAudio')])
      }
      const still = own ? own.file : media.thumb
      if (wanted('picture') && (media.kind === 'video' || still)) {
        const shot = Number.isFinite(req.shotAt) ? Math.min(req.end + 1, Math.max(0, req.start - 1, req.shotAt!)) : (req.start + req.end) / 2
        const source = media.kind === 'video' ? ['-ss', shot.toFixed(3), ...input, '-map', '0:v:0'] : ['-i', still!]
        try {
          await this.ff.exec([...source, '-frames:v', '1', '-vf', "scale=w=-2:h='min(640,ih)'", '-q:v', '3', '-pix_fmt', 'yuvj420p', '-f', 'image2', '-update', '1', file('picture')])
          if (!(await readFile(out.picture!).catch(() => null))?.length) delete out.picture // past the last frame ffmpeg says nothing
        } catch (e) {
          if (isCancelled(e) || !(e instanceof UserError) || !/ffmpeg|find/.test(e.message)) throw e
          delete out.picture // a card without a picture is still a card
        }
      }
      return out
    } catch (e) {
      await this.discard(out)
      throw e
    }
  }
  private discard = async (clips?: Clips): Promise<void> => { await Promise.all(Object.values(clips ?? {}).map((f) => rm(f, { force: true }).catch(() => undefined))) }

  async preview(req: AnkiRequest): Promise<{ audio?: string; picture?: string }> {
    this.sane(req)
    const clips = await this.clip(`look_${randomUUID().slice(0, 8)}`, req, (s) => s !== 'wordPicture' && s !== 'wordAudio')
    try {
      const url = async (type: string, file?: string): Promise<string | undefined> => file && `data:${type};base64,${(await readFile(file)).toString('base64')}`
      return { audio: await url('audio/mpeg', clips.sentenceAudio), picture: await url('image/jpeg', clips.picture) }
    } finally {
      await this.discard(clips)
    }
  }

  async about(word: AnkiWord): Promise<{ meanings: AnkiMeaning[]; picture?: string }> {
    const file = this.more.picture?.(word.word, word.kana)
    const bytes = file && await readFile(file).catch(() => undefined)
    return { meanings: this.said(word).map(({ id, title, items }) => ({ id, title, text: items.map(readable).join('\n') })), picture: bytes ? `data:image/${extname(file!) === '.png' ? 'png' : 'jpeg'};base64,${bytes.toString('base64')}` : undefined }
  }
  async stills(mediaId: string, times: number[]): Promise<(string | undefined)[]> {
    const list = (Array.isArray(times) ? times : []).filter((t) => Number.isFinite(t) && t >= 0).slice(0, 5)
    const out: (string | undefined)[] = []
    for (const t of this.library.playable(mediaId).kind === 'video' ? list : list.slice(0, 1)) {
      const clips = await this.cut(`look_${randomUUID().slice(0, 8)}`, { mode: 'new', mediaId, sentence: '', start: t, end: t, shotAt: t }, (s) => s === 'picture', this.tmpDir)
      try { out.push(clips.picture && `data:image/jpeg;base64,${(await readFile(clips.picture)).toString('base64')}`) } finally { await this.discard(clips) }
    }
    return out
  }

  // ───────── making cards ─────────
  private sane(req: AnkiRequest): void {
    if (!req.sentence.trim() || (!req.book && !(req.end > req.start))) throw new UserError('There is no line to send.')
    if (req.book) return
    if (this.library.get(req.mediaId)?.missing) throw new UserError("The original file can't be found, so there is no audio to clip.")
  }
  /** One after another, so that two quick presses can't both find the word missing. */
  private inTurn<T>(job: () => Promise<T>): Promise<T> {
    const next = this.turn.then(job, job)
    this.turn = next.catch(() => undefined)
    return next
  }

  send = (req: AnkiRequest): Promise<AnkiResult> => this.inTurn(async () => {
    const cfg = this.settings()
    if (!cfg.noteType && req.mode !== 'update') throw new UserError('Choose an Anki note type in Settings first.')
    if (req.mode === 'new' && !cfg.deck) throw new UserError('Choose an Anki deck in Settings first.')
    this.sane(req)
    const draft = await this.draft(req)
    try {
      const done = await this.deliver(draft)
      await this.discard(draft.clips)
      return done
    } catch (e) {
      // Only a new card can wait: which one was the last is another question later on.
      if (!(e instanceof AnkiAway) || req.mode !== 'new' || !cfg.waitForAnki) {
        await this.discard(draft.clips)
        throw e
      }
      await this.keep(draft)
      return { noteId: 0, status: 'waiting', waitingId: draft.id, reason: e.message, title: req.word?.word || req.sentence }
    }
  })

  private async draft(req: AnkiRequest): Promise<Draft> {
    const from = async (): Promise<{ id: string; title: string; source: string }> => {
      if (req.book) return { id: 'book', title: req.book.title, source: `${req.book.title}${req.book.chapter ? ` (${req.book.chapter})` : ''}` }
      const own = await this.library.shotOf(req.mediaId, req.start, req.end)
      const at = own ? own.at : req.start
      const title = this.library.get(req.mediaId)?.title ?? ''
      return { id: `${req.mediaId}_${Math.round(req.start * 1000)}`, title, source: `${title}${at === undefined ? '' : ` (${clock(at)})`}` }
    }
    const { id, title, source } = await from()
    return { id: `${id}_${randomUUID().slice(0, 8)}`, at: Date.now(), req, text: { title: title.trim(), source: source.trim(), said: this.said(req.word), common: this.common(req.word) } }
  }

  private read = (name: string): Read | null => readMarker(name, this.more.dictionaries.list().filter((d) => d.enabled))
  /** Which kinds of things a field takes in. */
  private groups = (template: string): Set<MarkerGroup> => new Set(markersIn(template).flatMap((n) => { const r = this.read(n); return !r || r.kind === 'nothing' ? [] : [r.kind === 'plain' ? r.group : 'definition'] }))

  /** What each name in braces stands for on this card. `at`: where the word is in the sentence. `pictureIn`: the name whose value also gets the picture of the word */
  private values({ req, text }: Draft, files: Clips, at: At = req.word?.at, pictureIn?: string, /** the name that the chosen dictionary goes to */ chosen?: string): (name: string) => string | undefined {
    const w = req.word
    const [before, word, after] = cloze(req.sentence, at)
    const furigana = (req.sentenceFurigana ?? '').replace(/ {2,}/g, ' ').trim()
    const img = (s: Clip): string => (files[s] ? `<img src="${files[s]}">` : '')
    const sound = (s: Clip): string => (files[s] ? `[sound:${files[s]}]` : '')
    const one = (how: 'harmonic' | 'average', counts: boolean): string => (text.common ? String(oneFrequency(text.common, how, counts)) : '')
    const simple: Record<string, () => string> = {
      expression: () => escapeHtml(w?.word ?? ''), reading: () => escapeHtml(w?.kana ?? ''),
      'furigana-plain': () => escapeHtml(w?.furigana ?? w?.word ?? ''), furigana: () => ruby(escapeHtml(w?.furigana ?? w?.word ?? '')),
      audio: () => sound('wordAudio'), 'word-picture': () => img('wordPicture'),
      'pitch-accent-positions': () => (w?.accents ?? []).filter(Number.isInteger).join(','), 'pitch-accent-categories': () => escapeHtml((w?.patterns ?? []).join(',')),
      frequencies: () => (text.common?.length ? `<ul style="text-align: left;">${text.common.map((f) => `<li>${escapeHtml(f.title)}: ${escapeHtml(f.shown)}</li>`).join('')}</ul>` : ''),
      'frequency-harmonic-rank': () => one('harmonic', false), 'frequency-average-rank': () => one('average', false), 'frequency-harmonic-occurrence': () => one('harmonic', true), 'frequency-average-occurrence': () => one('average', true),
      'popup-selection-text': () => escapeHtml(w?.picked?.text ?? ''),
      sentence: () => escapeHtml(req.sentence), 'cloze-prefix': () => escapeHtml(before), 'cloze-body': () => escapeHtml(word), 'cloze-suffix': () => escapeHtml(after),
      'sentence-furigana-plain': () => escapeHtml(furigana), 'sentence-furigana-bold': () => boldFurigana(furigana, req.sentence, at), 'sentence-furigana': () => ruby(boldFurigana(furigana, req.sentence, at)),
      'sentence-audio': () => sound('sentenceAudio'), screenshot: () => img('picture'),
      translation: () => escapeHtml(req.translation ?? ''), 'document-title': () => escapeHtml(text.title), source: () => escapeHtml(text.source),
    }
    return (name) => {
      const r = this.read(name)
      if (!r) return undefined
      if (r.kind === 'nothing' || r.kind === 'missing') return ''
      if (r.kind === 'plain') return simple[r.name]?.() ?? ''
      const all = text.said
      const of = req.dictionary && name === chosen ? (req.dictionary === 'all' ? all : [all.find((s) => s.id === req.dictionary) ?? all[0]].filter(Boolean)) : r.which === 'glossary' ? all : r.which === 'one' ? all.filter((s) => s.id === r.id) : [(r.which === 'main-definition' && all.find((s) => s.picked)) || all[0]].filter(Boolean)
      return glossary(of, r.nameless) + (name === pictureIn && files.wordPicture ? `<div><img src="${files.wordPicture}" style="max-height: 240px"></div>` : '')
    }
  }

  private async deliver(d: Draft, duplicates: AnkiDuplicates = d.req.duplicates ?? this.settings().duplicates): Promise<AnkiResult> {
    const { req } = d
    if (req.mode === 'update') return this.update(d, await this.note(req.noteId))
    const cfg = this.settings()
    if (req.mode === 'update-last') {
      // Two of Anki's days, so that cards from just before its day ends still count
      const ids = await this.call<number[]>('findNotes', { query: `added:2 ${searchTerm('note', cfg.noteType)}` })
      if (!ids.length) throw new UserError(`No “${cfg.noteType}” card was added today or yesterday. Add the word with Yomitan first, then send the line.`)
      return this.update(d, await this.note(ids.reduce((a, b) => Math.max(a, b))))
    }

    const fields = await this.fields(cfg.noteType)
    const own = Object.entries(cfg.fields).filter(([f, t]) => fields.includes(f) && t)
    const map = Object.values(cfg.fields).some(Boolean) ? own : Object.entries(guessFields(fields))
    const names = map.flatMap(([, t]) => markersIn(t))
    const { word } = req
    /** Anki's own "Basic" has no place for a word: it goes in front with its sentence, and everything else on the back. Whoever has set a field for something of the word wants it otherwise. */
    const twoSided = !!word && fields.length > 1 && !names.some((n) => this.groups(`{${n}}`).has('word') || this.groups(`{${n}}`).has('definition'))
    if (!map.length) throw new UserError(`No field of “${cfg.noteType}” is set to receive anything. Check the field settings.`)
    // Most note types have no field for the picture of a word, so it goes below the meaning.
    const defined = (ok: (which: string) => boolean): string | undefined => names.find((n) => { const r = this.read(n); return r?.kind === 'definition' && ok(r.which) })
    // A field for one dictionary is only filled from another one when there is no better place.
    const chosen = twoSided ? 'main-definition' : defined((w) => w === 'main-definition' || w === 'glossary-first') ?? defined((w) => w === 'glossary') ?? defined((w) => w === 'one')
    // A card with only one picture has it in the place for pictures, whichever that is.
    const { picture = 'both' } = req
    const instead = picture === 'word' && !names.includes('word-picture') && (twoSided || names.includes('screenshot'))
    const pictureIn = instead ? undefined : twoSided ? 'main-definition' : names.includes('word-picture') ? undefined : defined((w) => w !== 'glossary') ?? defined(() => true)

    const fill = (files: Clips): Record<string, string> => {
      const shown = { ...files }
      if (picture === 'word' && files.wordPicture) { delete shown.picture; if (instead) { shown.picture = files.wordPicture; delete shown.wordPicture } }
      const value = this.values(d, shown, word?.at, pictureIn, chosen)
      const bold = fillTemplate(BOLD_SENTENCE, value)
      const note: Record<string, string> = Object.fromEntries(fields.map((f) => [f, '']))
      if (twoSided) {
        const stack = (...rows: string[]): string => rows.filter(Boolean).map((r) => `<div>${r}</div>`).join('')
        const v = (name: string): string => value(name) ?? ''
        note[fields[0]] = stack(`<b>${v('expression')}</b>`, bold)
        note[fields[1]] = stack([v('reading'), v('pitch-accent-positions') && `[${v('pitch-accent-positions')}]`].filter(Boolean).join(' '), v('main-definition'), v('translation'), v('screenshot'), v('sentence-audio'))
      } else for (const [field, template] of map) note[field] = fillTemplate(template, value)
      if (!note[fields[0]]) note[fields[0]] = bold // Anki refuses notes without a first field
      // Kiku and Lapis turn a word card into a sentence card with an x here. Their other marks would make it another kind again.
      const flag = fields.find((f) => /^IsSentenceCard$/i.test(f))
      if (flag && !word) {
        for (const f of fields) if (/^Is\w+Card$/i.test(f) && f !== flag && !markersIn(cfg.fields[f] ?? '').length) note[f] = ''
        note[flag] ||= 'x'
      }
      return note
    }
    const title = word?.word || req.sentence

    const alike = (): Promise<number[]> => this.call<number[]>('findNotes', { query: `${searchTerm('note', cfg.noteType)} ${searchTerm(fields[0], fill({})[fields[0]])}` })

    // The last try may have worked although no answer came.
    if (d.asked) {
      const [had] = await this.call<number[]>('findNotes', { query: `"*yokuyo\\_${d.id.replace(/_/g, '\\_')}*"` })
      if (had) { await this.follow(req.then); return { noteId: had, status: 'added', title } }
      const same = d.before && (await alike()).find((id) => !d.before!.includes(id))
      if (same) { await this.follow(req.then); return { noteId: same, status: 'added', title } }
    }
    // Before anything is cut or stored: is it there already?
    if (duplicates !== 'allow') {
      const [had] = await alike()
      if (had) return duplicates === 'update' ? this.update(d, await this.note(had)) : { noteId: had, status: 'duplicate', title }
    }

    const wants = new Set<Clip>(twoSided ? ['sentenceAudio', 'picture'] : clipsOf(names))
    if (word && (pictureIn || instead)) wants.add('wordPicture')
    if (picture === 'none' || picture === 'video') wants.delete('wordPicture')
    if (picture === 'none' || (picture === 'word' && word && this.more.picture?.(word.word, word.kana))) wants.delete('picture')
    d.clips ??= await this.clip(d.id, req, (s) => wants.has(s))
    const files = await this.store(d, (s) => wants.has(s))
    // Asked again only when the last answer is known, or its card would count as one from before.
    if (!Object.keys(files).length) d.before = await alike()
    let noteId: number | null
    try {
      noteId = await this.call<number | null>('addNote', { note: { deckName: cfg.deck, modelName: cfg.noteType, fields: fill(files), tags: cfg.tags, options: { allowDuplicate: duplicates === 'allow', duplicateScope: 'collection' } } })
      if (!noteId) throw new UserError('Anki did not add the card. Check the deck and the field settings.')
    } catch (e) {
      if (e instanceof AnkiAway && !e.sure) d.asked = true
      // take back the clips that were stored a moment ago for this card
      else await this.unstore(Object.values(files))
      if (e instanceof UserError && /duplicate/i.test(e.detail ?? '')) return { noteId: 0, status: 'duplicate', title }
      throw e
    }
    this.more.touched?.()
    return { noteId, status: 'added', title, undo: this.remember({ noteId, added: true, files: Object.values(files), then: await this.follow(req.then) }) }
  }

  /** The card is in Anki whatever happens here. */
  private async follow(of?: AnkiThen): Promise<{ of: AnkiThen; before: MarkBefore[] } | undefined> {
    if (!of) return undefined
    try { return { of, before: (await this.more.then?.(of)) ?? [] } } catch (e) { console.error('The status could not be set', e); return undefined }
  }

  private async note(id?: number): Promise<Note> {
    const [note] = id ? await this.call<Note[]>('notesInfo', { notes: [id] }) : []
    if (!note?.fields) throw new UserError('This card is no longer in Anki.')
    return note
  }

  /** Puts the line on a note that is there. What belongs to the word stays as it is. */
  private async update(d: Draft, note: Note): Promise<AnkiResult> {
    const cfg = this.settings()
    const fields = Object.keys(note.fields).sort((a, b) => note.fields[a].order - note.fields[b].order)
    const mine = Object.entries(cfg.fields).filter(([f, t]) => fields.includes(f) && t)
    const map = (mine.length ? mine : Object.entries(guessFields(fields))).filter(([f, t]) => { const g = this.groups(t); return g.has('line') && g.size === 1 && !isWordField(f) })
    if (!map.length) throw new UserError('This card has no field for the line, its sound or a picture. Check the field settings.')
    const wants = clipsOf(map.flatMap(([, t]) => markersIn(t)))
    d.clips ??= await this.clip(d.id, d.req, (s) => wants.has(s))
    const files = await this.store(d, (s) => wants.has(s))
    const change: Record<string, string> = {}
    for (const [field, template] of map) {
      const now = note.fields[field].value
      // The word that is in bold there stays so when the new sentence has it too.
      const html = fillTemplate(template, this.values(d, files, d.req.word?.at ?? boldIn(now, d.req.sentence)))
      if (!html) continue
      if (/\{(cloze|sentence)/.test(template) && !/<img|\[sound:/.test(html) && plain(now) === plain(html)) continue // same text, perhaps with the word in bold
      change[field] = html
    }
    const tags = cfg.tags.filter((t) => !note.tags.some((x) => x.toLowerCase() === t.toLowerCase()))
    try {
      if (Object.keys(change).length) await this.call('updateNoteFields', { note: { id: note.noteId, fields: change } })
    } catch (e) {
      await this.unstore(Object.values(files))
      throw e
    }
    if (tags.length) await this.call('addTags', { notes: [note.noteId], tags: tags.join(' ') })
    this.more.touched?.()
    return {
      noteId: note.noteId, status: 'updated', title: plain(note.fields[fields[0]]?.value ?? '').slice(0, 60),
      undo: this.remember({ noteId: note.noteId, added: false, tags, fields: Object.fromEntries(Object.keys(change).map((f) => [f, note.fields[f].value])) }),
    }
  }

  private async store(d: Draft, wanted: (s: Clip) => boolean): Promise<Clips> {
    const out: Clips = {}
    for (const s of CLIPS) {
      const file = wanted(s) && d.clips?.[s]
      if (!file) continue
      const data = await readFile(file).catch(() => null)
      if (!data) continue
      const name = fileName(d.id, s).replace(/\.\w+$/, extname(file))
      out[s] = (await this.call<string>('storeMediaFile', { filename: name, data: data.toString('base64') })) || name
    }
    return out
  }
  private unstore = async (files: string[]): Promise<void> => { for (const filename of files) await this.call('deleteMediaFile', { filename }).catch(() => undefined) }

  private remember(u: Undo): string {
    const token = randomUUID()
    this.undos.set(token, u)
    if (this.undos.size > MOST_UNDOS) this.undos.delete(this.undos.keys().next().value!)
    return token
  }
  undo = (token: string): Promise<void> => this.inTurn(async () => {
    const u = this.undos.get(token)
    if (!u) throw new UserError('This can’t be undone anymore.')
    if (u.added) {
      await this.call('deleteNotes', { notes: [u.noteId] })
      await this.unstore(u.files)
      if (u.then) await this.more.back?.(u.then.of, u.then.before)
    } else {
      if (Object.keys(u.fields).length) await this.call('updateNoteFields', { note: { id: u.noteId, fields: u.fields } })
      if (u.tags.length) await this.call('removeTags', { notes: [u.noteId], tags: u.tags.join(' ') })
    }
    this.undos.delete(token)
    this.more.touched?.()
  })

  /** Nothing without a frequency dictionary: every card would count as one for a word nobody uses. */
  private common(w?: AnkiWord): Frequency[] | undefined {
    if (!w || !this.more.dictionaries.list().some((d) => d.enabled && d.frequencies)) return undefined
    return this.more.dictionaries.frequencies([w.word, ...w.spellings], w.kana)
  }

  /** What the dictionaries say, in the order the learner gave them, with the English one that comes with the app among them. */
  private said(w?: AnkiWord): Said[] {
    if (!w) return []
    const picked = this.settings().boldPicked && Array.isArray(w.picked?.at) ? w.picked.at : []
    const own = new Map(this.more.dictionaries.lookup(w.spellings, w.kana).map((f) => [f.id, f]))
    return this.more.dictionaries.list().filter((x) => x.enabled).flatMap((d): Said[] => {
      const marks = picked.filter((p) => p.dict === d.id)
      const entries = d.builtIn ? (w.meaning ? [{ defs: [[w.meaning]] }] : []) : own.get(d.id)?.entries ?? []
      // The first ones are enough for a card, and those the learner has picked something in.
      const items = entries.flatMap((e, i) => { const at = marks.filter((p) => p.entry === i); return i < 3 || at.length ? [defsToHtml(e.defs, (def) => at.filter((p) => p.def === def))] : [] }).filter(Boolean)
      return items.length ? [{ id: d.id, title: d.title, items, ...(d.builtIn ? { builtIn: true } : {}), ...(marks.length ? { picked: true } : {}) }] : []
    })
  }

  // ───────── waiting for Anki ─────────
  private async keep(d: Draft): Promise<void> {
    await mkdir(this.waitDir, { recursive: true })
    // Which fields there are is not known now, so it gets everything.
    const had = d.clips
    if (had) {
      d.clips = {}
      for (const [s, file] of Object.entries(had) as [Clip, string][]) {
        const to = join(this.waitDir, fileName(d.id, s))
        await copyFile(file, to)
        d.clips[s] = to
      }
      await this.discard(had)
    } else d.clips = await this.clip(d.id, d.req, (s) => s !== 'wordAudio' || Object.values(this.settings().fields).some((t) => clipsOf(markersIn(t)).has(s)), this.waitDir)
    this.drafts.push(d)
    await this.saveDrafts()
  }
  private async saveDrafts(sent = 0): Promise<void> {
    await writeJson(this.listFile, this.drafts)
    this.more.changed?.({ waiting: this.waiting(), sent })
    this.schedule()
  }
  waiting = (): AnkiWaiting[] => this.drafts.map((d) => ({
    id: d.id, title: d.req.word?.word ?? d.req.sentence, sentence: d.req.sentence, at: d.at, ...(d.problem ? { problem: d.problem } : {}), ...(d.duplicate ? { duplicate: true } : {}),
  }))

  private schedule(): void {
    clearTimeout(this.timer)
    if (!this.drafts.some((d) => !d.problem)) return
    this.timer = setTimeout(() => void this.sendWaiting().catch(() => undefined).finally(() => this.schedule()), RETRY)
    this.timer.unref?.()
  }

  /** Without an id, those that Anki has refused stay where they are, and nothing is said while Anki is away. */
  sendWaiting = (id?: string, duplicates?: AnkiDuplicates): Promise<void> => this.inTurn(async () => {
    const list = this.drafts.filter((d) => (id ? d.id === id : !d.problem))
    if (!list.length) return
    let sent = 0
    let changed = false
    try {
      for (const d of list) {
        const asked = d.asked
        try {
          const r = await this.deliver(d, duplicates)
          changed = true
          if (r.status === 'duplicate') {
            d.duplicate = true
            d.problem = 'This card is in Anki already.'
            continue
          }
          sent++
          this.drafts = this.drafts.filter((x) => x !== d)
          await this.discard(d.clips)
        } catch (e) {
          if (d.asked !== asked) changed = true
          if (e instanceof AnkiAway) throw e
          changed = true
          d.problem = (e as Error).message
          delete d.duplicate
        }
      }
    } finally {
      if (changed) await this.saveDrafts(sent)
    }
  })

  dropWaiting = (id: string): Promise<void> => this.inTurn(async () => {
    const gone = this.drafts.find((d) => d.id === id)
    if (!gone) return
    this.drafts = this.drafts.filter((d) => d !== gone)
    await this.discard(gone.clips)
    await this.saveDrafts()
  })
}
