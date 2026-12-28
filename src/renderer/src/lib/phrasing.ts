import type { Cue, CueWord, LineText, MoraTiming, TextToken } from '@shared/types'
import { canCut, mergeCues, oneRow, splitCue, type Cut, type Sounds } from './lines'

/** Longer silences than this part two lines for good, unless a word goes on after it. */
const APART = 0.7
/** How much is looked at in one go, in seconds. */
const STRETCH = 20
/** What a break has to be worth before it is made in a line of a comfortable length. */
const COST = 2.2

const spoken = (t?: TextToken) => !!t && t.moraCount > 0
const space = (t: TextToken) => !t.surface.trim()
const POLITE = /(?:です|ます|でした|ました|ません|ましょう|でしょう|ください|下さい)$/
const FINAL = /(?:です|ます|でした|ました|ません|ましょう|でしょう|だ|た|い|る|う)(?:よね|よな|かな|ね|よ|な|か|わ|ぞ)$/
/** Verbs that only help the one before them: 行って|みる, 使って|います */
const HELPER = /^(?:い|いる|いれ|いた|み|みる|みれ|しまう|しまい|しまっ|おり|おる|おき|おく|おい|あり|ある|あっ|くだ|下さ|いただ|頂|もら|あげ|くれ|き|くる|来|いく|いき|いっ|行|ほしい|欲しい|ない|なり|なる|なら)/

/** Nothing describes these, so a verb before them has ended its sentence. */
const OWN = /^(?:何|誰|だれ|どこ|いつ|なぜ|どう|これ|それ|あれ|ここ|そこ|私|僕|俺)/

/** How natural a new line before token i is; null where a word or a phrase would be torn apart. */
export function breakBefore({ text, tokens }: LineText, i: number): number | null {
  const next = tokens[i]
  if (!next || space(next)) return null
  let at = i - 1
  while (at >= 0 && space(tokens[at])) at--
  if (at < 0) return null
  const char = tokens.slice(0, i).reduce((n, t) => n + t.surface.length, 0)
  if (!canCut(text, char)) return null
  let score = at < i - 1 ? 0.4 : 0
  if (next.pos === '感動詞' || next.pos === '接続詞') score += 1.5

  // Marks count by themselves, and so does what stands before them.
  let marked = false
  while (at >= 0 && !spoken(tokens[at])) {
    const mark = tokens[at].surface
    if (/[。．！？!?…]/.test(mark)) { score += 6; marked = true } else if (/[、，,]/.test(mark)) { score += 2.5; marked = true }
    at--
  }
  const last = tokens[at]
  if (!last) return null
  const before = tokens[at - 1]
  if (!marked) {
    const hello = last.pos === '感動詞'
    if (/^(?:助詞|助動詞)$/.test(next.pos) && !(hello && /^と/.test(next.surface))) return null
    if (last.pos === '接頭詞' || (last.pos === '動詞' && next.pos === '動詞')) return null
    if (last.pos === '名詞' && next.pos === '名詞') score -= 2
    if (last.pos === '名詞' && /^(?:し|する|すれ|さ|せ|でき|出来)/.test(next.surface) && next.pos === '動詞') return null
    if (last.pos === '連体詞' || (last.pos === '助動詞' && last.surface === 'な')) return null
    if (last.surface === 'の' && last.pos === '助詞') score -= 2
    if (/[てで]$/.test(last.surface) && last.pos === '助詞' && HELPER.test(next.surface) && next.pos !== '名詞') return null
    if (/^(?:たら|だら|ば)$/.test(last.surface) && /^(?:いい|良い|よい|よかっ|どう|だめ|ダメ)/.test(next.surface)) return null
    if (last.pos === '形容詞' && /^(?:ない|なる|なっ|なり)/.test(next.surface)) return null
  }

  const head = tokens.slice(0, at + 1).map((t) => t.surface).join('')
  const verbal = /^(?:動詞|助動詞|形容詞)$/.test(before?.pos ?? '')
  if (POLITE.test(head)) score += 4.5
  else if (/という(?:わけ|こと)で$/.test(head)) score += 1.8
  else if (last.surface === 'か' && /^(?:わか|分か|知|どう|聞|決|見)/.test(next.surface)) score += 0 // いいか|わからない is one thought
  else if (last.pos === '助詞' && FINAL.test(head)) score += 4
  else if (last.pos === '助詞') {
    const s = last.surface
    if (/^(?:ね|さ)$/.test(s)) score += 2
    else if (/^(?:けど|けれど|けれども|ので|のに|し|ながら|ものの)$/.test(s) || (/^(?:から|が)$/.test(s) && verbal)) score += 1.8
    else if (/^(?:て|で|ば|たり)$/.test(s) && verbal) score += 1.2
    else if (s === 'は') score += 1
    else if (s === 'も') score += 0.6
    else if (s !== 'の') score += 0.3
  } else if (/^(?:たら|だら|なら)$/.test(last.surface)) score += 1.5
  else if (last.pos === '感動詞') score += 1
  else if (/^(?:動詞|助動詞|形容詞)$/.test(last.pos)) score += OWN.test(next.surface) ? 3 : next.pos === '名詞' ? -0.5 : 0.8 // before a noun it describes that noun
  return score
}

