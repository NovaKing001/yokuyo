import type { TextToken } from '@shared/types'

const SUFFIX = /^(れる|られる|せる|させる)$/
/** られる, せる and the like, and the さ of 読まされる: they only make another form of the verb before them. */
export const isVerbEnding = (t: TextToken, before: TextToken | undefined): boolean => t.pos === '動詞' && !!before
  && (t.kind === 'grammar' ? SUFFIX.test(t.dictionaryForm ?? t.surface) : t.surface === 'さ' && t.dictionaryForm === 'する' && before.pos === '動詞' && /[かがさざただなばまらわ]$/.test(before.surface))
