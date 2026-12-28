import type { DictWord } from '@shared/types'
import { isHigh } from '@/lib/lessons'
import { wordPattern } from './words'

/** The kana with the line above them that shows the pitch, as over the subtitles. */
export function KanaMarks({ word, accent = word.accents[0] }: { word: DictWord; accent?: number }) {
  if (accent === undefined) return <span className="kana-marks" lang="ja">{word.morae.map((k, i) => <span key={i}>{k}</span>)}</span>
  return (
    <span className={`kana-marks pat-${wordPattern(word, accent)}`} lang="ja">
      {word.morae.map((k, i) => <span key={i} className={`${isHigh(accent, i) ? 'hi' : ''} ${accent === i + 1 ? 'drop' : ''}`}>{k}</span>)}
    </span>
  )
}
