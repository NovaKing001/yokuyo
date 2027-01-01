import { useId, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { KNOWN_LEVELS, knownName } from '@shared/known'
import type { AnkiPicture, Dictionary, KnownLevel } from '@shared/types'
import { Popover, Switch } from '@/components/ui'
import { markOf } from '@/lib/known'
import { plural } from '@/lib/format'
import { useApp } from '@/store/app'
import { LISTED, ticks } from './list'

/** A status by its number and name, with its line. */
function Status({ level }: { level: KnownLevel }) {
  const names = useApp((s) => s.settings.knownNames)
  return <span className="learn-status">{level}<span data-known={markOf(level, true)}>{knownName(names, level)}</span></span>
}
/** A button that shows the choice and opens what there is to choose from. */
function Menu({ label, now, shown, children, align }: { label: string; /** in words */ now: string; shown: ReactNode; children: ReactNode; align?: 'start' | 'end' }) {
  return <Popover label={`${label}: ${now}`} button={<><span className="learn-now">{shown}</span><ChevronDown size={16} aria-hidden /></>} className="btn btn-soft learn-menu" align={align}>{() => <div className="menu-form">{children}</div>}</Popover>
}
function OneOf<T extends string>({ title, value, options, onChange }: { title: string; value: T; options: { value: T; label: ReactNode }[]; onChange: (v: T) => void }) {
  const name = useId()
  return (
    <div className="learn-options" role="radiogroup" aria-label={title}>
      <h3>{title}</h3>
      {options.map((o) => <label key={o.value} className="check"><input type="radio" name={name} checked={o.value === value} onChange={() => onChange(o.value)} />{o.label}</label>)}
    </div>
  )
}

/** Which statuses are listed. `counts`: how many words there are of each */
export function StatusMenu({ counts }: { counts: ReadonlyMap<KnownLevel, number> }) {
  const levels = useApp((s) => s.settings.cardLevels)
  const names = useApp((s) => s.settings.knownNames)
  const on = ticks(levels)
  const pick = (level: KnownLevel, yes: boolean) => void useApp.getState().set({ cardLevels: LISTED.filter((l) => (l === level ? yes : on.includes(l))) })
  return (
    <Menu label="Words with status" now={on.map((l) => knownName(names, l)).join(', ')} shown={on.length === 1 ? <Status level={on[0]} /> : on.join(', ')}>
      <div className="learn-options" role="group" aria-label="Words with status">
        <h3>Words with status</h3>
        {/* One has to stay, or there is nothing to list. */}
        {LISTED.map((l) => <label key={l} className="check"><input type="checkbox" checked={on.includes(l)} disabled={on.length === 1 && on[0] === l} onChange={(e) => pick(l, e.target.checked)} /><Status level={l} /><small>{plural(counts.get(l) ?? 0, 'word')}</small></label>)}
      </div>
      <p className="quiet">Words that have a card already are left out.</p>
    </Menu>
  )
}

const MOST = [{ value: 'any', label: 'Any number' }, { value: 'one', label: 'Exactly one (i+1)' }] as const
export function AloneMenu() {
  const alone = useApp((s) => s.settings.cardAlone)
  return (
    <Menu label="Unknown words in the sentence" now={MOST[+alone].label} shown={MOST[+alone].label}>
      <OneOf title="Unknown words in the sentence" value={MOST[+alone].value} options={[...MOST]} onChange={(v) => void useApp.getState().set({ cardAlone: v === 'one' })} />
      <p className="quiet">With exactly one, a card only gets a sentence where its word is the only one with a ticked status. Words without such a sentence are left out.</p>
    </Menu>
  )
}

/** Those a definition can come from. */
export const withWords = (all: Dictionary[]): Dictionary[] => all.filter((d) => d.enabled && (d.builtIn || d.mine || d.entries))
/** What was chosen, unless that dictionary is gone or off. */
export const dictionaryIn = (all: Dictionary[], id: string): string => (id === 'all' || withWords(all).some((d) => d.id === id) ? id : '')

const PICTURES: { value: AnkiPicture; label: string; short: string }[] = [
  { value: 'video', label: 'From the video', short: 'picture from video' }, { value: 'word', label: 'Of the word, if it has one', short: 'picture of the word' }, { value: 'both', label: 'Both', short: 'both pictures' }, { value: 'none', label: 'None', short: 'no picture' },
]
/** In a book only the word can have one. What was chosen for videos stays in mind. */
const inBook = (p: AnkiPicture, on: boolean): AnkiPicture => (on ? (p === 'video' ? 'both' : p === 'none' ? 'word' : p) : p === 'both' ? 'video' : p === 'word' ? 'none' : p)

/** Where the definition and the picture of every card come from. */
export function LookMenu({ video }: { video: boolean }) {
  const { settings: s, dictionaries, set } = useApp()
  const words = s.wordPictures && s.pictureOnCards
  const from = dictionaryIn(dictionaries, s.cardDictionary)
  const title = from === 'all' ? 'All dictionaries' : dictionaries.find((d) => d.id === from)?.title ?? 'As in Settings'
  const own = s.cardPicture === 'both' || s.cardPicture === 'word'
  const pictures = PICTURES.filter((p) => words || p.value === 'video' || p.value === 'none')
  const picture = pictures.find((p) => p.value === s.cardPicture) ?? pictures[0]
  const short = video ? picture.short : words ? (own ? 'picture of the word' : 'no picture') : ''
  const now = [title, short].filter(Boolean).join(', ')
  return (
    <Menu label="Definition and picture" now={now} shown={now}>
      <OneOf title="Definition from" value={from} onChange={(v) => void set({ cardDictionary: v })}
        options={[{ value: '', label: 'As in Settings, Anki' }, { value: 'all', label: 'All dictionaries' }, ...withWords(dictionaries).map((d) => ({ value: d.id, label: d.title }))]} />
      {from && from !== 'all' && <p className="quiet">If it lacks a word, the next dictionary is used.</p>}
      {video ? <OneOf title="Picture" value={picture.value} options={pictures} onChange={(v) => void set({ cardPicture: v })} />
        : words && <OneOf title="Picture" value={own ? 'word' : 'none'} options={[{ value: 'word', label: 'Of the word, if it has one' }, { value: 'none', label: 'None' }]} onChange={(v) => void set({ cardPicture: inBook(s.cardPicture, v === 'word') })} />}
      {video && picture.value === 'word' && <p className="quiet">The other words get one from the video.</p>}
    </Menu>
  )
}

/** The status that the words get. */
export function ThenMenu() {
  const { settings: s, set } = useApp()
  const then = s.cardStatus as KnownLevel
  const keep = 'Leave the status as it is'
  return (
    <Menu label="Status once the card is in Anki" now={then ? knownName(s.knownNames, then) : keep} shown={then ? <>Then mark as <Status level={then} /></> : 'Leave the status'}>
      <OneOf title="Status once the card is in Anki" value={String(then)} onChange={(v) => void set({ cardStatus: +v })}
        options={[{ value: '0', label: 'Leave it as it is' }, ...KNOWN_LEVELS.filter((l) => l.level > 0).map(({ level }) => ({ value: String(level), label: <Status level={level} /> }))]} />
      {then > 0 && then < 5 && s.knownFromAnki && <Switch label="Rise with Anki" hint="From there it goes up as you learn the card" checked={s.cardRise} onChange={(v) => void set({ cardRise: v })} />}
    </Menu>
  )
}
