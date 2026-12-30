/** What a field of a card holds: any text or HTML, with names in braces for what is filled in. They are called the same as in Yomitan where it has them. */

export type MarkerGroup = 'word' | 'definition' | 'line'
export interface Marker { name: string; label: string; group: MarkerGroup }

export const ANKI_MARKERS: Marker[] = [
  { group: 'word', name: 'expression', label: 'Word' },
  { group: 'word', name: 'reading', label: 'Reading' },
  { group: 'word', name: 'furigana-plain', label: 'Word with furigana, for Anki' },
  { group: 'word', name: 'furigana', label: 'Word with furigana, as HTML' },
  { group: 'word', name: 'audio', label: 'Word, said by a person or the synthetic voice' },
  { group: 'word', name: 'pitch-accent-positions', label: 'Where the pitch falls (2,0)' },
  { group: 'word', name: 'pitch-accent-categories', label: 'Name of the pitch pattern (nakadaka,heiban)' },
  { group: 'word', name: 'word-picture', label: 'Picture of the word' },
  { group: 'word', name: 'frequencies', label: 'How common it is, in each frequency dictionary' },
  { group: 'word', name: 'frequency-harmonic-rank', label: 'How common it is, as one number to sort by' },
  { group: 'definition', name: 'main-definition', label: 'The dictionary you highlighted text in, else the first' },
  { group: 'definition', name: 'glossary', label: 'All dictionaries' },
  { group: 'definition', name: 'glossary-first', label: 'Always the first dictionary' },
  { group: 'definition', name: 'popup-selection-text', label: 'Only the text you highlighted' },
  { group: 'line', name: 'cloze-prefix', label: 'Sentence before the word' },
  { group: 'line', name: 'cloze-body', label: 'The word as it stands in the sentence' },
  { group: 'line', name: 'cloze-suffix', label: 'Sentence after the word' },
  { group: 'line', name: 'sentence', label: 'Sentence' },
  { group: 'line', name: 'sentence-furigana-bold', label: 'Sentence with furigana, word in bold' },
  { group: 'line', name: 'sentence-furigana-plain', label: 'Sentence with furigana, for Anki' },
  { group: 'line', name: 'sentence-furigana', label: 'Sentence with furigana, as HTML' },
  { group: 'line', name: 'sentence-audio', label: 'Sound of the line' },
  { group: 'line', name: 'screenshot', label: 'Picture from the video' },
  { group: 'line', name: 'translation', label: 'Translation' },
  { group: 'line', name: 'document-title', label: 'Title' },
  { group: 'line', name: 'source', label: 'Title and time' },
]
export const BOLD_SENTENCE = '{cloze-prefix}<b>{cloze-body}</b>{cloze-suffix}'

/** Other names for the same, so that fields can be copied over from Yomitan. */
const SAME = new Map(Object.entries({ 'jpmn-primary-definition': 'main-definition', 'jpmn-sentence-bolded-furigana-plain': 'sentence-furigana-bold', 'jpmn-pitch-accent-positions': 'pitch-accent-positions', 'jpmn-frequencies': 'frequencies', 'jpmn-frequency-sort': 'frequency-harmonic-rank' }))
/** Yomitan fills these in and Yokuyo has nothing for them. They stay empty instead of showing up on the card. */
const NOTHING = new Set(['character', 'clipboard-image', 'clipboard-text', 'cloze-body-kana', 'conjugation', 'dictionary', 'dictionary-alias', 'part-of-speech', 'part-of-speech-pretty', 'phonetic-transcriptions', 'pitch-accents', 'pitch-accent-graphs', 'pitch-accent-graphs-jj', 'search-query', 'tags', 'url', 'url-plain'])

/** Work like the others, but too special for the menu. */
const MORE: Marker[] = ['frequency-harmonic-occurrence', 'frequency-average-rank', 'frequency-average-occurrence'].map((name) => ({ group: 'word', name, label: name }))
const KNOWN = new Map([...ANKI_MARKERS, ...MORE].map((m) => [m.name, m]))
const ONE = 'single-glossary-'
/** The definitions can also come without the names of the dictionaries. */
const NAMELESS = /-(no-dictionary|brief)$/

/** 旺文社国語辞典 第十一版 → 旺文社国語辞典-第十一版 */
export const dictionaryKey = (title: string): string => title.normalize('NFKC').toLowerCase().replace(/[\s_]+/g, '-').replace(/[^\p{L}\p{N}-]+/gu, '').replace(/-{2,}/g, '-').replace(/^-|-$/g, '')
/** Without the date of the edition, so that a newer one is still found. */
const undated = (title: string): string => title.replace(/\s*[[(（][\d.\-/ ]+[\])）]\s*$/, '')
export const dictionaryMarker = (title: string): string => ONE + dictionaryKey(undated(title))

