import { useEffect } from 'react'
import { create } from 'zustand'
import type { AnkiBookRequest, AnkiMediaRequest, AnkiRequest, AnkiResult, AnkiWaiting, Cue } from '@shared/types'
import { message, plural } from '@/lib/format'
import type { Line } from '@/popup/store'
import { useApp } from '@/store/app'

/** What a card is made of, with the lines around it so that they can be taken in too. */
export type Mined =
  | { request: AnkiMediaRequest; cues: Cue[]; index: number; translationFor: (cue: Cue) => string }
  /** the sentences of a paragraph in a book */
  | { request: AnkiBookRequest; cues: Line[]; index: number; translationFor?: undefined }

/** The card that is being looked at before it is sent, and those that wait for Anki. */
export const useMining = create<{ open: Mined | null; waiting: AnkiWaiting[]; /** goes up with every card that was made or taken back */ changes: number }>(() => ({ open: null, waiting: [], changes: 0 }))
const changed = () => useMining.setState((s) => ({ changes: s.changes + 1 }))

const app = useApp.getState
export const openAnkiSettings = () => app().go({ name: 'settings', section: 'anki' })
const show = (noteId: number) => ({ label: 'Open in Anki', run: () => void window.yokuyo.anki.show(noteId).catch(app().fail) })
const undo = (token: string) => ({ label: 'Undo', run: () => void window.yokuyo.anki.undo(token).then(() => { changed(); app().toast('Undone in Anki') }, app().fail) })

/** What was said about the card before this one goes, so that Undo can't be taken for the wrong card. */
let last: number | undefined
const clear = () => { if (last !== undefined) app().dismissToast(last); last = undefined }
const say = (...a: Parameters<ReturnType<typeof app>['toast']>) => { clear(); app().toast(...a); last = app().toasts.at(-1)?.id }

function tell(request: AnkiRequest, r: AnkiResult) {
  const name = r.title ? `“${r.title.length > 24 ? `${r.title.slice(0, 24)}…` : r.title}”` : 'the card'
  const back = r.undo ? undo(r.undo) : undefined
  if (r.status === 'added') return say(request.word ? `Added ${name} to Anki` : `Added a card for this ${request.book ? 'sentence' : 'line'} to Anki`, 'good', show(r.noteId), back)
  if (r.status === 'updated') return say(`Put this ${request.book ? 'sentence' : 'line'} on your card ${name}`, 'good', show(r.noteId), back)
  if (r.status === 'waiting') return say('Anki isn’t open. This card waits and is added once it is.', 'info', { label: 'See the list', run: openAnkiSettings })
  const again = (more: Partial<AnkiRequest>) => () => void deliver({ ...request, ...more }).catch(app().fail)
  say(`${name === 'the card' ? 'This card' : name} is in Anki already`, 'info',
    r.noteId ? { label: `Put this ${request.book ? 'sentence' : 'line'} on it`, run: again({ mode: 'update', noteId: r.noteId }) } : undefined, { label: 'Add a second card', run: again({ duplicates: 'allow' }) })
}

/** Sends it and says what became of it. Fails when Anki refuses it. */
export async function deliver(request: AnkiRequest): Promise<void> {
  tell(request, await window.yokuyo.anki.send(request))
  changed()
}

/** Says what is missing before a card can be made. */
export function ankiReady(mode: AnkiRequest['mode'] = 'new'): boolean {
  const { anki } = app().settings
  if (!anki.enabled) app().toast('Cards need Anki. Turn it on in Settings.', 'info', { label: 'Settings', run: openAnkiSettings })
  else if (!anki.noteType || (mode === 'new' && !anki.deck)) app().toast('Choose a deck and a note type for your cards first.', 'info', { label: 'Settings', run: openAnkiSettings })
  else return true
  return false
}
/** Every card of the app is made here. `check`: look at it first, also when the setting is off. */
export async function mine(mined: Mined, check = false): Promise<void> {
  const { anki } = app().settings
  const { request } = mined
  if (!ankiReady(request.mode)) return
  if (check || (anki.checkFirst && request.mode === 'new')) { clear(); return useMining.setState({ open: mined }) }
  try { await deliver(request) } catch (e) { app().fail(e) }
}

