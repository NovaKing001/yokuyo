const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', lrm: '', rlm: '', hearts: '♥' }

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e: string) => {
    if (e[0] === '#') {
      const code = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ''
    }
    return ENTITIES[e.toLowerCase()] ?? all
  })
}

/** Removes markup, keeps the words. Ruby readings go too: they would be read twice. */
export function stripTags(s: string): string {
  return decodeEntities(
    s
      .replace(/<rt\b[^>]*>.*?<\/rt>/gis, '')
      .replace(/<rp\b[^>]*>.*?<\/rp>/gis, '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/?[a-z][^>\n]*>/gi, '')
      .replace(/<\d[\d:.]*>/g, '')
      .replace(/\{\\[^}]*\}/g, ''),
  )
}

const INVISIBLE = /[\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff\u00ad]/g
const JA = 'ぁ-ゖァ-ヺー一-龯々〆ヶ'
const MUSIC = /[♪♫♬♩🎵🎶]/gu
/** things that are heard, not said */
const SOUND = '音|声|笑|笑い|笑う|泣く|拍手|歓声|音楽|曲|歌|BGM|ＢＧＭ|SE|息|咳|悲鳴|チャイム|ノック|ベル|いびき|沈黙|無音'
const SOUND_GROUP = new RegExp(`[（(［\\[【][^（）()［］\\[\\]【】]*(?:${SOUND})[）)］\\]】]`, 'g')
const EN_SOUND_GROUP = /\[[^\]\n]*\]|\((?:[^)\n]*\b(?:music|applause|laugh(?:s|ing|ter)?|sigh(?:s|ing)?|gasps?|chuckles?|sobbing|door|footsteps|cheering|screams?|coughs?|bell|phone)\b[^)\n]*)\)/gi

function cleanLine(raw: string): string {
  let s = raw.replace(INVISIBLE, '').replace(/[\u3000\t\u00a0]/g, ' ').trim()
  // reading in brackets right after kanji: 蘇我(そが) → 蘇我
  s = s.replace(/([一-龯々])[（(][ぁ-ゖァ-ヺー・ ]{1,12}[）)]/g, '$1')
  s = s.replace(SOUND_GROUP, '').replace(EN_SOUND_GROUP, '')
  s = s.replace(/^(?:[-–—―‐]+|>{2,}|≫+)\s*/, '')
  // （太郎） or (先生)： or 【母】 at the start is who speaks; alone on the line it is a sound or a caption
  s = s.trim().replace(/^(?:[（(［\[【][^（）()［］\[\]【】。、！？!?…]{1,16}[）)］\]】]\s*[:：]?\s*)+/, '')
  // a whole line in brackets with a sentence in it is somebody thinking aloud
  s = s.replace(/^[（(]([^（）()]+)[）)]$/, '$1')
  // 太郎：… and TARO: …
  s = s.replace(new RegExp(`^[${JA}A-Za-z・ ]{1,10}：\\s*(?=\\S)`), '')
  s = s.replace(new RegExp(`^[${JA}・]{1,8}:\\s*(?=\\S)`), '')
  s = s.replace(/^[A-Z][A-Z .'-]{1,20}:\s+(?=\S)/, '')
  // 雨《あめ》: a reading in the style of Aozora Bunko, not part of the line
  s = s.replace(/([\u3400-\u9fff々〆ヶ])《[ぁ-ゖァ-ヺー]+》/gu, '$1')
  s = s.replace(MUSIC, ' ').replace(/[➡→⇒]\s*$/u, '').replace(/[《》〈〉｟｠⟪⟫≪≫]/g, '')
  return s.replace(/ {2,}/g, ' ').trim()
}

/** '' when nothing is spoken in the text. */
export function cleanCueText(raw: string): string {
  const lines = stripTags(raw).split(/\r\n|\n|\r/).map(cleanLine).filter(Boolean)
  const text = lines.join('\n')
  // only punctuation left
  return /[\p{L}\p{N}]/u.test(text) ? text : ''
}

export function guessLang(texts: Iterable<string>): string {
  let kana = 0
  let hangul = 0
  let han = 0
  let latin = 0
  let words = 0
  let other = 0
  let seen = 0
  for (const t of texts) {
    kana += (t.match(/[ぁ-ゖァ-ヺ]/g) ?? []).length
    hangul += (t.match(/[가-힣]/g) ?? []).length
    han += (t.match(/[一-龯]/g) ?? []).length
    latin += (t.match(/[A-Za-z]/g) ?? []).length
    other += (t.match(/[\u00c0-\u024f\u0370-\u05ff\u0600-\u06ff\u0e00-\u0e7f]/g) ?? []).length
    words += (t.match(/\b(?:the|you|is|and|to|it|what|that|of|i'm|don't)\b/gi) ?? []).length
    if (++seen > 400) break
  }
  const all = kana + hangul + han + latin + other
  if (!all) return 'und'
  // a line of katakana in an English file does not make it Japanese
  if (kana / all > 0.1) return 'ja'
  if (hangul / all > 0.3) return 'ko'
  if (han / all > 0.4) return 'zh'
  if (latin / all > 0.8 && other / all < 0.02 && words > latin / 200) return 'en'
  return 'und'
}

const LANG_NAMES: Record<string, string> = {
  jpn: 'ja', jp: 'ja', japanese: 'ja', eng: 'en', english: 'en', spa: 'es', spanish: 'es', chi: 'zh', zho: 'zh', chinese: 'zh',
  kor: 'ko', korean: 'ko', fre: 'fr', fra: 'fr', french: 'fr', ger: 'de', deu: 'de', german: 'de', ita: 'it', por: 'pt', rus: 'ru',
}
/** 'jpn', 'ja_JP', 'Japanese' → 'ja' / 'ja-JP'; undefined when it isn't a language. */
export function normaliseLang(tag: string | undefined): string | undefined {
  if (!tag) return undefined
  const t = tag.trim().replace(/_/g, '-').toLowerCase()
  if (LANG_NAMES[t]) return LANG_NAMES[t]
  const m = /^([a-z]{2,3})(?:-([a-z]{4}))?(?:-([a-z]{2}|\d{3}))?$/.exec(t)
  if (!m || t === 'und') return undefined
  if (m[1].length === 3 && !m[2] && !m[3]) return LANG_NAMES[m[1]] ?? (['yue', 'fil', 'mul'].includes(m[1]) ? m[1] : undefined)
  try {
    return new Intl.Locale(t).toString()
  } catch {
    return undefined
  }
}

const NOT_LANGS = new Set(['cc', 'sdh', 'hi', 'forced', 'default', 'full', 'dub', 'sub', 'subs'])
/** Language in a sidecar's suffix: 'name.ja.forced' with base 'name' → 'ja'. */
export function langFromFilename(stem: string, base = ''): string | undefined {
  const tail = base && stem.toLowerCase().startsWith(base.toLowerCase()) ? stem.slice(base.length) : stem.includes('.') ? stem.slice(stem.indexOf('.')) : ''
  for (const part of tail.split(/[.\s[\]()]+/).reverse()) {
    if (!part || NOT_LANGS.has(part.toLowerCase())) continue
    const lang = normaliseLang(part)
    if (lang) return lang
  }
  return undefined
}

let names: Intl.DisplayNames | undefined
export function langLabel(lang: string): string {
  if (lang === 'und') return 'Unknown language'
  try {
    names ??= new Intl.DisplayNames(['en'], { type: 'language' })
    return names.of(lang) ?? lang
  } catch {
    return lang
  }
}
