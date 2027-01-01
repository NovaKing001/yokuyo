import type { KnownLevel } from './types'

/** Reads known words from whatever somebody has: one word per line, words with commas, a table, an Anki export, or a list from Migaku. Nothing here knows where it is kept. */
export interface ListFile { name: string; text: string }
/** `level`: the one that the list gives the word, null when it has none. */
export interface ListWord { word: string; level: KnownLevel | null }
export interface ReadList {
  words: ListWord[]
  /** what was no word of the language, or longer than one */
  out: string[]
  /** words that the list itself calls unknown, or that are of another language */
  skipped: { unknown: number; foreign: number }
  /** the columns of a table, when there is a choice: their names and something in them */
  columns: { name: string; sample: string }[]
  column: number
  /** asbplayer's Export Words, which has its own place and says more */
  asbplayer?: boolean
}

// ───────── the language being learned ─────────
const LANGUAGE = /^(ja|jp|jpn|ja-jp|japanese|日本語)$/i
const LETTER = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}々〆]/u
const KANJI = /[\p{Script=Han}々〆]/u
const KANA = /^[\p{Script=Hiragana}\p{Script=Katakana}ー]+$/u
const LONGEST = 20
const isWord = (s: string): boolean => LETTER.test(s) && [...s].length <= LONGEST && !/[。！？!?\s]/.test(s)
/** Whether the second may be how the first is read: 食べる and たべる, which end alike. */
function reads(word: string, kana: string): boolean {
  if (!KANJI.test(word) || !KANA.test(kana)) return false
  const end = /[\p{Script=Hiragana}\p{Script=Katakana}ー]*$/u.exec(word)![0]
  return end.length > 0 && kana.length > end.length && kana.endsWith(end)
}

// ───────── statuses ─────────
const NAMES: Record<string, KnownLevel> = {
  known: 5, mature: 5, mastered: 5, learned: 5, 'well known': 5, comfortable: 4, young: 4, familiar: 3, graduated: 3, learning: 2, studying: 2, tracked: 2, new: 1,
  ignored: -1, ignore: -1, blacklisted: -1, unknown: 0, 'not seen': 0, unseen: 0, 'not known': 0,
}
/** Lute and LWT count 99 as well known and 98 as ignored. */
const NUMBERS: Record<string, KnownLevel> = { '-1': -1, 0: 0, 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 98: -1, 99: 5 }
/** Migaku's own backups only have these. */
const MIGAKU: Record<string, KnownLevel> = { 0: 0, 1: 2, 2: 5 }
function levelOf(v: unknown): KnownLevel | undefined {
  const s = String(v ?? '').normalize('NFKC').trim().toLowerCase().replace(/_/g, ' ')
  return Object.hasOwn(NAMES, s) ? NAMES[s] : Object.hasOwn(NUMBERS, s) ? NUMBERS[s] : undefined
}
/** known.csv, Migaku-ja-learning.txt and the like say it in their name. One with several statuses says nothing. */
function levelOfFile(name: string): KnownLevel | undefined {
  const found = [...new Set(name.toLowerCase().replace(/^.*[/\\]/, '').split(/[^a-z]+/).filter((w) => /^(known|learning|ignored|unknown|tracked)$/.test(w)))]
  return found.length === 1 ? NAMES[found[0]] : undefined
}

