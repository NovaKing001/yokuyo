import type { NewBook } from '@shared/books'
import { AozoraReader, isAozora, readAozora } from './aozora'
import { assemble, headings, type Part } from './writer'

const CHAPTER = /^[\s　]*(?:第?[\s　]*[一二三四五六七八九十百千〇零\d０-９]+[\s　]*[章話回部節編巻幕](?:$|[\s　「『:：―─－-].{0,50}$)|(?:プロローグ|エピローグ|序章|序幕|終章|最終章|最終話|幕間|あとがき|まえがき|はじめに|おわりに)(?:$|[\s　「『:：].{0,50}$))/

/** A text without any notes. Sites for writers use 《》 for furigana as well, and 《《》》 for dots. */
function readPlain(text: string): Part[] {
  const reader = new AozoraReader(true)
  for (const l of text.split('\n')) reader.line(l, CHAPTER.test(l) ? 2 : null)
  return reader.finish()
}

export function textToBook(raw: string, name: string, kind: 'text' | 'paste' = 'text'): NewBook {
  const text = raw.replace(/^\ufeff/, '').replace(/\r\n?|[\u2028\u2029\u0085\f]/g, '\n')
  const found = isAozora(text) ? readAozora(text) : { title: '', author: '', parts: readPlain(text) }
  const { chapters } = assemble(found.parts)
  return { title: (kind === 'paste' ? name || found.title : found.title || name).trim(), author: found.author, kind, contents: headings(chapters), chapters }
}
