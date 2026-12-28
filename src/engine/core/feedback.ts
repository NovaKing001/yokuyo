import type { FeedbackNote, LineText, TextToken, VoiceMatch } from '@shared/types'
import { splitMorae } from '../text/kana'

/** What the comparison measured, one entry per mora. Notes may only state what is in here. */
export interface Evidence {
  line?: LineText
  units: { present: boolean; delta: number; ref: number; mine: number; lag: number; stretch: number; length: number; pauseBefore: boolean }[]
  /** 2 = written pause after this mora, 1 = word boundary */
  breaks: number[]
  /** >1 = slower than the original */
  pace: number
  cover: number
  /** the learner's pitch range relative to the original; near 0 = monotone, negative = upside down */
  rawGain: number
  bend: number
  /** how much the original and the learner move, in semitones */
  spread: number
  ownSpread: number
  err: number
  wrongWords: boolean
  extraPause: { after: number; sec: number }
  tol: number
  /** seconds behind the original, when the clock is shared */
  late?: number
  clipShare: number
  /** songs only: how far all notes sit above or below, in semitones, octaves aside */
  key: number
  parts: { melody: number; rhythm: number; sound: number }
  song: boolean
  /** units are morae of `line` */
  named: boolean
  /** set while emulating the speaker */
  voice?: VoiceMatch
}
interface Candidate extends FeedbackNote { weight: number; token?: number }

