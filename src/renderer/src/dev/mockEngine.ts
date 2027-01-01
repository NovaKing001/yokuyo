/** A stand-in engine for working on the interface in a plain browser: a rough pitch tracker and made-up grades. */
import type { DictWord, CurvePoint, EngineApi, Grade, LineText, LivePitchFrame, MicSession, MoraResult, MoraTiming, MoraVerdict, PitchTrack, Recording, TakeResult, TextToken } from '@shared/types'
import { gradeFor } from '@/lib/format'
import { median, moraHeights } from '@/lib/geometry'
import { splitMorae } from '@/lib/kana'

const HOP = 0.016
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** surface:reading:accent, readings only where they differ from the surface */
const LINES: Record<string, string> = {
  'おはようございます。': 'おはよう::0 ござい::- ます::2 。',
  '今日はいい天気ですね。': '今日:きょう:1 は::- いい::1 天気:てんき:1 です::- ね::- 。',
  'すみません、駅はどこですか。': 'すみません::4 、 駅:えき:1 は::- どこ::1 です::- か::- 。',
  '雨が降っているから、傘を持っていきます。': '雨:あめ:1 が::- 降っ:ふっ:1 て::- いる::- から::- 、 傘:かさ:1 を::- 持っ:もっ:1 て::- いき::- ます::- 。',
  '箸で食べますか、それともフォークがいいですか。': '箸:はし:1 で::- 食べ:たべ:3 ます::- か::- 、 それとも::3 フォーク::1 が::- いい::1 です::- か::- 。',
  '橋の端を歩かないでください。': '橋:はし:2 の::- 端:はし:0 を::- 歩か:あるか:3 ない::- で::- ください::3 。',
  '日本語の発音は、思ったより難しいです。': '日本語:にほんご:0 の::- 発音:はつおん:0 は::- 、 思っ:おもっ:2 た::- より::- 難しい:むずかしい:4 です::- 。',
  'ゆっくり話してもらえますか。': 'ゆっくり::3 話し:はなし:2 て::- もらえ::- ます::- か::- 。',
}
const KANJI: Record<string, string> = { 昨日: 'きのう', 友達: 'ともだち', 一緒: 'いっしょ', 新: 'あたら', 映画: 'えいが', 見: 'み', 行: 'い', 楽: 'たの', 帰: 'かえ', 電車: 'でんしゃ', 乗: 'の', 間違: 'まちが', 大変: 'たいへん', 本当: 'ほんとう' }

function tokenise(text: string): LineText {
  const spec = LINES[text]
  const rows: [string, string, number | undefined][] = []
  if (spec) {
    for (const part of spec.split(' ')) {
      const [s, r, a] = part.split(':')
      rows.push([s, a === undefined ? '' : r || s, a && a !== '-' ? +a : undefined])
    }
  } else {
    let rest = text
    while (rest) {
      const k = Object.keys(KANJI).find((x) => rest.startsWith(x))
      const m = k ?? /^[\u3041-\u30faー]+/.exec(rest)?.[0].slice(0, 4) ?? rest[0]
      rows.push([m, k ? KANJI[k] : /[\u3041-\u30fa]/.test(m) ? m : '', 1])
      rest = rest.slice(m.length)
    }
  }
  const line: LineText = { text, tokens: [], morae: [] }
  let high = false
  rows.forEach(([surface, reading, accent], tokenIndex) => {
    const morae = splitMorae(reading)
    const tail = /[\u3041-\u3096]+$/.exec(surface)?.[0] ?? ''
    const stem = surface.slice(0, surface.length - tail.length)
    const furigana = !stem || surface === reading ? [{ text: surface }]
      : [{ text: stem, ruby: reading.slice(0, reading.length - tail.length) }, ...(tail ? [{ text: tail }] : [])]
    line.tokens.push({ surface, reading, furigana, pos: '', accent, moraStart: line.morae.length, moraCount: morae.length } satisfies TextToken)
    morae.forEach((kana, i) => {
      if (accent !== undefined) high = accent === 1 ? i === 0 : i > 0 && (accent === 0 || i < accent)
      line.morae.push({ kana, tokenIndex, high, dropAfter: accent !== undefined && accent > 0 && i === accent - 1 })
    })
  })
  return line
}

