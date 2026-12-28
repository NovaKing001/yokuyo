import type { AsbLine } from '@shared/types'

/** The line that is being said, or the last one before this moment; -1 before the first. */
export function lineAt(lines: AsbLine[], sec: number): number {
  let lo = 0
  let hi = lines.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (lines[mid].start <= sec + 0.05) lo = mid + 1
    else hi = mid
  }
  const last = lo - 1
  // of lines that overlap, the one that goes on
  return last > 0 && lines[last].end < sec && lines[last - 1].end > sec ? last - 1 : last
}
