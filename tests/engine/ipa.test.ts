import { describe, expect, it } from 'vitest'
import { toIpa } from '../../src/engine/text/ipa'
import { lineIpa } from '../../src/renderer/src/lib/ipa'
import { analyzeLine } from '../../src/engine/text/analyze'
import { textTools } from './helpers'

describe('IPA', () => {
  it.each([['しんぶん', 'm'], ['りんご', 'ŋ'], ['ほんとう', 'n'], ['ほん', 'ɴ']])('ん in %s becomes %s', (w, n) => expect(toIpa(w)).toContain(n))
  it.each([['ふじ', 'ɸ'], ['ひと', 'ç'], ['しま', 'ɕ'], ['つき', 'ts'], ['ちず', 'tɕ'], ['そら', 'ɾ'], ['うみ', 'ɯ']])('%s has %s', (w, s) => expect(toIpa(w)).toContain(s))
  it('writes a long vowel, a held consonant and a whispered vowel', () => {
    expect(toIpa('おおきい')).toContain('ː')
    expect(toIpa('きって')).toMatch(/tː|tt/)
    expect(toIpa('すき')).toContain('̥')
  })
  it('keeps words of a line apart and marks pauses', async () => {
    const ipa = lineIpa(analyzeLine('雨が降っているから、傘を持っていきます。', await textTools()))
    expect(ipa.split(' | ')).toHaveLength(2)
    expect(ipa).toMatch(/^ame /)
  })
})
