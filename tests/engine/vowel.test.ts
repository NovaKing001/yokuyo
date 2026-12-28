import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import ffmpeg from 'ffmpeg-static'
import { describe, expect, it } from 'vitest'
import { VOWEL_IDS, ZONES, formantsOf, judgeVowel, liveSpot, voiceSize, type VowelId } from '../../src/engine/core/vowel'
import { judgeOnset, onsetFeatures, type OnsetTarget } from '../../src/engine/core/onset'
import { phoneMap } from '../../src/engine/core/phones'
import model from '../../src/engine/core/onset-model.json'
import { trackOf } from './helpers'

/** A buzz at `hz` sent through a mouth with these resonances. */
function voice(hz: number, formants: [number, number][], sec = 0.3): Float32Array {
  const n = Math.round(sec * 16000), x = new Float32Array(n)
  let last = 0
  // The softened pulses of real vocal folds fall off towards high tones.
  for (let i = 0; i < n; i++) { last = 0.96 * last + (Math.floor((i * hz) / 16000) !== Math.floor(((i - 1) * hz) / 16000) ? 1 : 0); x[i] = last }
  for (const [f, w] of formants) {
    const r = Math.exp((-Math.PI * w) / 16000), a = 2 * r * Math.cos((2 * Math.PI * f) / 16000), b = -r * r
    let y1 = 0, y2 = 0
    for (let i = 0; i < n; i++) { const y = x[i] * (1 - a - b) + a * y1 + b * y2; y2 = y1; y1 = y; x[i] = y }
  }
  const top = x.reduce((m, v) => Math.max(m, Math.abs(v)), 0)
  return x.map((v) => (v / top) * 0.3)
}
const say = (v: VowelId, hz: number) => {
  const s = voiceSize(hz), [f1, f2] = ZONES[v].mid.map((m) => Math.exp(m + s))
  return voice(hz, [[f1, 70], [f2, 90], [Math.max(2700, f2 + 500), 130], [3700, 180]])
}

describe('vowels', () => {
  it('finds the two resonances', () => {
    const f = formantsOf(voice(110, [[700, 70], [1200, 90], [2600, 130], [3500, 180]]))!
    expect(Math.abs(f.f1 / 700 - 1)).toBeLessThan(0.12)
    expect(Math.abs(f.f2 / 1200 - 1)).toBeLessThan(0.12)
  })
  it.each([95, 130, 210])('knows all five in a voice at %i Hz', (hz) => {
    for (const v of VOWEL_IDS) { const p = liveSpot(say(v, hz), hz); expect(p && judgeVowel(p, v).fits, `${v} at ${hz}`).toBe(true) }
  })
  it('is not misled by a microphone that lifts the bass', () => {
    const clips = (JSON.parse(readFileSync('public/sounds/sounds.json', 'utf8')) as { sound: string; file: string; at: number; times: [number, number][] }[]).filter((c) => c.sound === 'e' || c.sound === 'o')
    const f1 = (x: Float32Array, [a, b]: [number, number]) => formantsOf(x.slice(Math.round((a + (b - a) * 0.4) * 16000), Math.round((b - (b - a) * 0.15) * 16000)))?.f1 ?? NaN
    const off = clips.map((c) => {
      const b = execFileSync(ffmpeg as unknown as string, ['-v', 'error', '-i', `public/sounds/${c.file}`, '-ac', '1', '-ar', '16000', '-f', 'f32le', '-']), x = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength))
      // As measured on a close desk microphone: some 15 dB more at 120 Hz than at 700 Hz
      let low = 0
      const y = x.map((v) => { low += 0.075 * (v - low); return 0.1 * (v + 9 * low) })
      return Math.abs(Math.log(f1(y, c.times[c.at]) / f1(x, c.times[c.at])))
    }).filter((v) => !Number.isNaN(v)).sort((a, b) => a - b)
    expect(off.length).toBeGreaterThan(5)
    expect(off[off.length >> 1]).toBeLessThan(0.15)
  })
  it('says what to change', () => {
    const [f1, f2] = ZONES.u.mid
    expect(judgeVowel([f1, f2 - 0.7], 'u')).toMatchObject({ fits: false, faults: ['back'] })
    expect(judgeVowel(ZONES.a.mid, 'i')).toMatchObject({ fits: false, nearest: 'a' })
    expect(judgeVowel(ZONES.a.mid, 'i').faults).toContain('open')
  })
  it('is silent about silence', () => { expect(liveSpot(new Float32Array(1600), 120)).toBeNull(); expect(liveSpot(say('a', 120), 0)).toBeNull() })
})

describe('consonants', () => {
  it('recognizes the recordings that the app plays, and not one sound for another', async () => {
    const clips = JSON.parse(readFileSync('public/sounds/sounds.json', 'utf8')) as { sound: string; file: string; kana: string[]; at: number }[]
    const heard = async (file: string, kana: string[], at: number, target: OnsetTarget) => {
      const b = execFileSync(ffmpeg as unknown as string, ['-v', 'error', '-i', `public/sounds/${file}`, '-ac', '1', '-ar', '16000', '-f', 'f32le', '-']), x = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength))
      return judgeOnset(onsetFeatures(phoneMap(await trackOf(x), 0, x.length / 16000, x), kana, at)!, target)
    }
    for (const id of Object.keys(model) as OnsetTarget[]) {
      const c = clips.find((q) => q.sound === id)!
      expect((await heard(c.file, c.kana, c.at, id)).fits, id).toBe(true)
    }
    const s = clips.find((q) => q.sound === 's')!, b = clips.find((q) => q.sound === 'd')!
    expect((await heard(s.file, ['つ', ...s.kana.slice(1)], 0, 'ts')).fits).toBe(false)
    expect((await heard(b.file, ['ら', ...b.kana.slice(1)], 0, 'r')).fits).toBe(false)
  })
  it('only gives a verdict when it is sure', () => {
    for (const [id, m] of Object.entries(model)) {
      const flat = judgeOnset(m.mid, id as keyof typeof model)
      expect(flat.p).toBeGreaterThan(0)
      expect(flat.sure).toBe(flat.p >= 0.75)
      if (!flat.sure) expect(flat.fits).toBe(false)
      // Pushed far along the weights of one sound, that sound is what it hears.
      m.classes.forEach((c, k) => { const v = judgeOnset(m.mid.map((x, i) => x + m.w[k][i] / 20), id as keyof typeof model); expect(v.heard).toBe(c); expect(v.fits).toBe(c === id && v.sure) })
    }
  })
})
