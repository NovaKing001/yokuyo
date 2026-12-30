import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AnkiRequest, AnkiResult } from '../../src/shared/types'

vi.stubGlobal('window', { yokuyo: {} })
const { mineAll } = await import('../../src/renderer/src/anki/mine')
const { useApp } = await import('../../src/renderer/src/store/app')

let send: (r: AnkiRequest) => Promise<AnkiResult>, undo: ReturnType<typeof vi.fn>, drop: ReturnType<typeof vi.fn>
let waiting: { id: string }[]
const toasts = () => useApp.getState().toasts
const last = () => toasts().at(-1)!
beforeEach(() => {
  vi.useFakeTimers()
  waiting = []
  undo = vi.fn(async () => {})
  drop = vi.fn(async (id: string) => { waiting = waiting.filter((w) => w.id !== id) })
  window.yokuyo = { anki: { send: (r: AnkiRequest) => send(r), undo, dropWaiting: drop, waiting: async () => waiting } } as unknown as typeof window.yokuyo
  useApp.setState({ toasts: [] })
})
afterEach(() => vi.useRealTimers())

describe('many cards at once', () => {
  it('keeps Undo when Anki was closed in the meantime', async () => {
    let i = 0
    send = vi.fn(async (): Promise<AnkiResult> => { i++; if (i < 3) return { status: 'added', undo: `u${i}` } as AnkiResult; waiting.push({ id: `w${i}` }); return { status: 'waiting', waitingId: `w${i}` } as AnkiResult })
    const done = mineAll(4, async () => ({}) as AnkiRequest)
    await done
    expect(last().text).toBe('Added 2 cards to Anki. 2 cards wait until Anki is open.')
    undo.mockRejectedValueOnce(new Error('Anki isn’t running.'))
    last().action!.run()
    await vi.advanceTimersByTimeAsync(10)
    expect(waiting).toEqual([])
    expect(last().text).toBe('2 cards are still in Anki. Anki isn’t running.')
    last().action!.run()
    await vi.advanceTimersByTimeAsync(10)
    expect(undo.mock.calls.map(([t]) => t)).toEqual(['u2', 'u2', 'u1'])
    expect(last().text).toBe('Undone in Anki')
  })
  it('tries a card once more, for Anki answers with odd errors while it shuts down', async () => {
    let i = 0
    send = vi.fn(async (): Promise<AnkiResult> => { if (++i === 2) throw new Error('Internal API error'); return (i < 2 ? { status: 'added', undo: 'u' } : { status: 'waiting', waitingId: `w${i}` }) as AnkiResult })
    const done = mineAll(3, async () => ({}) as AnkiRequest)
    await vi.advanceTimersByTimeAsync(2500)
    await done
    expect(last().text).toBe('Added 1 card to Anki. 2 cards wait until Anki is open.')
  })
  it('stops at what Anki keeps refusing', async () => {
    send = vi.fn(async () => { throw new Error('no such deck') })
    const done = mineAll(5, async () => ({}) as AnkiRequest)
    await vi.advanceTimersByTimeAsync(2500)
    await done
    expect(send).toHaveBeenCalledTimes(2)
    expect(last().text).toBe('no such deck')
  })
})