// ───────── one cell or line ─────────
const ENTITIES: Record<string, string> = { '&nbsp;': ' ', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&amp;': '&' }
/** Without HTML, sounds, numbering and readings: 食[た]べる and 食べる【たべる】 are 食べる. */
function bare(text: string): string {
  return text
    .replace(/\[sound:[^\]]*\]/g, '').replace(/<(br|div|p|li)\b[^>]*>/gi, '、').replace(/<[^>]*>/g, '').replace(/&(nbsp|lt|gt|quot|amp);/g, (e) => ENTITIES[e])
    .normalize('NFKC')
    .replace(/◴[^\s,、;]*/g, '') // Migaku puts the reading after this sign
    .replace(/^\s*(?:\d+[.):]\s*|[-*•・‣–—]\s+)/, '')
    .replace(/^\s*([\p{Script=Hiragana}\p{Script=Katakana}ー]+)\s*【([^】]*\p{Script=Han}[^】]*)】/u, '$2') // たべる【食べる】, as paper dictionaries have it
    .replace(/(\S*)\s?(?=[\p{Script=Han}々]+\[[\p{Script=Hiragana}\p{Script=Katakana}ー]+\])/gu, '$1') // Anki's ruby has a space before the kanji: お 茶[ちゃ]
    .replace(/(?<=[\p{Script=Han}々])\[[\p{Script=Hiragana}\p{Script=Katakana}ー]+\]/gu, '')
    .replace(/\[[^\]]*\]|\([^)]*\)|【[^】]*】|《[^》]*》|「|」/g, ' ')
    .trim()
}
/** The words in a cell, or in a line of a plain list. */
function wordsOf(text: string): string[] {
  const out: string[] = []
  for (const part of bare(text).split(/[、,・;/|\t]+/)) {
    const bits = part.trim().split(/\s+/).map((b) => b.replace(/^[~〜～…]+|[~〜～…:]+$/g, '')).filter(Boolean)
    if (!bits.length) continue
    // 食べる to eat: what is beside it explains it
    if (bits.some((b) => !LETTER.test(b))) { const first = bits.find((b) => LETTER.test(b)); if (first) out.push(first); continue }
    bits.forEach((b, i) => { if (!i || !reads(bits[i - 1], b)) out.push(b) })
  }
  return out.filter((w, i) => !i || !reads(out[i - 1], w))
}

// ───────── tables ─────────
const WORD_COLUMN = /^(words?|terms?|dict(ionary)?[ _-]?form|expression|vocab(ulary)?([ _-]?(kanji|expression|japanese))?|kanji|headword|lemma|spelling|front|japanese|target[ _-]?word|token|単語|言葉|語彙|表記|見出し語?|語)$/i
const READING_COLUMN = /^((word |vocab |vocabulary[ _-])?reading|secondary|kana|hiragana|furigana|pronunciation|読み(方|がな|仮名)?|よみ(がな)?)$/i
const STATUS_COLUMN = /^((known|word|learning)[ _-]?)?(status|state)$|^(状態|ステータス)$/i
const LANGUAGE_COLUMN = /^(language|lang|言語)$/i
const OTHER_COLUMN = /^(meaning|definition|translation|english|back|tags?|notes?|part ?of ?speech|pos|sentence|example|parent|added|意味|品詞|例文)$/i
const isHeader = (cell: string): boolean => [WORD_COLUMN, READING_COLUMN, STATUS_COLUMN, LANGUAGE_COLUMN, OTHER_COLUMN].some((r) => r.test(cell.trim()))

/** Quotes may hold the separator, line breaks and doubled quotes. */
export function readTable(text: string, separator: string): string[][] {
  const rows: string[][] = []
  let row: string[] = [], cell = '', quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c !== '"') cell += c
      else if (text[i + 1] === '"') { cell += '"'; i++ } else quoted = false
    } else if (c === '"' && !cell.trim()) { quoted = true; cell = '' }
    else if (c === separator) { row.push(cell); cell = '' }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = '' }
    else cell += c
  }
  if (cell || row.length) { row.push(cell); rows.push(row) }
  return rows.filter((r) => r.some((c) => c.trim())).map((r) => r.map((c) => c.trim()))
}

