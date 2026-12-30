import type { AnkiFieldSource, AnkiWordSource } from '@shared/types'
import { BOLD_SENTENCE } from '@shared/anki'

const squash = (name: string): string => name.toLowerCase().replace(/[\s_\-./()（）]+/g, '')

/** Fields that hold the word being learned. Yomitan fills them; a sentence clip must not replace them. */
export function isWordField(name: string): boolean {
  const n = squash(name)
  if (/sentence|example|context|例文|文$/.test(n)) return false
  return /^(expression|word|vocab(ulary)?|term|target(word)?|key|headword|front|kanji|単語|言葉|表現|見出し語?)(furigana|reading|kana|audio|pitch|meaning|plain|sound|読み|ふりがな|音声)?$/.test(n) || /^(reading|furigana|kana|audio|読み|definition|maindefinition|glossary|meaning|意味)$/.test(n)
}

/** Best match first; every source goes to one field at most. */
const RULES: [AnkiFieldSource, RegExp[]][] = [
  ['sentenceAudio', [/^sentenceaudio$/, /^(sentence|sent|example|context|line|文|例文)(audio|sound|voice|音声)$/, /^(audio|sound|音声)(sentence|文)$/, /^(sentence|例文).*(audio|sound|音声)/]],
  ['sentenceFurigana', [/^sentencefurigana$/, /^(sentence|sent|example|context|文|例文)(furigana|reading|kana|ruby|ふりがな|読み)$/, /^(sentence|例文).*(furigana|reading|ふりがな)/]],
  ['translation', [/^sentence(translation|meaning|english|en|eng)$/, /^(translation|english|訳|英語|翻訳|和訳|英訳)$/, /^(sentence|example|例文).*(translation|english|meaning|訳)/, /(translation|英訳)$/]],
  ['sentence', [/^sentence$/, /^(sentence|例文|文|文章|セリフ|line|quote)(ja|jp|japanese|text|kanji|1)?$/, /^(example|context|examplesentence|contextsentence|sentencecontext)$/]],
  ['picture', [/^picture$/, /^(image|screenshot|photo|snapshot|frame|画像|写真|スクリーンショット)$/, /^(sentence|scene)(picture|image|screenshot)$/, /(screenshot|picture|image)$/]],
  ['source', [/^miscinfo$/, /^(misc|source|origin|title|document|documenttitle|sourcetitle|出典|作品|info|notes?)$/]],
]

export function guessFieldMap(fields: string[]): Record<string, AnkiFieldSource> {
  const map: Record<string, AnkiFieldSource> = Object.fromEntries(fields.map((f) => [f, 'none' as const]))
  const free = new Set(fields)
  for (const [source, patterns] of RULES) {
    for (const re of patterns) {
      const hit = fields.find((f) => free.has(f) && re.test(squash(f)) && !/^definition/.test(squash(f)))
      if (!hit) continue
      map[hit] = source
      free.delete(hit)
      break
    }
  }
  // Anki's own "Basic": no field says sentence, so use front and back
  if (!Object.values(map).includes('sentence')) {
    const front = fields.find((f) => free.has(f) && /^(front|expression|text|japanese|表|表面|質問)$/.test(squash(f)))
    if (front) {
      map[front] = 'sentence'
      free.delete(front)
    }
    const back = fields.find((f) => free.has(f) && /^(back|裏|裏面|答え)$/.test(squash(f)))
    if (back && !Object.values(map).includes('sentenceAudio')) map[back] = 'sentenceAudio'
  }
  return map
}

/** Fields of a card for a word. The word's own sound has no source here, so that field stays empty. */
const WORD_RULES: [AnkiWordSource, RegExp[]][] = [
  ['wordFurigana', [/^(expression|word|vocab(ulary)?|target(word)?|kanji|単語|言葉|表現)(furigana|ふりがな)$/, /^(furigana|ふりがな)$/]],
  ['wordReading', [/^(expression|word|vocab(ulary)?|target(word)?|kanji|単語|言葉|表現)(reading|kana|読み(方)?)$/, /^(reading|kana|hiragana|読み(方|がな)?)$/]],
  ['word', [/^(expression|word|vocab(ulary)?|target(word)?|term|headword|単語|言葉|表現|見出し語?)(plain)?$/, /^(kanji|japanese|漢字)$/]],
  ['wordPicture', [/^(definition|word|vocab(ulary)?|expression|term)(picture|image)$/]],
  ['wordMeaning', [/^maindefinition$/, /^((expression|word|vocab(ulary)?|term|単語)(meaning|definition|の?意味)|meaning|definition|意味|定義)$/, /^(english|glossary)$/]],
  ['allMeanings', [/^(glossary|glossaries|definitions|辞書)$/]],
  ['accent', [/^pitch(accent)?(position|number)s?$/, /^(アクセント|accent)$/, /^pitch(accent)?$/]],
  ['accentPattern', [/^pitch(accent)?(categor(y|ies)|pattern)$/]],
]
export const WORD_SOURCES: ReadonlySet<string> = new Set(WORD_RULES.map(([source]) => source))

