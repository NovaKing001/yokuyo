/** What the word cutter's dictionary (IPADIC) doesn't know or gets wrong, as lists: everyday slang, and which word or reading
 *  the same characters can hardly be in a place. Used by lattice.ts. Every rule comes from sentences that were cut wrong. */

/** Slang and newer words: word, reading if it has kanji. The headings say how they inflect. */
const list = (s: string): [word: string, kana: string][] => s.trim().split(/\s+/).map((e) => { const [w, k = w] = e.split(':'); return [w, k] })
export const SLANG: Record<string, [word: string, kana: string][]> = {
  高い: list(`うざい うざったい きもい きしょい えぐい えげつない ださい だるい しょぼい せこい ちょろい しんどい やばい えろい ぐろい ごつい でかい ちっこい ちっちゃい あざとい うさんくさい めんどい むずい はずい きまずい なつい
    怠い:だるい 素晴しい:すばらしい 可愛いらしい:かわいいらしい 気持ち悪い:きもちわるい 気持ちいい:きもちいい 気持ち良い:きもちいい 胡散臭い:うさんくさい 面倒臭い:めんどうくさい 面倒くさい:めんどうくさい めんどくさい 目新しい:めあたらしい`),
  取る: list(`労る:いたわる 事故る:じこる ググる:ぐぐる サボる:さぼる ミスる:みする パクる:ぱくる ビビる:びびる キョドる:きょどる ディスる:でぃする バズる:ばずる ダブる:だぶる ハモる:はもる テンパる:てんぱる 解かる:わかる 判かる:わかる 愚痴る:ぐちる 告る:こくる 思い留まる:おもいとどまる 籠もる:こもる トチる:とちる ぼこる ちくる`),
  食べる: list(`ばっくれる 訊ける:きける ばてる ばれる もてる きれる はげる ばける いじける こじらせる 拗らせる:こじらせる しらける とぼける なくせる`),
  買う: list('向う:むかう 彷徨う:さまよう'),
  話す: list('ぶっ放す:ぶっぱなす ぶっ飛ばす:ぶっとばす ぶっ殺す:ぶっころす ぶっ壊す:ぶっこわす ぶちかます なくす'),
  読む: list('泣きやむ:なきやむ'),
  /** words that never change */
  たぶん: list('ちげえ ちげぇ ちげー 数多く:かずおおく 手当たり次第:てあたりしだい 片っ端から:かたっぱしから'),
  学生: list('片っ方:かたっぽう お終い:おしまい'),
}

/** Everyday words that IPADIC lacks and would cut into characters with a reading each: 試着 is no 試 and 着. They never begin inside a run of kanji or a number, for 今日中 has no 日中. */
export const WHOLE: { nouns: [word: string, kana: string][]; adverbs: [word: string, kana: string][] } = {
  nouns: list(`
    試着:しちゃく あなた方:あなたがた 貴方方:あなたがた 未満:みまん 風呂場:ふろば 風邪薬:かぜぐすり 牛丼:ぎゅうどん 日中:にっちゅう 一日中:いちにちじゅう 今日中:きょうじゅう 明日中:あしたじゅう 一晩中:ひとばんじゅう 日当たり:ひあたり 八つ当たり:やつあたり 他人事:ひとごと
    焼芋:やきいも 日本刀:にほんとう 両岸:りょうがん 下唇:したくちびる 留置場:りゅうちじょう 健診:けんしん 加圧:かあつ 魚群:ぎょぐん 羊肉:ようにく 配球:はいきゅう 走塁:そうるい 棋院:きいん 武勇:ぶゆう 亡夫:ぼうふ
    夕霧:ゆうぎり 邸内:ていない 筐体:きょうたい 卵管:らんかん 閾値:しきいち 灌漑:かんがい 鍼灸:しんきゅう 豊胸:ほうきょう 小羊:こひつじ 頬っぺた:ほっぺた 私文書:しぶんしょ 引揚者:ひきあげしゃ 煌びやか:きらびやか 頑な:かたくな 気障:きざ 下手投げ:したてなげ 上手投げ:うわてなげ 二本立て:にほんだて
    一部屋:ひとへや 二部屋:ふたへや 一塊:ひとかたまり 二塊:ふたかたまり 一匙:ひとさじ 二匙:ふたさじ 一鍋:ひとなべ 二鍋:ふたなべ 一房:ひとふさ 二房:ふたふさ 一勝負:ひとしょうぶ 一仕事:ひとしごと 一工夫:ひとくふう 一吹き:ひとふき`),
  adverbs: list('何時も:いつも 何時でも:いつでも 何にも:なんにも 苛々:いらいら 中中:なかなか 如何に:いかに 未だしも:まだしも 所謂:いわゆる'),
}

