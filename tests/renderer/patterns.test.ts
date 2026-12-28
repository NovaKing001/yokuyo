import { describe, expect, it } from 'vitest'
import { analyzeLine } from '@engine/text/analyze'
import { asSaid } from '@engine/text/said'
import { saidPhrase } from '@shared/voices'
import { PATTERNS, moraPatterns, patternOf, wordPatterns } from '@/lib/patterns'
import { textTools } from '../engine/helpers'

const line = async (s: string) => analyzeLine(s, await textTools())
const names = (l: Awaited<ReturnType<typeof line>>) => wordPatterns(l).map((w) => `${l.tokens.slice(w.from, w.to + 1).map((t) => t.surface).join('')} ${w.pattern}`)

describe('pitch patterns', () => {
  it('are named by where the pitch falls', () => {
    expect([0, 1, 2, 3].map((a) => patternOf(a, 3))).toEqual(['heiban', 'atamadaka', 'nakadaka', 'odaka'])
    expect(patternOf(1, 1)).toBe('atamadaka')
    for (const p of PATTERNS) expect(patternOf(p.example.accent, p.example.kana.length - 1)).toBe(p.id)
  })
  it('of words with a particle or です', async () => {
    expect(names(await line('桜が咲く'))[0]).toBe('桜 heiban')
    expect(names(await line('雨が降る'))[0]).toBe('雨 atamadaka')
    expect(names(await line('卵がある'))[0]).toBe('卵 nakadaka')
    expect(names(await line('花が咲く'))[0]).toBe('花 odaka')
    expect(names(await line('男です'))).toEqual(['男 odaka'])
    expect(names(await line('桜です'))).toEqual(['桜 heiban'])
  })
  it('of verbs with their endings', async () => {
    expect(names(await line('食べます'))).toEqual(['食べます nakadaka'])
    expect(names(await line('水を飲む'))).toEqual(['水 heiban', '飲む atamadaka'])
    expect(names(await line('行くから'))).toEqual(['行く heiban'])
    expect(names(await line('日本語を勉強しています'))[1]).toBe('勉強しています nakadaka')
    expect(names(await line('見ている'))).toEqual(['見ている atamadaka'])
  })
  it('follow the synthetic voice where it differs from the dictionary', async () => {
    const said = (kana: string, accent: number) => saidPhrase([...kana], accent)
    const hana = await line('花が見えます')
    const rest = said('ミエマス', 3)
    expect(names(asSaid(hana, [...said('ハナガ', 1), ...rest]))[0]).toBe('花 atamadaka')
    expect(names(asSaid(hana, [...said('ハナガ', 2), ...rest]))[0]).toBe('花 odaka')
    expect(names(asSaid(hana, [...said('ハナガ', 3), ...rest]))[0]).toBe('花 heiban')
    expect(names(asSaid(await line('花'), said('ハナ', 2)))).toEqual(['花 odaka'])
    expect(names(asSaid(await line('鼻'), said('ハナ', 2)))).toEqual(['鼻 heiban'])
  })
  it('colour the particle with its word, and nothing that has no accent', async () => {
    const l = await line('雨が、')
    expect(moraPatterns(l)).toEqual(['atamadaka', 'atamadaka', 'atamadaka'])
    expect(moraPatterns({ ...l, morae: l.morae.map(({ high: _h, dropAfter: _d, ...m }) => m) })).toEqual([undefined, undefined, undefined])
  })
})
