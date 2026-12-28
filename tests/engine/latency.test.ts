import { expect, it } from 'vitest'
import { agreeOnLatency, clickSignal, findClicks, leadIn } from '../../src/engine/mic/mic'

const rate = 48000, click = clickSignal(rate), at = Array.from({ length: 6 }, (_, i) => rate * (0.4 + i * 0.55))
const noise = (n: number, a: number) => { let s = 1; return Float32Array.from({ length: n }, () => { s = (s * 16807) % 2147483647; return a * ((s / 2147483647) * 2 - 1) }) }
it('measures the round trip through noise and an echo', () => {
  const x = noise(rate * 4, 0.01), delay = Math.round(0.137 * rate)
  for (const c of at) for (let i = 0; i < click.length; i++) { x[c + delay + i] += click[i] * 0.05; x[c + delay + 900 + i] += click[i] * 0.045 }
  expect(Math.abs(agreeOnLatency(findClicks(x, click, at, rate / 2), rate)! - 137)).toBeLessThanOrEqual(1)
})
it('says nothing when it hears nothing', () => { expect(agreeOnLatency(findClicks(noise(rate * 4, 0.05), click, at, rate / 2), rate)).toBeNull() })
it('keeps what was said just before the recording, but not a beep', () => {
  const hum = (sec: number, a = 0.05) => Float32Array.from({ length: Math.round(sec * rate) }, (_, i) => a * (Math.sin((2 * Math.PI * 95 * i) / rate) + 0.6 * Math.sin((2 * Math.PI * 190 * i) / rate) + 0.5 * Math.sin((2 * Math.PI * 740 * i) / rate)))
  const beep = Float32Array.from({ length: rate * 0.09 }, (_, i) => 0.1 * Math.sin((2 * Math.PI * 740 * i) / rate)), still = (sec: number) => noise(Math.round(sec * rate), 0.0005)
  const join = (...p: Float32Array[]) => { const o = new Float32Array(p.reduce((n, q) => n + q.length, 0)); let i = 0; for (const q of p) { o.set(q, i); i += q.length } return o }
  expect(leadIn(join(still(0.5)), rate, [740])).toBe(0)
  expect(leadIn(join(hum(0.2), still(0.3)), rate, [740])).toBe(0)
  const early = leadIn(join(still(0.35), hum(0.15)), rate, [740]) / rate
  expect(early).toBeGreaterThan(0.14); expect(early).toBeLessThan(0.2)
  expect(leadIn(join(still(0.38), beep, still(0.02)), rate, [740])).toBe(0)
  const both = leadIn(join(still(0.2), beep, still(0.06), hum(0.15)), rate, [740]) / rate
  expect(both).toBeGreaterThan(0.14); expect(both).toBeLessThan(0.2)
  // The closure of a っ or a stop does not end what was said early, a longer silence does.
  const kippu = leadIn(join(still(0.2), hum(0.08), still(0.09), hum(0.12)), rate, [740]) / rate
  expect(kippu).toBeGreaterThan(0.28); expect(kippu).toBeLessThan(0.34)
  expect(leadIn(join(hum(0.1), still(0.2), hum(0.1)), rate, [740]) / rate).toBeLessThan(0.15)
})
