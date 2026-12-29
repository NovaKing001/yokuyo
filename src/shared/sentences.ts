/** What the synthetic voice says at once, and more than anyone would repeat. */
const LONGEST = 300
const PAIRS: Record<string, string> = { '「': '」', '『': '』', '（': '）', '(': ')', '“': '”', '〈': '〉', '《': '》', '【': '】', '［': '］', '〔': '〕' }
const CLOSERS = new Set(Object.values(PAIRS))
const ENDS = /[。！？!?\n]/
const SPACE = /[\s　]/

/** Which bracket closes which. One that is never closed stands for nothing: novels open a 「 for every paragraph of a long letter. */
function pairs(text: string): Map<number, number> {
  const out = new Map<number, number>()
  const open: { at: number; close: string }[] = []
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (Object.hasOwn(PAIRS, c)) open.push({ at: i, close: PAIRS[c] })
    else if (CLOSERS.has(c)) {
      const k = open.findLastIndex((o) => o.close === c)
      if (k < 0) continue
      out.set(open[k].at, i)
      open.length = k
    }
  }
  return out
}

type Span = { from: number; to: number }
function cut(text: string, from: number, to: number, quotes: Map<number, number>): Span[] {
  const out: Span[] = []
  let start = from
  let i = from
  const spaces = (): boolean => { const at = i; while (i < to && SPACE.test(text[i])) i++; return i > at }
  const end = (): void => { spaces(); out.push({ from: start, to: i }); start = i }
  while (i < to) {
    const close = quotes.get(i)
    if (close !== undefined && close < to) {
      // 「はい。」「いいえ。」 are two; 「はい。」と言った is one.
      const whole = text[i] === '「' && (i === start || ENDS.test(text[close - 1]))
      i = close + 1
      if (whole && (text[i] === '「' || (ENDS.test(text[close - 1]) && SPACE.test(text[i] ?? '')))) end()
      continue
    }
    const c = text[i++]
    if (!ENDS.test(c) && !(c === '.' && SPACE.test(text[i] ?? ''))) continue
    // !? and 。」 belong to the sentence that they end, and so does と言った after the end of a quote that was opened.
    let line = c === '\n'
    while (i < to && (ENDS.test(text[i]) || CLOSERS.has(text[i]))) line ||= text[i++] === '\n'
    if (line || i === to || !CLOSERS.has(text[i - 1]) || SPACE.test(text[i]) || Object.hasOwn(PAIRS, text[i])) end()
  }
  if (start < to) out.push({ from: start, to })
  return out
}

/** Where a sentence without any other end is cut: after a comma if there is one. */
function chop(text: string, { from, to }: Span): Span[] {
  const out: Span[] = []
  while (to - from > LONGEST) {
    const part = text.slice(from, from + LONGEST)
    const at = Math.max(part.lastIndexOf('、'), part.lastIndexOf('，'), part.lastIndexOf(','), part.lastIndexOf('　'), part.lastIndexOf(' ')) + 1
    const last = part.charCodeAt(LONGEST - 1)
    const next = from + (at > LONGEST / 3 ? at : last >= 0xd800 && last < 0xdc00 ? LONGEST - 1 : LONGEST)
    out.push({ from, to: next })
    from = next
  }
  out.push({ from, to })
  return out
}

/** Splits a text into sentences: [from, to) of each, all of it covered. A quote 「はい。そうです。」と言った stays in one piece,
 *  unless that makes it longer than anyone could say at once. */
export function splitSentences(text: string): { from: number; to: number }[] {
  const quotes = pairs(text)
  const short = (s: Span): Span[] => {
    if (s.to - s.from <= LONGEST) return [s]
    // The longest quote in it is opened, as often as needed.
    let widest = -1
    for (const [a, b] of quotes) if (a >= s.from && b < s.to && (widest < 0 || b - a > quotes.get(widest)! - widest)) widest = a
    if (widest < 0) return chop(text, s)
    quotes.delete(widest)
    return cut(text, s.from, s.to, quotes).flatMap(short)
  }
  return cut(text, 0, text.length, quotes).flatMap(short)
}
