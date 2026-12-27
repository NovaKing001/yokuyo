import { randomUUID } from 'node:crypto'
import { readFile, readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import type { AnkiFieldSource, AnkiSettings, YokuyoApi } from '@shared/types'
import { guessFieldMap, isWordField } from './anki-fields'
import { UserError, isCancelled } from './errors'
import type { Library } from './library'
import type { Ffmpeg } from './media/ffmpeg'

type SendRequest = Parameters<YokuyoApi['anki']['send']>[0]
const PADDING = 0.15

const escapeHtml = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>')
const plain = (html: string): string => html.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s/g, '')
/** For Anki's search box, where * and _ are wildcards. */
const searchTerm = (key: string, value: string): string => `"${key}:${value.replace(/[\\"*_]/g, '\\$&')}"`

/** Keeps the word Yomitan put in bold when the new sentence contains it too. */
export function keepBold(existing: string, sentence: string): string {
  const html = escapeHtml(sentence)
  const word = /<b\b[^>]*>(.*?)<\/b>/is.exec(existing)?.[1]
  const bare = word && escapeHtml(plain(word))
  return bare && html.includes(bare) ? html.replace(bare, () => `<b>${bare}</b>`) : html
}

async function ankiIsRunning(): Promise<boolean | undefined> {
  if (process.platform !== 'linux') return undefined
  for (const pid of await readdir('/proc').catch(() => [])) {
    if (!/^\d+$/.test(pid)) continue
    const args = (await readFile(`/proc/${pid}/cmdline`, 'utf8').catch(() => '')).split('\0')
    if (args.slice(0, 3).some((a) => /(^|\/)(anki|aqt|anki\.bin)$/.test(a))) return true
  }
  return false
}

export class Anki {
  constructor(private readonly settings: () => AnkiSettings, private readonly library: Library, private readonly ff: Ffmpeg, private readonly tmpDir: string) {}

