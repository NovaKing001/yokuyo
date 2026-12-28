import type { WordTry, WordTryResult } from '@shared/types'
import { UserError } from './errors'
import { JsonLines } from './store'

const WHERE = ['alone', 'particle', 'sentence']
const ANSWERS = ['right', 'wrong', 'unsure', 'none']
const whole = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0

/** Exactly what an entry may hold, or null when it makes no sense. */
function clean(t: Partial<WordTry> | null, at: unknown): WordTry | null {
  if (typeof t?.word !== 'string' || !t.word || typeof t.kana !== 'string' || !whole(t.accent) || !Array.isArray(t.results) || !Number.isFinite(at)) return null
  const results = t.results.slice(0, 20).flatMap((r: Partial<WordTryResult> | null): WordTryResult[] => (r && WHERE.includes(r.where!) && ANSWERS.includes(r.answer!) ? [{
    where: r.where!, answer: r.answer!, ...(whole(r.heard) ? { heard: r.heard } : {}), ...(r.later ? { later: true } : {}), ...(typeof r.text === 'string' ? { text: r.text.slice(0, 300) } : {}),
  }] : []))
  return results.length ? { word: t.word.slice(0, 120), kana: t.kana.slice(0, 120), accent: t.accent, results, at: at as number } : null
}

/** How words went alone, with が and in sentences, one line of JSON for each round. */
export class WordTries {
  private all: WordTry[] = []
  private readonly file: JsonLines<WordTry>
  constructor(path: string) {
    this.file = new JsonLines(path, (raw) => clean(raw as WordTry, (raw as WordTry | null)?.at))
  }

  async load(): Promise<void> {
    this.all = await this.file.load()
  }
  list = (): WordTry[] => this.all

  async save(t: Omit<WordTry, 'at'>): Promise<WordTry> {
    const e = clean(t, Date.now())
    if (!e) throw new UserError('How this word went could not be saved.')
    this.all.push(e)
    await this.file.append(e)
    return e
  }
}
