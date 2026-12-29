import type { CSSProperties } from 'react'
import type { BookFont } from '@shared/books'
import type { Settings } from '@shared/types'

/** How the letters look, beyond the size of the page. */
export interface Dress { style: CSSProperties; /** changes whenever the text may have moved */ key: string }
type Look = Pick<Settings, 'bookFont' | 'bookFontName' | 'bookBold' | 'bookLetters' | 'bookRuby' | 'bookParaSpace' | 'bookIndent' | 'bookCss'>

const FONTS: Record<Exclude<BookFont, 'own'>, string> = {
  round: 'var(--font)',
  mincho: '"Zen Old Mincho", "Noto Serif CJK JP", "Noto Serif JP", "Hiragino Mincho ProN", serif',
  gothic: '"Noto Sans CJK JP", "Noto Sans JP", "Source Han Sans JP", "Hiragino Sans", "IPAPGothic", sans-serif',
}
/** A name as CSS takes it, whatever was typed. Without that font, the text is in the usual one. */
export const familyOf = ({ bookFont, bookFontName }: Pick<Look, 'bookFont' | 'bookFontName'>): string => {
  if (bookFont !== 'own') return FONTS[bookFont]
  const name = bookFontName.replace(/["\\\n;{}]/g, '').trim()
  return name ? `"${name}", ${FONTS.round}` : FONTS.round
}
export function dressOf(s: Look): Dress {
  const style = {
    fontFamily: familyOf(s), fontWeight: s.bookBold ? 700 : s.bookFont === 'round' ? 500 : 400, letterSpacing: s.bookLetters ? `${s.bookLetters}em` : undefined,
    '--rd-ruby': `${s.bookRuby}em`, '--rd-para': `${s.bookParaSpace}lh`, '--rd-indent': s.bookIndent ? '1em' : '0',
  } as CSSProperties
  return { style, key: JSON.stringify([style, s.bookCss]) }
}

/** The reader's own CSS, for the text of the page and nothing else. It wins over the rules of the app. In it, `body` is the text as a whole,
 *  as in the CSS of an EPUB. Rules for fonts and animations can't stand inside of another, so they are left out. */
export function scopedCss(css: string): string {
  if (!css.trim()) return ''
  const own = css.replace(/\/\*[\s\S]*?(\*\/|$)/g, ' ').replace(/(^|[{},;])(\s*)(?:html|body|:root)(?=[\s.:,{>[])/g, '$1$2&')
  // A closing brace too many would end the outer rule, and what follows it could hide the buttons that lead back here
  let open = 0
  const kept = own.replace(/\\[\s\S]|"(?:\\[\s\S]|[^"\\\n])*"?|'(?:\\[\s\S]|[^'\\\n])*'?|[{}]/g, (t) => (t === '{' ? (open++, t) : t !== '}' ? t : open ? (open--, t) : ''))
  return `:is(#rd-own-css, .rd .rd-flow) {\n${kept}\n}`
}
