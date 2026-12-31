/// <reference path="./kuromoji.d.ts" />
import Tokenizer from 'kuromoji/src/Tokenizer.js'
import DynamicDictionaries from 'kuromoji/src/dict/DynamicDictionaries.js'
import { AccentDict } from './accent'
import { teach } from './lattice'

/** Returns the bytes of a file in public/dict. */
export type ReadDict = (name: string) => Promise<ArrayBuffer>
export interface TextTools { tokenizer: Tokenizer; accents: AccentDict }

/** Some servers send .gz files with Content-Encoding: gzip, so the bytes may arrive already unpacked.
 *  Unpacked piece by piece into the one buffer that is kept, because copies on the way would stay in memory for long. */
export async function gunzip(buf: ArrayBuffer): Promise<ArrayBuffer> {
  const b = new Uint8Array(buf)
  if (b[0] !== 0x1f || b[1] !== 0x8b) return buf
  // The last four bytes of a gzip file say how long the content is.
  const out = new Uint8Array(new DataView(buf).getUint32(b.length - 4, true))
  const stream = new DecompressionStream('gzip')
  const writer = stream.writable.getWriter()
  const sent = writer.write(b).then(() => writer.close())
  sent.catch(() => undefined) // the reader below gets the same error
  const reader = stream.readable.getReader()
  let at = 0
  for (let r = await reader.read(); !r.done; r = await reader.read()) { out.set(r.value, at); at += r.value.length }
  await sent
  return out.buffer
}

/** The files are padded with up to 10 MB of zeros each, which would only take up memory. A few stay, because they end the last text. */
export function trim(buf: ArrayBuffer): Uint8Array {
  const b = new Uint8Array(buf)
  let end = b.length
  while (end && !b[end - 1]) end--
  return b.slice(0, Math.min(b.length, (end + 19) & ~3))
}

/** Which words start at which place in the word tree: [how many, then for each: place, how many words, the words]. */
export function targetMap(data: Int32Array): Record<number, Int32Array | undefined> {
  let last = 0
  const walk = (visit: (id: number, at: number) => void) => { for (let n = data[0], p = 1; n > 0 && p < data.length; n--, p += 2 + data[p + 1]) visit(data[p], p) }
  walk((id) => { last = Math.max(last, id) })
  const at = new Int32Array(last + 1)
  walk((id, p) => { at[id] = p })
  return new Proxy({}, { get(_, id) { const p = at[Number(id)]; return p ? data.subarray(p + 2, p + 2 + data[p + 1]) : undefined } })
}

/**
 * kuromoji's own loader needs Node's path module and XHR, so the dictionary is assembled here
 * from its public building blocks.
 */
export async function loadTextTools(read: ReadDict): Promise<TextTools> {
  // One file after the other: all at once they need twice the memory for a moment.
  const get = async (n: string) => gunzip(await read(`${n}.gz`))
  const get8 = async (n: string) => trim(await get(`${n}.dat`))
  const dic = new DynamicDictionaries()
  dic.loadTrie(new Int32Array(await get('base.dat')), new Int32Array(await get('check.dat')))
  // The word map is put in below: kuromoji would make an array of its own for each of 325,000 entries.
  dic.loadTokenInfoDictionaries(await get8('tid'), await get8('tid_pos'), new Uint8Array(4))
  dic.token_info_dictionary.target_map = targetMap(new Int32Array(await get('tid_map.dat')))
  dic.loadConnectionCosts(new Int16Array(await get('cc.dat')))
  dic.loadUnknownDictionaries(await get8('unk'), await get8('unk_pos'), await get8('unk_map'), new Uint8Array(await get('unk_char.dat')), new Uint32Array(await get('unk_compat.dat')), await get8('unk_invoke'))
  const tools: TextTools = { tokenizer: new Tokenizer(dic), accents: new AccentDict(new TextDecoder().decode(await get('accents.txt'))) }
  teach(tools.tokenizer, tools.accents)
  return tools
}
