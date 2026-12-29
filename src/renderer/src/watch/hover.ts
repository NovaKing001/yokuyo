/** Passing over the subtitles on the way to somewhere else doesn't stop the video. */
const REST = 80
/** Time to get from one line to the other, or into the pop-up of a word. */
const GRACE = 350

/** The video waits while the pointer is on the subtitles. Returns what ends it.
 *  Only a pointer that moves counts: a line that appears under a resting one goes on. */
export function pauseOnHover(video: { hold(): void; release(): void; /** somebody let it play on */ playing(): boolean }): () => void {
  let state: 'off' | 'soon' | 'on' | 'overruled' = 'off'
  let timer = 0
  let leaving = false
  let x = -1
  let y = -1
  const stay = () => { if (leaving) { clearTimeout(timer); leaving = false } }
  const enter = () => {
    stay()
    // Played on by hand with the pointer still here: that counts until it has been elsewhere.
    if (state === 'on' && video.playing()) state = 'overruled'
    if (state !== 'off') return
    state = 'soon'
    timer = window.setTimeout(() => { state = 'on'; video.hold() }, REST)
  }
  const leave = () => {
    if (state === 'soon') clearTimeout(timer)
    if (state !== 'on') { state = 'off'; return }
    if (leaving) return
    leaving = true
    timer = window.setTimeout(() => { leaving = false; state = 'off'; video.release() }, GRACE)
  }
  const move = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse' || (e.clientX === x && e.clientY === y)) return
    x = e.clientX
    y = e.clientY
    const target = e.target instanceof Element ? e.target : null
    if (target?.closest('.watch-line, .watch-translation')) return enter()
    // The pop-up of a word belongs to the line, and so does picking text with the button down.
    if (state === 'on' && (target?.closest('.word-pop') || e.buttons & 1)) return stay()
    leave()
  }
  const out = () => { x = y = -1; leave() }
  addEventListener('pointermove', move, { passive: true })
  document.documentElement.addEventListener('pointerleave', out)
  return () => {
    clearTimeout(timer)
    removeEventListener('pointermove', move)
    document.documentElement.removeEventListener('pointerleave', out)
    if (state === 'on') video.release()
  }
}
