/** Finds the show, the season and the episode in the name of a video, and tells how well something on Jimaku fits it. */
export interface VideoName { title: string; season?: number; episode?: number }

const MEDIA = /\.(mkv|mp4|m4v|mov|webm|avi|ts|m2ts|wmv|flv|mpg|mpeg|ogm|mp3|m4a|flac|ogg|opus|wav|srt|ass|ssa|vtt|zip|7z|rar)$/i
/** Show - 02.ja[cc].srt */
const LANGUAGE = /(?:\.(?:ja|jpn?|ja-jp|en|eng|cc|sdh|forced|default)(?:\[[^\]]*\])?)+$/i
/** From here on, a file name is about the file and not about the show. */
const TECH = /\b(?:2160p|1440p|1080[pi]|720p|576p|540p|480p|4k|uhd|hdtv|web-?dl|web-?rip|web|blu-?ray|bd(?:rip|remux|mv)?|dvd(?:rip)?|remux|x26[45]|h\.?26[45]|hevc|avc|av1|10-?bit|8-?bit|aac|flac|opus|ddp?\d|dts|dual[ .-]audio|multi[ .-]?subs?|complete|batch|uncensored)\b.*$/i
const KANJI = '〇一二三四五六七八九'
const DIGITS = '[0-9]{1,4}|[一二三四五六七八九十]{1,3}'

/** 12, or 十二 */
function number(s: string): number {
  if (/^\d+$/.test(s)) return Number(s)
  const [tens, ones] = s.includes('十') ? s.split('十') : ['', s]
  return (s.includes('十') ? (tens ? KANJI.indexOf(tens) : 1) * 10 : 0) + (ones ? KANJI.indexOf(ones) : 0)
}

const EPISODE: RegExp[] = [
  /\bS(\d{1,2})[ ._-]*E(?:P)?(\d{1,4})/i,
  /\b(\d{1,2})x(\d{2,3})\b/,
  new RegExp(`第()(${DIGITS})[話回夜集]`),
  /()#\s*(\d{1,4})\b/,
  /\b()(?:episode|ep)[ ._-]*(\d{1,4})\b/i,
  /\b()E(\d{2,4})\b/,
  /\s-\s+()(\d{1,4})(?:v\d)?(?=\s*(?:$|[-\[(]|\s))/,
  /(?:^|\s)()(?!(?:19|20)\d\d\s*$)(\d{2,4})(?:v\d)?\s*$/,
  /^()(\d{1,3})(?:v\d)?(?=\s*(?:$|[-.]\s))/,
]
const SEASON: RegExp[] = [
  /\b(\d{1,2})(?:st|nd|rd|th)[ .]+season\b/i, /\bseason[ .]*(\d{1,2})\b/i, /\bS(\d{1,2})\b(?!\w)/i, new RegExp(`第(${DIGITS})(?:期|シーズン|シリーズ)`), /シーズン\s*(\d{1,2})/,
]
const tidy = (s: string): string => s.replace(/[\s\-–—_|:：・,.、]+$/u, '').replace(/^[\s\-–—_|:：・,.、]+/u, '').replace(/\s{2,}/g, ' ').trim()

function season(s: string): { rest: string; season?: number } {
  for (const re of SEASON) {
    const m = re.exec(s)
    if (m) return { rest: tidy(s.slice(0, m.index)) || tidy(s.replace(re, ' ')), season: number(m[1]) }
  }
  return { rest: tidy(s) }
}

/** What one name says, whether of a file, of a folder or of a video on YouTube. */
export function parseName(raw: string): VideoName {
  let s = raw.normalize('NFKC').replace(MEDIA, '').replace(LANGUAGE, '')
  // Show.Name.S01E02.1080p: the dots are spaces
  if (!/\s/.test(s)) s = s.replace(/[._]+/g, ' ')
  s = s.replace(/_/g, ' ')
  // 「…」 is often the show itself, so only its marks go; other brackets hold the group, the quality and so on
  const bare = tidy(s.replace(/\[[^\]]*\]|【[^】]*】|\([^)]*\)|\{[^}]*\}/g, (all) => (EPISODE.slice(0, 5).some((re) => re.test(all)) ? all.slice(1, -1) : ' ')))
  s = bare || tidy(s.replace(/[[\]【】(){}]/g, ' '))
  const cut = tidy(s.replace(TECH, ''))
  s = cut || s
  for (const re of EPISODE) {
    const m = re.exec(s)
    if (!m) continue
    const before = tidy(s.slice(0, m.index))
    const after = tidy(s.slice(m.index + m[0].length))
    const own = season(before || (re === EPISODE[8] ? '' : after))
    const no = m[1] ? Number(m[1]) : own.season
    return { title: own.rest.replace(/[「」『』]/g, ' ').replace(/\s+/g, ' ').trim(), ...(no !== undefined ? { season: no } : {}), episode: number(m[2]) }
  }
  const own = season(s)
  return { title: own.rest.replace(/[「」『』]/g, ' ').replace(/\s+/g, ' ').trim(), ...(own.season !== undefined ? { season: own.season } : {}) }
}

