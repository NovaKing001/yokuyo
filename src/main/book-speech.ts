import { readFile } from 'node:fs/promises'
import type { Cue, MediaItem, ReviewEntry, SpokenBook } from '@shared/types'
import { UserError } from './errors'
import type { Importer } from './importer'
import type { Library } from './library'
import type { Voice } from './voice'
import { sentences } from './voice/speech'

/** Whatever the page sent, made safe. */
export function cleanBook(b: SpokenBook): SpokenBook {
  const { chapter, block, at } = b?.place ?? {}
  const whole = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0
  if (typeof b?.id !== 'string' || !b.id || b.id.length > 80 || ![chapter, block, at].every(whole)) throw new UserError('This sentence can’t be practiced.')
  return { id: b.id, title: String(b.title ?? '').slice(0, 300), place: { chapter, block, at }, ...(typeof b.spoken === 'string' && b.spoken.trim() ? { spoken: b.spoken.trim() } : {}) }
}

/** The lines as the book writes them. The voice was given some words in kana, but as many sentences. */
export function asWritten(cues: Cue[], text: string, spoken: string): Cue[] {
  const [mine, said] = [sentences(text), sentences(spoken)]
  if (mine.length !== said.length) return cues
  let from = 0
  return cues.map((c) => {
    const i = said.indexOf(c.text, from)
    if (i < 0) return c
    from = i + 1
    return { ...c, text: mine[i] }
  })
}

/** How long a sentence is left alone after it was made or opened, in ms. */
const RECENT = 10 * 60_000

/** Sentences of books as recordings for Practice. They are listed nowhere, so they go by themselves once nothing needs them. */
export class BookSpeech {
  constructor(private readonly o: {
    library: Library
    importer: Pick<Importer, 'addSpeech'>
    voice: Pick<Voice, 'say'>
    review: () => ReviewEntry[]
    reviewFile: string
    /** all others that can name a recording */
    files: string[]
  }) {}

  async say(text: string, style: number, sent: SpokenBook): Promise<MediaItem> {
    const { spoken = text, ...book } = cleanBook(sent)
    const had = this.o.library.findFromBook(text, style, book.id)
    if (had) return had
    const speech = await this.o.voice.say(spoken, style)
    const item = await this.o.importer.addSpeech(text, style, { ...speech, cues: spoken === text ? speech.cues : asWritten(speech.cues, text, spoken) }, book)
    await this.tidy(Date.now() - RECENT, item.id).catch((e) => console.error('Old sentences could not be removed', e))
    return item
  }

  /** Removes the sentences that nobody has said, saved or looped, and that weren't touched since `before`. */
  async tidy(before = Date.now(), except?: string): Promise<void> {
    const { library } = this.o
    const spare = library.list().filter((m) => m.source.type === 'voice' && m.source.book && m.id !== except && Math.max(m.addedAt, m.lastOpenedAt ?? 0) < before && !m.takeCount)
    if (!spare.length) return
    // As text, so that lines this version can't make sense of count too. A file that can't be read ends it here: then nobody knows.
    const [review, ...others] = await Promise.all([this.o.reviewFile, ...this.o.files].map((f) => readFile(f, 'utf8').catch((e: NodeJS.ErrnoException) => { if (e.code === 'ENOENT') return ''; throw e })))
    const saved = new Map<string, string>()
    const once = new Set<string>()
    for (const e of this.o.review()) if (e.drop) saved.delete(e.card); else if (e.add) { saved.set(e.card, e.add.mediaId); once.add(e.add.mediaId) }
    const kept = new Set(saved.values())
    for (const { id } of spare) if (!kept.has(id) && (once.has(id) || !review.includes(id)) && !others.some((t) => t.includes(id))) await library.remove(id)
  }
}
