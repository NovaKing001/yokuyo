import type { TakeMeta } from '@shared/types'


export function dayKey(ms: number): string {
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
/** Local midnight n days before the given time; steps by calendar day so clock changes don't matter. */
export function daysBack(now: number, n: number): number {
  const d = new Date(now)
  d.setHours(0, 0, 0, 0)
  d.setDate(d.getDate() - n)
  return d.getTime()
}
/** Takes of whole lines. Single words count as practice, but not as lines, and their scores are not comparable. */
const whole = (takes: TakeMeta[]) => takes.filter((t) => !t.part)
const lineKey = (t: TakeMeta) => `${t.mediaId}/${t.cueId}`

/** lines and average come from whole lines only: a day of single words has 0 of both */
export interface Day { key: string; at: number; lines: number; takes: number; average: number }
export function byDay(takes: TakeMeta[]): Map<string, Day> {
  const groups = new Map<string, TakeMeta[]>()
  for (const t of takes) {
    const k = dayKey(t.createdAt)
    const g = groups.get(k)
    if (g) g.push(t)
    else groups.set(k, [t])
  }
  return new Map([...groups].map(([key, g]) => {
    const w = whole(g)
    return [key, {
      key, at: daysBack(g[0].createdAt, 0), takes: g.length, lines: new Set(w.map(lineKey)).size, average: w.length ? w.reduce((a, t) => a + t.total, 0) / w.length : 0,
    }]
  }))
}

/** Days in a row with practice. A day that has only just begun does not break it. */
export function streak(takes: TakeMeta[], now = Date.now()): number {
  const days = new Set(takes.map((t) => dayKey(t.createdAt)))
  let i = days.has(dayKey(now)) ? 0 : 1
  let n = 0
  while (days.has(dayKey(daysBack(now, i)))) { n++; i++ }
  return n
}

export interface WeakSpot { label: string; count: number; mean: number }
export const MIN_SEEN = 5
/** Lines needed before the weak spots say anything about you rather than about chance. */
export const MIN_TAKES = 6

function gather(takes: TakeMeta[], label: (m: TakeMeta['morae'], i: number) => string | null): WeakSpot[] {
  const seen = new Map<string, number[]>()
  for (const t of takes) {
    t.morae.forEach((m, i) => {
      if (m.deltaSt === undefined || !Number.isFinite(m.deltaSt)) return
      const l = label(t.morae, i)
      if (!l) return
      const g = seen.get(l)
      if (g) g.push(m.deltaSt)
      else seen.set(l, [m.deltaSt])
    })
  }
  return [...seen]
    .filter(([, v]) => v.length >= MIN_SEEN)
    .map(([l, v]) => {
      const mean = v.reduce((a, b) => a + b, 0) / v.length
      const sd = Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / (v.length - 1))
      return { label: l, count: v.length, mean, error: sd / Math.sqrt(v.length) }
    })
    // Only habits: off by something you can hear, and by more than the scatter would explain.
    .filter((w) => Math.abs(w.mean) >= 0.6 && Math.abs(w.mean) > 1.6 * w.error)
    .sort((a, b) => Math.abs(b.mean) - Math.abs(a.mean))
    .map(({ label: l, count, mean }) => ({ label: l, count, mean }))
}
const hira = (k: string) => k.replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))

export const weakKana = (takes: TakeMeta[]) => gather(takes, (m, i) => hira(m[i].kana))
export function weakPatterns(takes: TakeMeta[]): WeakSpot[] {
  // Where a picked word begins or ends says nothing about where the line does.
  const lines = whole(takes)
  const rules: [string, (m: TakeMeta['morae'], i: number) => boolean][] = [
    ['The first kana of a line', (_m, i) => i === 0],
    ['The last kana of a line', (m, i) => i === m.length - 1],
    ['The second kana of a line', (_m, i) => i === 1],
    ['ん', (m, i) => hira(m[i].kana) === 'ん'],
    ['Long vowels', (m, i) => i > 0 && (m[i].kana === 'ー' || /[おこそとのほもよろをごぞどぼぽょ]$/.test(hira(m[i - 1].kana)) && hira(m[i].kana) === 'う')],
    ['The kana after っ', (m, i) => i > 0 && hira(m[i - 1].kana) === 'っ'],
  ]
  return rules.flatMap(([label, test]) => gather(label.endsWith('of a line') ? lines : takes, (m, i) => (test(m, i) ? label : null)))
    .sort((a, b) => Math.abs(b.mean) - Math.abs(a.mean))
}

export interface LineStat { key: string; text: string; mediaId: string; cueStart: number; count: number; best: number; first: number }
export function lineStats(takes: TakeMeta[]): LineStat[] {
  const out = new Map<string, LineStat>()
  for (const t of whole(takes).sort((a, b) => a.createdAt - b.createdAt)) {
    const k = lineKey(t)
    const s = out.get(k)
    if (s) { s.count++; s.best = Math.max(s.best, t.total) } else out.set(k, { key: k, text: t.cueText.replace(/\n/g, ' '), mediaId: t.mediaId, cueStart: t.cueStart, count: 1, best: t.total, first: t.total })
  }
  return [...out.values()]
}

