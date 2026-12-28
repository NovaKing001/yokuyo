import type { LessonAnswer } from '@shared/types'
import { JsonLines } from './store'

const isAnswer = (a: LessonAnswer): boolean => typeof a?.lesson === 'string' && typeof a.clip === 'string' && typeof a.right === 'boolean' && Number.isFinite(a.at)

/** Every answer of the listening lessons, one line of JSON each. */
export class Lessons {
  private all: LessonAnswer[] = []
  private readonly file: JsonLines<LessonAnswer>
  constructor(path: string) {
    this.file = new JsonLines(path, (raw) => (isAnswer(raw as LessonAnswer) ? (raw as LessonAnswer) : null))
  }

  async load(): Promise<void> {
    this.all = await this.file.load()
  }
  answers = (): LessonAnswer[] => this.all

  async save({ lesson, clip, right }: Omit<LessonAnswer, 'at'>): Promise<LessonAnswer> {
    const a: LessonAnswer = { lesson: String(lesson).slice(0, 40), clip: String(clip).slice(0, 40), right: !!right, at: Date.now() }
    this.all.push(a)
    await this.file.append(a)
    return a
  }
}
