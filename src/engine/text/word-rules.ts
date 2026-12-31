/** What the word cutter's dictionary (IPADIC) doesn't know or gets wrong, as lists: everyday slang, and which word or reading
 *  the same characters can hardly be in a place. Used by lattice.ts. Every rule comes from sentences that were cut wrong. */

/** Slang and newer words: word, reading if it has kanji. The headings say how they inflect. */
const list = (s: string): [word: string, kana: string][] => s.trim().split(/\s+/).map((e) => { const [w, k = w] = e.split(':'); return [w, k] })
export const SLANG: Record<string, [word: string, kana: string][]> = {
  // like 高い
  高い: list(`うざい うざったい きもい きしょい えぐい えげつない ださい だるい しょぼい せこい ちょろい しんどい やばい えろい ぐろい ごつい でかい ちっこい ちっちゃい あざとい うさんくさい めんどい むずい はずい きまずい なつい
    素晴しい:すばらしい 可愛いらしい:かわいいらしい 気持ち悪い:きもちわるい 気持ちいい:きもちいい 気持ち良い:きもちいい 胡散臭い:うさんくさい 面倒臭い:めんどうくさい 面倒くさい:めんどうくさい めんどくさい 目新しい:めあたらしい`),
  取る: list(`事故る:じこる ググる:ぐぐる サボる:さぼる ミスる:みする パクる:ぱくる ビビる:びびる キョドる:きょどる ディスる:でぃする バズる:ばずる ダブる:だぶる ハモる:はもる テンパる:てんぱる 解かる:わかる 判かる:わかる 愚痴る:ぐちる 告る:こくる 思い留まる:おもいとどまる 籠もる:こもる トチる:とちる ぼこる ちくる`),
  食べる: list(`ばっくれる 訊ける:きける ばてる ばれる もてる きれる はげる ばける いじける こじらせる 拗らせる:こじらせる しらける とぼける`),
  買う: list('向う:むかう'),
  話す: list('ぶっ放す:ぶっぱなす ぶっ飛ばす:ぶっとばす ぶっ殺す:ぶっころす ぶっ壊す:ぶっこわす ぶちかます'),
  読む: list('泣きやむ:なきやむ'),
  /** words that never change */
  たぶん: list('数多く:かずおおく 手当たり次第:てあたりしだい 片っ端から:かたっぱしから'),
  学生: list('片っ方:かたっぽう お終い:おしまい'),
}

/** More unlikely by this much: about 700 are a factor of e. Nothing is ruled out, so a text that can't be cut any other way still is. */
export const NEVER = 9000
/** What a reading costs that doesn't fit its place. */
export const UNFIT = 6000
const RARE = 4000

export interface WordRule {
  /** the characters in the text */
  text: string
  /** which of the words that are written like this: by dictionary form, reading, or part of speech */
  word?: string; kana?: RegExp; pos?: RegExp
  /** in front of it, and after it; both have to fit */
  before?: RegExp; after?: RegExp
  /** and this must not be in front of it, or after it */
  notBefore?: RegExp; notAfter?: RegExp
  /** how much more unlikely that makes the word */
  cost?: number
  /** or: how it is read there. The other readings stay possible, for when the sound says so */
  read?: string
}
/** The end of a word, or of what is said */
const END = /^($|[。、．，!！?？…・」』）)\s~〜ー♪]|よ(?!う)|ね(?![えぇばー])|な(?![いかくきけさがんお])|って|と)/
const PARTICLE = /^[がをはもにでとへやだ、。!！?？\s]|^$|^(です|から|まで|より|じゃ|なら|って|さえ|だけ|しか)/
const KANA_BEFORE = /(^|[^\p{Script=Han}々\p{N}])$/u

