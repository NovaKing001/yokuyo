import { patternInfo, type PatternId } from '@/lib/patterns'

/** 平板 heiban, in the colour of the pattern. */
export function PatternName({ id }: { id: PatternId }) {
  const p = patternInfo(id)
  return <span className={`pattern-name pat-${id}`} data-tip={`${p.kana}: ${p.about}`}><i aria-hidden /><span lang="ja">{p.kanji}</span> {id}</span>
}
