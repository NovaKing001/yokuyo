import { describe, expect, it } from 'vitest'
import { splitSentences } from '../../src/shared/sentences'

const cut = (text: string) => splitSentences(text).map((s) => text.slice(s.from, s.to))
const whole = (text: string) => expect(cut(text)).toEqual([text])

describe('sentences of a book', () => {
  it('end at their marks, and keep what follows them', () => {
    expect(cut('雨だ。帰ろう！？うん……。')).toEqual(['雨だ。', '帰ろう！？', 'うん……。'])
    expect(cut('　えっ！　本当？　そう')).toEqual(['　えっ！　', '本当？　', 'そう'])
    expect(cut('一行目\n二行目')).toEqual(['一行目\n', '二行目'])
    expect(cut('It is 3.5 m. OK.')).toEqual(['It is 3.5 m. ', 'OK.'])
    expect(cut('')).toEqual([])
    whole('終わりがない')
  })
  it('keep a quote in one piece', () => {
    whole('「はい。そうです。」と言った。')
    whole('彼は「『行け。』と言われた。だから来た。」と答えた。')
    whole('（笑う。そして泣く。）それが人だ。')
    expect(cut('「はい。」「いいえ。」と二人が言った。')).toEqual(['「はい。」', '「いいえ。」と二人が言った。'])
    expect(cut('「そうか。」　彼は立った。')).toEqual(['「そうか。」　', '彼は立った。'])
    expect(cut('「そうだ」。「違う」')).toEqual(['「そうだ」。', '「違う」'])
  })
  it('are not swallowed by a quote that is never closed, or closed wrongly', () => {
    expect(cut('「私は手紙を書いた。長い手紙だ。「ふん。いや。」と彼は言った。')).toEqual(['「私は手紙を書いた。', '長い手紙だ。', '「ふん。いや。」と彼は言った。'])
    expect(cut('「一つ『二つ。」三つ。四つ。')).toEqual(['「一つ『二つ。」三つ。', '四つ。'])
    expect(cut('始まりがない。」次。')).toEqual(['始まりがない。」次。'])
  })
  it('open a quote that is too long to be said', () => {
    const inner = '私はその時こう思ったのです。'.repeat(30)
    const got = cut(`先生は「${inner}」と言った。それだけだ。`)
    expect(got).toHaveLength(31)
    expect(got[0]).toBe('先生は「私はその時こう思ったのです。')
    expect(got[29]).toBe('私はその時こう思ったのです。」と言った。')
  })
  it('are never longer than the voice can say, and leave nothing out', () => {
    for (const text of ['あ'.repeat(1000), 'いろは、'.repeat(200), `${'😀'.repeat(400)}`, `「${'あ。'.repeat(400)}`, '（（（。」」」『「。', '「」「」。。']) {
      const got = cut(text)
      expect(got.join('')).toBe(text)
      expect(Math.max(...got.map((s) => s.length))).toBeLessThanOrEqual(300)
      expect(got.every((s) => s && !/[\ud800-\udbff]$/.test(s))).toBe(true)
    }
  })
})