/** More unlikely by this much: about 700 are a factor of e. Nothing is ruled out, so a text that can't be cut any other way still is. */
export const NEVER = 9000
/** What a reading costs that doesn't fit its place. */
export const UNFIT = 6000
const RARE = 4000

/** Endings that run together when people talk, which IPADIC lacks: surface, dictionary form, what it follows on like, what it goes on like. */
export const RUN_TOGETHER: [surface: string, word: string, start: string, end: string][] = [
  ...(['て', 'で'] as const).flatMap((t): [string, string, string, string][] => [
    [`${t}く`, `${t}く`, 'てる', '行く'], [`${t}け`, `${t}く`, 'てる', '行け'], [`${t}こ`, `${t}く`, 'てる', '行こ'], [`${t}きゃ`, `${t}く`, 'てる', '行きゃ'], [`${t}っ`, `${t}く`, 'てる', '行っ'],
    [`${t}ける`, `${t}く`, 'てる', '食べる'], [`${t}らん`, `${t}る`, 'てる', '知ら'], [`${t}られ`, `${t}る`, 'てる', '食べ']]),
  ...(['ちゃ', 'じゃ'] as const).flatMap((t): [string, string, string, string][] => [[`${t}え`, `${t}う`, 'てる', '買え'], [`${t}お`, `${t}う`, 'てる', '買お'], [`${t}っ`, `${t}う`, 'てる', '買っ'], [`${t}う`, `${t}う`, 'てる', '買う']]),
  // 言いやがった
  ...([['やがる', '取る'], ['やがっ', '取っ'], ['やがれ', '取れ']] as const).map(([w, end]): [string, string, string, string] => [w, 'やがる', '始める', end]),
]
/** What stands before them: a verb in the form that て follows */
export const TE_FOLLOWS = /([っいし]|[えけせてねべめれげぜで]|[きちにみりびじ]|[見寝出着来得経])$/
/** and what stands before やがる: any verb as in 言い, 食べ and 見 */
export const YAGARU_FOLLOWS = /[いきぎしちにびみりえけげせてでねべめれ見出来着寝得じぜ]$/
export const DE_FOLLOWS = /[んい]$/

export interface WordRule {
  /** the characters in the text */
  text: string
  /** which of the words that are written like this: by dictionary form, reading, or part of speech with its first detail */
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
/** What makes a word with the 中 in front of it: 今日中学校に is about a 中学校. Not 一日中立っていた, 一日中外に or 今日中間に合う, though 中立, 中外 and 中間 are words. */
const MIDDLE = /^(国|村|学(?![んびぶべぼ])|止(?![まめむ])|間(?!に合)|断(?![っちらりるれわ])|流(?![しさすせれ])|心(?=[部人的地街])|立(?=[的国])|小(?=企)|[庭華継央級東毒古退傷略年旬秋身途盤核堅枢性米部卒尉佐世]|高(?![いくかけ])|[山川田野島嶋西谷井原尾沢本町森](さん|くん|君|ちゃん|先生|様|氏))/u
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
  { text: '降り', word: '降る', notBefore: /(雨|雪|みぞれ|雹|ひょう|あられ|霜|灰|槍)(が|は|も|の|まで|さえ|など)?[^、。]{0,6}$/, after: /^(た[くい]|と[いけ]|てん|ま[すしせ]|なさ|すぎ|過ぎ|そう|なが|やが|口|る|ら)/, cost: NEVER },
  { text: 'てん', word: 'てる', after: /^(の|だ|じゃ|で)/, before: TE_FOLLOWS, cost: -5000 },
  { text: 'でん', word: 'でる', after: /^(の|だ|じゃ|で)/, before: DE_FOLLOWS, cost: -5000 },
  { text: '足り', word: '足る', cost: NEVER },
  { text: '頼ん', word: '頼る', cost: NEVER },
  { text: '運', pos: /名詞/, after: /^ん[でだ]/, cost: NEVER },
  { text: '追って', before: /を[^、。]{0,3}$/, cost: NEVER },
  { text: 'ちゃう', pos: /,自立/, before: /[っいし]$/, cost: NEVER },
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

