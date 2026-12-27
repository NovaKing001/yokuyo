/// <reference path="./kuromoji.d.ts" />
import Tokenizer from 'kuromoji/src/Tokenizer.js'
import DynamicDictionaries from 'kuromoji/src/dict/DynamicDictionaries.js'
import { AccentDict } from './accent'

/** Returns the bytes of a file in public/dict. */
export type ReadDict = (name: string) => Promise<ArrayBuffer>
export interface TextTools { tokenizer: Tokenizer; accents: AccentDict }

/** Some servers send .gz files with Content-Encoding: gzip, so the bytes may arrive already unpacked. */
export async function gunzip(buf: ArrayBuffer): Promise<ArrayBuffer> {
  const b = new Uint8Array(buf)
  if (b[0] !== 0x1f || b[1] !== 0x8b) return buf
  return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
}

/**
 * kuromoji's own loader needs Node's path module and XHR, so the dictionary is assembled here
 * from its public building blocks.
 */
export async function loadTextTools(read: ReadDict): Promise<TextTools> {
  const get = async (n: string) => gunzip(await read(n))
  const [base, check, tid, tidPos, tidMap, cc, unk, unkPos, unkMap, unkChar, unkCompat, unkInvoke, accents] = await Promise.all(
    ['base', 'check', 'tid', 'tid_pos', 'tid_map', 'cc', 'unk', 'unk_pos', 'unk_map', 'unk_char', 'unk_compat', 'unk_invoke'].map((n) => get(`${n}.dat.gz`)).concat(get('accents.txt.gz')))
  const dic = new DynamicDictionaries()
  dic.loadTrie(new Int32Array(base), new Int32Array(check))
  dic.loadTokenInfoDictionaries(new Uint8Array(tid), new Uint8Array(tidPos), new Uint8Array(tidMap))
  dic.loadConnectionCosts(new Int16Array(cc))
  dic.loadUnknownDictionaries(new Uint8Array(unk), new Uint8Array(unkPos), new Uint8Array(unkMap), new Uint8Array(unkChar), new Uint32Array(unkCompat), new Uint8Array(unkInvoke))
  return { tokenizer: new Tokenizer(dic), accents: new AccentDict(new TextDecoder().decode(accents)) }
}