/** How much a line of this length is disliked: too short to be a phrase, or too long for one breath. */
function strain(sec: number): number {
  return Math.max(0, 1.6 - sec) * 2.8 + Math.max(0, sec - 3.5) * 0.9 + Math.max(0, sec - 7) * 2
}

/** The places at which this stretch of speech falls into phrases, going by its grammar and by the pauses in the voice. */
export function phraseCuts(line: LineText, timings: MoraTiming[], start: number, end: number): Cut[] {
  if (!timings.length || timings.length !== line.morae.length) return []
  interface Spot { char: number; end: number; start: number; worth: number }
  const spots: Spot[] = []
  let char = 0
  line.tokens.forEach((t, i) => {
    const worth = i ? breakBefore(line, i) : null
    const a = timings[t.moraStart - 1]
    const b = timings[t.moraStart]
    if (worth !== null && a && b) {
      const pause = Math.max(0, b.start - a.end)
      spots.push({ char, end: a.end, start: b.start, worth: worth + Math.min(1, pause) * 6 - COST })
    }
    char += t.surface.length
  })
  // The best way to get to each place, and to the end
  const best = [...spots, { end, worth: 0 }].map(() => ({ score: -Infinity, from: -1 }))
  best.forEach((b, k) => {
    const to = spots[k]?.end ?? end
    const worth = spots[k]?.worth ?? 0
    b.score = worth - strain(to - start)
    for (let j = 0; j < k; j++) {
      const score = best[j].score + worth - strain(to - spots[j].start)
      if (score > b.score) { b.score = score; b.from = j }
    }
  })
  const out: Cut[] = []
  for (let k = best.at(-1)!.from; k >= 0; k = best[k].from) out.unshift({ char: spots[k].char, by: 0 })
  return out
}

export interface Ears {
  read(text: string): Promise<LineText | null>
  align(line: LineText, start: number, end: number, words?: CueWord[]): Promise<MoraTiming[]>
}

/** Without a mark between them, a sentence and the kana that open the next one are read as a single unknown word. */
const RUN_ON = /(?<=(?:です|ます|でした|ました|ません|ましょう|でしょう|ください)(?:よね|ね|よ|か)?)(?=はい|それ|そし|そう|その|これ|この|こう|でも|では|じゃあ|まあ|まず|あの|えー|えっと|さあ|さて|なので|だから|ちなみ|いや|うん|ほら|なんか|ちょっと|もう|とりあえず)/
async function readRow(row: string, { read }: Ears): Promise<LineText | null> {
  const parts = await Promise.all(row.split(RUN_ON).map(read))
  if (parts.length === 1 || parts.some((p) => !p)) return read(row)
  const all: LineText = { text: row, tokens: [], morae: [] }
  for (const p of parts as LineText[]) {
    const [t, m] = [all.tokens.length, all.morae.length]
    all.tokens.push(...p.tokens.map((x) => ({ ...x, moraStart: x.moraStart + m })))
    all.morae.push(...p.morae.map((x) => ({ ...x, tokenIndex: x.tokenIndex + t })))
  }
  return all
}

/** Whether what is said in one line goes on in the next. */
async function goesOn(a: Cue, b: Cue, ears: Ears): Promise<boolean> {
  if (/[。．！？!?]\s*$/.test(a.text) || b.start - a.end > 2.5) return false
  if (b.start - a.end < APART) return true
  const head = oneRow(a.text).slice(-30)
  const line = await readRow(head + oneRow(b.text).slice(0, 30), ears)
  if (!line) return false
  let char = 0
  for (let i = 0; i < line.tokens.length && char <= head.length; i++) {
    if (char === head.length) return breakBefore(line, i) === null
    char += line.tokens[i].surface.length
  }
  return true // in the middle of a word
}

/** Lines cut anew where the speaker's phrases end. Their words stay as they are; a line that was good already stays the same line. */
export async function intoPhrases(cues: Cue[], ears: Ears, o: { onProgress?: (fraction: number) => void } = {}): Promise<Cue[]> {
  const out: Cue[] = []
  let rest: Cue | null = null
  for (let i = 0; i < cues.length || rest;) {
    let now: Cue = rest ?? cues[i++]
    rest = null
    let more = false
    while (now.text.trim() && cues[i]?.text.trim() && (more = await goesOn(now, cues[i], ears)) && now.end - now.start < STRETCH) now = mergeCues([now, cues[i++]], 0)[0]
    if (now.end - now.start < 2 || !now.text.trim()) { out.push(now); continue }
    const text = await readRow(oneRow(now.text), ears)
    const sounds: Sounds = { text, timings: text?.morae.length ? await ears.align(text, now.start, now.end, now.words) : [] }
    const lines = text ? splitCue(now, phraseCuts(text, sounds.timings, now.start, now.end), sounds) : [now]
    // The last phrase may go on in what comes next, so it is looked at again together with that.
    if (more && i < cues.length && lines.length > 1) rest = lines.pop()!
    out.push(...lines)
    o.onProgress?.(i / cues.length)
  }
  const old = new Map(cues.map((c) => [`${Math.round(c.start)}/${c.text}`, c]))
  return out.map((c) => [0, -1, 1].map((d) => old.get(`${Math.round(c.start) + d}/${c.text}`)).find((x) => x && Math.abs(x.start - c.start) < 0.3 && Math.abs(x.end - c.end) < 0.5) ?? c)
}
