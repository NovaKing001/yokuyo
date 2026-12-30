import { useEffect, useState, type RefObject } from 'react'

export const wordsOf = (text: string): string[] => text.normalize('NFKC').toLowerCase().split(/\s+/).filter(Boolean)
export const fits = (text: string, words: string[]): boolean => { const t = text.normalize('NFKC').toLowerCase(); return words.every((w) => t.includes(w)) }

/** Leaves only the settings on the page that have the words in them. A section whose name has them stays whole. True when there is none. */
export function useFind(page: RefObject<HTMLElement | null>, text: string): boolean {
  const [none, setNone] = useState(false)
  useEffect(() => {
    const el = page.current
    if (!el) return
    const words = wordsOf(text)
    const show = (row: Element, on: boolean) => { row.toggleAttribute('data-unfound', !on); return on }
    const look = () => {
      let any = false
      for (const section of el.querySelectorAll('.set-section')) {
        const whole = !words.length || fits(section.querySelector('h2')?.textContent ?? '', words)
        const rows = (box: Element): boolean => {
          let seen = false
          for (const row of box.children) {
            if (row.tagName === 'H2') continue
            // A box with rows of its own shows only those that fit.
            const inside = row.matches('.pop-look, .shortcut-group, .shortcuts')
            // A note or a heading alone is no setting.
            const on = whole ? (inside && rows(row), true) : inside ? rows(row) : !row.matches('p, .pop-sample') && !(row.tagName === 'H3' && !box.matches('.shortcut-group')) && fits(row.textContent ?? '', words)
            if (show(row, on)) seen = true
          }
          // The heading of the keys stays above those that fit.
          if (box.matches('.shortcut-group') && !whole) { const list = box.querySelector('.shortcuts'); seen = !!list && !list.hasAttribute('data-unfound'); show(box.firstElementChild!, seen) }
          return seen
        }
        if (show(section, rows(section) || whole)) any = true
      }
      setNone(!any)
    }
    look()
    // Some sections fill in a moment later, or change while they are used.
    const mo = new MutationObserver(look)
    mo.observe(el, { childList: true, subtree: true })
    return () => mo.disconnect()
  }, [text, page])
  return none
}
