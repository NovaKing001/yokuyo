import { appendFile, mkdir, readFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { ReviewEntry } from '@shared/types'
import { UserError } from './errors'
import { serial } from './store'

/** Exactly what an entry may hold, or null when it makes no sense. */
function clean(e: Partial<ReviewEntry> | null, at: unknown): ReviewEntry | null {
  if (typeof e?.card !== 'string' || !e.card || !Number.isFinite(at)) return null
  const card = e.card.slice(0, 120)
  if (e.drop) return { card, drop: true, at: at as number }
  if (e.add) {
    const { mediaId, cueId, cueText, cueStart, cueEnd, range } = e.add
    const whole = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0
    if (![mediaId, cueId, cueText].every((s) => typeof s === 'string' && s) || ![cueStart, cueEnd].every(Number.isFinite) || !whole(range?.from) || !whole(range.to) || range.to < range.from) return null
    return { card, add: { mediaId, cueId, cueText: cueText.slice(0, 2000), cueStart, cueEnd, range: { from: range.from, to: range.to } }, at: at as number }
  }
  return Number.isFinite(e.score) ? { card, score: Math.min(100, Math.max(0, e.score!)), at: at as number } : null
}

/** Every answer of the daily review, one line of JSON each. When a word comes back follows from this alone. */
export class Review {
  private all: ReviewEntry[] = []
  constructor(private readonly file: string) {}

  async load(): Promise<void> {
    const text = await readFile(this.file, 'utf8').catch(() => '')
    this.all = text.split('\n').flatMap((line) => {
      try {
        const raw = JSON.parse(line) as ReviewEntry
        const e = clean(raw, raw?.at)
        return e ? [e] : []
      } catch {
        return []
      }
    })
  }
  log = (): ReviewEntry[] => this.all

  async save(entry: Omit<ReviewEntry, 'at'>): Promise<ReviewEntry> {
    const e = clean(entry, Date.now())
    if (!e) throw new UserError("This could not be saved for the review.")
    this.all.push(e)
    await serial(this.file, async () => {
      await mkdir(dirname(this.file), { recursive: true })
      await appendFile(this.file, `${JSON.stringify(e)}\n`)
    })
    return e
  }
}