/** The most cards that are made in one go, because one Undo has to take all of them back (MOST_UNDOS in main/anki.ts). */
export const MOST_CARDS = 200
/** Time to look at so many cards before they can no longer be taken back, in ms. */
const LONG = 60_000
/** Several cards one after the other, with one message at the end. Words that have a card are left out, whatever the setting says about a single one. Stops at the first that Anki refuses. */
export async function mineAll(count: number, request: (i: number) => Promise<AnkiRequest | null>, step?: (done: number) => boolean, /** the name of the status that the words get */ then?: string): Promise<void> {
  const undos: string[] = []
  const waits: string[] = []
  const n = { added: 0, waiting: 0, had: 0, none: 0 }
  let failed: unknown
  try {
    for (let i = 0; i < Math.min(count, MOST_CARDS); i++) {
      if (step && !step(i)) break
      const r = await request(i)
      if (!r) { n.none++; continue }
      const send = () => window.yokuyo.anki.send({ ...r, duplicates: 'stop' })
      // While Anki shuts down it answers with odd errors. A moment later it is gone, and the cards wait for it.
      const { status, undo: token, waitingId } = await send().catch(() => new Promise((go) => setTimeout(go, 2000)).then(send))
      if (token) undos.push(token)
      if (waitingId) waits.push(waitingId)
      if (status === 'waiting') n.waiting++
      else if (status === 'duplicate') n.had++
      else n.added++
    }
  } catch (e) { failed = e }
  if (undos.length || waits.length) changed()
  const text = [
    n.added && `Added ${plural(n.added, 'card')} to Anki`, n.added && then && `The ${n.added === 1 ? 'word is' : 'words are'} now “${then}”`,
    n.waiting && `${plural(n.waiting, 'card')} ${n.waiting === 1 ? 'waits' : 'wait'} until Anki is open${then ? `, and ${n.waiting === 1 ? 'its word gets' : 'their words get'} “${then}” then` : ''}`,
    n.had && `${plural(n.had, 'word')} ${n.had === 1 ? 'is' : 'are'} in Anki already`, n.none && `no sentence was found for ${plural(n.none, 'word')}`,
  ].filter(Boolean).join('. ')
  let gone = 0
  const again = { label: 'Undo', run: () => void back() }
  const back = async () => {
    // Many take a while, and the message with Undo is gone as soon as it is pressed.
    if (undos.length > 5) say(`Taking back ${plural(undos.length + waits.length, 'card')}`, 'info', undefined, undefined, 10 * LONG)
    const some = undos.length > 0
    try {
      const still = new Set((await window.yokuyo.anki.waiting()).map((w) => w.id))
      gone += waits.filter((id) => !still.has(id)).length
      for (const id of waits) if (still.has(id)) await window.yokuyo.anki.dropWaiting(id)
      waits.length = 0
      while (undos.length) { await window.yokuyo.anki.undo(undos.at(-1)!); undos.pop() }
    } catch (e) {
      // Whoever closed Anki can open it and take back the rest.
      changed()
      return say(undos.length ? `${plural(undos.length, 'card')} ${undos.length === 1 ? 'is' : 'are'} still in Anki. ${message(e)}` : message(e), 'error', again, undefined, LONG)
    }
    clear()
    changed()
    app().toast(gone ? `Undone, except for ${plural(gone, 'card')} that reached Anki in the meantime` : some ? 'Undone in Anki' : 'The waiting cards are gone')
  }
  if (text) say(`${text[0].toUpperCase()}${text.slice(1)}.`, n.added ? 'good' : 'info', undos.length || waits.length ? again : undefined, n.waiting ? { label: 'See the list', run: openAnkiSettings } : undefined, count > 1 ? LONG : undefined)
  if (failed) app().fail(failed)
}

/** Follows the cards that wait, for as long as the app is open. */
export function useMiningSync(): void {
  useEffect(() => {
    window.yokuyo.anki.waiting().then((waiting) => useMining.setState({ waiting }), () => {})
    return window.yokuyo.anki.onChange(({ waiting, sent }) => {
      useMining.setState({ waiting })
      if (sent) changed()
      if (sent) app().toast(`${plural(sent, 'card')} that waited ${sent === 1 ? 'is' : 'are'} in Anki now`, 'good')
      const stuck = waiting.filter((w) => w.problem).length
      if (stuck && !sent && app().route.name !== 'settings' && !app().settingsOver) app().toast(`${plural(stuck, 'waiting card')} couldn’t be added to Anki`, 'info', { label: 'See why', run: openAnkiSettings })
    })
  }, [])
}
