import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { beforeAll, describe, expect, it } from 'vitest'
import { analyzeLine } from '../../src/engine/text/analyze'
import { WordIndex } from '../../src/engine/text/lookup'
import { scanLine } from '../../src/engine/text/scan'
import { lineLevels } from '../../src/renderer/src/lib/known'
import { root, textTools } from './helpers'

let index: WordIndex
beforeAll(() => { const [a, m] = ['accents', 'meanings'].map((n) => gunzipSync(readFileSync(join(root, `public/dict/${n}.txt.gz`))).toString()); index = new WordIndex(a, m) })
const line = async (s: string) => analyzeLine(s, await textTools())
const at = async (s: string, part: string) => scanLine(await line(s), s.indexOf(part), index).filter((w) => w.entry)
const read = async (s: string, part: string) => (await line(s)).tokens.find((t) => t.surface === part)?.reading

describe('which word it is', () => {
  it.each([
    // slang
    ['すげえな', 'すげえ', 'すごい'], ['マジでヤバいよ', 'ヤバい', 'ヤバい'], ['この子デカくない', 'デカく', 'デカい'], ['うるせえな', 'うるせえ', 'うるさい'],
    // endings that run together
    ['見てらんない', '見', '見る'], ['早く出てけ', '出', '出る'], ['もう行っちゃえ', '行っ', '行く'], ['ずっと見とる', '見とる', '見る'], ['鳥が飛んでく', '飛ん', '飛ぶ'], ['何しやがる', 'し', 'する'],
    // the right one of two
    ['もう降りてる', '降り', '降りる'], ['まだ勝ってる', '勝っ', '勝つ'], ['疑ってない', '疑っ', '疑う'], ['誰も始めてない', '始め', '始める'], ['ずっと追ってた', '追っ', '追う'], ['早く電話に出ろ', '出ろ', '出る'], ['ちょっと待て', '待て', '待つ'], ['いつまで待つの', 'いつ', 'いつ'],
    // in kana, where the ending looks like られる
    ['もうつかれた', 'つかれ', 'つかれる'], ['つかれちゃった', 'つかれ', 'つかれる'], ['涙がながれた', 'ながれ', 'ながれる'], ['夢がこわれた', 'こわれ', 'こわれる'], ['友達になれた', 'なれ', 'なる'],
    ['ここで待ってて', 'て', '待つ'], ['ずっと見ててよ', 'て', '見る'], ['楽しんでた', '楽し', '楽しむ'], ['悲しんでた', '悲し', '悲しむ'], ['名前を書いといて', 'とい', '書く'], ['ちゃんと見とって', 'とっ', '見る'], ['今日は行ってる', '行っ', '行く'],
    ['しょうがないな', 'しょう', 'しょうがない'], ['ちげえよ', 'ちげえ', 'ちげえ'], ['可愛がれる', '可愛', '可愛がる'], ['申し送れる', '申し', '申し送る'],
    ['だいぶなれてきた', 'なれ', 'なれる'], ['今日はつかれた', 'つかれ', 'つかれる'], ['嘘をつかれた', 'つか', 'つく'], ['ちげーよ', 'ちげー', 'ちげー'],
    // several pieces
    ['彼は逃げ去った', '逃げ', '逃げ去る'], ['もう泣きやんだ', '泣き', '泣きやむ'],
  ])('in %s, %s opens %s', async (s, part, word) => { expect((await at(s, part))[0]?.word).toBe(word) })

  it('names the form of 読んでたら', async () => { expect((await at('本を読んでたら', '読ん'))[0].forms).toEqual(['-te iru', '-tara']) })
  it('leaves て and くる, ください and いく apart', async () => {
    const cut = async (s: string) => (await line(s)).tokens.map((t) => t.surface).join('|')
    expect(await cut('教えてください')).toBe('教え|て|ください')
    expect(await cut('行ってきました')).toBe('行っ|て|き|まし|た')
  })
})

describe('the other words it could be', () => {
  const words = async (s: string, part: string) => (await at(s, part)).map((w) => `${w.word} ${w.entry!.word.kana}`)
  it('opens the noun first and keeps the verb beside it', async () => {
    expect((await words('魔法使いである証し', '証し')).slice(0, 2)).toEqual(['証し あかし', '証す あかす'])
    expect((await words('無実を証したい', '証し'))[0]).toBe('証す あかす')
    expect((await words('考えが浮かぶ', '考え')).slice(0, 2)).toEqual(['考え かんがえ', '考える かんがえる'])
  })
  it('keeps the parts of a verb made of two', async () => { expect((await words('彼は逃げ去った', '逃げ')).slice(0, 3)).toEqual(['逃げ去る にげさる', '逃げる にげる', '去る さる']) })
  it('keeps another word with the same spelling', async () => {
    expect(await words('子供を抱いた', '抱い')).toEqual(['抱く だく', '抱く いだく'])
    expect((await words('敵意を抱いた', '抱い'))[0]).toBe('抱く いだく')
  })
})

