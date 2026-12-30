/** Words that are mostly written in kana, or often enough, and what they then mean: by frequency alone なる would be 生る, "to bear fruit".
 *  Each is an entry of the dictionary under this spelling. */
const lines = (s: string): [string, string][] => s.trim().split(/\s+/).map((e) => e.split(':') as [string, string])

/** In kana these are hardly ever another word. */
const CLEAR = lines(`なる:成る いる:居る やる:遣る くれる:呉れる また:又 だれ:誰 とき:時 この:此の まま:儘 もの:物 きのう:昨日 きっと:屹度 そこ:其処 なか:中 こう:斯う ほう:方
  きみ:君 いくら:幾ら たとえ:仮令 すき:好き そら:空 いち:一 いい:良い`)
/** These have rivals that are written in kana as well, so the entry says that it is a guess. */
const LIKELY = lines(`もつ:持つ まつ:待つ きく:聞く はなす:話す よむ:読む かく:書く すむ:住む たつ:立つ あう:会う つく:着く なおす:直す しめる:閉める かえる:帰る かえす:返す のる:乗る はく:履く
  おす:押す さす:指す おこる:怒る のぼる:登る こたえる:答える なくす:無くす なくなる:無くなる かた:方 あつい:暑い あたたかい:暖かい やさしい:優しい`)

const MEANT = new Map([...CLEAR, ...LIKELY].map(([kana, word]) => [kana, word]))
const RIVALS = new Set(LIKELY.map(([kana]) => kana))
/** The usual spelling with kanji of a word written in hiragana. `sure`: it is hardly ever another one. */
export const meantBy = (kana: string): { word: string; sure: boolean } | undefined => {
  const word = MEANT.get(kana)
  return word === undefined ? undefined : { word, sure: !RIVALS.has(kana) }
}
export const KANA_WORDS = [...MEANT]

/** So much more frequent than others that sound the same that the kana mean these, though the ranks are close. */
export const OBVIOUS = new Set(['見る', '今', '事', '寝る'])

/** Everyday words that the word list lacks: surface, kind, accent, meaning. */
export const OWN_WORDS = [
  ['あれ', 'n', '0', 'that, that one (over there); that time, that person'],
  ['いいえ', 'o', '3', 'no; not at all, you’re welcome'],
  ['かっこいい', 'a', '4', 'cool, good-looking, stylish'],
] as const
/** さん after a name is no number; it isn't in the word list, so that is better left to added dictionaries. */
export const isSuffix = (surface: string, pos?: string): boolean => surface === 'さん' && pos === '名詞'