interface Table { head: string[] | null; rows: string[][]; width: number }
const share = <T>(list: T[], test: (v: T) => boolean): number => (list.length ? list.filter(test).length / list.length : 0)
/** null when the text is no table but a plain list, in which commas stand between words. */
function asTable(text: string, said?: string): Table | null {
  for (const separator of said ? [said] : ['\t', ',', ';']) {
    if (!text.includes(separator)) continue
    const rows = readTable(text, separator)
    const width = Math.max(0, ...rows.slice(0, 50).map((r) => r.length))
    if (width < 2) continue
    const top = rows[0].filter(isHeader)
    // A word such as 言葉 may also simply be the first in a list.
    const head = top.length > 1 || top.some((c) => !LETTER.test(c)) ? rows[0] : null
    const body = head ? rows.slice(1) : rows
    if (!body.length) continue
    if (head || said) return { head, rows: body, width }
    const some = body.slice(0, 300)
    if (some.length < 2 || share(some, (r) => r.length === some[0].length) < 0.9) continue
    const cells = (k: number): string[] => some.map((r) => r[k] ?? '').filter(Boolean)
    const columns = Array.from({ length: width }, (_, k) => k)
    const foreign = columns.some((k) => cells(k).length > 0 && share(cells(k), (c) => !LETTER.test(c)) > 0.7)
    const kanji = some.filter((r) => KANJI.test(r[0]))
    const reading = kanji.length > 1 && share(kanji, (r) => KANA.test(r[1] ?? '')) > 0.9
    if (foreign || reading || separator === '\t') return { head, rows: body, width }
  }
  return null
}
/** The column whose cells look most like single words. A sentence is longer, a reading has no kanji, a tag is always the same. */
function wordColumn({ head, rows, width }: Table): number {
  const named = head?.findIndex((h) => WORD_COLUMN.test(h)) ?? -1
  if (named >= 0) return named
  const some = rows.slice(0, 300)
  let best = 0, most = -1
  for (let k = 0; k < width; k++) {
    const cells = some.map((r) => bare(r[k] ?? '')).filter(Boolean)
    if (!cells.length) continue
    const long = cells.reduce((n, c) => n + c.length, 0) / cells.length
    const different = new Set(cells).size / cells.length
    const score = (cells.length / some.length) * different * (share(cells, isWord) + 0.4 * share(cells, (c) => isWord(c) && KANJI.test(c))) - long * 0.03 - Math.max(0, long - 6) * 0.05
    if (score > most + 0.01) { most = score; best = k }
  }
  return best
}

