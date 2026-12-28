import { randomUUID } from 'node:crypto'
import { appendFile, mkdir, readFile, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { TakeMeta, VoiceMatch } from '@shared/types'
import { UserError } from './errors'
import { parseWav } from './media/wav'
import { atomicWrite, serial } from './store'

type Stored = Omit<TakeMeta, 'audioUrl'> & { audio?: boolean }
const ID = /^[0-9a-f-]{36}$/

function voiceOf(v: Partial<VoiceMatch> | undefined): VoiceMatch | undefined {
  if (!v || ![v.score, v.height, v.shift, v.pace].every(Number.isFinite)) return undefined
  return { score: v.score!, height: v.height!, shift: v.shift!, pace: v.pace!, ...(Number.isFinite(v.range) ? { range: v.range } : {}) }
}
/** The newer details of a take; anything malformed is left out rather than kept. */
function details({ part, rate, offset, span, voice }: Partial<Stored>): Pick<Stored, 'part' | 'rate' | 'offset' | 'span' | 'voice'> {
  const index = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0
  const match = voiceOf(voice)
  return {
    ...(match ? { voice: match } : {}),
    ...(part && index(part.from) && index(part.to) && part.from <= part.to ? { part: { from: part.from, to: part.to } } : {}),
    ...(Number.isFinite(rate) && rate! > 0 ? { rate } : {}),
    ...(Number.isFinite(offset) ? { offset } : {}),
    ...(Number.isFinite(span?.yours) && Number.isFinite(span?.original) ? { span: { yours: span!.yours, original: span!.original } } : {}),
  }
}

/** One line of JSON per take: adding is cheap, and a damaged line costs only itself. */
export class Takes {
  private all: Stored[] = []
  private readonly log: string
  constructor(private readonly dir: string, private readonly changed: () => void) {
    this.log = join(dir, 'takes.jsonl')
  }

  async load(): Promise<void> {
    const text = await readFile(this.log, 'utf8').catch(() => '')
    this.all = text.split('\n').flatMap((line) => {
      try {
        const { part, rate, offset, span, voice, ...t } = JSON.parse(line) as Stored
        return ID.test(t.id) && typeof t.mediaId === 'string' && Number.isFinite(t.total) ? [{ ...t, ...details({ part, rate, offset, span, voice }) }] : []
      } catch {
        return []
      }
    })
  }

  private view = ({ audio, ...t }: Stored): TakeMeta => ({ ...t, ...(audio ? { audioUrl: `media://take/${t.id}.wav` } : {}) })

  /** The recording's path, or undefined for anything that isn't a known take. */
  audioPath(id: string): string | undefined {
    return this.all.some((t) => t.id === id && t.audio) ? join(this.dir, `${id}.wav`) : undefined
  }

  async save(meta: Omit<TakeMeta, 'id' | 'audioUrl' | 'createdAt'>, wav: ArrayBuffer | null): Promise<TakeMeta> {
    const { mediaId, cueId, cueText, cueStart, cueEnd, mode, total, grade, parts, morae } = meta
    if (!Number.isFinite(total)) throw new UserError("This take has no grade, so it wasn't saved.")
    const take: Stored = { id: randomUUID(), mediaId, cueId, cueText, cueStart, cueEnd, mode, total, grade, parts, morae, ...details(meta), createdAt: Date.now() }
    await mkdir(this.dir, { recursive: true })
    if (wav?.byteLength) {
      const bytes = new Uint8Array(wav)
      if (!parseWav(Buffer.from(bytes.buffer, bytes.byteOffset, Math.min(bytes.length, 4096)), bytes.length)) throw new UserError('The recording is damaged and could not be saved.')
      await atomicWrite(join(this.dir, `${take.id}.wav`), bytes)
      take.audio = true
    }
    await serial(this.log, () => appendFile(this.log, `${JSON.stringify(take)}\n`))
    this.all.push(take)
    this.changed()
    return this.view(take)
  }

  list(filter: { mediaId?: string; since?: number } = {}): TakeMeta[] {
    return this.all
      .filter((t) => (!filter.mediaId || t.mediaId === filter.mediaId) && (!filter.since || t.createdAt >= filter.since))
      .sort((a, b) => b.createdAt - a.createdAt)
      .map(this.view)
  }

  stats(mediaId: string): { takeCount: number; bestScore?: number } {
    let takeCount = 0
    let bestScore: number | undefined
    for (const t of this.all) {
      if (t.mediaId !== mediaId) continue
      takeCount++
      // One good word says little about the whole line.
      if (!t.part) bestScore = Math.max(bestScore ?? 0, t.total)
    }
    return { takeCount, bestScore }
  }

  private rewrite = (): Promise<void> => atomicWrite(this.log, this.all.map((t) => `${JSON.stringify(t)}\n`).join(''))

  async remove(id: string): Promise<void> {
    if (!this.all.some((t) => t.id === id)) return
    this.all = this.all.filter((t) => t.id !== id)
    await this.rewrite()
    await rm(join(this.dir, `${id}.wav`), { force: true })
    this.changed()
  }

  /** The item is gone: recordings go with it, scores stay for the practice history. */
  async dropAudio(mediaId: string): Promise<void> {
    const mine = this.all.filter((t) => t.mediaId === mediaId && t.audio)
    if (!mine.length) return
    for (const t of mine) t.audio = false
    await this.rewrite()
    await Promise.all(mine.map((t) => (existsSync(join(this.dir, `${t.id}.wav`)) ? rm(join(this.dir, `${t.id}.wav`), { force: true }) : undefined)))
    this.changed()
  }
}
