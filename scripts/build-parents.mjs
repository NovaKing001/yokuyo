/**
 * Lists the verbs that only say that something can be done (書ける, from 書く), for src/shared/parents-data.ts.
 *   node scripts/build-parents.mjs
 * From the word list of IPADIC and the meanings in public/dict: a verb with a meaning of its own, such as 開ける next to 開く, is left out.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { gunzipSync } from 'node:zlib'
import kuromoji from 'kuromoji'

const root = resolve(import.meta.dirname, '..')
const lines = (n) => gunzipSync(readFileSync(join(root, 'public/dict', n))).toString().split('\n').map((l) => l.split('\t'))
const ROWS = { う: 'え', く: 'け', ぐ: 'げ', す: 'せ', つ: 'て', ぬ: 'ね', ぶ: 'べ', む: 'め', る: 'れ' }

/** Their first meaning is another one, but they are said for "can" all the time. */
const ALSO = ['行ける', '使える', '笑える']
/** Read by hand: verbs of their own that the meanings lack, mostly other spellings. */
const NOT = new Set(`引きたてる 引き続ける 引き攣れる 引きちぎれる 引き裂ける 腹立てる 爪立てる 切り立てる 組みつける 組み付ける 組付ける 突付ける 責付ける 上向ける 洒落れる 窪める 並び立てる 勢いづける 立ち入れる
  立ち退ける 被れる 反れる 浮き立てる 勇み立てる 泣き伏せる 擦りむける 矧げる 縊れる 攣れる 列べる 怒れる 仰れる 当て込める 噛み砕ける 打ち砕ける 突き進める 押しこめる とけ込める 魅せる 紛らせる 紛らわせる 賑わせる
  光らせる 轟かせる 膨らせる 疲らせる 嗜める 睨める 銜める 鋏める 振り切れる 掃ける 拓ける 富める 落ちつける 借れる そそり立てる すっぱ抜ける 巣立てる 慣わせる 触れ込める 取っ組める 折れ合える 見晴らせる 精出せる 貴べる 混ぜ返せる`.split(/\s+/))

const meanings = new Map()
const readings = new Map()
const sounds = new Set()
for (const [w, k, , kind, meaning] of lines('meanings.txt.gz')) if (meaning) {
  meanings.set(w, [...(meanings.get(w) ?? []), { kind, meaning }])
  readings.set(w, [...(readings.get(w) ?? []), k || w])
  sounds.add(k || w)
}
const tokenizer = await new Promise((ok, no) => kuromoji.builder({ dicPath: join(root, 'node_modules/kuromoji/dict') }).build((e, t) => (e ? no(e) : ok(t))))

const out = new Set()
for (const [verb, all] of meanings) {
  const row = ROWS[verb.at(-1)]
  if (!row || !/\p{Script=Han}/u.test(verb) || !all.some((m) => m.kind === 'v')) continue
  const can = `${verb.slice(0, -1)}${row}る`
  const tokens = tokenizer.tokenize(can)
  if (tokens.length !== 1 || tokens[0].pos !== '動詞' || NOT.has(can)) continue
  const own = meanings.get(can)
  if (own && !own.some((m) => /\bable to\b/.test(m.meaning)) && !ALSO.includes(can)) continue
  out.add(can)
  // The same in kana, しゃべれる, unless that is how another word sounds: さける is 避ける.
  for (const kana of readings.get(verb) ?? []) {
    const said = `${kana.slice(0, -1)}${row}る`
    const cut = tokenizer.tokenize(said)
    if (kana.at(-1) === verb.at(-1) && !sounds.has(said) && cut.length === 1 && cut[0].pos === '動詞') out.add(said)
  }
}
writeFileSync(join(root, 'src/shared/parents-data.ts'), `// Made by scripts/build-parents.mjs. Don't change it by hand.
/** Verbs that only say that something can be done: 書ける. Each belongs to the verb with う in place of え and without る: 書く. */
export const CAN_DO = '${[...out].sort().join(' ')}'
`)
console.log(`${out.size} verbs`)
