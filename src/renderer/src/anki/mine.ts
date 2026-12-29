import { useEffect } from 'react'
import { create } from 'zustand'
import type { AnkiRequest, AnkiResult, AnkiWaiting, Cue } from '@shared/types'
import { plural } from '@/lib/format'
import { useApp } from '@/store/app'

/** What a card is made of, with the lines around it so that they can be taken in too. */
export interface Mined { request: AnkiRequest; cues: Cue[]; index: number; translationFor: (cue: Cue) => string }

/** The card that is being looked at before it is sent, and those that wait for Anki. */
export const useMining = create<{ open: Mined | null; waiting: AnkiWaiting[] }>(() => ({ open: null, waiting: [] }))

const app = useApp.getState
export const openAnkiSettings = () => app().go({ name: 'settings', section: 'anki' })
const show = (noteId: number) => ({ label: 'Open in Anki', run: () => void window.yokuyo.anki.show(noteId).catch(app().fail) })
const undo = (token: string) => ({ label: 'Undo', run: () => void window.yokuyo.anki.undo(token).then(() => app().toast('Undone in Anki'), app().fail) })

/** What was said about the card before this one goes, so that Undo can't be taken for the wrong card. */
let last: number | undefined
const clear = () => { if (last !== undefined) app().dismissToast(last); last = undefined }
const say = (...a: Parameters<ReturnType<typeof app>['toast']>) => { clear(); app().toast(...a); last = app().toasts.at(-1)?.id }

function tell(request: AnkiRequest, r: AnkiResult) {
  const name = r.title ? `“${r.title.length > 24 ? `${r.title.slice(0, 24)}…` : r.title}”` : 'the card'
  const back = r.undo ? undo(r.undo) : undefined
  if (r.status === 'added') return say(request.word ? `Added ${name} to Anki` : 'Added a card for this line to Anki', 'good', show(r.noteId), back)
  if (r.status === 'updated') return say(`Put this line on your card ${name}`, 'good', show(r.noteId), back)
  if (r.status === 'waiting') return say('Anki isn’t open. This card waits and is added once it is.', 'info', { label: 'See the list', run: openAnkiSettings })
  const again = (more: Partial<AnkiRequest>) => () => void deliver({ ...request, ...more }).catch(app().fail)
  say(`${name === 'the card' ? 'This card' : name} is in Anki already`, 'info',
    r.noteId ? { label: 'Put this line on it', run: again({ mode: 'update', noteId: r.noteId }) } : undefined, { label: 'Add a second card', run: again({ duplicates: 'allow' }) })
}

/** Sends it and says what became of it. Fails when Anki refuses it. */
export async function deliver(request: AnkiRequest): Promise<void> {
  tell(request, await window.yokuyo.anki.send(request))
}

/** Every card of the app is made here. `check`: look at it first, also when the setting is off. */
export async function mine(mined: Mined, check = false): Promise<void> {
  const { anki } = app().settings
  const { request } = mined
  if (!anki.enabled) return app().toast('Cards need Anki. Switch it on in Settings.', 'info', { label: 'Settings', run: openAnkiSettings })
  if (!anki.noteType || (request.mode === 'new' && !anki.deck)) return app().toast('Choose a deck and a note type for your cards first.', 'info', { label: 'Settings', run: openAnkiSettings })
  if (check || (anki.checkFirst && request.mode === 'new')) { clear(); return useMining.setState({ open: mined }) }
  try { await deliver(request) } catch (e) { app().fail(e) }
}

/** Follows the cards that wait, for as long as the app is open. */
export function useMiningSync(): void {
  useEffect(() => {
    window.yokuyo.anki.waiting().then((waiting) => useMining.setState({ waiting }), () => {})
    return window.yokuyo.anki.onChange(({ waiting, sent }) => {
      useMining.setState({ waiting })
      if (sent) app().toast(`${plural(sent, 'card')} that waited ${sent === 1 ? 'is' : 'are'} in Anki now`, 'good')
      const stuck = waiting.filter((w) => w.problem).length
      if (stuck && !sent && app().route.name !== 'settings' && !app().settingsOver) app().toast(`${plural(stuck, 'waiting card')} couldn’t be added to Anki`, 'info', { label: 'See why', run: openAnkiSettings })
    })
  }, [])
}