  private async call<T>(action: string, params: Record<string, unknown> = {}): Promise<T> {
    const { url } = this.settings()
    if (!/^https?:\/\//i.test(url)) throw new UserError('The AnkiConnect address in Settings should look like http://127.0.0.1:8765.')
    let body: { result?: T; error?: string | null }
    try {
      const res = await fetch(url, { method: 'POST', body: JSON.stringify({ action, version: 6, params }), headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(20_000) })
      body = (await res.json()) as typeof body
    } catch (e) {
      if (e instanceof SyntaxError) throw new UserError(`Something other than AnkiConnect is answering at ${url}. Check the address in Settings.`)
      if ((e as Error).name === 'TimeoutError') throw new UserError("Anki isn't answering. It may be showing a dialog or syncing; look at its window and try again.")
      const running = await ankiIsRunning()
      if (running) throw new UserError('Anki is running, but AnkiConnect isn\'t answering. Install the add-on with code 2055492159 in Anki under Tools → Add-ons, then restart Anki.', String(e))
      if (running === false) throw new UserError("Anki isn't running. Start it and try again.", String(e))
      throw new UserError("Yokuyo can't reach Anki. Start Anki, and make sure the AnkiConnect add-on (code 2055492159) is installed.", String(e))
    }
    if (typeof body !== 'object' || body === null || !('error' in body)) throw new UserError(`Something other than AnkiConnect is answering at ${url}. Check the address in Settings.`)
    if (body.error) throw new UserError(this.translate(body.error), body.error)
    return body.result as T
  }

  private translate(error: string): string {
    const { deck, noteType } = this.settings()
    if (/duplicate/i.test(error)) return 'Anki already has a note with the same first field, so no card was added.'
    if (/deck was not found/i.test(error)) return `Anki has no deck called “${deck}”. Choose another one in Settings.`
    if (/model was not found/i.test(error)) return `Anki has no note type called “${noteType}”. Choose another one in Settings.`
    if (/empty/i.test(error)) return "Anki refused the card because its first field would be empty. Check the field settings."
    if (/api key/i.test(error)) return "AnkiConnect is set up with an API key, which Yokuyo doesn't support. Remove apiKey from the add-on's configuration."
    if (/collection is not available/i.test(error)) return 'Anki is open but no profile is loaded. Choose your profile in Anki and try again.'
    return `Anki reported a problem: ${error}`
  }

  async ping(): Promise<{ ok: boolean; error?: string }> {
    try {
      const version = await this.call<number>('version')
      return version >= 6 ? { ok: true } : { ok: false, error: 'This version of AnkiConnect is too old. Update the add-on in Anki.' }
    } catch (e) {
      return { ok: false, error: (e as Error).message }
    }
  }
  decks = async (): Promise<string[]> => (await this.call<string[]>('deckNames')).sort((a, b) => a.localeCompare(b, 'ja'))
  noteTypes = async (): Promise<string[]> => (await this.call<string[]>('modelNames')).sort((a, b) => a.localeCompare(b, 'ja'))
  fields = (noteType: string): Promise<string[]> => this.call<string[]>('modelFieldNames', { modelName: noteType })
  guessFieldMap = async (noteType: string): Promise<Record<string, AnkiFieldSource>> => guessFieldMap(await this.fields(noteType))

  private async clip(req: SendRequest, wanted: Set<AnkiFieldSource>): Promise<{ audio?: string; picture?: string }> {
    const media = this.library.playable(req.mediaId)
    const stamp = `yokuyo_${req.mediaId}_${Math.round(req.start * 1000)}_${randomUUID().slice(0, 4)}`
    const store = async (file: string, name: string): Promise<string> => {
      const stored = await this.call<string>('storeMediaFile', { filename: name, data: (await readFile(file)).toString('base64') })
      return stored || name
    }
    const out: { audio?: string; picture?: string } = {}
    const made: string[] = []
    try {
      if (wanted.has('sentenceAudio')) {
        const from = Math.max(0, req.start - PADDING)
        const file = join(this.tmpDir, `${stamp}.mp3`)
        made.push(file)
        await this.ff.exec(['-ss', from.toFixed(3), '-t', (req.end + PADDING - from).toFixed(3), '-i', media.path, '-map', '0:a:0', '-vn', '-sn', '-map_metadata', '-1', '-c:a', 'libmp3lame', '-q:a', '3', '-ar', '44100', file])
        out.audio = await store(file, `${stamp}.mp3`)
      }
      if (wanted.has('picture') && (media.kind === 'video' || media.thumb)) {
        const file = join(this.tmpDir, `${stamp}.jpg`)
        made.push(file)
        const source = media.kind === 'video' ? ['-ss', ((req.start + req.end) / 2).toFixed(3), '-i', media.path, '-map', '0:v:0'] : ['-i', media.thumb!]
        try {
          await this.ff.exec([...source, '-frames:v', '1', '-vf', "scale=w=-2:h='min(640,ih)'", '-q:v', '3', '-pix_fmt', 'yuvj420p', '-f', 'image2', '-update', '1', file])
          out.picture = await store(file, `${stamp}.jpg`)
        } catch (e) {
          if (isCancelled(e) || !(e instanceof UserError) || !/ffmpeg|find/.test(e.message)) throw e // a card without a picture is still a card
        }
      }
    } finally {
      await Promise.all(made.map((f) => rm(f, { force: true })))
    }
    return out
  }

  async send(req: SendRequest): Promise<{ noteId: number }> {
    const cfg = this.settings()
    if (!cfg.noteType) throw new UserError('Choose an Anki note type in Settings first.')
    if (req.mode === 'new' && !cfg.deck) throw new UserError('Choose an Anki deck in Settings first.')
    if (!(req.end > req.start) || !req.sentence.trim()) throw new UserError('There is no line to send.')
    if (this.library.get(req.mediaId)?.missing) throw new UserError("The original file can't be found, so there is no audio to clip.")

    const fields = await this.fields(cfg.noteType)
    const wantedMap = Object.values(cfg.fieldMap).some((s) => s !== 'none') ? cfg.fieldMap : guessFieldMap(fields)
    const map = Object.entries(wantedMap).filter(([f, s]) => fields.includes(f) && s !== 'none')
    if (!map.length) throw new UserError(`No field of “${cfg.noteType}” is set to receive anything. Check the field settings.`)

    // find the card before clipping, so a missing one is reported at once and leaves no files in Anki
    let target: { noteId: number; fields: Record<string, { value: string }> } | undefined
    if (req.mode === 'update-last') {
      const ids = await this.call<number[]>('findNotes', { query: `added:1 ${searchTerm('note', cfg.noteType)}` })
      if (!ids.length) throw new UserError(`No “${cfg.noteType}” card was added today. Add the word with Yomitan first, then send the line.`)
      const noteId = ids.reduce((a, b) => Math.max(a, b))
      target = (await this.call<{ noteId: number; fields: Record<string, { value: string }> }[]>('notesInfo', { notes: [noteId] }))[0]
      if (!target?.fields) throw new UserError('The newest card could not be read from Anki.')
    }

    const media = await this.clip(req, new Set(map.map(([, s]) => s)))
    const item = this.library.get(req.mediaId)
    const at = Math.floor(req.start)
    const clock = `${at >= 3600 ? `${Math.floor(at / 3600)}:${String(Math.floor((at % 3600) / 60)).padStart(2, '0')}` : Math.floor(at / 60)}:${String(at % 60).padStart(2, '0')}`
    const value: Record<AnkiFieldSource, string> = {
      none: '',
      sentence: escapeHtml(req.sentence),
      sentenceFurigana: escapeHtml(req.sentenceFurigana ?? ''),
      sentenceAudio: media.audio ? `[sound:${media.audio}]` : '',
      picture: media.picture ? `<img src="${media.picture}">` : '',
      translation: escapeHtml(req.translation ?? ''),
      source: escapeHtml(`${item?.title ?? ''} (${clock})`.trim()),
    }

    if (target) {
      const update: Record<string, string> = {}
      for (const [field, source] of map) {
        if (!value[source] || isWordField(field)) continue
        const now = target.fields[field]?.value ?? ''
        if (source === 'sentence' && plain(now) === plain(value.sentence)) continue // same text, perhaps with the word in bold
        update[field] = source === 'sentence' ? keepBold(now, req.sentence) : value[source]
      }
      if (Object.keys(update).length) await this.call('updateNoteFields', { note: { id: target.noteId, fields: update } })
      if (cfg.tags.length) await this.call('addTags', { notes: [target.noteId], tags: cfg.tags.join(' ') })
      return { noteId: target.noteId }
    }

    const note: Record<string, string> = Object.fromEntries(fields.map((f) => [f, '']))
    for (const [field, source] of map) note[field] = value[source]
    if (!note[fields[0]]) note[fields[0]] = value.sentence // Anki refuses notes without a first field
    // Kiku and Lapis turn a word card into a sentence card with an x here
    const flag = fields.find((f) => /^IsSentenceCard$/i.test(f))
    if (flag && !note[flag]) note[flag] = 'x'
    let noteId: number | null
    try {
      noteId = await this.call<number | null>('addNote', { note: { deckName: cfg.deck, modelName: cfg.noteType, fields: note, tags: cfg.tags, options: { allowDuplicate: false, duplicateScope: 'deck' } } })
    } catch (e) {
      // take back the clips that were stored a moment ago for this card
      for (const filename of [media.audio, media.picture]) if (filename) await this.call('deleteMediaFile', { filename }).catch(() => undefined)
      throw e
    }
    if (!noteId) throw new UserError('Anki did not add the card. Check the deck and the field settings.')
    return { noteId }
  }
}
