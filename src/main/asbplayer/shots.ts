import { randomUUID } from 'node:crypto'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Ffmpeg } from '../media/ffmpeg'
import { readJson, writeJson } from '../store'
import type { Card } from './lines'

/** Lines of one video share a recording, so each keeps its own picture and its own time in the video. Seconds. */
export interface Shot {
  /** where the line is in the recording */
  start: number
  end: number
  /** the picture, inside the item's folder; left out when there is none */
  file?: string
  /** when the line comes in the original video */
  at: number
  /** the line's key, to find the entry when the line is recorded again */
  line: string
}
export const SHOTS_FILE = 'shots.json'
const FOLDER = 'shots'

/** Makes a picture for the item in `dir`. A line without one is still worth having, so trouble here is no error. */
async function savePicture(ff: Ffmpeg, dir: string, image: Card['image']): Promise<string | undefined> {
  if (!image) return undefined
  const name = randomUUID().slice(0, 12)
  const raw = join(dir, FOLDER, `${name}.raw`)
  const file = `${FOLDER}/${name}.jpg`
  try {
    await mkdir(join(dir, FOLDER), { recursive: true })
    await writeFile(raw, Buffer.from(image.base64, 'base64'))
    await ff.exec(['-i', raw, '-frames:v', '1', '-vf', "scale=w=-2:h='min(640,ih)'", '-q:v', '4', '-pix_fmt', 'yuvj420p', '-f', 'image2', '-update', '1', join(dir, file)])
    return file
  } catch {
    await rm(join(dir, file), { force: true }).catch(() => undefined)
    return undefined
  } finally {
    await rm(raw, { force: true }).catch(() => undefined)
  }
}

/** Notes picture and time of a line; an earlier entry of the same line is replaced, and its picture deleted. */
export async function addShot(ff: Ffmpeg, dir: string, shot: Omit<Shot, 'file'>, image: Card['image']): Promise<void> {
  const file = await savePicture(ff, dir, image)
  const path = join(dir, SHOTS_FILE)
  const had = await readJson<Shot[]>(path)
  const shots = Array.isArray(had) ? had : []
  await writeJson(path, [...shots.filter((s) => s.line !== shot.line), { ...shot, ...(file ? { file } : {}) }])
  for (const s of shots) if (s.line === shot.line && s.file) await rm(join(dir, s.file), { force: true }).catch(() => undefined)
}
