import { parseBook, type Clip, type LessonBook } from '@/lib/lessons'
import { useApp } from '@/store/app'

const at = (file: string) => new URL(`lessons/${file}`, document.baseURI).href

let book: Promise<LessonBook> | undefined
export function loadBook(): Promise<LessonBook> {
  book ??= fetch(at('lessons.json')).then(async (r) => {
    if (!r.ok) throw new Error('The lessons are missing from this build.')
    return parseBook(await r.json())
  }).catch((e) => { book = undefined; throw e })
  return book
}

let ctx: AudioContext | undefined
let now: AudioBufferSourceNode | undefined
let turn = 0
const sounds = new Map<string, Promise<AudioBuffer>>()

function sound(c: Clip): Promise<AudioBuffer> {
  let s = sounds.get(c.id)
  if (!s) {
    s = fetch(at(c.file)).then((r) => r.arrayBuffer()).then((b) => ctx!.decodeAudioData(b))
    s.catch(() => sounds.delete(c.id))
    sounds.set(c.id, s)
  }
  return s
}
export function hush() {
  turn++
  try { now?.stop() } catch { /* not started */ }
  now = undefined
}
/** Plays a clip and resolves at its end, or as soon as something else is played. */
export async function play(c: Clip): Promise<void> {
  hush()
  const mine = turn
  ctx ??= new AudioContext()
  if (ctx.state === 'suspended') await ctx.resume()
  const buffer = await sound(c)
  if (mine !== turn) return
  const { volume, muted } = useApp.getState().settings
  const src = ctx.createBufferSource()
  const gain = ctx.createGain()
  gain.gain.value = c.gain * (muted ? 0 : volume)
  src.buffer = buffer
  src.connect(gain).connect(ctx.destination)
  now = src
  await new Promise<void>((done) => { src.onended = () => done(); src.start() })
}
