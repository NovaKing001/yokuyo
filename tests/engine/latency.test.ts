import { expect, it } from 'vitest'
import { agreeOnLatency, clickSignal, findClicks } from '../../src/engine/mic/mic'

const rate = 48000, click = clickSignal(rate), at = Array.from({ length: 6 }, (_, i) => rate * (0.4 + i * 0.55))
const noise = (n: number, a: number) => { let s = 1; return Float32Array.from({ length: n }, () => { s = (s * 16807) % 2147483647; return a * ((s / 2147483647) * 2 - 1) }) }
it('measures the round trip through noise and an echo', () => {
  const x = noise(rate * 4, 0.01), delay = Math.round(0.137 * rate)
  for (const c of at) for (let i = 0; i < click.length; i++) { x[c + delay + i] += click[i] * 0.05; x[c + delay + 900 + i] += click[i] * 0.045 }
  expect(Math.abs(agreeOnLatency(findClicks(x, click, at, rate / 2), rate)! - 137)).toBeLessThanOrEqual(1)
})
it('says nothing when it hears nothing', () => { expect(agreeOnLatency(findClicks(noise(rate * 4, 0.05), click, at, rate / 2), rate)).toBeNull() })
