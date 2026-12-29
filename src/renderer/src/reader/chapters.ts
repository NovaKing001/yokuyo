import type { BookChapter } from '@shared/books'

/** The chapters around the one that is read. A whole book never stays in memory. */
export class Chapters {
  private have = new Map<number, BookChapter>()
  private coming = new Map<number, Promise<BookChapter>>()
  constructor(readonly id: string, readonly count: number) {}
  peek(i: number): BookChapter | undefined { return this.have.get(i) }
  load(i: number): Promise<BookChapter> {
    const now = this.have.get(i)
    if (now) return Promise.resolve(now)
    let p = this.coming.get(i)
    if (!p) {
      p = window.yokuyo.books.chapter(this.id, i).then((c) => { this.have.set(i, c); return c }).finally(() => this.coming.delete(i))
      this.coming.set(i, p)
    }
    return p
  }
  /** Lets go of all but these and their neighbors. */
  keep(from: number, to: number): void { for (const i of this.have.keys()) if (i < from - 1 || i > to + 1) this.have.delete(i) }
  /** The next chapter with something in it; null at the end of the book. */
  async beside(i: number, step: 1 | -1): Promise<number | null> {
    for (let c = i + step; c >= 0 && c < this.count; c += step) if ((await this.load(c)).blocks.some((b) => b.type !== 'break')) return c
    return null
  }
}
