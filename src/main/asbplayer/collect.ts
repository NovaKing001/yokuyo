import { randomUUID } from 'node:crypto'
import { readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { AsbTaken, Cue, MediaSource } from '@shared/types'
import { UserError } from '../errors'
import type { Library, NewSubtitle } from '../library'
import type { Ffmpeg } from '../media/ffmpeg'
import { ANALYSIS_FILE, adoptThumb } from '../media/prepare'
import { appendWav, parseWav, wavHeader } from '../media/wav'
import { langLabel } from '../subtitles'
import { placeIn, type Card, type Line } from './lines'
import { addShot } from './shots'

type Source = Extract<MediaSource, { type: 'asbplayer' }>
const RATE = 48000
const MEDIA = 'media.wav'
/** silence between two lines, so that neither is heard in the other */
const GAP = 0.6
/** Longer than this, and a new recording is begun: the pitch of all of it is measured again after each line. */
const FULL = 20 * 60

const AUDIO_ERRORS: Record<number, string> = {
  1: 'This site protects its sound against recording, so asbplayer can’t pass it on.',
  2: 'asbplayer has lost the file of this video. Open it there again.',
}

/** The samples of a WAV that ffmpeg made. */
function samples(file: Buffer): Buffer {
  const info = parseWav(file, file.length)
  if (!info) throw new Error('Unexpected audio from ffmpeg')
  return file.subarray(info.dataOffset, info.dataOffset + info.dataBytes - (info.dataBytes % 2))
}
export function loudest(pcm: Buffer): number {
  let top = 0
  for (let i = 0; i + 1 < pcm.length; i += 2) top = Math.max(top, Math.abs(pcm.readInt16LE(i)))
  return top / 32768
}

/** Lines of one video are kept together: each new one is added to the end of the same recording. */
export class Collector {
  private turn: Promise<unknown> = Promise.resolve()
  constructor(private readonly library: Library, private readonly ff: Ffmpeg) {}

  private items = (source: Source) => this.library.list().filter((i) => i.source.type === 'asbplayer' && i.source.key === source.key && !i.missing)

  private async cuesOf(source: Source): Promise<{ mediaId: string; cue: Cue }[]> {
    const out: { mediaId: string; cue: Cue }[] = []
    for (const item of this.items(source)) {
      const main = item.subtitles.find((t) => t.origin === 'asbplayer')
      if (main) for (const cue of await this.library.cues(item.id, main.id).catch(() => [])) out.push({ mediaId: item.id, cue })
    }
    return out
  }
  collected = async (source: Source): Promise<Set<string>> => new Set((await this.cuesOf(source)).map(({ cue }) => cue.id.split('~')[0]))
  async find(source: Source, key: string): Promise<AsbTaken | null> {
    const had = (await this.cuesOf(source)).filter(({ cue }) => cue.id.split('~')[0] === key).at(-1)
    return had ? { mediaId: had.mediaId, at: had.cue.start } : null
  }

  add(req: { source: Source; title: string; line: Line; card: Card }): Promise<AsbTaken> {
    const next = this.turn.then(() => this.put(req))
    this.turn = next.catch(() => undefined)
    return next
  }

  private async put({ source, title, line, card }: { source: Source; title: string; line: Line; card: Card }): Promise<AsbTaken> {
    const { audio, image } = card
    if (audio?.error || !audio?.base64) throw new UserError(AUDIO_ERRORS[audio?.error ?? 0] ?? 'asbplayer couldn’t record the sound. If your browser shows “Enable audio recording”, click the asbplayer button at the top right of the browser, then try again.')
    const dir = await this.library.workDir()
    try {
      const clip = join(dir, `clip.${audio.extension}`)
      await writeFile(clip, Buffer.from(audio.base64, 'base64'))
      // back to normal speed when the video ran slower or faster; one step of the filter only goes down to a half
      const slow = 1 / audio.playbackRate
      const tempo = audio.playbackRate === 1 ? [] : slow < 0.5 ? ['atempo=0.5', `atempo=${slow / 0.5}`] : [`atempo=${slow}`]
      const wav = async (rate: number): Promise<Buffer> => {
        const out = join(dir, `clip-${rate}.wav`)
        await this.ff.exec(['-i', clip, '-map', '0:a:0', '-af', [...tempo, `aresample=${rate}`].join(','), '-ac', '1', '-c:a', 'pcm_s16le', '-f', 'wav', out])
        return samples(await readFile(out))
      }
      const full = await wav(RATE)
      const small = await wav(16000)
      const durationSec = small.length / 32000
      if (loudest(small) < 0.003) throw new UserError('The recording is silent. Is the video muted in the browser?')
      const place = placeIn(line, card, durationSec)
      if (!place) throw new UserError('asbplayer recorded another line. Pause the video on the line you want, then try again.')

      const old = (await this.items(source)).find((i) => i.durationSec < FULL)
      const from = old ? old.durationSec + GAP : 0
      const taken = new Set((await this.cuesOf(source)).map(({ cue }) => cue.id))
      const id = taken.has(line.key) ? `${line.key}~${randomUUID().slice(0, 4)}` : line.key
      const at = { id, start: round(from + place.start), end: round(from + place.end) }
      const shot = { start: at.start, end: at.end, at: round(line.start / 1000), line: line.key }
      const subtitles: NewSubtitle[] = [{ label: 'Japanese', lang: 'ja', origin: 'asbplayer', cues: [{ ...at, text: line.text }] }]
      if (line.translation) subtitles.push({ label: langLabel(line.translationLang ?? 'und'), lang: line.translationLang ?? 'und', origin: 'local', cues: [{ ...at, text: line.translation }] })
      if (old) {
        await this.library.extend(old.id, { durationSec: from + durationSec, subtitles, drop: (cue) => cue.split('~')[0] === line.key, sound: async (folder) => {
          await appendWav(join(folder, ANALYSIS_FILE), from, small, 16000)
          await appendWav(join(folder, MEDIA), from, full, RATE)
          await addShot(this.ff, folder, shot, image)
        } })
        return { mediaId: old.id, at: at.start }
      }
      await rm(clip)
      for (const rate of [RATE, 16000]) await rm(join(dir, `clip-${rate}.wav`))
      await writeFile(join(dir, MEDIA), Buffer.concat([wavHeader(full.length, RATE), full]))
      await writeFile(join(dir, ANALYSIS_FILE), Buffer.concat([wavHeader(small.length), small]))
      await addShot(this.ff, dir, shot, image)
      let thumbFile: string | undefined
      if (image) {
        const picture = join(dir, `picture.${image.extension}`)
        await writeFile(picture, Buffer.from(image.base64, 'base64'))
        thumbFile = await adoptThumb(this.ff, picture, dir)
        await rm(picture)
      }
      const item = await this.library.add(dir, { title, kind: 'audio', source, durationSec, mediaFile: MEDIA, thumbFile, subtitles })
      return { mediaId: item.id, at: at.start }
    } finally {
      await rm(dir, { recursive: true, force: true, maxRetries: 3 })
    }
  }
}
const round = (t: number): number => Math.round(t * 1000) / 1000
