import { inflateRawSync } from 'node:zlib'

export interface VoiceFile {
  name: string
  url: string
  sha256: string
  bytes: number
  /** where things go in the voice's folder; without it the file is used as it is */
  unpack?: Record<string, string>
}

/** What differs between systems: VOICEVOX CORE and the runtime it works with. */
interface Build { core: string; coreBytes: number; coreSha256: string; runtime: string; runtimeBytes: number; runtimeSha256: string; /** the library inside each, and its name in the voice's folder (see native/voice.c) */ lib: [string, string]; runtimeLib: [string, string] }
const BUILDS: Record<string, Build> = {
  'linux-x64': {
    core: 'linux-x64', coreBytes: 1_477_773, coreSha256: '47217ee8748eb00fc850d24db51ef866cb137506c0e7fde5f146e535fceaa814',
    runtime: 'linux-x64', runtimeBytes: 8_214_849, runtimeSha256: '0860cfbd5a80201b1bf95cae13ca2db8dc01f32f5674cc8193146047a9212fdb',
    lib: ['libvoicevox_core.so', 'libvoicevox_core.so'], runtimeLib: ['libvoicevox_onnxruntime.so.1.23.2', 'libvoicevox_onnxruntime.so'],
  },
  'win32-x64': {
    core: 'windows-x64', coreBytes: 1_481_805, coreSha256: 'fe33b890777470b367584e80a6d65d227fa94adcd7fccfd8afdc2966ad24bc14',
    runtime: 'win-x64', runtimeBytes: 5_414_881, runtimeSha256: '1bf9635d1c0ffd4e7345e0f628cecbabde65782c73c5051d52a52e7edf7ce11c',
    lib: ['voicevox_core.dll', 'voicevox_core.dll'], runtimeLib: ['voicevox_onnxruntime.dll', 'voicevox_onnxruntime.dll'],
  },
  'darwin-arm64': {
    core: 'osx-arm64', coreBytes: 1_208_455, coreSha256: '6ceb7984ac4aca7f92894cfab1a6435ef39ba265a729998379f4c070fcacecae',
    runtime: 'osx-arm64', runtimeBytes: 5_697_683, runtimeSha256: '010bdb42fefb4ca73429c0d8d3df2cb20a3b6ca0affebac3c05dc450b9fe338d',
    lib: ['libvoicevox_core.dylib', 'libvoicevox_core.dylib'], runtimeLib: ['libvoicevox_onnxruntime.1.23.2.dylib', 'libvoicevox_onnxruntime.dylib'],
  },
  'darwin-x64': {
    core: 'osx-x64', coreBytes: 1_283_036, coreSha256: '2c086b0bd6fee245aedd52bf73a907e0aaaecc65aefaa00ecd191e235e690d54',
    runtime: 'osx-x86_64', runtimeBytes: 6_616_066, runtimeSha256: '48d86ebd4a588e179c3e7e91741c76b5cf7606b30fd250eee2cf62857e8fca0e',
    lib: ['libvoicevox_core.dylib', 'libvoicevox_core.dylib'], runtimeLib: ['libvoicevox_onnxruntime.1.23.2.dylib', 'libvoicevox_onnxruntime.dylib'],
  },
}

function engine(b: Build): VoiceFile[] {
  const core = `voicevox_core-${b.core}-0.17.2`
  const runtime = `voicevox_onnxruntime-${b.runtime}-1.23.2`
  return [
    {
      name: 'core.zip', bytes: b.coreBytes, sha256: b.coreSha256,
      url: `https://github.com/VOICEVOX/voicevox_core/releases/download/0.17.2/${core}.zip`,
      unpack: { [`${core}/lib/${b.lib[0]}`]: b.lib[1], [`${core}/LICENSE`]: 'LICENSE-voicevox-core.txt' },
    },
    {
      name: 'runtime.tgz', bytes: b.runtimeBytes, sha256: b.runtimeSha256,
      url: `https://github.com/VOICEVOX/onnxruntime-builder/releases/download/voicevox_onnxruntime-1.23.2/${runtime}.tgz`,
      unpack: {
        [`${runtime}/lib/${b.runtimeLib[0]}`]: b.runtimeLib[1],
        [`${runtime}/TERMS.txt`]: 'TERMS-voicevox-onnxruntime.txt',
        [`${runtime}/third-party-notices.html`]: 'NOTICES-voicevox-onnxruntime.html',
      },
    },
  ]
}

/** VOICEVOX CORE, its runtime, the dictionary that reads the text, and the voices of VOICEVOX Nemo. Fixed versions that are known to work together.
 *  Where there is no build for the computer, the program that speaks is missing too, so nothing of this is fetched. */
export const voiceFiles = (platform: string = process.platform, arch: string = process.arch): VoiceFile[] => [
  ...engine(BUILDS[`${platform}-${arch}`] ?? BUILDS['linux-x64']),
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
export const FILES = voiceFiles()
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
