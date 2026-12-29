import { randomUUID } from 'node:crypto'
import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { AnkiBookRequest, AnkiDuplicates, AnkiFieldSource, AnkiRequest, AnkiResult, AnkiSettings, AnkiWaiting, AnkiWord, AnkiWordSource } from '@shared/types'
import { AnkiAway, ankiConnect, searchTerm, type AnkiCall } from './anki-connect'
import { WORD_SOURCES, guessFieldMap, guessWordFields, isWordField } from './anki-fields'
import { OWN_DECK, OWN_FIELDS, OWN_TYPE, ownNoteType } from './anki-note-type'
import type { Dictionaries } from './dictionaries'
import { defsToHtml } from './dictionaries/html'
import { UserError, isCancelled } from './errors'
import type { Library } from './library'
import type { Ffmpeg } from './media/ffmpeg'
import { readJson, writeJson } from './store'

export const escapeHtml = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>')
/** What is left of a field without its HTML. */
export const plain = (html: string): string => html.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s/g, '')

/** Keeps the word Yomitan put in bold when the new sentence contains it too. */
export function keepBold(existing: string, sentence: string): string {
  const html = escapeHtml(sentence)
  const word = /<b\b[^>]*>(.*?)<\/b>/is.exec(existing)?.[1]
  const bare = word && escapeHtml(plain(word))
  return bare && html.includes(bare) ? html.replace(bare, () => `<b>${bare}</b>`) : html
}

/** The sentence with the word in bold, where it stands in it. */
export function boldWord(sentence: string, { at }: Pick<AnkiWord, 'at'>): string {
  const [from, to] = at ?? [0, 0]
  if (!(from >= 0 && to > from && to <= sentence.length)) return escapeHtml(sentence)
  return `${escapeHtml(sentence.slice(0, from))}<b>${escapeHtml(sentence.slice(from, to))}</b>${escapeHtml(sentence.slice(to))}`
}

const clock = (seconds: number): string => {
  const at = Math.floor(seconds)
  const two = (n: number): string => String(n).padStart(2, '0')
  return `${at >= 3600 ? `${Math.floor(at / 3600)}:${two(Math.floor((at % 3600) / 60))}` : Math.floor(at / 60)}:${two(at % 60)}`
}

type Clip = 'sentenceAudio' | 'picture' | 'wordPicture'
type Clips = Partial<Record<Clip, string>>
interface Note { noteId: number; tags: string[]; fields: Record<string, { value: string; order: number }> }
/** All that a card needs, so that it can be made later without the video. */
interface Draft {
  /** also in the names of its files, by which the card is found again */
  id: string
  at: number
  req: AnkiRequest
  text: Omit<Record<AnkiFieldSource, string>, Clip>
  /** files on this computer; missing until they are made */
  clips?: Clips
  /** Anki was asked to add it and didn't answer, so it may be there already */
  asked?: boolean
  /** Notes that looked the same before that. Only for a card without files, which has no other sign of its own */
  before?: number[]
  problem?: string
  duplicate?: boolean
}
type Undo = { noteId: number; added: true; files: string[] } | { noteId: number; added: false; fields: Record<string, string>; tags: string[] }

