import { randomUUID } from 'node:crypto'
import { open, rm, type FileHandle } from 'node:fs/promises'
import { join } from 'node:path'
import { UserError } from '../errors'
import { fullDisk, importDictionary, IMAGE_TYPES, isObject, isText, MAX_IMAGE, openTarget, type DictionaryFacts, type Target } from './import'

/** What came out of one file. unusable: the names of dictionaries with nothing in them that Yokuyo shows, such as those for single kanji */
export interface Converted { made: { file: string; facts: DictionaryFacts }[]; unusable: string[]; collection: boolean }
type OnProgress = (share: number, now?: string) => void

const MB = 1024 * 1024
/** A single entry is never this big; a file without any structure would otherwise be collected in memory until that is full. */
const MAX_ROW = 128 * MB
const MAX_DICTIONARIES = 1000

const NOT_A_COLLECTION = "This .json file isn't a dictionary collection from Yomitan. In Yomitan's settings, under Backup, choose Export Dictionary Collection."
const ONLY_SETTINGS = 'This file holds only the settings of Yomitan, without its dictionaries. In Yomitan, under Backup, choose Export Dictionary Collection instead of Export Settings.'
const CUT_OFF = 'This dictionary collection is incomplete: the file ends too early. Export it from Yomitan again, and wait until it is done.'
const DAMAGED = "This dictionary collection is damaged and can't be read. Export it from Yomitan again."

