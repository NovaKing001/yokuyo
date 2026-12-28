/** Two lines as one sentence: a space where no mark ends the first. */
export const joinLines = (a: string, b: string): string => (!a || !b ? a || b : `${a}${/[。．.！？!?…」』）)、,～〜]$/.test(a) ? '' : '　'}${b}`)

/** Where the word of the card stands after the sentence was changed: the place nearest to where it was. */
export function findAgain(sentence: string, word: string, near: number): [number, number] | undefined {
  let best = -1
  for (let i = word ? sentence.indexOf(word) : -1; i >= 0; i = sentence.indexOf(word, i + 1)) if (best < 0 || Math.abs(i - near) < Math.abs(best - near)) best = i
  return best < 0 ? undefined : [best, best + word.length]
}