describe('how it is read', () => {
  it.each([
    ['雨が降りました', '降り', 'ふり'], ['階段を降りました', '降り', 'おり'], ['食べた後は寝る', '後', 'あと'], ['他の人', '他の', 'ほかの'], ['店の入り口', '入り口', 'いりぐち'], ['ある種の病気', '種', 'しゅ'], ['この種を植える', '種', 'たね'],
    ['辛いカレー', '辛い', 'からい'], ['もう金がない', '金', 'かね'], ['この辺で', '辺', 'へん'],
  ])('in %s, %s is %s', async (s, part, kana) => { expect(await read(s, part)).toBe(kana) })
})

it('shows a status that was given before words were cut this way', async () => {
  const none = { asb: {}, asbBase: {}, anki: {} }
  const level = async (s: string, own: Record<string, 1 | 5>) => lineLevels(await line(s), { own, ...none })[0]
  expect(await level('すげえな', { すげえ: 5 })).toBe(5)
  expect(await level('すげえな', { すごい: 5 })).toBe(5)
  expect(await level('証しだ', { 証し: 5 })).toBe(5)
  expect(await level('逃げ去った', { 逃げ去る: 5 })).toBe(5)
})

it('knows that a piece of grammar is no word', () => {
  const has = (surface: string) => !!index.entry({ surface })
  expect(['されるの', 'されていまし', 'ていました', '食べている'].map(has)).toEqual([false, false, false, false])
  expect(['それにしても', 'なるほど'].map(has)).toEqual([true, true])
})

describe('whole words', () => {
  const kana = async (s: string) => (await line(s)).tokens.map((t) => t.reading).join('')
  it('are read like the pop-up reads them', async () => {
    for (const [s, part] of [['この間なんか寝言で', 'この間'], ['服を試着した', '試着'], ['18歳未満お断り', '未満'], ['風呂場で寝た', '風呂場'], ['手を放す', '放す'], ['服を汚した', '汚し'], ['白鳥の湖', '白鳥']]) {
      const [found] = await at(s, part)
      expect((await read(s, part))![0]).toBe(found.entry!.word.kana[0])
    }
    expect(await read('この間なんか寝言で', 'この間')).toBe('このあいだ')
    expect(await read('この間に', 'この間')).toBe('このかん')
    expect(await read('届けを提出していない方は、至急', '方')).toBe('かた')
    expect(await read('行かない方がいい', '方')).toBe('ほう')
  })
  it('are not found inside others', async () => {
    expect(await kana('今日中に')).toBe('きょうじゅうに')
    expect(await kana('一日中寝てた')).toBe('いちにちじゅうねてた')
    expect(await kana('二十一日中')).toBe('にじゅういちにちちゅう')
    expect(await kana('今日中国に行く')).toBe('きょうちゅうごくにいく')
    for (const [text, read] of [['今日中学校に行った', 'きょうちゅうがっこうにいった'], ['一晩中学生と話した', 'ひとばんちゅうがくせいとはなした'], ['今日中止になった', 'きょうちゅうしになった'], ['今日中村さんに会った', 'きょうなかむらさんにあった'], ['今日中庭で', 'きょうなかにわで'],
      ['一日中立っていた', 'いちにちじゅうたっていた'], ['一日中外にいた', 'いちにちじゅうそとにいた'], ['今日中間に合う', 'きょうじゅうまにあう'], ['一日中学んだ', 'いちにちじゅうまなんだ'], ['今日中田中さんに', 'きょうじゅうたなかさんに'],
      ['悪化の一途を辿る', 'あっかのいっとをたどる'], ['一途な人', 'いちずなひと'],
      ['一口食べた', 'ひとくちたべた'], ['二箱', 'ふたはこ'], ['一組の', 'ひとくみの'], ['1組', 'いちくみ'], ['三年二組', 'さんねんにくみ'], ['一房', 'ひとふさ'], ['一声かけて', 'ひとこえかけて'], ['三皿', 'さんさら'], ['一部屋', 'ひとへや'], ['一目見て', 'ひとめみて'], ['一目置く', 'いちもくおく']]) expect(await kana(text), text).toBe(read)
    for (const [text, cut] of [['何時でもう終わる', 'もう'], ['何にもう一度', 'もう一度'], ['何時もうるさい', '何時も'], ['何にもうまくいかない', '何にも']]) expect((await line(text)).tokens.map((t) => t.surface), text).toContain(cut)
    expect(await kana('何時もう一度来る')).toBe('なんじもういちどくる')
    expect(await kana('蓮さん')).toBe('れんさん')
  })
})