function track(samples: Float32Array, rate: number): PitchTrack {
  const step = Math.round(HOP * rate)
  const win = Math.round(0.04 * rate)
  const n = Math.max(1, Math.floor((samples.length - win * 2) / step))
  const hz = new Float32Array(n)
  const confidence = new Float32Array(n)
  const energyDb = new Float32Array(n)
  for (let f = 0; f < n; f++) {
    const o = f * step
    let e = 0
    for (let i = 0; i < win; i++) e += samples[o + i] ** 2
    energyDb[f] = 10 * Math.log10(e / win + 1e-9)
    if (energyDb[f] < -42) continue
    let best = 0
    let lagAt = 0
    for (let lag = Math.floor(rate / 420); lag < rate / 75; lag++) {
      let xy = 0
      let yy = 1e-9
      for (let i = 0; i < win; i += 3) { xy += samples[o + i] * samples[o + i + lag]; yy += samples[o + i + lag] ** 2 }
      const c = xy / Math.sqrt((e / 3) * yy)
      if (c > best + 0.02) { best = c; lagAt = lag }
    }
    if (best > 0.72) { hz[f] = rate / lagAt; confidence[f] = Math.min(1, best) }
  }
  return { version: 0, hopSec: HOP, startSec: 0, hz, confidence, energyDb }
}

async function read(url: string): Promise<Float32Array> {
  const buf = await (await fetch(url)).arrayBuffer()
  const v = new Int16Array(buf.slice(44, buf.byteLength - ((buf.byteLength - 44) % 2)))
  return Float32Array.from(v, (x) => x / 32768)
}

function curve(t: PitchTrack, start: number, end: number): { points: CurvePoint[]; centreHz: number } {
  const a = Math.max(0, Math.round((start - t.startSec) / t.hopSec))
  const b = Math.min(t.hz.length, Math.round((end - t.startSec) / t.hopSec))
  const voiced = Array.from(t.hz.slice(a, b)).filter((h) => h > 0)
  const centreHz = voiced.length ? median(voiced) : 0
  const points: CurvePoint[] = []
  for (let i = a; i < b; i++) points.push({ t: t.startSec + i * t.hopSec, st: t.hz[i] > 0 ? 12 * Math.log2(t.hz[i] / centreHz) : null })
  return { points, centreHz }
}
const align = (line: LineText, _t: PitchTrack, start: number, end: number): MoraTiming[] => {
  const n = line.morae.length
  const step = (end - start) / n
  return line.morae.map((_, i) => ({ start: start + i * step, end: start + (i + 1) * step }))
}

const MOCK_WORDS: DictWord[] = [
  { word: '橋', kana: 'はし', morae: ['は', 'し'], accents: [2], meaning: 'bridge', kind: 'n', common: true },
  { word: '箸', kana: 'はし', morae: ['は', 'し'], accents: [1], meaning: 'chopsticks', kind: 'n', common: true },
  { word: '端', kana: 'はし', morae: ['は', 'し'], accents: [0], meaning: 'end (e.g. of street), tip', kind: 'n', common: true },
]

/** What the fake microphone "says": the line on screen, a little late and a little off. */
let onScreen: CurvePoint[] = []
const wobble = (t: number) => Math.sin(t * 5.1) * 1.1 + Math.sin(t * 13.7) * 0.5