  { text: 'いい', word: 'いく', cost: NEVER },
  { text: 'いん', word: 'いむ', cost: NEVER },
  { text: '向い', word: '向う', cost: NEVER },
  { text: 'どうし', before: /./, after: /^ろ/, cost: NEVER },
  { text: 'どうし', after: /^ろ/, cost: NEVER },
  { text: 'いってん', after: /^(じゃ|だ|の)/, cost: NEVER },
  // 放っておく is 放る, to leave alone, and not 放つ
  { text: '放っ', word: '放つ', after: /^と[いけくか]|^てお/, cost: NEVER },
  // 食べてください and 見てくる, not 食べて(い)く
  { text: 'てく', word: 'てく', after: /^[だるれらりろ]/, cost: NEVER },
  { text: 'でく', word: 'でく', after: /^[だるれらりろ]/, cost: NEVER },
  { text: 'い', word: 'いる', after: /^つ(?!い|づ)/, cost: NEVER },
  // 泣いてる and 死んでた in kana
  { text: 'ない', pos: /形容詞|助動詞/, after: /^(て[るたいな]|た|ちゃ)/, cost: NEVER },
  { text: 'しん', pos: /名詞/, after: /^で(た|る|い|し|な|ん|ろ)/, cost: NEVER },
  { text: 'もうし', word: 'もうす', after: /^(て(な|る|た|い)|ま[っう])/, cost: NEVER },
  { text: '勝っ', word: '勝る', cost: NEVER },
  { text: '疑っ', word: '疑る', cost: NEVER },
  // なれてきた is 慣れる, though なれた is mostly なる
  { text: 'なれ', word: 'なる', after: /^て(き|く|る|い|な)/, cost: NEVER },
  // つかれた is 疲れる, unless it is a lie or a ghost
  { text: 'つか', word: 'つく', after: /^れ(た|て|ちゃ|る|ま|な)/, notBefore: /を$|気が$|[霊魔物]に$/, cost: NEVER },
  { text: 'つかれ', word: 'つかれる', before: /を$|気が$|[霊魔物]に$/, cost: NEVER },
  { text: '見とる', word: '見とる', cost: NEVER },
  ...['見とっ', '見とら', '見とり', '見とろ'].map((text): WordRule => ({ text, word: '見とる', cost: NEVER })),
  // the second て of 待ってて, which is no 照る
  { text: 'てよ', word: 'てる', before: /[っんいし見寝着出来][てで]$/, cost: NEVER },
  { text: 'て', word: 'てる', before: /[っんいし見寝着出来][てで]$/, cost: NEVER },
  { text: 'ださい', before: /く$/, cost: NEVER },
  { text: 'とる', pos: /,自立/, before: /[見寝出来知っ]$/, cost: NEVER },