/** A file is often only called "05.mkv"; then its folders tell the rest. */
export function parsePath(path: string): VideoName {
  const parts = path.split(/[\\/]/).filter(Boolean)
  const own = parseName(parts.pop() ?? '')
  const folder = parts.pop()
  if (!folder) return own
  const inside = parseName(folder)
  const plain = !/\p{L}/u.test(own.title)
  // ".../Show/Season 2/05.mkv"
  const isSeason = /^\s*(?:season\s*\d+|s\d+|第.+(?:期|シーズン)|シーズン\s*\d+|specials?)\s*$/i.test(folder.normalize('NFKC'))
  const no = own.season ?? inside.season
  const show = isSeason ? parseName(parts.pop() ?? '').title : inside.title
  return { ...own, title: plain ? show || own.title : own.title, ...(no !== undefined ? { season: no } : {}) }
}

/** Only what can be compared: no spaces, signs or capitals. */
const plain = (s: string): string => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
const pairs = (s: string): string[] => Array.from({ length: Math.max(0, s.length - 1) }, (_, i) => s.slice(i, i + 2))

/** How alike two titles are, 0 to 1. */
export function alike(a: string, b: string): number {
  const [x, y] = [plain(a), plain(b)]
  if (!x || !y) return 0
  if (x === y) return 1
  const left = pairs(y)
  const all = pairs(x)
  let both = 0
  for (const p of all) { const i = left.indexOf(p); if (i >= 0) { both++; left.splice(i, 1) } }
  const dice = (2 * both) / Math.max(1, x.length + y.length - 2)
  const [short, long] = x.length < y.length ? [x, y] : [y, x]
  // "Frieren" for "Frieren: Beyond Journey's End"
  return long.startsWith(short) && short.length >= 3 ? Math.max(dice, 0.7 + 0.25 * (short.length / long.length)) : dice
}

/** The season that a title is about: "… 2nd Season", "… 第2期", "… II", "… 2". */
export function titleSeason(title: string): { rest: string; season?: number } {
  const s = title.normalize('NFKC').trim()
  const said = season(s)
  if (said.season !== undefined) return said
  const end = /^(.*\S)\s+(II|III|IV|[2-9])$/.exec(s)
  return end ? { rest: end[1], season: ({ II: 2, III: 3, IV: 4 } as Record<string, number>)[end[2]] ?? Number(end[2]) } : { rest: s }
}

/** 0 to about 1.1: how well an entry fits, by any of its names. */
export function fit(want: { titles: string[]; season?: number }, names: string[]): number {
  let best = 0
  let no: number | undefined
  for (const name of names) {
    const own = titleSeason(name)
    no ??= own.season
    for (const t of want.titles) best = Math.max(best, alike(t, name), alike(titleSeason(t).rest, own.rest))
  }
  const season = want.season ?? want.titles.map((t) => titleSeason(t).season).find((n) => n !== undefined) ?? 1
  // On Jimaku each season of an anime is an entry of its own.
  return best + ((no ?? 1) === season ? 0.05 : -0.25)
}

const SOURCES: [string, RegExp][] = [
  ['bd', /\b(?:bd|blu-?ray|bdrip|bdremux|remux)\b/i], ['netflix', /\b(?:nf|netflix)\b/i], ['amazon', /\b(?:amzn|amazon)\b/i], ['web', /\b(?:web|web-?dl|web-?rip|cr|crunchyroll|abema|u-next|unext|hulu|dsnp|disney)\b/i], ['tv', /\b(?:tv|hdtv|mx|at-x|bs11|tokyo mx)\b/i],
]
const group = (s: string): string => plain(/^\s*\[([^\]]+)\]/.exec(s)?.[1] ?? /-([A-Za-z0-9]+)(?:\.\w{2,4})?$/.exec(s)?.[1] ?? '')

/** Which of the files for an episode to offer first: Japanese ones, and those made for the same release, whose timing fits. */
export function fileRank(name: string, video: string): number {
  const s = name.replace(/[._]/g, ' ')
  let n = 0
  if (/\b(?:ja|jp|jpn|japanese)\b|日本語/i.test(s)) n += 3
  if (/\b(?:en|eng|english|chs|cht|sc|tc|zh|chi|kor?|spa|fre|ger|por)\b|简体|繁體|繁体|中文/i.test(s) && !/\b(?:ja|jp|jpn|japanese)\b|日本語/i.test(s)) n -= 6
  const own = group(video)
  if (own.length > 1 && plain(name).includes(own)) n += 4
  const v = video.replace(/[._]/g, ' ')
  for (const [, re] of SOURCES) if (re.test(v) && re.test(s)) n += 2
  if (/\.(zip)$/i.test(name)) n -= 1
  if (/\b(?:forced|signs?|songs?|commentary)\b/i.test(s)) n -= 4
  return n
}
