import { knownName } from '@shared/known'
import { parentsOf, usualParent } from '@shared/parents'
import type { KnownLevel, KnownWords } from '@shared/types'
import { findLevel } from '@/lib/known'
import { useApp } from '@/store/app'
import { useKnownWords } from './marks'

const plain = (w: string) => w.normalize('NFKC').trim()
const words = (): KnownWords | null => useKnownWords.getState().words
const ownOf = (w: KnownWords, forms: string[]): KnownLevel | undefined => forms.map((f) => (Object.hasOwn(w.own, f) ? w.own[f] : undefined)).find((l) => l !== undefined)

let said: number | undefined
/** Does something with the marks and links of some words, and offers to undo it. */
async function change(touched: string[], run: () => Promise<string>): Promise<void> {
  const app = useApp.getState()
  const was = words()
  if (!was) return
  const { known } = window.yokuyo
  const back = async () => {
    // Links first: a link that is gone can't stand in the way of another.
    for (const f of touched) await known.link(f, null)
    for (const f of touched) if (Object.hasOwn(was.parents ?? {}, f)) await known.link(f, was.parents![f])
    for (const f of touched) await known.mark(f, Object.hasOwn(was.own, f) ? was.own[f] : null)
  }
  try {
    const text = await run()
    // One message at a time, so that they don't pile up over the video.
    if (said !== undefined) app.dismissToast(said)
    app.toast(text, 'info', { label: 'Undo', run: () => void back().catch(app.fail) })
    said = useApp.getState().toasts.at(-1)?.id
  } catch (e) { app.fail(e) }
}

/** Lets a word follow another one: from now on it shows that one's status. `forms`: all its spellings; a status that only it had goes to a parent without one. False when that can't be. */
export async function followWord(name: string, forms: string[], to: string): Promise<boolean> {
  const now = words()
  const parent = plain(to)
  const own = [...new Set(forms.map(plain))]
  if (!now || !parent) return false
  if (own.includes(parent) || parentsOf(now.parents ?? {}, [parent]).some((p) => own.includes(p))) {
    useApp.getState().toast(own.includes(parent) ? `${name} can’t be its own parent.` : `${parent} already follows ${name}.`)
    return false
  }
  await change([...own, parent], async () => {
    const { known } = window.yokuyo
    const level = ownOf(now, own)
    const gives = level !== undefined && !findLevel(now, [parent])
    for (const f of own) await known.link(f, parent)
    if (gives) await known.mark(parent, level)
    for (const f of own) if (Object.hasOwn(now.own, f)) await known.mark(f, null)
    return `${name} now follows ${parent}${gives ? `, which is now “${knownName(useApp.getState().settings.knownNames, level)}”` : ''}`
  })
  return true
}
/** The word stands for itself again. */
export async function leaveParent(name: string, forms: string[]): Promise<void> {
  const own = [...new Set(forms.map(plain))]
  await change(own, async () => {
    // Without the '' the parent it has by itself would be back at once.
    const none = own.some(usualParent) ? '' : null
    for (const f of own) await window.yokuyo.known.link(f, none)
    return `${name} has no parent word anymore`
  })
}
