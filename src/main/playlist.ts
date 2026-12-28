import type { PlaylistLine } from '@shared/types'
import { UserError } from './errors'
import { readJson, writeJson } from './store'

const MOST = 500
const whole = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0

/** Exactly what a line may hold, or null when it makes no sense. */
function clean(v: unknown): PlaylistLine | null {
  const l = v as Partial<PlaylistLine> | null
  if (!l || ![l.id, l.mediaId, l.cueId, l.cueText].every((s) => typeof s === 'string' && s && s.length <= 2000)) return null
  if (![l.cueStart, l.cueEnd, l.addedAt].every(Number.isFinite)) return null
  const { id, mediaId, cueId, cueText, cueStart, cueEnd, addedAt, part } = l as PlaylistLine
  const line = { id, mediaId, cueId, cueText, cueStart, cueEnd, addedAt }
  if (!part) return line
  const { range, text } = part
  if (!whole(range?.from) || !whole(range.to) || range.to < range.from || typeof text !== 'string' || !text) return null
  return { ...line, part: { range: { from: range.from, to: range.to }, text: text.slice(0, 2000) } }
}

/** The lines that are looped one after the other, in their order. */
export class Playlist {
  private lines: PlaylistLine[] = []
  constructor(private readonly file: string) {}

  async load(): Promise<void> {
    const saved = await readJson<unknown>(this.file)
    this.lines = (Array.isArray(saved) ? saved : []).flatMap((v) => clean(v) ?? [])
  }
  list = (): PlaylistLine[] => this.lines

  async save(lines: unknown): Promise<PlaylistLine[]> {
    if (!Array.isArray(lines)) throw new UserError('The playlist could not be saved.')
    if (lines.length > MOST) throw new UserError(`The playlist is full. It holds ${MOST} lines.`)
    const next = lines.flatMap((v) => clean(v) ?? [])
    await writeJson(this.file, next)
    this.lines = next
    return next
  }
}