export function feedback(e: Evidence): FeedbackNote[] {
  const { units, line } = e, fixes: Candidate[] = [], good: Candidate[] = [], M = units.length
  const add = (severity: FeedbackNote['severity'], weight: number, text: string, moraIndexes?: number[], token?: number) =>
    (severity === 'good' ? good : fixes).push({ severity, weight, text, ...(moraIndexes?.length ? { moraIndexes } : {}), token })
  // Practising one word, "the line" would be the wrong name for it.
  const words = line?.tokens.filter((t) => t.moraCount).length ?? 0, it = words === 1 ? 'word' : 'line'
  const shown = line ? spelling(line) : []
  const kana = (i: number) => shown[i], tokenOf = (i: number) => line!.morae[i].tokenIndex
  /** the word a mora belongs to, with a particle or ending when the mora sits there */
  const phraseOf = (i: number): number[] => {
    const t = line!.tokens
    let a = tokenOf(i)
    const b = a
    while (a > 0 && leans(t[a], t[a - 1]) && t[a - 1].moraCount) a--
    return Array.from({ length: t[b].moraStart + t[b].moraCount - t[a].moraStart }, (_, k) => t[a].moraStart + k)
  }
  const spell = (idx: number[]) => idx.map(kana).join('')
  /** … and up to mora j when that belongs to the same phrase */
  const word = (i: number, j = i) => { const p = phraseOf(i), q = phraseOf(j); return spell(q[0] === p[0] && q.length > p.length ? q : p) }

  // ───────── The recording as a whole ─────────
  if (e.wrongWords && e.cover > 0.3) add('fix', 100, `The sounds in this recording do not match the ${it} well. Listen again and check the ${it === 'word' ? 'kana' : 'words'} before working on the melody.`)
  if (e.named && e.cover < 0.9) {
    let from = -1, to = -1
    for (let i = 0; i < M; i++) if (!units[i].present) { let j = i; while (j + 1 < M && !units[j + 1].present) j++; if (j - i > to - from) { from = i; to = j } i = j }
    if (from >= 0 && to - from >= 1) {
      const idx = Array.from({ length: to - from + 1 }, (_, k) => from + k), part = spell(idx.slice(0, 8))
      if (to === M - 1) add('fix', 90, `The recording stops before the end of the ${it}. Keep going from ${part}.`, idx)
      else if (from === 0) add('fix', 90, `The start of the ${it} is missing. Begin with ${part}.`, idx)
      else add('fix', 85, `${part} could not be heard in the recording.`, idx)
    }
  } else if (!e.named && e.cover < 0.85) add('fix', 90, 'Part of the line is missing from the recording. Say it through to the end.')
  if (e.clipShare > 0.04) add('tip', 38, 'The recording is a little distorted. Move back from the microphone or turn its level down.')

  const flat = e.spread > 1.2 && e.ownSpread < Math.max(0.8, e.spread * 0.4) && M > 1 && Math.abs(e.rawGain) < 0.35
  const upside = e.spread > 1.2 && M > 1 && e.rawGain <= -0.3
  const v = e.voice
  if (v && !e.wrongWords) {
    const st = Math.round(Math.abs(v.height)), place = v.shift ? `, an octave ${v.shift < 0 ? 'below' : 'above'} theirs` : ''
    if (Math.abs(v.height) > 1.7 * e.tol) add('fix', 56 + Math.min(12, st), v.height > 0
      ? `Your voice is about ${st} semitones too high. Start the ${it} lower${place}, with a relaxed throat.`
      : `Your voice is about ${st} semitones too low. Start the ${it} a little higher${place}.`)
    if (v.range !== undefined && v.range < 0.7 && !flat && !upside) add('fix', 54, `Your voice moves only ${Math.round(v.range * 100)}% as far up and down as theirs. Exaggerate the high and the low parts.`)
    else if (v.range !== undefined && v.range > 1.5 && !upside) add('tip', 42, 'Your voice moves further up and down than theirs. They speak more calmly.')
    if (v.score >= 85 && e.parts.melody >= 70) add('good', 18, 'In height, range and pace you sound close to this speaker.')
    else if (Math.abs(v.height) < 1.2) add('good', 3, `Your voice sits at the right height${place}.`)
  }
  if (!e.wrongWords) {
    if (Math.abs(e.key) > 0.8) add('fix', 82, `Your notes are ${e.key > 0 ? 'higher' : 'lower'} than the original all the way through. Listen for the first note and start from there.`)
    if (upside) add('fix', 80, `Your voice goes up where the original goes down, and down where it goes up. Hum the ${it} once with the original before you say it.`)
    else if (flat) add('fix', 78, `Your voice stays almost level through the ${it}. Let it rise and fall as much as the original does.`)
    else if (e.parts.melody < 55 && e.bend < 0.6) add('fix', 57, `Your voice rises and falls in other places than the original. ${M <= 6 ? 'Say it slowly together with the original once, kana by kana.' : 'Take the line in short pieces and copy one at a time.'}`)
    else if (!v && e.rawGain < 0.62 && e.spread > 1.5 && e.bend > 0.75) add('tip', 40, 'You follow the shape of the melody, but with small steps. Make the high parts higher and the low parts lower.')
    else if (!v && e.rawGain > 1.75 && e.bend > 0.8) add('tip', 25, 'You follow the shape of the melody with bigger steps than the original. A calmer voice would come closer.')
  }

  // ───────── Single movements ─────────
  if (e.named && !e.wrongWords) {
    const seen = new Set<number>()
    const moves: { i: number; j: number; dr: number; dm: number }[] = []
    for (let i = 0, last = -1; i < M; i++) {
      if (Number.isNaN(units[i].ref)) continue
      if (last >= 0 && i - last <= 2 && !units[i].pauseBefore && !(e.breaks[last] === 2)) moves.push({ i: last, j: i, dr: units[i].ref - units[last].ref, dm: units[i].mine - units[last].mine })
      last = i
    }
    const step = 2.2
    for (const { i, j, dr, dm } of moves) {
      if (Math.abs(dr) < step || Math.abs(dr - dm) < 2.2 * e.tol) continue
      const down = dr < 0, went = dm * Math.sign(dr)
      if (went > Math.abs(dr) * 0.45) continue
      const where = `after ${kana(i)} in ${word(i, j)}`
      const text = down
        ? went < -1 ? `Your pitch goes up ${where}, where the original falls.` : `Your pitch stayed flat where the original falls ${where}.`
        : went < -1 ? `Your pitch drops ${where}, where the original rises.` : `Your pitch stayed flat where the original rises ${where}.`
      add('fix', (upside || flat ? 45 : 60) + Math.min(12, Math.abs(dr - dm)), text, [i, j], tokenOf(i))
    }
    // A word that sits too high or too low as a whole
    for (let t = 0; t < line!.tokens.length; t++) {
      const { moraStart: a, moraCount: n } = line!.tokens[t], idx = Array.from({ length: n }, (_, k) => a + k).filter((i) => !Number.isNaN(units[i].delta))
      if (!idx.length || upside || flat) continue
      const d = idx.map((i) => units[i].delta), off = d.reduce((x, y) => x + y, 0) / d.length
      if (words > 1 && Math.abs(off) > 2.6 * e.tol && d.every((x) => Math.sign(x) === Math.sign(off))) add('fix', 46 + Math.min(10, Math.abs(off)), `${n === 1 ? word(a) : spell(Array.from({ length: n }, (_, k) => a + k))} is too ${off > 0 ? 'high' : 'low'} compared with the words around it.`, idx, t)
    }

    // ───────── Length of sounds ─────────
    const vowelOf = (k: string) => /[ーあいうえおぁぃぅぇぉアイウエオ]/.test(k)
    for (let i = 0; i < M; i++) {
      if (!units[i].present) continue
      const k = kana(i), long = i > 0 && vowelOf(k) && tokenOf(i) === tokenOf(i - 1) && units[i - 1].present && isLong(kana(i - 1), k)
      const idx = long ? [i - 1, i] : [i], len = idx.reduce((s, x) => s + units[x].length, 0), ext = idx.reduce((s, x) => s + units[x].stretch, 0)
      if (i === M - 1 && !long) continue
      const share = ext / Math.max(0.06, len)
      if (long && ext < -0.05 * e.tol && share < -0.28) add('fix', 50 + Math.min(10, -ext * 60), `Hold the long vowel in ${word(i)} a little longer.`, idx, tokenOf(i))
      else if (/^[っッ]$/.test(k) && ext < -0.04 * e.tol && share < -0.35) add('fix', 48 + Math.min(10, -ext * 60), `The stop at っ in ${word(i)} is too short. Wait a moment before the next sound.`, idx, tokenOf(i))
      else if (/^[んン]$/.test(k) && ext < -0.045 * e.tol && share < -0.45) add('fix', 44, `Give ん in ${word(i)} its full beat.`, idx, tokenOf(i))
      else if (!long && !(i + 1 < M && isLong(k, kana(i + 1)) && tokenOf(i) === tokenOf(i + 1)) && ext > 0.09 * e.tol && share > 0.6) add('fix', 40 + Math.min(14, ext * 60), `${k} in ${word(i)} is held longer than in the original.`, idx, tokenOf(i))
    }
    if (e.extraPause.after >= 0) {
      const at = e.extraPause.after, there = units[at + 1]?.pauseBefore
      if (there && e.extraPause.sec > 0.4) add('tip', 30, `Your pause after ${word(at)} is longer than in the original.`, [at])
      else if (!there && e.extraPause.sec > 0.2) add('fix', 47, `You paused after ${word(at)}, where the original runs on.`, [at])
    }

    // ───────── What went well ─────────
    for (const { i, j, dr, dm } of moves) {
      if (Math.abs(dr) < 2 || Math.abs(dr - dm) > 1.1 || Math.abs(units[i].delta) > 1.4 || Math.abs(units[j].delta) > 1.4) continue
      if (seen.has(tokenOf(i))) continue
      seen.add(tokenOf(i))
      add('good', Math.abs(dr) - Math.abs(dr - dm), `Nice: the ${dr > 0 ? 'rise' : 'fall'} after ${kana(i)} in ${word(i, j)} matches.`, [i, j], tokenOf(i))
    }
  }
  if (!e.named && !e.wrongWords && e.parts.melody < 80) {
    // Without text the place has to do.
    const third = [0, 1, 2].map((k) => { const v = units.slice(Math.floor((k * M) / 3), Math.floor(((k + 1) * M) / 3)).map((u) => Math.abs(u.delta)).filter((x) => !Number.isNaN(x)); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0 })
    const worst = third.indexOf(Math.max(...third))
    if (third[worst] > 1.2 * e.tol) add('fix', 50, `Your melody is furthest from the original ${['near the start', 'in the middle', 'near the end'][worst]} of the line.`)
  }
  if (!e.wrongWords) {
    // The length of a kana or two says little about how fast someone speaks.
    const loose = M <= 2 ? 1.35 : 1
    if (v && e.pace > 1.1 * loose) add('fix', 44 + Math.min(12, (e.pace - 1) * 30), `You spoke ${Math.round((1 - 1 / e.pace) * 100)}% more slowly than this speaker. ${e.pace > 1.35 ? 'Take a shorter piece first, then speed up.' : 'Run the words together the way they do.'}`)
    else if (v && e.pace < 0.9 / loose) add('fix', 44 + Math.min(12, (1 / e.pace - 1) * 30), `You spoke ${Math.round((1 / e.pace - 1) * 100)}% faster than this speaker. Take as much time as they do.`)
    else if (e.pace > 1.18 * loose) add('tip', 32 + Math.min(12, (e.pace - 1) * 20), 'You spoke more slowly than the original. Once the melody feels easy, try it a little faster.')
    else if (e.pace < 0.85 / loose) add('tip', 32 + Math.min(12, (1 / e.pace - 1) * 20), 'You spoke faster than the original. Take a little more time.')
    if (e.late !== undefined && Math.abs(e.late) > 0.2) add('tip', 36, e.late > 0 ? 'You came in after the original. Start together with it.' : 'You started before the original. Wait for its first sound.')
    if (!good.length && e.parts.melody >= 80) add('good', 1, 'Your melody follows the original closely.')
    if (e.parts.rhythm >= 88 && e.cover > 0.9 && M > 1) add('good', good.length ? 1.5 : 1, 'Your rhythm matches the original.')
    if (!fixes.length && e.parts.melody >= 90 && e.parts.rhythm >= 85) add('good', 20, 'Very close to the original, in melody and rhythm.')
  }

  // The most useful first; one note per word, so that one slip isn't reported three times
  fixes.sort((a, b) => b.weight - a.weight); good.sort((a, b) => b.weight - a.weight)
  const picked: Candidate[] = [], limit = good.length ? 3 : 4
  for (const c of fixes) {
    if (picked.length >= limit) break
    if (c.moraIndexes && picked.some((p) => p.moraIndexes?.some((m) => c.moraIndexes!.includes(m)) || (p.token !== undefined && p.token === c.token))) continue
    picked.push(c)
  }
  if (good.length) picked.push(good[0])
  if (good.length > 1 && picked.length === 1) picked.push(good[1])
  if (!picked.length) picked.push({ severity: 'tip', weight: 0, text: 'Listen to the original once more, then try to copy its rises and falls.' })
  return picked.map(({ severity, text, moraIndexes }) => ({ severity, text, ...(moraIndexes ? { moraIndexes } : {}) }))
}

