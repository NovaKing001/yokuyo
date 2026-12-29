import type { FoundPicture } from '@shared/types'
import { plain } from './anki'
import { UserError } from './errors'

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>
export interface Fetched { bytes: ArrayBuffer; type: string }

const MOST = 25e6
/** A picture from the web, whatever its size. It is only ever shown as a picture. */
export async function fetchPicture(fetch: Fetch, url: string): Promise<Fetched> {
  if (!/^(https?:\/\/|data:image\/)/i.test(url)) throw new UserError('That isn’t the address of a picture.')
  let res: Response
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(20_000) })
  } catch {
    throw new UserError('The picture could not be loaded. Check your internet connection.')
  }
  const type = res.headers.get('content-type')?.split(';')[0].trim().toLowerCase() ?? ''
  if (!res.ok) throw new UserError('This site doesn’t hand out the picture. Copy it, and paste it instead.')
  // Some servers name no type, or only "bytes"; whether it is a picture shows when it is opened.
  if (!/^(image\/|application\/octet-stream|binary\/|$)/.test(type)) throw new UserError('That address leads to a page, not to a picture.')
  if (Number(res.headers.get('content-length')) > MOST) throw new UserError('This picture is too large.')
  const bytes = await res.arrayBuffer()
  if (bytes.byteLength > MOST) throw new UserError('This picture is too large.')
  return { bytes, type }
}

const API = 'https://commons.wikimedia.org/w/api.php'
/** What is typed can't change how the search works. */
const words = (text: string): string => text.replace(/[^\p{L}\p{M}\p{N}'’-]/gu, ' ').replace(/(^|\s)-+/g, ' ').replace(/\s+/g, ' ').trim()
/** "to eat, to have a meal" is searched as "eat". */
export const englishTerm = (meaning: string): string => meaning.replace(/\([^)]*\)/g, ' ').split(/[,;/]/)[0].replace(/^\s*(to|a|an|the)\s+/i, '').replace(/\s+/g, ' ').trim()

interface Info { thumburl?: string; url?: string; descriptionurl?: string; responsiveUrls?: Record<string, string>; extmetadata?: Record<string, { value?: unknown }> }
export function readCommons(raw: unknown): Omit<FoundPicture, 'thumb'>[] | null {
  const r = raw as { query?: { pages?: { title?: string; index?: number; imageinfo?: Info[] }[] }; error?: unknown }
  if (!r || typeof r !== 'object' || r.error) return null
  const text = (v: unknown): string => plainText(typeof v === 'string' ? v : '')
  return (r.query?.pages ?? []).sort((a, b) => (a.index ?? 0) - (b.index ?? 0)).flatMap(({ title = '', imageinfo }) => {
    const i = imageinfo?.[0]
    if (!i?.thumburl) return []
    return [{ small: i.thumburl, large: i.responsiveUrls?.['2'] ?? i.thumburl, from: { title: title.replace(/^File:/, '').replace(/\.\w+$/, ''), by: text(i.extmetadata?.Artist?.value), license: text(i.extmetadata?.LicenseShortName?.value), url: i.descriptionurl ?? '' } }]
  })
}
const plainText = (html: string): string => html.replace(/<[^>]*>/g, '').split(/\s+/).map(plain).filter(Boolean).join(' ').slice(0, 200)

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
/**
 * Free pictures from Wikimedia Commons, by the English meaning where there is one: most of its pictures are described in English.
 * Plain words, without "intitle:", so that it goes by what a picture shows. By title, "umbrella" was mostly the Umbrella Movement.
 */
export async function searchPictures(fetch: Fetch, inline: (url: string) => Promise<string | undefined>, text: string, meaning = ''): Promise<FoundPicture[]> {
  const word = words(englishTerm(meaning)).slice(0, 60) || words(text).slice(0, 100)
  if (!word) return []
  const query = new URLSearchParams({
    action: 'query', format: 'json', formatversion: '2', generator: 'search', gsrnamespace: '6', gsrlimit: '12', prop: 'imageinfo', iiprop: 'url|extmetadata', iiextmetadatafilter: 'LicenseShortName|Artist', iiurlwidth: '330',
    gsrsearch: `filetype:bitmap ${word}`, uselang: /[\u3040-\u30ff\u3400-\u9fff]/.test(word) ? 'ja' : 'en',
  })
  for (let again = false; ; again = true) {
    let res: Response
    try {
      res = await fetch(`${API}?${query}`, { signal: AbortSignal.timeout(15_000) })
    } catch {
      throw new UserError('Wikimedia Commons can’t be reached. Check your internet connection.')
    }
    const found = res.ok ? readCommons(await res.json().catch(() => null)) : null
    if (found) return (await Promise.all(found.map(async (f) => ({ ...f, thumb: await inline(f.small) })))).flatMap((f) => (f.thumb ? [{ ...f, thumb: f.thumb }] : []))
    const pause = Number(res.headers.get('retry-after')) || 1
    if (again || pause > 5) throw new UserError('Wikimedia Commons is busy right now. Try again in a minute, or use Google or Bing.')
    await wait(pause * 1000)
  }
}
