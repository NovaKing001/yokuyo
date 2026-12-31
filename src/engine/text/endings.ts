import type { TextToken } from '@shared/types'

const SUFFIX = /^(れる|られる|せる|させる)$/
/** て and the verb after it in one, as people say them: 見てる is 見ている, やっとく is やっておく, 食べちゃう is 食べてしまう. Alone in kana, てる would be 照る and とく 解く. */
const SPOKEN = /^(てる|でる|とく|どく|とる|どる|ちゃう|じゃう|ちまう|じまう|たげる|だげる|てく|でく)$/
const inflects = (t: TextToken): boolean => t.pos === '動詞' || t.pos === '形容詞'
/** The てる of 見てる: it has no meaning of its own, and never a status. */
export const isSpokenTe = (t: TextToken, before: TextToken | undefined): boolean =>
  t.pos === '動詞' && t.kind === 'grammar' && !!before && inflects(before) && SPOKEN.test(t.dictionaryForm ?? t.surface)
/** られる, せる, てる and the like, and the さ of 読まされる: they only make another form of the verb before them. */
export const isVerbEnding = (t: TextToken, before: TextToken | undefined): boolean => t.pos === '動詞' && !!before
  && (isSpokenTe(t, before) || (t.kind === 'grammar' ? SUFFIX.test(t.dictionaryForm ?? t.surface) : t.surface === 'さ' && t.dictionaryForm === 'する' && before.pos === '動詞' && /[かがさざただなばまらわ]$/.test(before.surface)))
/** The ない of 読んでない, which is cut like the one of お金がない. */
export const isTeNai = (t: TextToken, before: TextToken | undefined): boolean =>
  t.pos === '形容詞' && t.surface.startsWith('な') && (t.dictionaryForm ?? t.surface) === 'ない' && before?.pos === '助詞' && /^[てで]$/.test(before.surface)