export const mockEngine: EngineApi = {
  measureMelody: async (_t, kana) => ({ heights: kana.flatMap((_, i) => Array(4).fill(i ? -3 : 3)), fits: true }),
  judgeOnset: async (_r, _k, _at, target) => ({ fits: true, heard: target, sure: true, p: 0.9 }),
  init: async () => {},
  lighten: () => {},
  rest: () => {},
  hold: () => () => {},
  kanaOf: async () => [],
  wordsIn: async (words) => words.map(() => null),
  opensIn: async (lines) => lines.map((l) => l.tokens.map(() => [])),
  haveEntry: async (words) => words.map(() => true),
  scanText: async (text, at) => MOCK_WORDS.filter((w) => text[at] === w.word).map((w) => ({ from: at, to: at + 1, word: w.word, reading: w.kana, entry: { word: w, others: [], sure: true } })),
  async analyzeMedia(url, { onProgress, signal }) {
    const full = track(await read(url), 16000)
    for (let i = 1; i <= 8; i++) {
      await sleep(90)
      signal?.throwIfAborted()
      const upto = Math.floor((full.hz.length * i) / 8)
      onProgress?.({ fraction: i / 8, partial: { ...full, hz: full.hz.map((h, k) => (k < upto ? h : 0)) } })
    }
    return full
  },
  analyzeSamples: async (s, r) => track(s, r),
  serializeTrack: () => null,
  deserializeTrack: () => null,
  spokenTimes: async ({ line, start, end }) => ({ timings: line.morae.map((_, i) => ({ start: start + (i * (end - start)) / line.morae.length, end: start + ((i + 1) * (end - start)) / line.morae.length })), by: 'guess' }),
  async loadSamples(url, start, end) { return (await read(url)).slice(Math.round(start * 16000), Math.round(end * 16000)) },
  findPhrases(t) {
    const out = []
    let from = -1
    let quiet = 0
    for (let i = 0; i < t.energyDb.length; i++) {
      if (t.energyDb[i] > -40) { if (from < 0) from = i; quiet = 0 } else if (from >= 0 && ++quiet > 25) {
        out.push({ id: `p${out.length}`, start: from * HOP, end: (i - 20) * HOP, text: '' })
        from = -1
      }
    }
    return out
  },
  async listMics() {
    return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput').map((d) => ({ deviceId: d.deviceId, label: d.label }))
  },
  async openMic(): Promise<MicSession> {
    const forced = new URLSearchParams(location.search).get('mic')
    if (forced) throw new DOMException('no', forced)
    const cbs = new Set<(f: LivePitchFrame) => void>()
    let t0 = -1
    const timer = setInterval(() => {
      const t = t0 < 0 ? -1 : (performance.now() - t0) / 1000
      const line = onScreen
      const lead = 0.45
      const at = line.length && t >= 0 ? line[0].t + t - lead : performance.now() / 1000
      const p = line.length && t >= 0 ? line.find((q) => q.t >= at) : undefined
      const on = p ? p.st !== null && at >= line[0].t : t < 0 && Math.sin(performance.now() / 600) > -0.3
      const f: LivePitchFrame = { t, at: performance.now() / 1000, hz: on ? 128 * 2 ** (((p?.st ?? Math.sin(performance.now() / 500) * 4) + wobble(at)) / 12) : 0, confidence: on ? 0.9 : 0, rmsDb: on ? -22 + Math.random() * 6 : -66 }
      cbs.forEach((cb) => cb(f))
    }, 16)
    return {
      label: 'Fake microphone',
      startRecording: async () => { await sleep(30); t0 = performance.now(); return 0 },
      async stopRecording(): Promise<Recording> {
        const durationSec = t0 < 0 ? 0 : (performance.now() - t0) / 1000
        t0 = -1
        const samples = new Float32Array(Math.max(1, Math.round(durationSec * 16000)))
        for (let i = 0; i < samples.length; i++) samples[i] = 0.2 * Math.sin((i / 16000) * 2 * Math.PI * (140 + 25 * Math.sin(i / 4000)))
        return { samples, sampleRate: 16000, durationSec, peak: 0.2 }
      },
      onFrame(cb) { cbs.add(cb); return () => void cbs.delete(cb) },
      close: async () => clearInterval(timer),
    }
  },
  calibrateLatency: async () => { await sleep(1200); return 84 },
  analyzeText: async (text) => tokenise(text),
  readingsAt: async (text, at) => (text.startsWith('方', at) ? ['ほう', 'かた', 'がた'] : []),
  hearReadings: async () => [],
  searchWords: async ({ text }) => MOCK_WORDS.filter((w) => !text || w.word.includes(text) || w.kana.startsWith(text)),
  wordEntry: async ({ surface }) => ({ word: MOCK_WORDS.find((w) => w.word === surface) ?? MOCK_WORDS[0], others: MOCK_WORDS.slice(1, 3), sure: true }),
  alignMorae: align,
  placeMorae: async (line, track, start, end) => align(line, track, start, end),
  toSemitones(t, start, end) { const c = curve(t, start, end); onScreen = c.points; return c },
  async measurePair(_take, short, long) { await sleep(300); return { x: [0, 0, 0, 0, 0, 0, 0, 0], short: short.map(() => 0.2), long: long.map(() => 0.17), at: 1 } },
  async correctPitch(take) { await sleep(200); return take },
  async scoreTake({ reference, start, end, line }) {
    await sleep(350)
    const problem = new URLSearchParams(location.search).get('problem') as TakeResult['problem'] | null
    const { points } = curve(reference, start, end)
    const original = points.map((p) => ({ t: p.t - start, st: p.st }))
    const yoursAligned = original.map((p) => ({ t: p.t, st: p.st === null ? null : p.st * 0.8 + wobble(p.t + start) }))
    const yours = yoursAligned.map((p) => ({ t: p.t * 1.08 + 0.05, st: p.st }))
    const timings = line ? align(line, reference, start, end) : []
    const a = moraHeights(points, timings)
    const b = moraHeights(yoursAligned.map((p) => ({ t: p.t + start, st: p.st })), timings)
    const morae: MoraResult[] = a.map((v, index) => {
      const deltaSt = b[index] - v
      const verdict: MoraVerdict = index % 11 === 7 ? 'late' : index % 17 === 9 ? 'missed' : index % 13 === 5 ? 'unscored' : Math.abs(deltaSt) < 0.8 ? 'great' : Math.abs(deltaSt) < 1.4 ? 'ok' : deltaSt > 0 ? 'high' : 'low'
      return { index, score: Math.max(0, 100 - Math.abs(deltaSt) * 22), deltaSt, deltaSec: 0.04, verdict, ...(verdict === 'missed' || !timings[index] ? {} : { takeStart: 0.5 + (timings[index].start - start) * 1.08, takeEnd: 0.5 + (timings[index].end - start) * 1.08 }) }
    })
    const melody = morae.length ? morae.reduce((s, m) => s + (m.score ?? 0), 0) / morae.length : 82
    const total = melody * 0.6 + 88 * 0.25 + 79 * 0.15
    const off = morae.filter((m) => m.verdict === 'high' || m.verdict === 'low')
    const grade: Grade = gradeFor(total)
    return {
      total, grade, parts: { melody, rhythm: 88, sound: 79 }, original, yours, yoursAligned, morae, problem: problem ?? undefined,
      notes: [
        { severity: 'good', text: 'Your timing follows the original closely.' },
        ...(off.length && line ? [{ severity: 'fix' as const, text: `「${line.morae[off[0].index].kana}」 is too ${off[0].verdict === 'high' ? 'high' : 'low'}. Let your voice ${off[0].verdict === 'high' ? 'fall' : 'rise'} there.`, moraIndexes: [off[0].index] }] : []),
        { severity: 'tip', text: 'Your voice moves over a smaller range than the original. Exaggerate a little.' },
      ],
    }
  },
  encodeWav: ({ samples, sampleRate }) => {
    const v = new DataView(new ArrayBuffer(44 + samples.length * 2))
    const tag = (at: number, s: string) => [...s].forEach((ch, i) => v.setUint8(at + i, ch.charCodeAt(0)))
    tag(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); tag(8, 'WAVEfmt '); v.setUint32(16, 16, true)
    v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true)
    tag(36, 'data'); v.setUint32(40, samples.length * 2, true)
    samples.forEach((x, i) => v.setInt16(44 + i * 2, x * 32767, true))
    return v.buffer
  },
  toRomaji: (k) => k,
}
