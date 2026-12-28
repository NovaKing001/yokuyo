import type { Recording } from '@shared/types'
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
/** Plays what the learner just said, about as loud as the clips. */
export async function playTake({ samples, sampleRate, peak }: Recording): Promise<void> {
  hush()
  ctx ??= new AudioContext()
  if (ctx.state === 'suspended') await ctx.resume()
  const buffer = ctx.createBuffer(1, Math.max(1, samples.length), sampleRate)
  buffer.copyToChannel(new Float32Array(samples), 0)
  await start(buffer, Math.min(8, 0.6 / Math.max(0.02, peak)))
}
function start(buffer: AudioBuffer, level: number): Promise<void> {
  const src = ctx!.createBufferSource()
  const gain = ctx!.createGain()
  gain.gain.value = level
  src.buffer = buffer
  src.connect(gain).connect(ctx!.destination)
  now = src
  return new Promise((done) => { src.onended = () => done(); src.start() })
}
/** Plays the bytes of a sound file as loud as the settings say. */
export async function playBytes(bytes: ArrayBuffer): Promise<void> {
  hush()
  const mine = turn
  ctx ??= new AudioContext()
  if (ctx.state === 'suspended') await ctx.resume()
  // decoding takes the bytes away, and they may be wanted again
  const buffer = await ctx.decodeAudioData(bytes.slice(0))
  if (mine !== turn) return
  const { volume, muted } = useApp.getState().settings
  await start(buffer, muted ? 0 : volume)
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
  await start(buffer, c.gain * (muted ? 0 : volume))
}