export type Read =
  | { kind: 'plain'; name: string; group: MarkerGroup }
  | { kind: 'definition'; which: 'main-definition' | 'glossary' | 'glossary-first' | 'one'; /** for `one` */ id?: string; nameless: boolean }
  /** only the name of one dictionary that isn't there */
  | { kind: 'missing'; key: string }
  | { kind: 'nothing' }
/** What a name stands for; null when it is only text in braces. */
export function readMarker(raw: string, dictionaries: { id: string; title: string }[]): Read | null {
  const name = SAME.get(raw) ?? raw
  if (NOTHING.has(name)) return { kind: 'nothing' }
  if (name.startsWith(ONE)) {
    const key = dictionaryKey(name.slice(ONE.length))
    const find = (k: string) => (dictionaries.find((d) => dictionaryKey(d.title) === k) ?? dictionaries.find((d) => dictionaryKey(undated(d.title)) === k))?.id
    const id = find(key)
    if (id) return { kind: 'definition', which: 'one', id, nameless: false }
    const bare = NAMELESS.test(key) ? find(key.replace(NAMELESS, '')) : undefined
    return bare ? { kind: 'definition', which: 'one', id: bare, nameless: true } : { kind: 'missing', key: key.replace(NAMELESS, '') }
  }
  const base = name.replace(NAMELESS, '')
  if (base === 'main-definition' || base === 'glossary' || base === 'glossary-first') return { kind: 'definition', which: base, nameless: base !== name }
  const m = KNOWN.get(name)
  return m ? { kind: 'plain', name, group: m.group } : null
}

const MARKER = /\{([\p{L}\p{N}_-]+)\}/gu
export const markersIn = (template: string): string[] => [...template.matchAll(MARKER)].map((m) => m[1])

/** Puts the values in. `value`: undefined for text that only looks like a marker. When nothing at all could be filled in, the field stays empty, so that the card doesn't show a label without its content. */
export function fillTemplate(template: string, value: (name: string) => string | undefined): string {
  let asked = 0
  let got = 0
  const put = (whole: string, name: string): string => {
    const v = value(name)
    if (v === undefined) return whole
    asked++
    if (v) got++
    return v
  }
  // One pass, so that braces in what is filled in stay as they are. Without a word there is nothing to be bold.
  const html = template.replace(/<(b|strong|i|em|u|mark)>\{([\p{L}\p{N}_-]+)\}<\/\1>|\{([\p{L}\p{N}_-]+)\}/gu, (whole, tag: string | undefined, inside: string | undefined, name: string | undefined) => {
    if (!tag) return put(whole, name!)
    const v = put(`{${inside}}`, inside!)
    return v && `<${tag}>${v}</${tag}>`
  })
  return asked && !got ? '' : html
}

/** How common a word is, going by one dictionary. `counts`: how often it was found, and not its rank */
export interface Frequency { title: string; shown: string; /** null: nothing to compare */ value: number | null; counts?: boolean }
/** One number out of several dictionaries, to sort cards by. The first number of each counts. Without any, a rank goes to the end. */
export function oneFrequency(all: Frequency[], how: 'harmonic' | 'average', counts: boolean): number {
  const first = new Map<string, number>()
  // The levels of the JLPT are no ranks: N1 would make a rare word the most common one.
  for (const f of all) if (!!f.counts === counts && f.value !== null && f.value > 0 && !/JLPT/i.test(f.title) && !first.has(f.title)) first.set(f.title, f.value)
  const n = [...first.values()]
  if (!n.length) return counts ? 0 : 9999999
  const sum = (list: number[]): number => list.reduce((a, b) => a + b, 0)
  // 1 / (1 / 49) falls a hair short of 49.
  return Math.floor((how === 'average' ? sum(n) / n.length : n.length / sum(n.map((x) => 1 / x))) + 1e-6)
}

/** What is odd about a field, in words for the learner. */
export function fieldProblems(template: string, dictionaries: { id: string; title: string; frequencies?: number }[]): string[] {
  return [...new Set(markersIn(template))].flatMap((name) => {
    const r = readMarker(name, dictionaries)
    if (!r) return [`{${name}} is nothing Yokuyo can fill in, so it goes on the card just like that.`]
    if (r.kind === 'nothing') return [`Yokuyo has nothing for {${name}}, so it stays empty.`]
    if (r.kind === 'missing') return [`None of the dictionaries you have turned on is called “${r.key}”, so {${name}} stays empty.`]
    if (r.kind === 'plain' && r.name.startsWith('frequenc') && !dictionaries.some((d) => d.frequencies)) return [`{${name}} needs a frequency dictionary, which you can add under Dictionaries. If yours was added before Yokuyo 1.15, add its file again.`]
    return []
  })
}

/** Text the learner highlighted in a definition, to be bold on the card: which dictionary, entry and definition, and from which character to which. */
export interface Picked { dict: string; entry: number; def: number; from: number; to: number }
