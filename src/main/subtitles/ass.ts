import type { CueWord } from '@shared/types'

/** What a line of an .ass file is: said by somebody, written in the picture, or sung. */
export type AssRole = 'spoken' | 'sign' | 'song'
export interface AssEvent {
  /** which line of the file */
  line: number
  start: number
  end: number
  style: string
  /** the text column as it stands in the file */
  raw: string
  /** without tags and drawings */
  text: string
  words?: CueWord[]
  role: AssRole
  /** it is a line to practice */
  practice: boolean
}
export interface AssStyle { name: string; font: string; bold: boolean; line: number }

const RUBY_STYLE = /^(rubi|ruby|furigana)/i
const SIGN_STYLE = /(^|[\s_\-.])(signs?|typeset(ting)?|ts|title|titles|eyecatch|logo|credits?|staff|note|notes)([\s_\-.\d]|$)|看板|テロップ|字幕スタッフ/i
const SONG_STYLE = /(^|[\s_\-.\d])(op|ed|opening|ending|songs?|insert|karaoke|kara|lyrics?|romaji|romanji|kanji)([\s_\-.\d]|$)|歌/i
const isSong = (style: string): boolean => SONG_STYLE.test(style) || /^(OP|ED)[A-Z\d]/.test(style)

export const assLines = (text: string): string[] => text.replace(/^\ufeff/, '').split(/\r\n|\n|\r/)

function assTime(s: string): number | null {
  const m = /^\s*(\d+):(\d{1,2}):(\d{1,2})(?:[.:](\d{1,3}))?/.exec(s)
  return m && Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + (m[4] ? Number(m[4].padEnd(3, '0')) / 1000 : 0)
}

function assPlain(s: string): string {
  // \p1 … \p0 is a vector drawing, not text
  return s
    .replace(/\{[^}]*\\p[1-9][^}]*\}.*?(?=\{[^}]*\\p0[^}]*\}|$)/gs, '')
    .replace(/\{[^}]*\}/g, '')
    .replace(/\\N/g, '\n')
    .replace(/\\[nh]/g, ' ')
}

function assWords(raw: string, start: number): CueWord[] | undefined {
  const re = /\{[^}]*?\\(?:k|K|kf|ko)(\d+)[^}]*\}([^{]*(?:\{(?![^}]*\\[kK][fo]?\d)[^}]*\}[^{]*)*)/g
  const words: CueWord[] = []
  let t = start
  for (const m of raw.matchAll(re)) {
    const end = t + Number(m[1]) / 100
    const text = assPlain(m[2]).replace(/\n/g, ' ')
    if (text.trim()) words.push({ text, start: t, end })
    t = end
  }
  return words.length > 1 ? words : undefined
}

/** Goes through the lines of a file, telling the section and, for "Key: value" lines, the columns by the names of its Format line. */
function* rows(lines: string[]): Generator<{ line: number; section: string; key: string; col: (name: string) => string }> {
  let section = ''
  let format: string[] = []
  for (const [line, text] of lines.entries()) {
    const head = /^\s*\[(.+?)\]\s*$/.exec(text)
    if (head) {
      section = head[1].toLowerCase()
      format = section === 'events' ? ['layer', 'start', 'end', 'style', 'name', 'marginl', 'marginr', 'marginv', 'effect', 'text'] : ['name', 'fontname']
      continue
    }
    if (section !== 'events' && !/styles/.test(section)) continue
    const kv = /^\s*(Format|Dialogue|Style)\s*:\s?(.*)$/i.exec(text)
    if (!kv) continue
    const key = kv[1].toLowerCase()
    if (key === 'format') {
      format = kv[2].split(',').map((f) => f.trim().toLowerCase())
      continue
    }
    const parts = kv[2].split(',')
    // only the last column, the text, may contain commas
    const cols = [...parts.slice(0, format.length - 1), parts.slice(format.length - 1).join(',')]
    yield { line, section, key, col: (name) => cols[format.indexOf(name)] ?? '' }
  }
}

export function assStyles(text: string): AssStyle[] {
  const out: AssStyle[] = []
  for (const { line, key, section, col } of rows(assLines(text))) {
    if (key === 'style' && section !== 'events') out.push({ line, name: col('name').replace(/^\*/, '').trim(), font: col('fontname').trim(), bold: !/^\s*0?\s*$/.test(col('bold')) })
  }
  return out
}

const kana = /[\u3040-\u30ff]/

/** Every line that shows something, and what it is. */
export function assEvents(text: string): AssEvent[] {
  interface Found extends Omit<AssEvent, 'role' | 'practice'> { placed: boolean; fx: boolean; ruby: boolean }
  const events: Found[] = []
  for (const { line, section, key, col } of rows(assLines(text))) {
    if (section !== 'events' || key !== 'dialogue') continue
    const start = assTime(col('start'))
    const end = assTime(col('end'))
    const raw = col('text')
    if (start === null || end === null || end <= start || !raw.trim()) continue
    const style = col('style').replace(/^\*/, '').trim()
    events.push({
      line, start, end, style, raw, text: assPlain(raw), words: assWords(raw, start), placed: /\\(pos|move|i?clip|org)\b/.test(raw),
      // 'fx' lines are generated copies of a karaoke line, one per syllable
      fx: /^fx$/i.test(col('effect').trim()), ruby: RUBY_STYLE.test(style),
    })
  }
  const written = events.filter((e) => e.text.trim() && !e.ruby && !e.fx)
  // A sign that moves is one line for every frame, so what counts is how many different ones there are
  const different = (list: Iterable<Found>): number => new Set([...list].map((e) => e.text)).size
  const all = different(written)
  // Captions converted from Japanese TV place every single line, so position only means "sign" when it is the exception
  const exception = different(written.filter((e) => e.placed)) < all * 0.4
  let spoken = new Set(written.filter((e) => !SIGN_STYLE.test(e.style) && !(e.placed && exception && !e.words)))
  // Hardly anything left: the names of the styles mean something else here, or there is nothing but signs
  const unsure = different(spoken) < all * 0.25
  const practice = unsure ? new Set(written) : spoken
  // Unsure and Japanese: lines without a place of their own are better read than looked at
  if (unsure && written.filter((e) => kana.test(e.text)).length > written.length * 0.3) spoken = new Set(written.filter((e) => !e.placed))
  // Where nearly every line has word times, they don't mean singing
  const timed = written.filter((e) => e.words).length > written.length * 0.6
  return events
    .filter((e) => !e.ruby)
    .map((e) => {
      const { line, start, end, style, raw, text: said, words } = e
      const role = e.fx || isSong(style) || (words && !timed) ? 'song' : spoken.has(e) ? 'spoken' : 'sign'
      return { line, start, end, style, raw, text: said, words, role, practice: practice.has(e) }
    })
}
