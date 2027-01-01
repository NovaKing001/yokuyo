let taker: ((paths: string[]) => void) | null = null
/** While a window wants them, files dropped anywhere go there. Returns how to stop that. */
export function takeFiles(f: (paths: string[]) => void): () => void {
  taker = f
  return () => { if (taker === f) taker = null }
}
export function giveFiles(paths: string[]): boolean {
  if (!taker || !paths.length) return false
  taker(paths)
  return true
}
