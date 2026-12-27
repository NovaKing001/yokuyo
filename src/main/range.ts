export type ByteRange = { start: number; end: number }

/** One HTTP Range header against a file size: undefined = send it all, null = not satisfiable. */
export function parseRange(header: string | null | undefined, size: number): ByteRange | null | undefined {
  if (!header) return undefined
  const m = /^\s*bytes\s*=\s*(\d*)\s*-\s*(\d*)\s*$/i.exec(header)
  // several ranges, other units and garbage may be ignored: the whole file is a valid answer
  if (!m || (!m[1] && !m[2])) return undefined
  if (!m[1]) {
    const suffix = Number(m[2])
    if (suffix === 0 || size === 0) return null
    return { start: Math.max(0, size - suffix), end: size - 1 }
  }
  const start = Number(m[1])
  if (start >= size) return null
  const end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1
  if (end < start) return undefined
  return { start, end }
}
