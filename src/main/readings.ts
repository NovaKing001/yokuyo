import { join } from 'node:path'
import { fitting, flat, joined, shifted } from '@shared/readings'
import type { Cue, Reading } from '@shared/types'
import { readJson, serial, writeJson } from './store'

type Heard = NonNullable<Cue['heard']>
interface Saved {
  /** by the text of the line, so that they outlast new times and new subtitles */
  hand: Record<string, Reading[]>
  /** by text and time, because another time is another sound */
  ear: Record<string, { how: Heard; rules: number; found: Reading[] }>
}
/** Raise this when listening gets better, and every line is listened to again. */
const RULES = 1
const KANA = /^[ぁ-ゖー]{1,40}$/
const keyOf = (c: Pick<Cue, 'text' | 'start'>): string => `${Math.round(c.start * 10)} ${flat(c.text)}`

/** Whatever comes in, made safe. */
const clean = (v: unknown, text: string, by: Reading['by']): Reading[] => {
  const list = (Array.isArray(v) ? (v as Partial<Reading>[]) : []).filter((r): r is Reading => !!r && r.by === by && Number.isInteger(r.at) && r.at! >= 0 && typeof r.text === 'string' && r.text.length > 0 && typeof r.kana === 'string' && KANA.test(r.kana))
  return fitting(list.map(({ at, text, kana }) => ({ at, text, kana, by })), text)
}

/** How the words of a recording's lines are read, in readings.json next to its subtitles. */
export class Readings {
  constructor(private readonly dirOf: (id: string) => string) {}
  private file = (id: string): string => join(this.dirOf(id), 'readings.json')
  private async load(id: string): Promise<Saved> {
    const s = await readJson<Partial<Saved>>(this.file(id))
    return { hand: { ...s?.hand }, ear: { ...s?.ear } }
  }
  private change(id: string, change: (s: Saved) => void): Promise<void> {
    const file = this.file(id)
    return serial(`${file} change`, async () => {
      const s = await this.load(id)
      const before = JSON.stringify(s)
      change(s)
      if (JSON.stringify(s) !== before) await writeJson(file, s)
    })
  }

  /** Adds to the lines what is known about them. */
  async add(id: string, cues: Cue[]): Promise<Cue[]> {
    const { hand, ear } = await this.load(id)
    if (!Object.keys(hand).length && !Object.keys(ear).length) return cues
    return cues.map((c) => {
      const heard = ear[keyOf(c)]
      const known = heard?.rules === RULES ? heard : undefined
      const text = flat(c.text)
      const readings = joined(clean(hand[text], text, 'hand'), clean(known?.found, text, 'ear'))
      return readings.length || known ? { ...c, ...(readings.length ? { readings } : {}), ...(known ? { heard: known.how } : {}) } : c
    })
  }
  save(id: string, line: Pick<Cue, 'text' | 'start' | 'readings' | 'heard'>): Promise<void> {
    const text = flat(line.text)
    return this.change(id, (s) => {
      const hand = clean(line.readings, text, 'hand')
      if (hand.length) s.hand[text] = hand
      else delete s.hand[text]
      if (line.heard) s.ear[keyOf(line)] = { how: line.heard, rules: RULES, found: clean(line.readings, text, 'ear') }
      else delete s.ear[keyOf(line)]
    })
  }
  /** Lines were joined, split or rewritten: what was put right by hand goes along with its words. */
  carry(id: string, cues: Cue[]): Promise<void> {
    return this.change(id, (s) => {
      const old = Object.entries(s.hand)
      if (!old.length) return
      for (const { text } of cues) {
        const now = flat(text)
        if (!now || s.hand[now]) continue
        const found = old.flatMap(([was, readings]) => {
          const inside = was.indexOf(now)
          const around = now.indexOf(was)
          return inside >= 0 ? shifted(readings, inside, now) : around >= 0 ? shifted(readings, -around, now) : []
        })
        if (found.length) s.hand[now] = joined(found.filter((r, i) => found.findIndex((x) => x.at === r.at) === i), [])
      }
    })
  }
}