export const RULES: WordRule[] = [
  // --- which word it is ---
  // 学校に行って is going; only something that is を行って is carried out
  { text: '行っ', word: '行う', notBefore: /を[^、。]{0,8}$/, notAfter: /^た[^、。]{0,5}(実験|調査|研究|手術|試合|会|活動|攻撃|検査|行為|演説|工事|作業|取引)/, cost: NEVER },
  { text: '行っ', word: '行く', before: /(式|会|活動|調査|実験|手術|作業|研究|検査|試合|計画|訓練|攻撃|操作|処理|運動|試験|改革|授業|治療)を$/, cost: NEVER },
  // いいじゃん is good, いいます is saying
  { text: 'いい', word: 'いう', notAfter: /^(ま[すしせ]|た[いくか]|なさ|なが|つつ|すぎ|過ぎ|か[けた]|かえ|出|だ[しすさ]|合|あ[いうえっ]|切|き[らりるれっ]|付|つ[けた]|放|はな|残|のこ|張|は[らりるれっ]|当|あて|返|そび|や[がす]|方|分|わけ|訳|ふら|くる|に[いくき]|もら)/, cost: NEVER },
  // 雨が降りました falls; 駅で降りました gets off
  { text: '降り', word: '降りる', before: /(雨|雪|みぞれ|雹|ひょう|あられ|霜|灰|槍)(が|は|も|の|まで|さえ|など)?[^、。が]{0,5}$/, cost: NEVER },
  { text: '恋し', word: '恋しい', after: /^(て|た|ちゃ|な[いかく]|ま[すしせ]|合|あっ|続|始)/, cost: NEVER },
  { text: '来る', word: '来る', kana: /^きたる/, notAfter: /^([0-9０-９一二三四五六七八九十]|べき)/, cost: NEVER },
  { text: '来る', word: '来たる', cost: NEVER },
  // おいで is no form of 置く, that would be おいて
  { text: 'おい', word: 'おく', after: /^で/, cost: NEVER },
  { text: 'い', word: 'いる', after: /^ただ([いかきくこ]|け(ます|ませ|まし|れば|る|た|な[いかけ]))/, notAfter: /^ただけ(で|だ|な[のん])/, cost: NEVER },
  { text: 'いるか', pos: /名詞/, before: /[がはもてで]$/, cost: NEVER },
  { text: 'いぬ', word: 'いぬ', pos: /動詞/, cost: NEVER },
  { text: 'いん', word: 'いぬ', cost: NEVER },
  { text: 'い', word: 'いる', before: /[\p{Script=Han}\p{Script=Katakana}]$/u, after: /^($|[。、!！?？\s]|よ|ね|な|わ|の|ん)/, cost: RARE },
  { text: 'すげ', word: 'すげる', notBefore: /を$/, cost: RARE },
  { text: 'しい', word: 'しいる', notBefore: /を$/, cost: RARE },
  { text: 'ばっ', word: 'ばる', notBefore: /を$/, cost: RARE },
  { text: 'いづ', cost: RARE },
  // 言いやがった is 言う with やがる
  { text: 'いやがっ', word: 'いやがる', before: /言$/, cost: NEVER },
  { text: 'いやがる', word: 'いやがる', before: /言$/, cost: NEVER },
  { text: 'いやがれ', before: /言$/, cost: NEVER },

  // --- how it is read ---
  { text: '他', read: 'ほか', after: /^(に|の|は|も|で|と|を|が|から|より|なら|、|。|$)/ },
  { text: '他の', read: 'ほかの' },
  { text: '間', read: 'あいだ', before: /(の|長い|短い|[^っ][るたう]|ない|その|この|あの)$/, notBefore: /(いつの|つかの|束の|床の|茶の|居の|あっという|と言う|という|見る|知らぬ|知らない|見ない|瞬く|またたく|居ぬ)$/ },
  { text: '金', read: 'かね', before: KANA_BEFORE, after: /^(を|が|は|も|に|で|なら|だ|じゃ|さえ|しか|ばかり)/, notBefore: /(メダル|純度|銀|銅)[^、。]{0,3}$/ },
  { text: '奴', read: 'やつ' },
  { text: '通り', read: 'とおり', before: /(番|[ァ-ヶーA-Za-z]|の|この|[るたい])$/ },
  { text: '角', read: 'かど', before: KANA_BEFORE, after: /^(を(曲|右|左)|で|に|から|の(店|家|所|とこ|本|パン|喫|コン|タバ|花|向))/ },
  { text: '実', read: 'じつ', before: KANA_BEFORE, after: /^(は|に|の(父|母|親|兄|弟|姉|妹|娘|息子|子|ところ|とこ)|を(言|い[うえい]))/, notAfter: /^に(な|つ|栄)/ },
  { text: '風', read: 'ふう', before: /([こそあど]んな|(と|って)?いう|と言う)$/, after: /^(に|な|だ|の|で|じゃ)/ },
  { text: '大勢', read: 'おおぜい', notAfter: /^(を占|が決|に影響|は決)/ },
  { text: '身体', read: 'からだ', before: KANA_BEFORE, after: PARTICLE, notAfter: /^の(自由|安全|機能|発達|一部)/ },
  { text: '夜中', read: 'よなか' },
  { text: '火傷', read: 'やけど' },
  { text: '年', read: 'ねん', before: KANA_BEFORE, after: /^に[0-9０-９一二三四五六七八九十何数]/ },
  { text: '辺', read: 'へん', before: /[こそあど]の$/ },
  { text: '上', read: 'うえ', before: /(^|一番|の|[るた]|すぐ|、)$/, after: PARTICLE },
  { text: '後', read: 'あと', before: /(^|[のただるに、。\s])$/, after: /^($|[、。をがはもで]|に(し|な|付|つ|続)|の(こと|祭)|から)/, notBefore: /(その|この)$/ },
  { text: '方', read: 'かた', before: /(あの|男の|女の|年配の|担当の|家族の)$/, notAfter: /^(が(いい|良|よ|ま|マ|楽|早|速|安|高)|へ)/ },
  { text: '方', read: 'かた', before: /(れる|さる|る|た)$/, after: /^(は(どうぞ|[、。]|い)|々|がた|達|たち)/ },
  { text: '抱い', read: 'いだい', before: /(夢|希望|疑い|疑問|興味|妄想|感情|感|心|恐怖|不安|憧れ|好意|幻想|恨み|怒り|関心|印象|イメージ|志)[をは]$/ },
  { text: '頃', read: 'ごろ', before: /(いつ|今|[0-9０-９一二三四五六七八九十何][時日月年])$/ },
  { text: '今', read: 'いま', before: KANA_BEFORE, notAfter: /^(シーズン|大会|場所|世紀|学期|年度|季|国会|夏|冬|春|秋|朝|夜|日|晩|週|月|年|度|回|後|宵|更)/ },
  { text: '弾', read: 'たま', before: KANA_BEFORE, after: PARTICLE },
]
/** Verbs and adjectives that IPADIC reads in an old or rare way: how they are read, in every form. */
export const READ_AS: Record<string, string> = { 預ける: 'あずける', 預かる: 'あずかる', 歪む: 'ゆがむ', 手強い: 'てごわい' }

/** 待て！ tells somebody to wait, and is not the beginning of "can wait". */
export const STANDS_ALONE = END