const EXTENSION: Record<Clip, string> = { sentenceAudio: 'mp3', picture: 'jpg', wordPicture: 'jpg' }
const CLIPS = Object.keys(EXTENSION) as Clip[]
/** How often a waiting card is tried again, in ms. */
const RETRY = 15_000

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
      dictionaries: Pick<Dictionaries, 'list' | 'lookup'>
      /** an address from which ffmpeg can read something that isn't on this computer */
      remote: (mediaId: string) => Promise<string>
      /** a sentence of a book as the synthetic voice says it, as a WAV file; null when there is no voice */
      say?: (text: string) => Promise<Buffer | null>
      /** the picture the learner gave this word */
      picture?: (word: string, kana: string) => string | undefined
      /** a folder for cards that wait for Anki */
      dir: string
      changed?: (e: { waiting: AnkiWaiting[]; sent: number }) => void
      /** a card was added, changed or taken back */
      touched?: () => void
    }) {
    this.call = ankiConnect(settings)
    this.waitDir = more.dir
    this.listFile = join(more.dir, 'waiting.json')
  }

  async load(): Promise<void> {
    const list = await readJson<Draft[]>(this.listFile)
    this.drafts = Array.isArray(list) ? list.filter((d) => typeof d?.id === 'string' && !!d.req && !!d.text) : []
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
  guessFieldMap = async (noteType: string): Promise<Record<string, AnkiFieldSource>> => guessFieldMap(await this.fields(noteType))

  async check(): Promise<string[]> {
    const { deck, noteType, fieldMap } = this.settings()
    const [decks, types] = await Promise.all([this.decks(), this.noteTypes()])
    const out: string[] = []
    if (deck && !decks.includes(deck)) out.push(`The deck “${deck}” is no longer in Anki. Choose another one, or new cards can’t be added.`)
    if (!noteType) return out
    if (!types.includes(noteType)) return [...out, `The note type “${noteType}” is no longer in Anki. Choose another one, or new cards can’t be added.`]
    const fields = await this.fields(noteType)
    const gone = Object.entries(fieldMap).filter(([f, s]) => s !== 'none' && !fields.includes(f)).map(([f]) => `“${f}”`)
    if (gone.length) out.push(`“${noteType}” no longer has the ${gone.length === 1 ? 'field' : 'fields'} ${gone.join(', ')}, so ${gone.length === 1 ? 'it is' : 'they are'} left out.`)
    return out
  }

  async setUp(): Promise<{ deck: string; noteType: string; fieldMap: Record<string, AnkiFieldSource> }> {
    if (!(await this.noteTypes()).includes(OWN_TYPE)) await this.call('createModel', ownNoteType)
    const fields = await this.fields(OWN_TYPE)
    if (!OWN_FIELDS.every((f) => fields.includes(f))) throw new UserError(`Anki already has another note type called “${OWN_TYPE}”. Rename it in Anki, or choose it below and set its fields.`)
    await this.call('createDeck', { deck: OWN_DECK })
    const map = guessFieldMap(fields)
    return { deck: OWN_DECK, noteType: OWN_TYPE, fieldMap: { ...map, ...guessWordFields(fields, map) } }
  }

  async show(noteId: number): Promise<void> {
    if (!Number.isInteger(noteId) || noteId <= 0) return
    await this.call('guiBrowse', { query: `nid:${noteId}` })
  }

  // ───────── sound and picture ─────────
  /** The synthetic voice, for a sentence nobody has recorded. A card without sound is still a card. */
  private async speech(id: string, { sentence, book }: AnkiBookRequest, dir: string): Promise<Clips> {
    const said = await this.more.say?.(book.spoken || sentence).catch((e) => { if (isCancelled(e)) throw e; return null })
    if (!said) return {}
    const wav = join(dir, `yokuyo_${id}.wav`)
    const out: Clips = { sentenceAudio: join(dir, `yokuyo_${id}.${EXTENSION.sentenceAudio}`) }
    try {
      await mkdir(dir, { recursive: true })
      await writeFile(wav, said)
      await this.ff.exec(['-i', wav, '-map_metadata', '-1', '-c:a', 'libmp3lame', '-q:a', '3', '-ar', '44100', out.sentenceAudio!])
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
      const file = join(dir, `yokuyo_${id}_word.${EXTENSION.wordPicture}`)
      await copyFile(own, file).then(() => { out.wordPicture = file }, () => undefined) // a card without a picture is still a card
    }
    return out
  }
  private async cut(id: string, req: AnkiRequest, wanted: (s: Clip) => boolean, dir: string): Promise<Clips> {
    if (req.book) return wanted('sentenceAudio') ? this.speech(id, req, dir) : {}
    const media = this.library.playable(req.mediaId)
    const own = await this.library.shotOf(req.mediaId, req.start, req.end)
    const input = media.path ? ['-i', media.path] : ['-http_proxy', '', '-i', await this.more.remote(req.mediaId)]
    const out: Clips = {}
    const file = (s: Clip): string => (out[s] = join(dir, `yokuyo_${id}.${EXTENSION[s]}`))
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
    const clips = await this.clip(`look_${randomUUID().slice(0, 8)}`, req, (s) => s !== 'wordPicture')
    try {
      const url = async (type: string, file?: string): Promise<string | undefined> => file && `data:${type};base64,${(await readFile(file)).toString('base64')}`
      return { audio: await url('audio/mpeg', clips.sentenceAudio), picture: await url('image/jpeg', clips.picture) }
    } finally {
      await this.discard(clips)
    }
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
      return { noteId: 0, status: 'waiting', reason: e.message, title: draft.text.word || req.sentence }
    }
  })

  private async draft(req: AnkiRequest): Promise<Draft> {
    const from = async (): Promise<{ id: string; source: string }> => {
      if (req.book) return { id: 'book', source: `${req.book.title}${req.book.chapter ? ` (${req.book.chapter})` : ''}` }
      const own = await this.library.shotOf(req.mediaId, req.start, req.end)
      const at = own ? own.at : req.start
      return { id: `${req.mediaId}_${Math.round(req.start * 1000)}`, source: `${this.library.get(req.mediaId)?.title ?? ''}${at === undefined ? '' : ` (${clock(at)})`}` }
    }
    const { id, source } = await from()
    return {
      id: `${id}_${randomUUID().slice(0, 8)}`, at: Date.now(), req,
      text: {
        none: '',
        sentence: req.word ? boldWord(req.sentence, req.word) : escapeHtml(req.sentence),
        sentenceFurigana: escapeHtml((req.sentenceFurigana ?? '').replace(/ {2,}/g, ' ').trim()),
        translation: escapeHtml(req.translation ?? ''),
        source: escapeHtml(source.trim()),
        ...this.wordValues(req.word),
      },
    }
  }

  private async deliver(d: Draft, duplicates: AnkiDuplicates = d.req.duplicates ?? this.settings().duplicates): Promise<AnkiResult> {
    const { req, text } = d
    if (req.mode === 'update') return this.update(d, await this.note(req.noteId))
    const cfg = this.settings()
    if (req.mode === 'update-last') {
      // Two of Anki's days, so that cards from just before its day ends still count
      const ids = await this.call<number[]>('findNotes', { query: `added:2 ${searchTerm('note', cfg.noteType)}` })
      if (!ids.length) throw new UserError(`No “${cfg.noteType}” card was added today or yesterday. Add the word with Yomitan first, then send the line.`)
      return this.update(d, await this.note(ids.reduce((a, b) => Math.max(a, b))))
    }

    const fields = await this.fields(cfg.noteType)
    const wantedMap = Object.values(cfg.fieldMap).some((s) => s !== 'none') ? cfg.fieldMap : guessFieldMap(fields)
    const chosen = Object.entries(wantedMap).filter(([f, s]) => fields.includes(f) && s !== 'none')
    // Field settings from before there were cards for words say nothing about the word.
    const { word } = req
    const guessed = word && !chosen.some(([, s]) => WORD_SOURCES.has(s)) ? guessWordFields(fields, wantedMap) : {}
    const map: [string, AnkiFieldSource][] = [...chosen, ...Object.entries(guessed)]
    /** Anki's own "Basic" has no place for a word: it goes in front with its sentence, and everything else on the back. */
    const twoSided = !!word && fields.length > 1 && !map.some(([, s]) => s === 'word')
    if (!map.length) throw new UserError(`No field of “${cfg.noteType}” is set to receive anything. Check the field settings.`)

    const fill = (files: Clips): Record<string, string> => {
      const value: Record<AnkiFieldSource, string> = { ...text, wordPicture: '', sentenceAudio: files.sentenceAudio ? `[sound:${files.sentenceAudio}]` : '', picture: files.picture ? `<img src="${files.picture}">` : '' }
      const note: Record<string, string> = Object.fromEntries(fields.map((f) => [f, '']))
      if (files.wordPicture) {
        // Most note types have no field for it, so it goes below the meaning.
        if (map.some(([, s]) => s === 'wordPicture')) value.wordPicture = `<img src="${files.wordPicture}">`
        else for (const s of ['wordMeaning', 'allMeanings'] as const) if (twoSided || map.some(([, x]) => x === s)) { value[s] += `<div><img src="${files.wordPicture}" style="max-height: 240px"></div>`; break }
      }
      if (twoSided) {
        const stack = (...rows: string[]): string => rows.filter(Boolean).map((r) => `<div>${r}</div>`).join('')
        note[fields[0]] = stack(`<b>${value.word}</b>`, value.sentence)
        note[fields[1]] = stack([value.wordReading, value.accent && `[${value.accent}]`].filter(Boolean).join(' '), value.wordMeaning, value.translation, value.picture, value.sentenceAudio)
      } else for (const [field, source] of map) note[field] = value[source]
      if (!note[fields[0]]) note[fields[0]] = value.sentence // Anki refuses notes without a first field
      // Kiku and Lapis turn a word card into a sentence card with an x here
      const flag = fields.find((f) => /^IsSentenceCard$/i.test(f))
      if (flag && !note[flag] && !word) note[flag] = 'x'
      return note
    }
    const title = plain(text.word) || plain(text.sentence)

    const alike = (): Promise<number[]> => this.call<number[]>('findNotes', { query: `${searchTerm('note', cfg.noteType)} ${searchTerm(fields[0], fill({})[fields[0]])}` })

    // The last try may have worked although no answer came.
    if (d.asked) {
      const [had] = await this.call<number[]>('findNotes', { query: `"*yokuyo\\_${d.id.replace(/_/g, '\\_')}*"` })
      if (had) return { noteId: had, status: 'added', title }
      const same = d.before && (await alike()).find((id) => !d.before!.includes(id))
      if (same) return { noteId: same, status: 'added', title }
    }
    // Before anything is cut or stored: is it there already?
    if (duplicates !== 'allow') {
      const [had] = await alike()
      if (had) return duplicates === 'update' ? this.update(d, await this.note(had)) : { noteId: had, status: 'duplicate', title }
    }

    const wants = new Set<AnkiFieldSource>(twoSided ? CLIPS : map.map(([, s]) => s))
    if (word && (wants.has('wordMeaning') || wants.has('allMeanings') || twoSided)) wants.add('wordPicture')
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
    return { noteId, status: 'added', title, undo: this.remember({ noteId, added: true, files: Object.values(files) }) }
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
    const mine = Object.entries(cfg.fieldMap).filter(([f, s]) => fields.includes(f) && s !== 'none')
    const map = (mine.length ? mine : Object.entries(guessFieldMap(fields))).filter(([f, s]) => s !== 'none' && !WORD_SOURCES.has(s) && !isWordField(f))
    if (!map.length) throw new UserError('This card has no field for the line, its sound or a picture. Check the field settings.')
    const wants = new Set(map.map(([, s]) => s))
    d.clips ??= await this.clip(d.id, d.req, (s) => wants.has(s))
    const files = await this.store(d, (s) => wants.has(s))
    const value: Record<AnkiFieldSource, string> = { ...d.text, wordPicture: '', sentenceAudio: files.sentenceAudio ? `[sound:${files.sentenceAudio}]` : '', picture: files.picture ? `<img src="${files.picture}">` : '' }
    const change: Record<string, string> = {}
    for (const [field, source] of map) {
      if (!value[source]) continue
      const now = note.fields[field].value
      if (source === 'sentence' && plain(now) === plain(value.sentence)) continue // same text, perhaps with the word in bold
      change[field] = source === 'sentence' ? (d.req.word?.at ? value.sentence : keepBold(now, d.req.sentence)) : value[source]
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
      const name = `yokuyo_${d.id}${s === 'wordPicture' ? '_word' : ''}.${EXTENSION[s]}`
      out[s] = (await this.call<string>('storeMediaFile', { filename: name, data: data.toString('base64') })) || name
    }
    return out
  }
  private unstore = async (files: string[]): Promise<void> => { for (const filename of files) await this.call('deleteMediaFile', { filename }).catch(() => undefined) }

  private remember(u: Undo): string {
    const token = randomUUID()
    this.undos.set(token, u)
    if (this.undos.size > 20) this.undos.delete(this.undos.keys().next().value!)
    return token
  }
  undo = (token: string): Promise<void> => this.inTurn(async () => {
    const u = this.undos.get(token)
    if (!u) throw new UserError('This can’t be undone anymore.')
    if (u.added) {
      await this.call('deleteNotes', { notes: [u.noteId] })
      await this.unstore(u.files)
    } else {
      if (Object.keys(u.fields).length) await this.call('updateNoteFields', { note: { id: u.noteId, fields: u.fields } })
      if (u.tags.length) await this.call('removeTags', { notes: [u.noteId], tags: u.tags.join(' ') })
    }
    this.undos.delete(token)
    this.more.touched?.()
  })

  private wordValues(w?: AnkiWord): Omit<Record<AnkiWordSource, string>, Clip> {
    const meanings: string[] = []
    if (w) {
      // In the order the learner gave the dictionaries, with the English one that comes with the app among them
      const own = new Map(this.more.dictionaries.lookup(w.spellings, w.kana).map((f) => [f.id, f]))
      for (const d of this.more.dictionaries.list().filter((x) => x.enabled)) {
        const html = d.builtIn ? escapeHtml(w.meaning ?? '') : (own.get(d.id)?.entries ?? []).slice(0, 3).map((e) => defsToHtml(e.defs)).filter(Boolean).join('')
        if (html) meanings.push(d.builtIn ? `<div>${html}</div>` : `<div><i>(${escapeHtml(d.title)})</i> ${html}</div>`)
      }
    }
    return {
      word: escapeHtml(w?.word ?? ''), wordReading: escapeHtml(w?.kana ?? ''), wordFurigana: escapeHtml(w?.furigana ?? w?.word ?? ''),
      wordMeaning: meanings[0] ?? '', allMeanings: meanings.join(''),
      accent: (w?.accents ?? []).filter(Number.isInteger).join(', '), accentPattern: escapeHtml((w?.patterns ?? []).join(',')),
    }
  }

  // ───────── waiting for Anki ─────────
  private async keep(d: Draft): Promise<void> {
    await mkdir(this.waitDir, { recursive: true })
    // Which fields there are is not known now, so it gets everything.
    const had = d.clips
    if (had) {
      d.clips = {}
      for (const [s, file] of Object.entries(had) as [Clip, string][]) {
        const to = join(this.waitDir, `yokuyo_${d.id}${s === 'wordPicture' ? '_word' : ''}.${EXTENSION[s]}`)
        await copyFile(file, to)
        d.clips[s] = to
      }
      await this.discard(had)
    } else d.clips = await this.clip(d.id, d.req, () => true, this.waitDir)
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
