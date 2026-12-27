import type { AnkiFieldSource } from '@shared/types'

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
