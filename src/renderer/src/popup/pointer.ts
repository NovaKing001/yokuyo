/** Where the pointer is, for keys that act on what it points at. -1 while it is outside of the window. */
export const pointer = { x: -1, y: -1 }

if (typeof document !== 'undefined') {
  addEventListener('pointermove', (e: PointerEvent) => { pointer.x = e.clientX; pointer.y = e.clientY }, { passive: true, capture: true })
  document.documentElement.addEventListener('pointerleave', () => { pointer.x = pointer.y = -1 })
}
/** The element under the pointer now, also when the page has changed since it moved. */
export const underPointer = (): Element | null => (pointer.x < 0 ? null : document.elementFromPoint(pointer.x, pointer.y))
