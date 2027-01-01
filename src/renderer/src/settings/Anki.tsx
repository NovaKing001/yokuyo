import { useEffect, useState } from 'react'
import type { ComponentType, ReactNode } from 'react'
import type { AnkiDuplicates, AnkiWaiting, KnownLevel, Settings } from '@shared/types'
import { KNOWN_LEVELS, cleanKnownNames, knownName } from '@shared/known'
import { AnkiFields } from './AnkiFields'
import { openAnkiSettings, useMining } from '@/anki/mine'
import { Button, Segmented, Select, Slider, Switch } from '@/components/ui'
import { applyKnownColors, shownColor } from '@/known/colors'
import { Cleaned } from '@/known/Cleaned'
import { useKnownWords } from '@/known/marks'
import { WordListDialog, forgetList } from '@/known/WordList'
import { markOf } from '@/lib/known'
import { ago, message, plural } from '@/lib/format'
import { useShortcutName } from '@/lib/shortcuts'
import { useApp } from '@/store/app'

type SectionType = ComponentType<{ id: string; title: string; children: ReactNode }>
const api = () => window.yokuyo

const withOwn = (list: string[], own: string) => (own && !list.includes(own) ? [own, ...list] : list)

function Waiting({ card }: { card: AnkiWaiting }) {
  const fail = useApp((s) => s.fail)
  const [busy, setBusy] = useState(false)
  const run = (f: () => Promise<void>) => { setBusy(true); f().catch(fail).finally(() => setBusy(false)) }
  return (
    <li>
      <div><strong lang="ja">{card.title}</strong><span className={card.problem ? 'is-error' : 'quiet'}>{card.problem ?? `Made ${ago(card.at)}`}</span></div>
      {card.duplicate
        ? <><Button disabled={busy} onClick={() => run(() => api().anki.sendWaiting(card.id, 'update'))}>Put it on that card</Button><Button disabled={busy} onClick={() => run(() => api().anki.sendWaiting(card.id, 'allow'))}>Add a second card</Button></>
        : <Button disabled={busy} onClick={() => run(() => api().anki.sendWaiting(card.id))}>Try now</Button>}
      <Button variant="plain" disabled={busy} onClick={() => run(() => api().anki.dropWaiting(card.id))}>Remove</Button>
    </li>
  )
}

