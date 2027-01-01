import { open } from 'node:fs/promises'
import { createReadStream, createWriteStream } from 'node:fs'
import { rm, stat } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import { move } from '../move'

export const WAV_HEADER = 44
export interface WavInfo { formatTag: number; channels: number; sampleRate: number; bits: number; dataOffset: number; dataBytes: number }

export function wavHeader(dataBytes: number, sampleRate = 16000, channels = 1, bits = 16): Buffer {
  const h = Buffer.alloc(WAV_HEADER)
  const block = (channels * bits) / 8
  h.write('RIFF', 0, 'latin1')
  h.writeUInt32LE(36 + dataBytes, 4)
  h.write('WAVEfmt ', 8, 'latin1')
  h.writeUInt32LE(16, 16)
  h.writeUInt16LE(1, 20)
  h.writeUInt16LE(channels, 22)
  h.writeUInt32LE(sampleRate, 24)
  h.writeUInt32LE(sampleRate * block, 28)
  h.writeUInt16LE(block, 32)
  h.writeUInt16LE(bits, 34)
  h.write('data', 36, 'latin1')
  h.writeUInt32LE(dataBytes, 40)
  return h
}

/** Walks the chunks at the start of a WAV; null when it isn't one. */
export function parseWav(head: Buffer, fileSize: number): WavInfo | null {
  if (head.length < 12 || head.toString('latin1', 0, 4) !== 'RIFF' || head.toString('latin1', 8, 12) !== 'WAVE') return null
  let info: Omit<WavInfo, 'dataOffset' | 'dataBytes'> | null = null
  for (let at = 12; at + 8 <= head.length; ) {
    const id = head.toString('latin1', at, at + 4)
    const size = head.readUInt32LE(at + 4)
    if (id === 'fmt ' && at + 24 <= head.length) {
      info = {
        formatTag: head.readUInt16LE(at + 8),
        channels: head.readUInt16LE(at + 10),
        sampleRate: head.readUInt32LE(at + 12),
        bits: head.readUInt16LE(at + 22),
      }
    }
    // a stream writer leaves a bogus size: trust the file length
    if (id === 'data') return info && { ...info, dataOffset: at + 8, dataBytes: Math.max(0, Math.min(size, fileSize - at - 8)) }
    at += 8 + size + (size & 1)
  }
  return null
}

export async function readWavInfo(path: string): Promise<WavInfo | null> {
  const f = await open(path, 'r')
  try {
    const { size } = await f.stat()
    const { buffer, bytesRead } = await f.read(Buffer.alloc(Math.min(size, 65536)), 0, Math.min(size, 65536), 0)
    return parseWav(buffer.subarray(0, bytesRead), size)
  } finally {
    await f.close()
  }
}

/** Puts samples at a time in a plain mono 16-bit WAV, with silence up to there. Whatever an earlier try left behind that place goes. */
export async function appendWav(path: string, atSec: number, pcm: Buffer, sampleRate: number): Promise<void> {
  const info = await readWavInfo(path)
  if (!info || info.dataOffset !== WAV_HEADER || info.channels !== 1 || info.sampleRate !== sampleRate || info.bits !== 16) throw new Error(`Unexpected audio to add to: ${JSON.stringify(info)}`)
  const at = Math.round(atSec * sampleRate) * 2
  const f = await open(path, 'r+')
  try {
    await f.truncate(WAV_HEADER + at) // a file that grows this way is filled with zeros
    await f.write(pcm, 0, pcm.length, WAV_HEADER + at)
    await f.write(wavHeader(at + pcm.length, sampleRate), 0, WAV_HEADER, 0)
  } finally {
    await f.close()
  }
}

/** Makes sure the file is 16 kHz mono 16-bit with a plain 44-byte header. Returns its length in seconds. */
export async function ensureCanonicalWav(path: string): Promise<number> {
  const info = await readWavInfo(path)
  if (!info || info.formatTag !== 1 || info.channels !== 1 || info.sampleRate !== 16000 || info.bits !== 16) {
    throw new Error(`Unexpected analysis audio: ${JSON.stringify(info)}`)
  }
  const bytes = info.dataBytes - (info.dataBytes % 2)
  const { size } = await stat(path)
  if (info.dataOffset !== WAV_HEADER || size !== WAV_HEADER + bytes) {
    const tmp = `${path}.tmp`
    try {
      const out = createWriteStream(tmp)
      out.write(wavHeader(bytes))
      if (bytes) await pipeline(createReadStream(path, { start: info.dataOffset, end: info.dataOffset + bytes - 1 }), out)
      else await new Promise<void>((ok) => out.end(ok))
      await move(tmp, path)
    } finally {
      await rm(tmp, { force: true })
    }
  } else {
    // sizes in the header may still be off when ffmpeg was fed a stream
    const f = await open(path, 'r+')
    try {
      await f.write(wavHeader(bytes), 0, WAV_HEADER, 0)
    } finally {
      await f.close()
    }
  }
  return bytes / 32000
}