/** Particles, endings and helpers such as て+いる belong to the word before them. */
function leans(t: TextToken, prev: TextToken): boolean {
  return /^(助詞|助動詞)$/.test(t.pos) || (t.pos === '動詞' && /[てで]$/.test(prev.surface) && /^(いる|ある|いく|くる|おく|しまう|みる|くれる|もらう|あげる|くださる)$/.test(t.dictionaryForm ?? t.surface))
}
/** Kana as written, so that a note says かさを and not かさお. */
function spelling(line: LineText): string[] {
  const out = line.morae.map((m) => m.kana)
  for (const t of line.tokens) for (const s of [t.surface, t.reading]) { const m = splitMorae(s); if (m.join('') === s && m.length === t.moraCount) { m.forEach((k, i) => (out[t.moraStart + i] = k)); break } }
  return out
}

/** Does the second kana lengthen the vowel of the first? おう, ええ, えい, カー */
function isLong(a: string, b: string): boolean {
  const last = (s: string) => (['あかさたなはまやらわがざだばぱゃぁ', 'いきしちにひみりぎじぢびぴぃ', 'うくすつぬふむゆるぐずづぶぷゅぅ', 'えけせてねへめれげぜでべぺぇ', 'おこそとのほもよろをごぞどぼぽょぉ'].findIndex((r) => r.includes(s)))
  const h = (s: string) => s.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60)), v = last(h(a).slice(-1)), k = h(b)
  if (k === 'ー') return true
  return (v === 0 && k === 'あ') || (v === 1 && k === 'い') || (v === 2 && k === 'う') || (v === 3 && (k === 'え' || k === 'い')) || (v === 4 && (k === 'お' || k === 'う'))
}