export function AnkiSettings({ Section }: { Section: SectionType }) {
  const { settings, fail, toast } = useApp()
  const a = settings.anki
  const waiting = useMining((s) => s.waiting)
  const checkKey = useShortcutName('ankiCheck')
  const [state, setState] = useState<'idle' | 'busy' | 'ok' | { error: string }>('idle')
  const [lists, setLists] = useState<{ decks: string[]; types: string[] }>({ decks: [], types: [] })
  const [fields, setFields] = useState<string[]>([])
  const [problems, setProblems] = useState<string[]>([])
  const [pad, setPad] = useState([a.padBefore, a.padAfter])
  const patch = (p: Partial<Settings['anki']>) => useApp.getState().set({ anki: { ...useApp.getState().settings.anki, ...p } })
  const look = async () => {
    const [decks, types] = await Promise.all([api().anki.decks(), api().anki.noteTypes()])
    setLists({ decks, types })
    const { noteType } = useApp.getState().settings.anki
    setFields(noteType && types.includes(noteType) ? await api().anki.fields(noteType) : [])
    setProblems(await api().anki.check())
  }
  const connect = async () => {
    setState('busy')
    try {
      const r = await api().anki.ping()
      if (!r.ok) return setState({ error: r.error ?? 'Anki did not answer. Open Anki and check that the AnkiConnect add-on is installed.' })
      await look()
      setState('ok')
    } catch (e) { setState({ error: message(e) }) }
  }
  useEffect(() => { if (a.enabled) void connect() }, [a.enabled]) // eslint-disable-line react-hooks/exhaustive-deps
  const chooseType = async (noteType: string) => {
    await patch({ noteType, fields: {} })
    if (!noteType) return setFields([])
    try {
      const guess = await api().anki.suggestFields(noteType)
      if (useApp.getState().settings.anki.noteType !== noteType) return
      await patch({ fields: guess })
      await look()
    } catch (e) { fail(e) }
  }
  const suggest = async () => {
    const before = useApp.getState().settings.anki
    try {
      await patch({ fields: await api().anki.suggestFields(before.noteType) })
      toast('Filled in the fields anew', 'good', { label: 'Undo', run: () => { if (useApp.getState().settings.anki.noteType === before.noteType) void patch({ fields: before.fields }) } })
    } catch (e) { fail(e) }
  }
  const setUp = async () => {
    setState('busy')
    try {
      const made = await api().anki.setUp()
      await patch(made)
      await look()
      setState('ok')
      toast(`Your cards go to the deck “${made.deck}”`, 'good')
    } catch (e) { setState({ error: message(e) }) }
  }
  return (
    <Section id="anki" title="Anki">
      <Switch label="Send lines to Anki" hint="Needs Anki open with the AnkiConnect add-on" checked={a.enabled} onChange={(v) => patch({ enabled: v })} />
      {a.enabled && (
        <>
          <div className="anki-connect">
            <label className="field"><span className="field-label">AnkiConnect address</span>
              <input type="url" defaultValue={a.url} onBlur={(e) => { if (e.target.value !== a.url) void patch({ url: e.target.value.trim() }) }} /></label>
            <Button disabled={state === 'busy'} onClick={connect}>{state === 'busy' ? 'Connecting' : 'Test the connection'}</Button>
          </div>
          <p role="status" className={typeof state === 'object' ? 'is-error' : 'quiet'}>{typeof state === 'object' ? state.error : state === 'ok' ? 'Connected to Anki.' : ''}</p>
          {problems.map((p) => <p key={p} role="alert" className="is-error">{p}</p>)}
          {(!a.deck || !a.noteType) && (
            <div className="tool">
              <div><strong>No cards of your own yet?</strong><span className="quiet">Yokuyo can add a deck and a note type to Anki, made for lines and words with sound, picture and pitch. Nothing you have is changed.</span></div>
              <Button variant="solid" disabled={state !== 'ok'} onClick={setUp}>Set it up for me</Button>
            </div>
          )}
          <Select label="Deck for new cards" value={a.deck} disabled={state !== 'ok'} onChange={(deck) => patch({ deck }).then(look).catch(fail)} options={[{ value: '', label: 'Choose a deck' }, ...withOwn(lists.decks, a.deck).map((d) => ({ value: d, label: d }))]} />
          <Select label="Note type" value={a.noteType} disabled={state !== 'ok'} onChange={chooseType} options={[{ value: '', label: 'Choose a note type' }, ...withOwn(lists.types, a.noteType).map((d) => ({ value: d, label: d }))]} />
          {fields.length > 0 && (
            <AnkiFields key={a.noteType} fields={fields} values={a.fields} onSuggest={suggest}
              onChange={(f, v) => { const { [f]: _, ...rest } = useApp.getState().settings.anki.fields; return patch({ fields: v ? { ...rest, [f]: v } : rest }) }} />
          )}
          <Switch label="Cards for single words" hint="From the pop-up dictionary: the word, its reading, meaning and pitch, with the line, its sound and a picture" checked={a.wordCards} onChange={(v) => patch({ wordCards: v })} />
          <Switch label="Show which words have a card" hint="In the pop-up dictionary the card button is green with a check then, and opens the card in Anki" checked={a.showCards} onChange={(v) => patch({ showCards: v })} />
          <Switch label="Bold what I highlight" hint="Text you select in a definition in the pop-up dictionary is bold on the card. The field for the main definition then takes the dictionary you selected it in." checked={a.boldPicked} onChange={(v) => patch({ boldPicked: v })} />
          <Switch label="Check each card first" hint={`Shows the sentence, sound and picture before they go to Anki, so you can change them or take in the next line.${checkKey ? ` ${checkKey} does that for one card.` : ''}`} checked={a.checkFirst} onChange={(v) => patch({ checkFirst: v })} />
          <Select label="When the card is in Anki already" value={a.duplicates} onChange={(v) => patch({ duplicates: v as AnkiDuplicates })}
            options={[{ value: 'stop', label: 'Ask me what to do' }, { value: 'update', label: 'Put the line on that card' }, { value: 'allow', label: 'Add a second card' }]} />
          <Switch label="Keep cards while Anki is closed" hint="They wait here and are added by themselves once Anki is open" checked={a.waitForAnki} onChange={(v) => patch({ waitForAnki: v })} />
          <Slider label="Sound before the line" min={0} max={1000} step={50} value={pad[0]} format={(v) => `${(v / 1000).toFixed(2)} s`} onChange={(v) => setPad([v, pad[1]])} onCommit={(v) => patch({ padBefore: v })} />
          <Slider label="Sound after the line" min={0} max={1000} step={50} value={pad[1]} format={(v) => `${(v / 1000).toFixed(2)} s`} onChange={(v) => setPad([pad[0], v])} onCommit={(v) => patch({ padAfter: v })} />
          <label className="field"><span className="field-label">Tags</span>
            <input type="text" defaultValue={a.tags.join(' ')} onBlur={(e) => patch({ tags: e.target.value.split(/\s+/).filter(Boolean) })} /></label>
          <label className="field"><span className="field-label">AnkiConnect key</span>
            <input type="password" autoComplete="off" defaultValue={a.apiKey} placeholder="Only if you set one in the add-on" onBlur={(e) => { if (e.target.value !== a.apiKey) void patch({ apiKey: e.target.value.trim() }).then(connect) }} /></label>
        </>
      )}
      {waiting.length > 0 && (
        <>
          <h3>Waiting for Anki</h3>
          <ul className="anki-list">{waiting.map((w) => <Waiting key={w.id} card={w} />)}</ul>
        </>
      )}
    </Section>
  )
}

