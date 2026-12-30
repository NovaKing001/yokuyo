import type { KnownLevel } from '@shared/types'
import { KNOWN_LEVELS, knownName } from '@shared/known'
import { Button, Select, Switch } from '@/components/ui'
import { useApp } from '@/store/app'
import { playWay } from '@/watch/play'

const MOST = [{ value: '1', label: 'Exactly one (i+1)' }, { value: '2', label: 'One or two' }, { value: '3', label: 'Up to three' }, { value: '4', label: 'Up to four' }, { value: '5', label: 'Up to five' }, { value: '0', label: 'Any number' }]

/** Watch stops after a line that has words of the chosen statuses. */
export function WatchStop() {
  const { settings: s, set } = useApp()
  const pick = (level: KnownLevel, on: boolean) => { const now = useApp.getState().settings.watchStopLevels; void set({ watchStopLevels: [...now.filter((l) => l !== level), ...(on ? [level] : [])] }) }
  return (
    <>
      <Switch label="Pause after lines with certain words" hint="You choose the word statuses, and how many such words a line has" checked={s.watchStop} onChange={(v) => set(v ? playWay('words') : { watchStop: false })} />
      {s.watchStop && (!s.knownWords
        ? <div className="furigana-levels"><p className="quiet">This needs word statuses. While they are off, no line pauses for its words.</p><Button onClick={() => set({ knownWords: true })}>Turn on word statuses</Button></div>
        : (
          <div className="watch-stop">
            <div className="watch-stop-levels" role="group" aria-label="Statuses that count">
              {KNOWN_LEVELS.map(({ level }) => <label key={level} className="check"><input type="checkbox" checked={s.watchStopLevels.includes(level)} onChange={(e) => pick(level, e.target.checked)} />{knownName(s.knownNames, level)}</label>)}
            </div>
            <Select label="How many of them in a line" value={String(s.watchStopWords)} options={MOST} onChange={(v) => set({ watchStopWords: +v })} />
            <Switch label="Skip the gaps too" checked={s.watchPlay === 'skip'} onChange={(v) => set({ watchPlay: v ? 'skip' : 'through' })} />
            <Switch label="Open the dictionary by itself" hint="At the first of these words, when the video pauses" checked={s.watchStopOpen} onChange={(v) => set({ watchStopOpen: v })} />
            {s.watchStopOpen && !s.popupDictionary && <><p className="quiet">This needs the pop-up dictionary.</p><Button onClick={() => set({ popupDictionary: true })}>Turn on the pop-up dictionary</Button></>}
            <p className="quiet">{!s.watchStopLevels.length ? 'Choose at least one status, or no line pauses.' : 'It pauses when the line is over. Words with other statuses don’t count, and a word that comes twice counts once.'}</p>
          </div>
        ))}
    </>
  )
}
