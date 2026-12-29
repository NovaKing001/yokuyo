import { setHeldKeys, usesKey } from '@/lib/shortcuts'

/** The buttons that can be a shortcut, by MouseEvent.button. Left and right keep their work. */
const BUTTONS: Record<number, string> = { 1: 'MouseMiddle', 3: 'MouseBack', 4: 'MouseForward' }
/** As a held key does on most systems, in milliseconds. */
const REPEAT_AFTER = 450
const REPEAT_EVERY = 50

/** While Settings wait for a key, every button counts, also one that does nothing yet. */
let waiting = false
export const waitForButtons = (on: boolean) => { waiting = on }

/** Lets the middle and side buttons of a mouse act as keys: a press becomes a keydown named after the button, so
 *  all that knows shortcuts knows them too. A button that no shortcut uses is left alone. */
export function listenToMouse(): () => void {
  const held = new Set<string>()
  let timer = 0
  const press = (key: string, e: MouseEvent, repeat = false) =>
    // At the body: a button isn't typing, wherever the focus is.
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key, repeat, ctrlKey: e.ctrlKey, altKey: e.altKey, shiftKey: e.shiftKey, metaKey: e.metaKey, bubbles: true, cancelable: true }))
  const swallow = (e: Event) => { e.preventDefault(); e.stopImmediatePropagation() }
  const stop = () => clearTimeout(timer)

  // It would close the menu or word that the shortcut is about. Not prevented, or no mousedown would follow.
  const pointer = (e: PointerEvent) => { const key = e.pointerType === 'mouse' && BUTTONS[e.button]; if (key && (waiting || usesKey(key))) e.stopImmediatePropagation() }
  const down = (e: MouseEvent) => {
    const key = BUTTONS[e.button]
    if (!key || !(waiting || usesKey(key))) return
    swallow(e)
    held.add(key)
    setHeldKeys(held)
    stop()
    press(key, e)
    if (waiting) return
    const again = () => { press(key, e, true); timer = window.setTimeout(again, REPEAT_EVERY) }
    timer = window.setTimeout(again, REPEAT_AFTER)
  }
  const up = (e: MouseEvent) => {
    const key = BUTTONS[e.button]
    if (!key || !held.delete(key)) return
    // Also keeps the window from going back, and the middle button from pasting.
    swallow(e)
    setHeldKeys(held)
    stop()
    swallowNext = e.button
  }
  let swallowNext = -1
  const click = (e: MouseEvent) => { if (e.button === swallowNext) swallow(e); swallowNext = -1 }
  const drop = () => { held.clear(); setHeldKeys(held); stop() }
  addEventListener('pointerdown', pointer, true)
  addEventListener('mousedown', down, true)
  addEventListener('mouseup', up, true)
  addEventListener('auxclick', click, true)
  addEventListener('blur', drop)
  return () => {
    drop()
    removeEventListener('pointerdown', pointer, true); removeEventListener('mousedown', down, true)
    removeEventListener('mouseup', up, true); removeEventListener('auxclick', click, true); removeEventListener('blur', drop)
  }
}
