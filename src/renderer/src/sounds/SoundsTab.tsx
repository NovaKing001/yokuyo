import type { LessonAnswer } from '@shared/types'
import { Fragment } from 'react'
import { ChevronRight } from 'lucide-react'
import { standing } from '@/lib/lessons'
import { CONSONANTS, HARD, MANNERS, PLACES, SMALL_TSU, VOWELS, soundById, type Sound } from '@/lib/sounds'
import { VowelChart } from './VowelPractice'

export const soundLesson = (id: string) => `sound:${id}`

/** Every sound of Japanese on two charts, with the ones that English doesn't have in front. */
export function SoundsTab({ answers, onOpen }: { answers: LessonAnswer[]; onOpen: (id: string) => void }) {
  const cell = (s: Sound) => (
    <button key={s.id} type="button" className="sound-cell" aria-label={`${s.kana}, ${s.name}`} data-tip={s.name} onClick={() => onOpen(s.id)}>
      <span className="ipa">{s.ipa}</span><span lang="ja">{s.kana}</span>
    </button>
  )
  return (
    <>
      <p className="page-lead">See where the tongue goes, hear the sound in a real word, and say it. The signs in brackets are IPA, an alphabet that writes sounds instead of spelling.</p>
      <section aria-labelledby="hard-title">
        <h2 id="hard-title">Sounds that differ from English</h2>
        <ul className="hard-list">
          {HARD.map(soundById).map((s) => {
            const done = s.judge && !('lesson' in s.judge) ? standing(soundLesson(s.id), answers) : null
            return (
              <li key={s.id}>
                <button type="button" onClick={() => onOpen(s.id)}>
                  <strong lang="ja">{s.kana}</strong>
                  <span><b className="ipa">[{s.ipa}]</b><span>{s.name}</span>{done && <small>{Math.round(done.share * 100)}% of the last {done.count}</small>}</span>
                  <ChevronRight size={18} aria-hidden />
                </button>
              </li>
            )
          })}
        </ul>
      </section>
      <section className="sound-charts">
        <div>
          <h2>Vowels</h2>
          <p className="quiet">Where the tongue is. The front of the mouth is on the left.</p>
          <VowelChart onPick={(v) => onOpen(VOWELS.find((s) => s.id === v)!.id)} />
        </div>
        <div>
          <h2>Consonants</h2>
          <p className="quiet">Columns show where the sound is made, rows show how. In a pair, the second has the voice on.</p>
          <div className="consonants" role="table" aria-label="Consonants">
            <div role="row"><span role="columnheader" />{PLACES.map((p) => <span key={p.id} role="columnheader">{p.name}</span>)}</div>
            {MANNERS.map((m) => (
              <div key={m.id} role="row">
                <span role="rowheader" data-tip={m.about}>{m.name}</span>
                {PLACES.map((p) => <Fragment key={p.id}><span role="cell">{CONSONANTS.filter((s) => s.place === p.id && s.manner === m.id).map(cell)}</span></Fragment>)}
              </div>
            ))}
          </div>
          <p className="chart-extra">{cell(SMALL_TSU)}<span className="quiet">has no place of its own: it holds the next sound for a beat.</span></p>
        </div>
      </section>
      <p className="credits quiet">Real recordings: Kanji alive (CC BY 4.0). The mouth pictures were drawn for Yokuyo and are simplified. To see real tongues move: <button type="button" className="text-link" onClick={() => window.yokuyo.openExternal('https://rtmridb.ninjal.ac.jp')}>MRI films of Japanese speakers</button> and <button type="button" className="text-link" onClick={() => window.yokuyo.openExternal('https://www.seeingspeech.ac.uk/ipa-charts')}>Seeing Speech</button>.</p>
    </>
  )
}
