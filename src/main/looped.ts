import type { LoopedEntry, Measure } from '@shared/types'
import { UserError } from './errors'
import { JsonLines } from './store'

const words = (s: unknown): s is string => typeof s === 'string' && !!s.trim()
const whole = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0

function measure(m: Partial<Measure>): Measure | null {
  const { score, text, start, end, rate, strictness, song } = m
  if (!words(text) || ![score, start, end, rate, strictness].every(Number.isFinite)) return null
  return { score: Math.min(100, Math.max(0, score!)), text: text.slice(0, 2000), start: start!, end: end!, rate: rate!, strictness: strictness!, song: song === true }
}
/** Exactly what an entry may hold, or null when it makes no sense. */
function clean(e: Partial<LoopedEntry> | null, at: unknown): LoopedEntry | null {
  if (!words(e?.line) || e.line.length > 100 || !Number.isFinite(at)) return null
  const base = { line: e.line, at: at as number }
  if (e.drop) return { ...base, drop: true }
  if (e.looped) {
    const { mediaId, cueId, cueText, cueStart, cueEnd, part } = e.looped
    if (![mediaId, cueId, cueText].every(words) || ![cueStart, cueEnd].every(Number.isFinite)) return null
    const spot = { mediaId, cueId, cueText: cueText.slice(0, 2000), cueStart, cueEnd }
    if (!part) return { ...base, looped: spot }
    if (!whole(part.range?.from) || !whole(part.range.to) || part.range.to < part.range.from || !words(part.text)) return null
    return { ...base, looped: { ...spot, part: { range: { from: part.range.from, to: part.range.to }, text: part.text.slice(0, 2000) } } }
  }
  const cold = e.cold && measure(e.cold)
  if (cold) return { ...base, cold }
  const graph = e.graph && measure(e.graph)
  return graph ? { ...base, graph } : null
}

/** Every line that was looped and every time it was said again, one line of JSON each. When it comes up follows from this alone. */
export class Looped {
  private all: LoopedEntry[] = []
  private readonly file: JsonLines<LoopedEntry>
  constructor(path: string) {
    this.file = new JsonLines(path, (raw) => clean(raw as LoopedEntry, (raw as LoopedEntry | null)?.at))
  }

  async load(): Promise<void> {
    this.all = await this.file.load()
  }
  log = (): LoopedEntry[] => this.all

  async save(entry: Omit<LoopedEntry, 'at'>): Promise<LoopedEntry> {
    const e = clean(entry, Date.now())
    if (!e) throw new UserError('This line could not be saved for tomorrow.')
    this.all.push(e)
    await this.file.append(e)
    return e
  }
}
