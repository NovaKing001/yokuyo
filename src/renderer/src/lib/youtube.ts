/** Finds a YouTube link in pasted or dropped text; null if there isn't one. */
export function findYoutubeUrl(text: string): string | null {
  for (const raw of text.trim().split(/\s+/)) {
    const candidate = /^https?:\/\//i.test(raw) ? raw : /^(www\.|m\.|music\.)?(youtube\.com|youtu\.be)\//i.test(raw) ? `https://${raw}` : null
    if (!candidate) continue
    try {
      const u = new URL(candidate)
      const host = u.hostname.toLowerCase().replace(/^(www|m|music)\./, '')
      if (host === 'youtu.be' && u.pathname.length > 1) return u.href
      if ((host === 'youtube.com' || host === 'youtube-nocookie.com') &&
        (u.searchParams.has('v') || u.searchParams.has('list') || /^\/(shorts|live|embed|playlist)\b/.test(u.pathname))) return u.href
    } catch { /* not a URL */ }
  }
  return null
}

import type { RemoteSubtitle } from '@shared/types'
const isJa = (s: RemoteSubtitle) => /^ja(\b|-)/i.test(s.lang)
const isEn = (s: RemoteSubtitle) => /^en(\b|-)/i.test(s.lang)

/** One Japanese track (manual before automatic) and, if offered, one English for the translation. */
export function preselectSubtitles(subs: RemoteSubtitle[]): RemoteSubtitle[] {
  const pick = (f: (s: RemoteSubtitle) => boolean) => subs.find((s) => f(s) && !s.auto) ?? subs.find((s) => f(s) && s.auto)
  return [pick(isJa), pick(isEn)].filter((s): s is RemoteSubtitle => !!s)
}
/** Whisper is suggested where nobody, and no machine, has written down the Japanese. */
export const lacksJapanese = (subs: RemoteSubtitle[]): boolean => !subs.some(isJa)
export const subKey = (s: { lang: string; auto: boolean }) => `${s.lang}${s.auto ? ':auto' : ''}`

/** The short list worth showing first: Japanese, English and whatever was made by a person. */
export function shortSubtitleList(subs: RemoteSubtitle[]): RemoteSubtitle[] {
  const rank = (s: RemoteSubtitle) => (isJa(s) ? 0 : isEn(s) ? 2 : 4) + (s.auto ? 1 : 0)
  return subs.filter((s) => !s.auto || isJa(s) || isEn(s)).sort((a, b) => rank(a) - rank(b))
}
