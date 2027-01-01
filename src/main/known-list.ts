import { readFile, stat } from 'node:fs/promises'
import { basename, extname } from 'node:path'
import { openPromise, type ZipFile } from 'yauzl'
import type { ListFile } from '@shared/word-list'
import { UserError } from './errors'
import { decodeText } from './subtitles'

export const LIST_EXTENSIONS = ['txt', 'csv', 'tsv', 'json', 'zip']
const INSIDE = /\.(txt|csv|tsv|json)$/i
/** A list of 100,000 words with readings and meanings is some 10 MB. */
const MAX = 50e6
const tooLarge = () => new UserError('This file is too large to be a list of words.')

/** The text of a list. A .zip, as the exporters for Migaku make it, has one for each status. */
export async function readListFile(path: string): Promise<{ name: string; files: ListFile[] }> {
  const name = basename(path)
  const ext = extname(path).slice(1).toLowerCase()
  if (/^(xlsx?|ods|numbers)$/.test(ext)) throw new UserError('Yokuyo can’t read spreadsheets. Save it as CSV in your spreadsheet program, or copy the column with the words and paste it here.')
  if (!LIST_EXTENSIONS.includes(ext)) throw new UserError('Yokuyo can’t read words from that kind of file. Choose a text file, a CSV, a .json or a .zip with such files.')
  if ((await stat(path)).size > MAX) throw tooLarge()
  const files = ext === 'zip' ? await unzip(path) : [{ name, text: decodeText(await readFile(path)) }]
  if (!files.length) throw new UserError(`There is no list of words in “${name}”.`)
  return { name, files }
}

async function unzip(path: string): Promise<ListFile[]> {
  const files: ListFile[] = []
  let zip: ZipFile | undefined
  let total = 0
  try {
    zip = await openPromise(path, { lazyEntries: true })
    for await (const entry of zip.eachEntry()) {
      if (!INSIDE.test(entry.fileName) || /(^|\/)(__MACOSX|\._)/.test(entry.fileName) || entry.isEncrypted()) continue
      const parts: Buffer[] = []
      for await (const part of await zip.openReadStreamPromise(entry)) {
        total += (part as Buffer).length
        if (total > MAX) throw tooLarge()
        parts.push(part as Buffer)
      }
      files.push({ name: basename(entry.fileName), text: decodeText(Buffer.concat(parts)) })
      if (files.length >= 50) break
    }
  } catch (e) {
    if (e instanceof UserError) throw e
    throw new UserError('This archive is damaged. Choose another file.', String(e))
  } finally { zip?.close() }
  return files
}
