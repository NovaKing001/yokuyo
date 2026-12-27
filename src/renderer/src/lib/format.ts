import type { Grade } from '@shared/types'

export function clock(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) sec = 0
  const s = Math.floor(sec)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`
}

export function duration(sec: number): string {
  if (sec < 60) return `${Math.max(1, Math.round(sec))} sec`
  const min = Math.round(sec / 60)
  if (min < 60) return `${min} min`
  const h = Math.floor(min / 60)
  return min % 60 ? `${h} h ${min % 60} min` : `${h} h`
}

export function fileSize(bytes: number): string {
  const mb = bytes / 1e6
  return mb >= 1000 ? `${(mb / 1000).toFixed(1)} GB` : mb >= 1 ? `${Math.round(mb)} MB` : `${Math.max(1, Math.round(bytes / 1e3))} KB`
}

export function ago(ms: number, now = Date.now()): string {
  const min = Math.round((now - ms) / 60000)
  if (min < 1) return 'just now'
  if (min < 60) return `${min} min ago`
  const h = Math.round(min / 60)
  if (h < 24) return h === 1 ? '1 hour ago' : `${h} hours ago`
  const d = Math.round(h / 24)
  if (d === 1) return 'yesterday'
  if (d < 14) return `${d} days ago`
  return new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`

export const GRADE_WORD: Record<Grade, string> = {
  S: 'Spot on', A: 'Very close', B: 'Close', C: 'Getting there', D: 'Keep listening',
}

/** Keep in step with gradeOf in src/engine/core/score.ts; used for averages and best scores. */
export function gradeFor(total: number): Grade {
  return total >= 92 ? 'S' : total >= 82 ? 'A' : total >= 70 ? 'B' : total >= 55 ? 'C' : 'D'
}

export const isGreat = (total: number) => gradeFor(total) === 'S'

export function message(e: unknown): string {
  const raw = e instanceof Error ? e.message : String(e)
  // Electron prefixes errors that cross ipcRenderer.invoke.
  return raw.replace(/^Error invoking remote method '[^']+': (?:\w*Error: )?/, '')
}

export const LANG: Record<string, string> = { ja: 'Japanese', en: 'English', und: 'Unknown language' }
export function langName(code: string): string {
  if (LANG[code]) return LANG[code]
  try {
    return new Intl.DisplayNames(['en'], { type: 'language' }).of(code) ?? code
  } catch {
    return code
  }
}
