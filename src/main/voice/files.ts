import { inflateRawSync } from 'node:zlib'

export interface VoiceFile {
  name: string
  url: string
  sha256: string
  bytes: number
  /** where things go in the voice's folder; without it the file is used as it is */
  unpack?: Record<string, string>
}

/** VOICEVOX CORE, its runtime, the dictionary that reads the text, and the voices of VOICEVOX Nemo. Fixed versions that are known to work together. */
export const FILES: VoiceFile[] = [
  {
    name: 'core.zip', bytes: 1_477_773, sha256: '47217ee8748eb00fc850d24db51ef866cb137506c0e7fde5f146e535fceaa814',
    url: 'https://github.com/VOICEVOX/voicevox_core/releases/download/0.17.2/voicevox_core-linux-x64-0.17.2.zip',
    unpack: { 'voicevox_core-linux-x64-0.17.2/lib/libvoicevox_core.so': 'libvoicevox_core.so', 'voicevox_core-linux-x64-0.17.2/LICENSE': 'LICENSE-voicevox-core.txt' },
  },
  {
    name: 'runtime.tgz', bytes: 8_214_849, sha256: '0860cfbd5a80201b1bf95cae13ca2db8dc01f32f5674cc8193146047a9212fdb',
    url: 'https://github.com/VOICEVOX/onnxruntime-builder/releases/download/voicevox_onnxruntime-1.23.2/voicevox_onnxruntime-linux-x64-1.23.2.tgz',
    unpack: {
      'voicevox_onnxruntime-linux-x64-1.23.2/lib/libvoicevox_onnxruntime.so.1.23.2': 'libvoicevox_onnxruntime.so',
      'voicevox_onnxruntime-linux-x64-1.23.2/TERMS.txt': 'TERMS-voicevox-onnxruntime.txt',
      'voicevox_onnxruntime-linux-x64-1.23.2/third-party-notices.html': 'NOTICES-voicevox-onnxruntime.html',
    },
  },
  {
    // the licence of the dictionary, COPYING, stays inside its folder
    name: 'dict.tgz', bytes: 23_646_843, sha256: 'fe6ba0e43542cef98339abdffd903e062008ea170b04e7e2a35da805902f382a',
    url: 'https://github.com/r9y9/open_jtalk/releases/download/v1.11.1/open_jtalk_dic_utf_8-1.11.tar.gz',
    unpack: { 'open_jtalk_dic_utf_8-1.11': 'dict' },
  },
  {
    name: 'voice.vvm', bytes: 75_175_864, sha256: 'f9793559a0ecad1622c15e68674860d7d00ce2736cf02b3f46b083e989c74ec7',
    url: 'https://github.com/VOICEVOX/voicevox_vvm/releases/download/0.17.1/n0.vvm',
  },
]
export const TOTAL_BYTES = FILES.reduce((n, f) => n + f.bytes, 0)

/** One file out of a zip whose checksum is already known to be right. */
export function unzip(zip: Buffer, name: string): Buffer {
  const end = zip.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1'))
  let at = end < 0 ? zip.length : zip.readUInt32LE(end + 16)
  while (at + 46 <= zip.length && zip.readUInt32LE(at) === 0x02014b50) {
    const [method, packed] = [zip.readUInt16LE(at + 10), zip.readUInt32LE(at + 20)]
    const [nameLen, extraLen, noteLen, local] = [zip.readUInt16LE(at + 28), zip.readUInt16LE(at + 30), zip.readUInt16LE(at + 32), zip.readUInt32LE(at + 42)]
    if (zip.toString('utf8', at + 46, at + 46 + nameLen) === name) {
      const from = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28)
      const body = zip.subarray(from, from + packed)
      return method === 0 ? body : inflateRawSync(body)
    }
    at += 46 + nameLen + extraLen + noteLen
  }
  throw new Error(`${name} is not in the archive`)
}
