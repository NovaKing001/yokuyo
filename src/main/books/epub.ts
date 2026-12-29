import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { openPromise, type Entry, type ZipFile } from 'yauzl'
import { UserError } from '../errors'
import { decode } from './decode'
import { readPicture } from './picture'

const MB = 1024 * 1024
const MAX_FILES = 30_000
/** Bigger than any real book; a small file that unpacks to more than this was made to do harm. */
const MAX_TEXT = 20 * MB
const MAX_TEXTS = 80 * MB
const MAX_PICTURE = 40 * MB
const MAX_PICTURES = 1500 * MB

const TEXT = /\.(opf|ncx|xhtml|xht|html?|xml|css)$/i
const PAGE = /\.(xhtml|xht|html?)$/i
const PICTURE = /\.(png|jpe?g|gif|webp|svg)$/i
const FONT = /\.(otf|ttf|ttc|woff2?|dfont|eot)$/i

const LOCKED = 'This book is copy-protected, so only the program of the shop can open it. Yokuyo needs a book without copy protection.'
const DAMAGED = 'This EPUB file is damaged. Try downloading it again.'
const HUGE = 'This book is too big for Yokuyo.'

export interface EpubFiles {
  files: Record<string, string>
  images: Record<string, { width: number; height: number }>
  /** where each picture was put, by its path in the book */
  pictures: Map<string, string>
}

async function read(zip: ZipFile, entry: Entry, max: number): Promise<Buffer> {
  if (entry.uncompressedSize > max) throw new UserError(HUGE)
  const parts: Buffer[] = []
  let size = 0
  try {
    for await (const part of await zip.openReadStreamPromise(entry)) {
      size += (part as Buffer).length
      if (size > max) throw new UserError(HUGE)
      parts.push(part as Buffer)
    }
  } catch (e) {
    if (e instanceof UserError || (e as NodeJS.ErrnoException).syscall) throw e
    throw new UserError(DAMAGED)
  }
  return Buffer.concat(parts)
}

/** Fonts are often scrambled a little so that they can't be taken out; that is not a protection of the book. */
const onlyFonts = (xml: string): boolean =>
  xml.split(/<(?:[\w-]+:)?EncryptedData\b/).slice(1).every((part) =>
    /idpf\.org\/2008\/embedding|ns\.adobe\.com\/pdf\/enc#RC/.test(part) ||
    part.split('<').filter((t) => /^(?:[\w-]+:)?CipherReference\b/.test(t)).every((t) => FONT.test((/\bURI\s*=\s*["']([^"']*)/.exec(t)?.[1] ?? '').replace(/[?#].*$/, ''))))

/** Characters that a page shows, roughly. Goes through it once, whatever is in it. */
function shown(html: string): number {
  let n = 0
  for (let at = Math.max(0, html.search(/<body\b/i)); at < html.length; ) {
    const tag = html.indexOf('<', at)
    n += html.slice(at, tag < 0 ? undefined : tag).replace(/&[#\w]{1,12};|\s+/g, '').length
    if (tag < 0) break
    const skip = html.startsWith('<!--', tag) ? '-->' : /^<(script|style)\b/i.exec(html.slice(tag, tag + 8))?.[1]
    const end = !skip ? html.indexOf('>', tag) : skip === '-->' ? html.indexOf(skip, tag) + 2 : html.indexOf(`</${skip}`, tag)
    if (end <= tag + 1) break
    at = end + 1
  }
  return n
}

/** Reads the texts of an EPUB and puts its pictures into `dir`, under names of our own: no path from the book ever reaches the disk. */
export async function readEpub(path: string, dir: string): Promise<EpubFiles> {
  let zip: ZipFile
  try {
    zip = await openPromise(path, { autoClose: false, lazyEntries: true })
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code) throw e
    throw new UserError(DAMAGED)
  }
  try {
    const entries = new Map<string, Entry>()
    try {
      // This also refuses names that lead out of the book, such as ../x
      for await (const e of zip.eachEntry()) {
        if (entries.size >= MAX_FILES) throw new UserError(HUGE)
        if (!e.fileName.endsWith('/')) entries.set(e.fileName, e)
      }
    } catch (e) {
      if (e instanceof UserError) throw e
      throw new UserError(DAMAGED)
    }
    const find = (name: string): Entry | undefined => entries.get(name) ?? [...entries].find(([n]) => n.toLowerCase() === name.toLowerCase())?.[1]
    if ([...entries.values()].some((e) => e.isEncrypted() && (TEXT.test(e.fileName) || PICTURE.test(e.fileName)))) throw new UserError(LOCKED)
    const encryption = find('META-INF/encryption.xml')
    if (encryption && !onlyFonts(decode(await read(zip, encryption, MAX_TEXT), true).text)) throw new UserError(LOCKED)
    if (![...entries.keys()].some((n) => /\.opf$/i.test(n))) throw new UserError(find('META-INF/container.xml') ? DAMAGED : 'This file isn’t an EPUB book. Choose an .epub, .html or .txt file.')

    const texts = [...entries.values()].filter((e) => TEXT.test(e.fileName) && !/^META-INF\/(?!container\.xml$)/i.test(e.fileName))
    if (texts.reduce((n, e) => n + e.uncompressedSize, 0) > MAX_TEXTS) throw new UserError(HUGE)
    const files: [string, string][] = []
    for (const e of texts) files.push([e.fileName, decode(await read(zip, e, MAX_TEXT), true).text])

    // A page of a manga is a picture; its few letters are page numbers or a list of contents.
    const pages = files.filter(([n, t]) => PAGE.test(n) && !/<nav\b/i.test(t))
    const letters = pages.reduce((n, [, t]) => n + shown(t), 0)
    const drawn = [...entries.values()].filter((e) => PICTURE.test(e.fileName))
    const fixed = files.some(([n, t]) => /\.opf$/i.test(n) && /rendition:layout["'][^>]{0,200}>\s*pre-paginated|name\s*=\s*["']fixed-layout["'][^>]{0,200}content\s*=\s*["']true/i.test(t))
    if (drawn.length && letters < Math.max(1, pages.length) * (fixed ? 60 : 8)) throw new UserError('This book is made of pictures only, like a manga or a scanned book. Yokuyo needs a book with text in it.')

    if (drawn.reduce((n, e) => n + (e.uncompressedSize > MAX_PICTURE ? 0 : e.uncompressedSize), 0) > MAX_PICTURES) throw new UserError(HUGE)
    await mkdir(dir, { recursive: true })
    const images: [string, { width: number; height: number }][] = []
    const pictures = new Map<string, string>()
    for (const e of drawn) {
      if (e.uncompressedSize > MAX_PICTURE) continue
      let bytes: Buffer
      try {
        bytes = await read(zip, e, MAX_PICTURE)
      } catch (err) {
        if (err instanceof UserError) continue // a book can do without one of its pictures
        throw err
      }
      const p = readPicture(bytes)
      if (!p) continue
      const file = join(dir, `${pictures.size}.${p.ext}`)
      await writeFile(file, bytes)
      pictures.set(e.fileName, file)
      images.push([e.fileName, { width: p.width, height: p.height }])
    }
    // fromEntries, because a file may be called __proto__
    return { files: Object.fromEntries(files), images: Object.fromEntries(images), pictures }
  } finally {
    zip.close()
  }
}