/** Which field of each note type holds the word. */
function WordFields() {
  const { settings: s, set, fail } = useApp()
  const read = useKnownWords((k) => k.status?.anki?.fields)
  const [types, setTypes] = useState<[string, string[]][] | null>(null)
  const load = async () => {
    if (types) return
    try {
      const names = await api().anki.noteTypes()
      setTypes(await Promise.all(names.map(async (n): Promise<[string, string[]]> => [n, await api().anki.fields(n)])))
    } catch (e) { fail(e) }
  }
  const change = (type: string, v: string) => {
    const next = { ...useApp.getState().settings.knownFields }
    if (v === ' ') delete next[type]; else next[type] = v
    void set({ knownFields: next })
  }
  return (
    <details className="anki-more" onToggle={(e) => { if (e.currentTarget.open) void load() }}>
      <summary>Where the word is on your cards</summary>
      <div className="field-map">
        {!types && <p className="quiet">Asking Anki</p>}
        {types?.map(([type, fields]) => {
          const own = Object.hasOwn(s.knownFields, type)
          const found = own ? undefined : read?.find(([t]) => t === type)?.[1]
          return <Select key={type} label={type} value={own ? s.knownFields[type] : ' '} onChange={(v) => change(type, v)} options={[{ value: ' ', label: found ? `By itself: ${found}` : 'By itself: not found' }, { value: '', label: 'Don’t read these' }, ...fields.map((f) => ({ value: f, label: f }))]} />
        })}
      </div>
    </details>
  )
}