// ───────── JSON ─────────
interface Row { word: string; status?: unknown; language?: unknown }
const KEYS = { word: ['word', 'dictForm', 'term', 'expression', 'token', 'headword', 'spelling', 'text'], status: ['status', 'knownStatus', 'state'], language: ['language', 'lang'] }
/** null when it is JSON, but nothing with words in it. undefined when it is no JSON. */
function asJson(text: string): { rows: Row[]; asbplayer?: boolean } | null | undefined {
  if (!/^\s*[[{]/.test(text)) return undefined
  let raw: unknown
  try { raw = JSON.parse(text) } catch { return undefined }
  const list = Array.isArray(raw) ? raw : (raw as { words?: unknown }).words
  if (!Array.isArray(list)) return null
  const rows: Row[] = []
  // Migaku's backup: [["食べる", 2], …], where 1 is learning and 2 is known
  const migaku = list.every((r) => !Array.isArray(r) || r[1] === undefined || [0, 1, 2].includes(Number(r[1])))
  const pick = (r: Record<string, unknown>, keys: string[]): unknown => r[keys.find((k) => Object.hasOwn(r, k)) ?? '']
  for (const r of list as unknown[]) {
    if (typeof r === 'string') rows.push({ word: r })
    else if (Array.isArray(r) && typeof r[0] === 'string') rows.push({ word: r[0], status: migaku ? MIGAKU[String(r[1])] : r[1] })
    else if (r && typeof r === 'object') {
      const word = pick(r as Record<string, unknown>, KEYS.word)
      if (typeof word === 'string') rows.push({ word, status: pick(r as Record<string, unknown>, KEYS.status), language: pick(r as Record<string, unknown>, KEYS.language) })
    }
  }
  const first = list[0] as Record<string, unknown> | undefined
  return rows.length ? { rows, asbplayer: !!first && typeof first === 'object' && 'token' in first && 'lemmas' in first } : null
}

// ───────── all together ─────────
/** `column`: the one that the user chose, if it isn't the one that was found. */
export function readWordList(files: ListFile[], column?: number): ReadList {
  const words = new Map<string, KnownLevel | null>()
  const out = new Set<string>()
  const result: ReadList = { words: [], out: [], skipped: { unknown: 0, foreign: 0 }, columns: [], column: 0 }
  const unknown = new Set<string>()
  const add = (text: string, level: KnownLevel | null, language?: unknown): void => {
    if (!text.trim()) return
    if (language && !LANGUAGE.test(String(language).trim())) { result.skipped.foreign++; return }
    const found = wordsOf(text)
    const good = found.filter(isWord)
    for (const w of good) {
      if (level === 0) { unknown.add(w); continue }
      const had = words.get(w)
      // In the list twice, for two readings: the better one counts.
      if (!words.has(w) || (level !== null && (had == null || level > had))) words.set(w, level)
    }
    if (good.length < found.length || !good.length) for (const w of found.length ? found.filter((f) => !isWord(f)) : [text.trim()]) out.add(w.slice(0, 80))
  }
  // Migaku's exporters put each status in a file, and what is being tracked once more in another.
  const many = files.length > 1
  const use = many && files.some((f) => { const l = levelOfFile(f.name); return l !== undefined && !/tracked/i.test(f.name) }) ? files.filter((f) => !/tracked/i.test(f.name)) : files
  // The same words as text and as a table: the table says more.
  const tables = new Set(use.filter((f) => /\.(csv|tsv)$/i.test(f.name)).map((f) => f.name.replace(/\.\w+$/, '')))
  for (const file of use) {
    if (/\.txt$/i.test(file.name) && tables.has(file.name.replace(/\.\w+$/, ''))) continue
    const usual = levelOfFile(file.name) ?? null
    const text = file.text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
    const json = asJson(text)
    if (json) {
      if (json.asbplayer) result.asbplayer = true
      for (const r of json.rows) add(r.word, levelOf(r.status) ?? usual, r.language)
      continue
    }
    if (json === null) continue
    // Anki writes lines such as "#separator:tab" first.
    const said = /^#separator:(.+)$/im.exec(text)?.[1].trim().toLowerCase()
    const separator = said && ({ tab: '\t', comma: ',', semicolon: ';', pipe: '|', space: ' ' }[said] ?? (said.length === 1 ? said : undefined))
    const rest = text.replace(/^(?:#[a-z ]+:.*\n)+/i, '')
    const table = asTable(rest, separator)
    if (table) {
      const at = !many && column !== undefined && column < table.width ? column : wordColumn(table)
      const find = (r: RegExp): number => table.head?.findIndex((h, k) => k !== at && r.test(h)) ?? -1
      const language = find(LANGUAGE_COLUMN)
      let status = find(STATUS_COLUMN)
      const given = status < 0 ? [] : table.rows.map((r) => r[status]).filter(Boolean)
      if (share(given, (c) => levelOf(c) !== undefined) < 0.8) status = -1
      for (const r of table.rows) add(r[at] ?? '', (status < 0 ? undefined : levelOf(r[status])) ?? usual, language < 0 ? undefined : r[language])
      if (!many) {
        result.column = at
        result.columns = Array.from({ length: table.width }, (_, k) => ({ name: table.head?.[k] ?? '', sample: bare(table.rows.find((r) => r[k])?.[k] ?? '').slice(0, 24) }))
      }
      continue
    }
    const lines = rest.split('\n')
    lines.forEach((line, i) => { if (i || lines.length === 1 || !isHeader(line) || LETTER.test(line)) add(line.replace(/^\s*"(.*)"\s*$/, '$1'), usual) })
  }
  result.skipped.unknown = [...unknown].filter((w) => !words.has(w)).length
  result.words = [...words].map(([word, level]) => ({ word, level }))
  result.out = [...out].filter((w) => !words.has(w) && !/^[\d\s.,-]+$/.test(w))
  return result
}
