import type { DefElement, DefNode, OwnFound, PictureSite, WordPicture } from './types'

/** Where a picture can be looked for by hand, in a window inside of Yokuyo. */
export const PICTURE_SITES: Record<PictureSite, { label: string; url: (text: string) => string }> = {
  google: { label: 'Google', url: (t) => `https://www.google.com/search?udm=2&q=${encodeURIComponent(t)}` },
  bing: { label: 'Bing', url: (t) => `https://www.bing.com/images/search?q=${encodeURIComponent(t)}` },
  irasutoya: { label: 'いらすとや', url: (t) => `https://www.irasutoya.com/search?q=${encodeURIComponent(t)}` },
}
/** What is looked for: the word, and after it what the user always adds, such as イラスト. いらすとや has only drawings, and finds less with more words. */
export const pictureQuery = (site: PictureSite, text: string, suffix: string): string => {
  const more = suffix.trim()
  return site === 'irasutoya' || !more || text.endsWith(more) ? text : `${text} ${more}`
}
export const isPictureSite = (v: unknown): v is PictureSite => typeof v === 'string' && Object.hasOwn(PICTURE_SITES, v)

/** The reading tells 辛い (からい) from 辛い (つらい). A word whose reading nobody knew matches all of them. */
export const findPicture = (all: WordPicture[], word: string, kana: string): WordPicture | undefined =>
  all.find((p) => p.word === word && p.kana === kana) ?? all.find((p) => p.word === word && (!p.kana || !kana))

/** A picture of something, and not a sign or a logo in the text: those are drawn in one color or are about as large as a letter. */
export const isDrawing = (i: NonNullable<DefElement['image']>): boolean => {
  const size = Math.max(i.width ?? 0, i.height ?? 0)
  return !i.mono && !i.sign && (!size || size >= (i.em ? 4 : 60))
}
const drawn = (nodes: DefNode[]): boolean => nodes.some((n) => typeof n !== 'string' && ((!!n.image && isDrawing(n.image)) || (!!n.content && drawn(n.content))))
/** Whether an added dictionary shows a picture of the word. */
export const hasDrawing = (found: OwnFound[]): boolean => found.some((f) => f.entries.some((e) => e.defs.some(drawn)))