/** What each level is called and which color it has, everywhere in the app. */
function KnownNames() {
  const { settings: { knownNames: names, knownColors: colors }, set } = useApp()
  const change = (level: KnownLevel, name: string) => void set({ knownNames: cleanKnownNames({ ...useApp.getState().settings.knownNames, [level]: name }) })
  return (
    <details className="anki-more">
      <summary>What they mean, your own names and colors</summary>
      <ul className="known-names">
        {KNOWN_LEVELS.map(({ level, name, about }) => (
          <li key={level}>
            {level === -1 ? <span /> : <KnownColor level={level} name={knownName(names, level)} />}
            <input key={knownName(names, level)} type="text" maxLength={24} aria-label={`Name for “${name}”`} data-known={markOf(level, true)} defaultValue={knownName(names, level)} placeholder={name}
              onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
              onBlur={(e) => { change(level, e.target.value); if (!e.target.value.trim()) e.target.value = name }} />
            <span className="quiet">{about}</span>
          </li>
        ))}
      </ul>
      {Object.keys(colors).length > 0 && <p className="quiet">Where a color would be hard to read, Yokuyo shows it a little lighter or darker, to suit the theme.</p>}
      <div className="known-back">
        {Object.keys(names).length > 0 && <Button onClick={() => set({ knownNames: {} })}>Back to the usual names</Button>}
        {Object.keys(colors).length > 0 && <Button onClick={() => set({ knownColors: {} })}>Back to the usual colors</Button>}
      </div>
    </details>
  )
}

function KnownColor({ level, name }: { level: KnownLevel; name: string }) {
  const own = useApp((s) => s.settings.knownColors[level])
  const theme = useApp((s) => s.settings.theme)
  const [usual, setUsual] = useState('#888888')
  useEffect(() => {
    if (own) return
    // A moment later, once the page has the colors of this theme.
    const f = requestAnimationFrame(() => setUsual(shownColor(level)))
    return () => cancelAnimationFrame(f)
  }, [own, level, theme])
  // The picker reports every color on the way: the words follow at once, the file is written when it comes to rest.
  const [trying, setTrying] = useState<string | null>(null)
  useEffect(() => {
    if (trying === null) return
    const now = () => ({ ...useApp.getState().settings.knownColors, [level]: trying })
    applyKnownColors(now())
    const t = setTimeout(() => { setTrying(null); void useApp.getState().set({ knownColors: now() }) }, 250)
    return () => clearTimeout(t)
  }, [trying, level])
  return <input type="color" aria-label={`Color for “${name}”`} data-tip="Change the color" value={trying ?? own ?? usual} onChange={(e) => setTrying(e.target.value)} />
}