/** One dictionary in a .zip, or all of Yomitan's in one .json: what is inside decides, not the name. */
export async function convertFile(source: string, dir: string, onProgress: OnProgress = () => undefined): Promise<Converted> {
  const file = await open(source)
  try {
    const { buffer, bytesRead } = await file.read(Buffer.alloc(64), 0, 64, 0)
    if (/^\s*[{[]/.test(buffer.toString('utf8', 0, bytesRead).replace(/^\uFEFF/, ''))) return await importCollection(file, dir, onProgress)
  } finally {
    await file.close()
  }
  const target = join(dir, `${randomUUID()}.db.part`)
  return { made: [{ file: target, facts: await importDictionary(source, target, onProgress) }], unusable: [], collection: false }
}

const QUOTE = 0x22, BACKSLASH = 0x5c, OPEN_LIST = 0x5b, CLOSE_LIST = 0x5d, OPEN = 0x7b, CLOSE = 0x7d
/** The rows of a table lie in { data: { data: [ { rows: [ … ] } ] } }, so five brackets are open around each. */
const ROWS = 5

/**
 * Goes through a database as Dexie exports it, which is how Yomitan does it. Such a file can have many gigabytes,
 * more than fits in memory or in a single text, so only one row at a time is read as JSON.
 */
async function eachRow(file: FileHandle, onRow: (table: string, row: unknown) => void, onRead: (bytes: number) => void): Promise<void> {
  const chunk = Buffer.allocUnsafe(8 * MB)
  let depth = 0
  let inText = false
  let escaped = false
  let table = ''
  /** what stands around the rows, since the last table */
  let frame = ''
  let known = false
  /** the parts of a row, or of the frame, that began in an earlier chunk */
  let before: Buffer[] = []
  let held = 0
  const take = (from: number, to: number): string => {
    const part = chunk.subarray(from, to)
    if (!before.length) return part.toString('utf8')
    const text = Buffer.concat([...before, part]).toString('utf8')
    before = []
    held = 0
    return text
  }
  const check = (): void => {
    if (known) return
    if (!/"formatName"\s*:\s*"dexie"/.test(frame)) throw new UserError(/"options"\s*:|"profiles"\s*:/.test(frame) ? ONLY_SETTINGS : NOT_A_COLLECTION)
    known = true
  }
  let read = 0
  let ended = false
  for (;;) {
    const { bytesRead: n } = await file.read(chunk, 0, chunk.length, read)
    if (!n) break
    let from = 0
    for (let i = 0; i < n; i++) {
      const c = chunk[i]
      if (inText) {
        if (escaped) escaped = false
        else if (c === BACKSLASH) escaped = true
        else if (c === QUOTE) inText = false
        continue
      }
      if (c === QUOTE) inText = true
      else if (c === OPEN || c === OPEN_LIST) {
        if (depth === ROWS) from = i
        depth++
        if (depth === ROWS) {
          frame += take(from, i + 1)
          check()
          const name = [...frame.matchAll(/"tableName"\s*:\s*"(\w+)"/g)].pop()?.[1]
          if (!name || !/"rows"\s*:\s*\[$/.test(frame)) throw new UserError(NOT_A_COLLECTION)
          table = name
          frame = ''
          from = i + 1
        }
      } else if (c === CLOSE || c === CLOSE_LIST) {
        depth--
        if (depth < 0) throw new UserError(DAMAGED)
        if (depth === ROWS) {
          const text = take(from, i + 1)
          from = i + 1
          let row: unknown
          try {
            row = JSON.parse(text)
          } catch {
            throw new UserError(DAMAGED)
          }
          onRow(table, row)
        } else if (depth === ROWS - 1) from = i
        else if (depth === 0) ended = true
      }
    }
    if (from < n) {
      // Commas and blanks between two rows aren't worth keeping, but do no harm either: a row always begins at its bracket.
      if (depth !== ROWS) {
        before.push(Buffer.from(chunk.subarray(from, n)))
        held += n - from
      }
      if (held > (known ? MAX_ROW : 32 * MB)) throw new UserError(known ? DAMAGED : NOT_A_COLLECTION)
    }
    read += n
    onRead(read)
  }
  frame += take(0, 0)
  check()
  if (!ended) throw new UserError(CUT_OFF)
}

type Row = Record<string, unknown>
/** Tables without a key of their own hold [key, row]. What JSON has no word for, such as undefined, puts one more object around that. */
function rowOf(raw: unknown): Row | null {
  const inner = isObject(raw) && Array.isArray(raw.$) ? raw.$ : raw
  const row = Array.isArray(inner) ? inner[1] : inner
  return isObject(row) ? row : null
}

const GAIJI = /gaiji|外字/i
/**
 * Yomitan rewrites the pictures in a definition: width and height are then those of the picture file, and the size that the
 * dictionary asks for goes by another name. This puts back what the dictionary had, as in its .zip.
 */
function asInFile(node: unknown, around?: unknown): unknown {
  if (Array.isArray(node)) return node.map((n) => asInFile(n, around))
  if (!isObject(node)) return node
  if (node.tag === 'img' || node.type === 'image') {
    const { width: _w, height: _h, preferredWidth: width, preferredHeight: height, ...rest } = node
    // Yomitan leaves out the data of a picture, which can say that it is a sign. What stands around it often says so too.
    const data = rest.data ?? (isObject(around) && GAIJI.test(JSON.stringify(around)) ? { class: 'gaiji' } : undefined)
    return { ...rest, ...(width === undefined ? {} : { width }), ...(height === undefined ? {} : { height }), ...(data ? { data } : {}) }
  }
  return 'content' in node ? { ...node, content: asInFile(node.content, node.data) } : node
}

/** Characters that no reading has. */
const NOT_READ = /[\p{Script=Han}\p{Script=Latin}\d]/u

/** A picture's bytes are base64 in the file. */
function bytesOf(content: unknown): Buffer | null {
  const text = isObject(content) ? content.data : content
  return isText(text) && text.length <= MAX_IMAGE * 1.4 ? Buffer.from(text, 'base64') : null
}

/** Reads all dictionaries that Yomitan exported together, each into a file of its own. */
async function importCollection(source: FileHandle, dir: string, onProgress: OnProgress): Promise<Converted> {
  const size = (await source.stat()).size || 1
  const all = new Map<string, { file: string; out?: Target; index: Row }>()
  const of = (title: unknown): string | null => {
    if (!isText(title) || !title.trim()) return null
    if (!all.has(title)) {
      if (all.size >= MAX_DICTIONARIES) throw new UserError(DAMAGED)
      all.set(title, { file: join(dir, `${randomUUID()}.db.part`), index: {} })
    }
    return title
  }
  let ok = false
  try {
    let now: string | undefined
    await eachRow(source, (table, raw) => {
      const row = rowOf(raw)
      if (!row) return
      if (table === 'dictionaries') {
        const title = of(row.title)
        if (title) all.get(title)!.index = row
        return
      }
      const title = of(row.dictionary)
      if (!title || table === 'kanji' || table === 'kanjiMeta') return
      const d = all.get(title)!
      now = title
      const out = (d.out ??= openTarget(d.file))
      if (table === 'terms') {
        // Yomitan writes the word itself where a dictionary gives no reading.
        const reading = row.reading === row.expression && isText(row.reading) && NOT_READ.test(row.reading) ? '' : row.reading
        out.term(row.expression, reading, row.definitionTags ?? row.tags, row.score, asInFile(row.glossary))
      } else if (table === 'termMeta') out.meta(row.expression, row.mode, row.data)
      else if (table === 'tagMeta') out.tag(row.name, row.notes)
      else if (table === 'media' && isText(row.path)) {
        const type = IMAGE_TYPES[row.path.split('.').pop()?.toLowerCase() ?? '']
        const bytes = type ? bytesOf(row.content) : null
        if (type && bytes?.length && bytes.length <= MAX_IMAGE) out.image(row.path, type, bytes)
      }
    }, (bytes) => onProgress((bytes / size) * 0.9, now))

    if (!all.size) throw new UserError('This dictionary collection is empty. Add dictionaries to Yomitan first, then export it again.')
    const made: Converted['made'] = []
    const unusable: string[] = []
    let done = 0
    for (const [title, d] of all) {
      const name = title.trim().slice(0, 200)
      onProgress(0.9 + (0.1 * done++) / all.size, name)
      if (!d.out?.useful()) { unusable.push(name); continue }
      made.push({ file: d.file, facts: d.out.finish(name, d.index) })
      d.out.close()
      d.out = undefined
    }
    ok = true
    return { made, unusable, collection: true }
  } catch (e) {
    throw fullDisk(e)
  } finally {
    for (const d of all.values()) {
      if (!d.out && ok) continue
      d.out?.close()
      await rm(d.file, { force: true }).catch(() => undefined)
    }
  }
}