/** What goes where on a card for a word, in the fields that hold nothing of the sentence. */
export function guessWordFields(fields: string[], taken: Record<string, AnkiFieldSource> = {}): Record<string, AnkiWordSource> {
  const map: Record<string, AnkiWordSource> = {}
  const free = new Set(fields.filter((f) => (taken[f] ?? 'none') === 'none'))
  for (const [source, patterns] of WORD_RULES) {
    for (const re of patterns) {
      const hit = fields.find((f) => free.has(f) && re.test(squash(f)))
      if (!hit) continue
      map[hit] = source
      free.delete(hit)
      break
    }
  }
  return map
}

/** What each of these is as text in a field. */
const TEMPLATE: Record<AnkiFieldSource, string> = {
  none: '', sentence: BOLD_SENTENCE, sentenceFurigana: '{sentence-furigana-plain}', sentenceAudio: '{sentence-audio}', picture: '{screenshot}', translation: '{translation}', source: '{source}',
  word: '{expression}', wordReading: '{reading}', wordFurigana: '{furigana-plain}', wordMeaning: '{main-definition}', allMeanings: '{glossary}', accent: '{pitch-accent-positions}', accentPattern: '{pitch-accent-categories}', wordPicture: '{word-picture}',
}
const write = (map: Record<string, unknown>): Record<string, string> => Object.fromEntries(Object.entries(map).flatMap(([f, s]) => { const t = Object.hasOwn(TEMPLATE, String(s)) ? TEMPLATE[s as AnkiFieldSource] : ''; return t ? [[f, t]] : [] }))

/** The choices of 1.14.2 and before. Fields for the word that were left alone were filled by their names then, as long as none was chosen; now that can be seen and changed. */
export function templatesFrom(map: Record<string, unknown>): Record<string, string> {
  const chosen = Object.values(map).map(String)
  const old = map as Record<string, AnkiFieldSource>
  return write(chosen.some((s) => s !== 'none') && !chosen.some((s) => WORD_SOURCES.has(s)) ? { ...old, ...guessWordFields(Object.keys(old), old) } : old)
}

/** What goes in the fields of a note type, going by their names. */
export function guessFields(fields: string[]): Record<string, string> {
  const line = guessFieldMap(fields)
  const out = write({ ...line, ...guessWordFields(fields, line) })
  for (const f of fields) {
    if (out[f] === TEMPLATE.sentenceFurigana) out[f] = '{sentence-furigana-bold}'
    else if (!out[f] && /^(expression|word|vocab(ulary)?|term|target(word)?|単語)(audio|sound|音声)$/.test(squash(f))) out[f] = '{audio}'
    else if (!out[f] && /^(frequency|frequencies|freq|頻度)$/.test(squash(f))) out[f] = '{frequencies}'
    else if (!out[f] && /^(freq|frequency)(sort|rank)$/.test(squash(f))) out[f] = '{frequency-harmonic-rank}'
  }
  return out
}

/** Marks that a card's design looks for, like an f in IsWordAndSentenceCard: short text that nearly all of these notes have in a field nothing is known about. */
export function sameOnAll(notes: Record<string, { value: string }>[], known: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {}
  if (notes.length < 5) return out
  for (const field of Object.keys(notes[0])) {
    if (known[field]) continue
    const count = new Map<string, number>()
    for (const n of notes) { const v = n[field]?.value.trim() ?? ''; count.set(v, (count.get(v) ?? 0) + 1) }
    const [value, times] = [...count].reduce((a, b) => (b[1] > a[1] ? b : a))
    if (value && value.length <= 40 && times >= notes.length * 0.8 && !/\[sound:|<img/i.test(value)) out[field] = value
  }
  return out
}