  // --- how it is read ---
  // the other day. このかん, "during this time", is mostly found in この間に
  { text: 'この間', read: 'このあいだ', notAfter: /^に(?!も?.{0,4}[行い]っ)/ },
  { text: '蓮', read: 'はす', notAfter: /^(さん|くん|君|ちゃん|様|先生|！|!|$)/ },
  // 一日中国にいた is about China, and 何時もう一度 about もう
  { text: '日中', after: /^国(?![交境])/, cost: NEVER },
  ...['一日中', '今日中', '明日中', '一晩中'].map((text): WordRule => ({ text, after: MIDDLE, cost: NEVER })),
  ...['何時も', '何時でも', '何にも'].map((text): WordRule => ({ text, after: /^う(?![なまるごたちれつわけっ])/, cost: NEVER })),
  // 悪化の一途をたどる
  { text: '一声', read: 'ひとこえ' },
  { text: '一目', read: 'ひとめ', notAfter: /^置/ },
  { text: '外', before: /[日晩]中$/, read: 'そと' },
  { text: '一途', before: /の$/, after: /^を(辿|たど)/, read: 'いっと' },
  // Everyday words for which IPADIC knows a rare reading as well, and prefers it
  ...list(`一途:いちず 疫病:えきびょう 大文字:おおもじ 花道:はなみち 鶏肉:とりにく 茄子:なす 小豆:あずき 山道:やまみち 竹林:ちくりん 谷底:たにぞこ 荘厳:そうごん 天王星:てんのうせい 敵国:てきこく 神輿:みこし
    高音:こうおん 高名:こうめい 完治:かんち 行き止まり:いきどまり 白鳥:はくちょう 白馬:はくば 白樺:しらかば 木の実:きのみ 緑色:みどりいろ 漏洩:ろうえい 面子:めんつ 馬主:うまぬし 臍:へそ 脛:すね 物心:ものごころ 内分泌:ないぶんぴ`)
    .map(([text, read]): WordRule => ({ text, read })),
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
  { text: '方', read: 'かた', before: /(れる|さる|る|た|ない)$/, after: /^(は(どうぞ|[、。]|い)|々|がた|達|たち)/ },
  { text: '抱い', read: 'いだい', before: /(夢|希望|疑い|疑問|興味|妄想|感情|感|心|恐怖|不安|憧れ|好意|幻想|恨み|怒り|関心|印象|イメージ|志|敵意|殺意|決意|好意)[をは]$/ },
  { text: '頃', read: 'ごろ', before: /(いつ|今|[0-9０-９一二三四五六七八九十何][時日月年])$/ },
  { text: '今', read: 'いま', before: KANA_BEFORE, notAfter: /^(シーズン|大会|場所|世紀|学期|年度|季|国会|夏|冬|春|秋|朝|夜|日|晩|週|月|年|度|回|後|宵|更)/ },
  { text: '出ろ', word: '出ろ', cost: NEVER },
  { text: '入り口', read: 'いりぐち' },
  { text: '種', read: 'しゅ', before: /ある$/, after: /^(の|独特|異様)/ },
  { text: '種', read: 'しゅ', before: /[こそ]の$/, after: /^の/ },
  { text: '御', read: 'お', after: /^(姉|兄|母|父|嬢|前|金|茶|酒|客|礼|願|腹|宅|家|手|陰)/ },
  { text: '辛い', read: 'からい', after: /^(カレー|ラーメン|スープ|ソース|鍋|料理|食べ|もの(が好|を食)|物(が好|を食)|味|の(が好|は苦手|が苦手|は好|は食))/ },
  { text: '辛い', read: 'からい', before: /(カレー|ラーメン|スープ|ソース|料理|味)[はがも](とても|すごく|ちょっと|少し|かなり)?$/ },
  { text: '弾', read: 'たま', before: KANA_BEFORE, after: PARTICLE },
]
/** Verbs and adjectives that IPADIC reads in an old or rare way: how they are read, in every form. */
export const READ_AS: Record<string, string> = { 預ける: 'あずける', 預かる: 'あずかる', 歪む: 'ゆがむ', 破れる: 'やぶれる', 放す: 'はなす', 剥がす: 'はがす', 汚す: 'よごす', 授ける: 'さずける', 蒸す: 'むす', 弄る: 'いじる', 温い: 'ぬるい', 呆ける: 'ぼける', 手強い: 'てごわい' }

/** 待て！ tells somebody to wait, and is not the beginning of "can wait". */
export const STANDS_ALONE = END
