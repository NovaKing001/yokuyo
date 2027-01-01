import { describe, expect, it } from 'vitest'
import { move } from '../../src/main/move'

const busy = (times: number, code = 'EPERM') => {
  const o = { tries: 0, act: async () => { if (o.tries++ < times) throw Object.assign(new Error(code), { code }) } }
  return o
}

describe('moving a file', () => {
  it('waits on Windows while something else still reads it', async () => {
    const o = busy(2)
    await move('a', 'b', 'win32', o.act)
    expect(o.tries).toBe(3)
  })
  it('gives up at once when waiting would not help', async () => {
    for (const [platform, code] of [['win32', 'ENOENT'], ['linux', 'EPERM']]) {
      const o = busy(9, code)
      await expect(move('a', 'b', platform, o.act)).rejects.toThrow(code)
      expect(o.tries).toBe(1)
    }
  })
})
