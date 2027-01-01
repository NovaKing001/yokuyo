import { existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, vi } from 'vitest'

vi.mock('electron', () => ({ app: {}, BrowserWindow: {}, ClipboardItem: class {}, clipboard: {}, dialog: {}, shell: {} }))
const { clearOld, devFolder, startOver } = await import('../../src/main/dev-build')
const root = (): string => mkdtempSync(join(tmpdir(), 'dev-'))

test('keeps its data between starts, and starts empty with another build', () => {
  const r = root()
  const first = devFolder(r, 'a')
  writeFileSync(join(first, 'settings.json'), '{}')
  expect(devFolder(r, 'a')).toBe(first)
  const next = devFolder(r, 'b')
  expect(next).not.toBe(first)
  expect(readdirSync(next)).toEqual([])
})

test('starting over twice in the same moment still gives a new folder', () => {
  const r = root()
  expect(startOver(r, 'a', 5)).not.toBe(startOver(r, 'a', 5))
})

test('clears only what it made itself', () => {
  const r = root()
  mkdirSync(join(r, 'library'))
  mkdirSync(join(r, 'user-data folder'))
  clearOld(r) // nothing says which one counts, so nothing goes
  const old = devFolder(r, 'a')
  const now = devFolder(r, 'b')
  clearOld(r)
  expect([old, now, join(r, 'library'), join(r, 'user-data folder')].map(existsSync)).toEqual([false, true, true, true])
})

test('a damaged note means a new start, and never a path outside', () => {
  const r = root()
  writeFileSync(join(r, 'current.json'), '{"build":"a","folder":"../elsewhere"}')
  expect(devFolder(r, 'a').startsWith(join(r, 'user-'))).toBe(true)
})