export function KnownSettings({ Section }: { Section: SectionType }) {
  const { settings: s, set, fail, toast } = useApp()
  const status = useKnownWords((k) => k.status)
  const key = useShortcutName('known')
  const [decks, setDecks] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  useEffect(() => { window.yokuyo.known.status().then((next) => useKnownWords.setState({ status: next }), fail) }, [fail])
  useEffect(() => { if (s.knownWords && s.knownFromAnki) api().anki.decks().then(setDecks, () => {}) }, [s.knownWords, s.knownFromAnki])
  const bring = async () => {
    setBusy(true)
    try {
      const r = await api().known.importAsb()
      if (r) toast(`${r.words.toLocaleString()} words from asbplayer${r.fresh < r.words ? `, ${r.fresh.toLocaleString()} of them new` : ''}`, 'good')
    } catch (e) { fail(e) } finally { setBusy(false) }
  }
  const [adding, setAdding] = useState(false)
  const { list, asb, anki } = status ?? {}
  return (
    <Section id="known" title="Known words">
      <Switch label="Show how well I know each word" hint="Every word gets a status, in Watch, Practice, Loops and books" checked={s.knownWords} onChange={(v) => set({ knownWords: v })} />
      {s.knownWords && (
        <>
          <Segmented label="How words are marked" value={s.knownLook} onChange={(v) => set({ knownLook: v })} options={[{ value: 'line', label: 'Line under the word' }, { value: 'text', label: 'Colored word' }, { value: 'both', label: 'Both' }]} />
          {s.knownLook !== 'line' && <p className="quiet">The pitch marks above the word and the furigana keep their own colors.</p>}
          <ul className="known-key">
            {KNOWN_LEVELS.map(({ level }) => { const mark = markOf(level, s.knownAll); return <li key={level}><span data-known={mark} className={mark ? undefined : 'quiet'}>{knownName(s.knownNames, level)}{mark ? '' : s.knownLook === 'text' ? ' (no color)' : ' (no line)'}</span></li> })}
          </ul>
          <KnownNames />
          <Switch label="Also in the list of lines" hint="Beside the video in Watch and Practice" checked={s.knownInList} onChange={(v) => set({ knownInList: v })} />
          <Switch label={`Also mark “${knownName(s.knownNames, 5)}”`} checked={s.knownAll} onChange={(v) => set({ knownAll: v })} />
          <Switch label="Ignore words without a dictionary entry" hint="They get no mark and don’t count in books. They come back when you turn this off or a dictionary has them. Statuses you gave stay" checked={s.knownSkipMissing} onChange={(v) => set({ knownSkipMissing: v })} />
          <Switch label="Ignore cries, sighs and laughs" hint="うわっ, はぁ and えへへ get no mark. Statuses you gave stay" checked={s.knownSkipCries} onChange={(v) => set({ knownSkipCries: v })} />
          <Switch label="One status for a word and its potential form" hint="書ける and 書く share a status. When a dictionary explains 書ける by itself, you can still give it its own" checked={s.knownParents} onChange={(v) => set({ knownParents: v })} />
          <p className="quiet">Open a word to say how well you know it.{key ? ` ${key} marks the open word as “${knownName(s.knownNames, 5)}”.` : ''} What you mark in Yokuyo comes first, then your own list, then asbplayer, then Anki.{status?.own ? ` You have marked ${plural(status.own, 'word')}.` : ''}</p>
          <div className="tool">
            <div><strong>Your own list</strong><span className="quiet">{list ? `${plural(list.words, 'word')}, changed ${ago(list.at)}` : 'Paste words, or choose a text file, a CSV or a list from Migaku.'}</span></div>
            <Button onClick={() => setAdding(true)}>Add words</Button>
            {list && <Button variant="plain" onClick={() => void forgetList()}>Forget them</Button>}
          </div>
          {adding && <WordListDialog onClose={() => setAdding(false)} />}
          <div className="tool">
            <div><strong>asbplayer</strong><span className="quiet">{asb ? `${asb.words.toLocaleString()} words, brought over ${ago(asb.at)}` : 'In asbplayer, open the settings, go to Annotation and press Export Words. Then choose that file here.'}</span></div>
            <Button disabled={busy} onClick={bring}>{busy ? 'Reading' : asb ? 'Bring over again' : 'Choose the file'}</Button>
            {asb && <Button variant="plain" onClick={() => api().known.forgetAsb().catch(fail)}>Forget them</Button>}
          </div>
          <Switch label="Read from Anki" hint="From how far along your cards are. Your collection is only read, never changed." checked={s.knownFromAnki} onChange={(v) => set({ knownFromAnki: v })} />
          {s.knownFromAnki && (
            <>
              <div className="tool">
                <div><strong>Anki</strong><span className={anki?.error ? 'is-error' : 'quiet'} role="status">{status?.busy ? 'Reading your cards' : anki?.error ?? (anki ? `${anki.words.toLocaleString()} words, read ${ago(anki.at)}` : 'Not read yet')}</span></div>
                <Button disabled={status?.busy} onClick={() => api().known.refreshAnki().catch(fail)}>Read now</Button>
                {!s.anki.enabled && <Button variant="plain" onClick={openAnkiSettings}>Anki settings</Button>}
              </div>
              <Select label="Cards to read" value={s.knownDeck} onChange={(v) => set({ knownDeck: v })} options={[{ value: '', label: 'All decks' }, ...withOwn(decks, s.knownDeck).map((d) => ({ value: d, label: d }))]} />
              <WordFields />
            </>
          )}
          <Cleaned />
        </>
      )}
    </Section>
  )
}
