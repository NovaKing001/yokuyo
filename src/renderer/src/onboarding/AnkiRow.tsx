import { useState } from 'react'
import type { Settings } from '@shared/types'
import { Button, Select } from '@/components/ui'
import { message } from '@/lib/format'
import { useApp } from '@/store/app'
import { Row } from './Row'

/** Connects Anki, then asks where the cards go. All the rest is in Settings. */
export function AnkiRow() {
  const a = useApp((s) => s.settings.anki)
  const [state, setState] = useState<'idle' | 'busy' | 'ok' | { error: string }>('idle')
  const [lists, setLists] = useState<{ decks: string[]; types: string[] }>({ decks: [], types: [] })
  const api = window.yokuyo.anki
  const patch = (p: Partial<Settings['anki']>) => useApp.getState().set({ anki: { ...useApp.getState().settings.anki, ...p } })
  const run = (f: () => Promise<void>) => { setState('busy'); f().then(() => setState('ok'), (e) => setState({ error: message(e) })) }
  const connect = () => run(async () => {
    const r = await api.ping()
    if (!r.ok) throw new Error(r.error ?? 'Anki did not answer. Open Anki and check that the AnkiConnect add-on is installed.')
    const [decks, types] = await Promise.all([api.decks(), api.noteTypes()])
    setLists({ decks, types })
    await patch({ enabled: true })
  })
  const setUp = () => run(async () => { await patch(await api.setUp()) })
  const chooseType = (noteType: string) => run(async () => { await patch({ noteType, fields: noteType ? await api.suggestFields(noteType) : {} }) })
  const ready = a.enabled && a.deck && a.noteType
  const choosing = !ready && lists.decks.length > 0
  return (
    <Row name="Anki" about={ready ? 'Make cards from lines and words' : 'Make cards from lines and words. Anki has to be open, with the AnkiConnect add-on'} done={ready ? `Cards go to “${a.deck}”` : undefined}
      action={choosing ? undefined : state === 'busy' ? 'Connecting' : 'Connect'} busy={state === 'busy'} onAction={connect} error={typeof state === 'object' ? state.error : undefined}>
      {choosing && (
        <>
          <div className="row">
            <Button variant="solid" disabled={state === 'busy'} onClick={setUp}>Set it up for me</Button>
            <span className="quiet">Adds a deck and a note type for Yokuyo. Or choose your own:</span>
          </div>
          <div className="ob-two">
            <Select label="Deck for new cards" value={a.deck} disabled={state === 'busy'} onChange={(deck) => void patch({ deck })} options={[{ value: '', label: 'Choose a deck' }, ...lists.decks.map((d) => ({ value: d, label: d }))]} />
            <Select label="Note type" value={a.noteType} disabled={state === 'busy'} onChange={chooseType} options={[{ value: '', label: 'Choose a note type' }, ...lists.types.map((d) => ({ value: d, label: d }))]} />
          </div>
        </>
      )}
    </Row>
  )
}
