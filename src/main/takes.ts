import { randomUUID } from 'node:crypto'
import { rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { fitting, flat } from '@shared/readings'
import type { Grading, Reading, TakeMeta, VoiceMatch } from '@shared/types'
import { UserError } from './errors'
import { parseWav } from './media/wav'
import { JsonLines, atomicWrite } from './store'

type Stored = Omit<TakeMeta, 'audioUrl'> & { audio?: boolean }
const ID = /^[0-9a-f-]{36}$/

function voiceOf(v: Partial<VoiceMatch> | undefined): VoiceMatch | undefined {
  if (!v || ![v.score, v.height, v.shift, v.pace].every(Number.isFinite)) return undefined
  return { score: v.score!, height: v.height!, shift: v.shift!, pace: v.pace!, ...(Number.isFinite(v.range) ? { range: v.range } : {}) }
}
const gradingOf = (g: Partial<Grading> | undefined): Grading | undefined => (Number.isFinite(g?.strictness) && typeof g?.song === 'boolean' ? { strictness: g.strictness!, song: g.song } : undefined)
/** The newer details of a take; anything malformed is left out rather than kept. */
function details({ part, rate, offset, span, voice, alone, readings, cueText }: Partial<Stored>): Pick<Stored, 'part' | 'rate' | 'offset' | 'span' | 'voice' | 'alone' | 'readings'> {
  const index = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0
  const match = voiceOf(voice)
  const grading = gradingOf(alone)
  const read = fitting((Array.isArray(readings) ? readings : []).filter((r: Partial<Reading> | null) => index(r?.at) && typeof r?.text === 'string' && typeof r.kana === 'string'), flat(cueText ?? ''))
  return {
    ...(read.length ? { readings: read } : {}),
    ...(match ? { voice: match } : {}),
    ...(grading ? { alone: grading } : {}),
    ...(part && index(part.from) && index(part.to) && part.from <= part.to ? { part: { from: part.from, to: part.to } } : {}),
    ...(Number.isFinite(rate) && rate! > 0 ? { rate } : {}),
    ...(Number.isFinite(offset) ? { offset } : {}),
    ...(Number.isFinite(span?.yours) && Number.isFinite(span?.original) ? { span: { yours: span!.yours, original: span!.original } } : {}),
  }
}

function stored(raw: unknown): Stored | null {
  const { part, rate, offset, span, voice, alone, readings, ...t } = raw as Stored
  if (!ID.test(t.id) || typeof t.mediaId !== 'string' || typeof t.cueText !== 'string' || !Number.isFinite(t.total) || !Number.isFinite(t.createdAt) || !Array.isArray(t.morae) || !t.parts) return null
  return { ...t, ...details({ part, rate, offset, span, voice, alone, readings, cueText: t.cueText }) }
}

export class Takes {
  private all: Stored[] = []
  private readonly log: JsonLines<Stored>
  constructor(private readonly dir: string, private readonly changed: () => void) {
    this.log = new JsonLines(join(dir, 'takes.jsonl'), stored)
  }

  async load(): Promise<void> {
    this.all = await this.log.load()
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
    if (wav?.byteLength) {
      const bytes = new Uint8Array(wav)
      if (!parseWav(Buffer.from(bytes.buffer, bytes.byteOffset, Math.min(bytes.length, 4096)), bytes.length)) throw new UserError('The recording is damaged and could not be saved.')
      await atomicWrite(join(this.dir, `${take.id}.wav`), bytes)
      take.audio = true
    }
    // Known before it is written, so that removing another take at this moment doesn't leave it out.
    this.all.push(take)
    try {
      await this.log.append(take)
    } catch (e) {
      this.all = this.all.filter((t) => t !== take)
      await rm(join(this.dir, `${take.id}.wav`), { force: true }).catch(() => undefined)
      throw e
    }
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

  private rewrite = (): Promise<void> => this.log.rewrite(() => this.all)

  async remove(id: string): Promise<void> {
    const take = this.all.find((t) => t.id === id)
    if (!take) return
    this.all = this.all.filter((t) => t !== take)
    try {
      await this.rewrite()
    } catch (e) {
      this.all.push(take)
      throw e
    }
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
