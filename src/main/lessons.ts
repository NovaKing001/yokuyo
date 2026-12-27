import { appendFile, mkdir, readFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { LessonAnswer } from '@shared/types'
import { serial } from './store'

const isAnswer = (a: LessonAnswer): boolean => typeof a?.lesson === 'string' && typeof a.clip === 'string' && typeof a.right === 'boolean' && Number.isFinite(a.at)

/** Every answer of the listening lessons, one line of JSON each. */
export class Lessons {
  private all: LessonAnswer[] = []
  constructor(private readonly file: string) {}

  async load(): Promise<void> {
    const text = await readFile(this.file, 'utf8').catch(() => '')
    this.all = text.split('\n').flatMap((line) => {
      try {
        const a = JSON.parse(line) as LessonAnswer
        return isAnswer(a) ? [a] : []
      } catch {
        return []
      }
    })
  }
  answers = (): LessonAnswer[] => this.all

  async save({ lesson, clip, right }: Omit<LessonAnswer, 'at'>): Promise<LessonAnswer> {
    const a: LessonAnswer = { lesson: String(lesson).slice(0, 40), clip: String(clip).slice(0, 40), right: !!right, at: Date.now() }
    this.all.push(a)
    await serial(this.file, async () => {
      await mkdir(dirname(this.file), { recursive: true })
      await appendFile(this.file, `${JSON.stringify(a)}\n`)
    })
    return a
  }
}
