import { describe, expect, it } from 'vitest'
import { FORMATS, PROGRESS, ProgressMeter, atLeast, commonArgs, downloadArgs, formatArgs, formatEta, parseProgress, probeArgs, subtitleArgs } from '../../src/main/youtube/args'
import { checkUrl, playlistUrl, remoteSubtitles, toProbeResult, videoIdOf, type YtInfo } from '../../src/main/youtube/info'
import { classify } from '../../src/main/youtube/messages'
import { checksumFor, ytdlpAsset } from '../../src/main/tools'

const track = (name: string) => [{ ext: 'json3', name }, { ext: 'vtt', name }]
/** Shaped like yt-dlp's -J output for a watch page with speech recognition and its machine translations. */
const watch: YtInfo = {
  id: 'dQw4w9WgXcQ', title: '朝のニュース', channel: 'テレビ', duration: 212, language: 'ja', live_status: 'not_live',
  webpage_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', thumbnail: 'https://i.ytimg.com/vi/x/maxresdefault.jpg',
  formats: [
    { vcodec: 'none', acodec: 'none', width: 48, height: 27 },
    { vcodec: 'none', acodec: 'mp4a.40.2', height: null, language: 'ja', language_preference: 10 },
    { vcodec: 'avc1.4d401e', acodec: 'none', width: 640, height: 360 },
    { vcodec: 'vp9', acodec: 'none', width: 640, height: 360 },
    { vcodec: 'avc1.640028', acodec: 'none', width: 1920, height: 1080 },
    { vcodec: 'avc1.4d401f', acodec: 'none', width: 1280, height: 720 },
  ],
  subtitles: { live_chat: [{ ext: 'json' }], ja: track('Japanese') },
  automatic_captions: { 'ja-orig': track('Japanese (Original)'), ja: track('Japanese'), en: track('English'), af: track('Afrikaans'), 'zh-Hans': track('Chinese (Simplified)'), ko: track('Korean') },
}

describe('probe parsing', () => {
  it('lists real sizes and leaves machine translations out', () => {
    const r = toProbeResult(watch, 'https://youtu.be/dQw4w9WgXcQ')
    expect(r).toMatchObject({ videoId: 'dQw4w9WgXcQ', title: '朝のニュース', channel: 'テレビ', durationSec: 212, heights: [1080, 720, 360] })
    expect(r.subtitles).toEqual([
      { lang: 'ja', label: 'Japanese', auto: false },
      { lang: 'ja', label: 'Japanese (automatic)', auto: true },
      { lang: 'en', label: 'English (automatic translation)', auto: true },
    ])
  })
  it('offers no English translation when a person wrote one, or when English is spoken', () => {
    expect(remoteSubtitles({ ...watch, subtitles: { 'en-GB': track('English') } }).map((s) => [s.lang, s.auto])).toEqual([['ja', true], ['en-GB', false]])
    expect(remoteSubtitles({ automatic_captions: { 'en-orig': track('E'), en: track('E'), ja: track('J') } }).map((s) => [s.lang, s.auto])).toEqual([['en', true]])
  })
  it('uses the short side for vertical videos', () => {
    expect(toProbeResult({ id: 'x', formats: [{ vcodec: 'avc1', width: 1080, height: 1920 }, { vcodec: 'avc1', width: 720, height: 1280 }] }, 'u').heights).toEqual([1080, 720])
  })
  it('reads flat playlists and channel tabs', () => {
    const entry = (id: string, title: string): YtInfo => ({ _type: 'url', ie_key: 'Youtube', id, url: `https://www.youtube.com/watch?v=${id}`, title, duration: 60 })
    const r = toProbeResult({ _type: 'playlist', id: 'PL1', title: 'Lessons', entries: [entry('a', 'One'), entry('b', '[Private video]'), { _type: 'playlist', entries: [entry('c', 'Three')] }] }, 'u')
    expect(r.playlist).toEqual({ title: 'Lessons', entries: [{ url: 'https://www.youtube.com/watch?v=a', title: 'One', durationSec: 60 }, { url: 'https://www.youtube.com/watch?v=c', title: 'Three', durationSec: 60 }] })
  })
  it('refuses what is live or still to come', () => {
    expect(() => toProbeResult({ ...watch, is_live: true }, 'u')).toThrow(/live right now/)
    expect(() => toProbeResult({ ...watch, live_status: 'is_upcoming' }, 'u')).toThrow(/started yet/)
  })
})

describe('addresses', () => {
  it('accepts web links only', () => {
    expect(checkUrl(' youtu.be/dQw4w9WgXcQ ')).toBe('https://youtu.be/dQw4w9WgXcQ')
    expect(checkUrl('http://localhost:8080/a')).toBe('http://localhost:8080/a')
    for (const bad of ['', 'hello', 'file:///etc/passwd', 'javascript:alert(1)', '--exec=rm', 'two words.com']) expect(() => checkUrl(bad), bad).toThrow(/web address/)
  })
  it('finds video ids and playlists', () => {
    for (const u of ['https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=5', 'https://youtu.be/dQw4w9WgXcQ?si=1', 'https://www.youtube.com/shorts/dQw4w9WgXcQ', 'https://music.youtube.com/watch?v=dQw4w9WgXcQ', 'https://www.youtube.com/live/dQw4w9WgXcQ']) expect(videoIdOf(u), u).toBe('dQw4w9WgXcQ')
    expect(videoIdOf('https://example.com/watch?v=dQw4w9WgXcQ')).toBeUndefined()
    expect(playlistUrl('https://www.youtube.com/watch?v=a&list=PLabc')).toBe('https://www.youtube.com/playlist?list=PLabc')
    expect(playlistUrl('https://www.youtube.com/watch?v=a&list=RDabc')).toBeUndefined()
    expect(playlistUrl('https://www.youtube.com/playlist?list=PLabc')).toBeUndefined()
  })
})

describe('yt-dlp arguments', () => {
  const common = commonArgs({ version: '2026.12.12', nodePath: '/opt/My App/yokuyo', cookiesFromBrowser: 'firefox', ffmpegPath: '/f' })
  it('puts the link last, behind --', () => {
    const url = 'https://youtu.be/x'
    for (const args of [probeArgs(common, url), downloadArgs(common, { url, kind: 'video', subtitles: [] }, url), subtitleArgs(common, ['ja'], true, { url })]) {
      expect(args.slice(-2)).toEqual(['--', url])
      expect(args).toContain('--ignore-config')
      expect(args).toContain('node:/opt/My App/yokuyo')
    }
  })
  it("leaves out what an old yt-dlp doesn't know and what isn't a browser", () => {
    expect(commonArgs({ version: '2025.09.01', nodePath: '/n', cookiesFromBrowser: '--exec' }).join(' ')).not.toMatch(/js-runtimes|cookies|exec/)
    expect(atLeast('2025.11.12', '2025.11.12')).toBe(true)
    expect(atLeast('2025.10.30', '2025.11.12')).toBe(false)
  })
  it('asks for the right formats', () => {
    expect(formatArgs({ kind: 'video', maxHeight: 1080 }).join(' ')).toContain('res:1080,vcodec:h264,acodec:aac')
    expect(formatArgs({ kind: 'video' }).join(' ')).toContain('res:720')
    expect(formatArgs({ kind: 'audio' })[1]).toMatch(/^ba\[ext=m4a\]/)
  })
  it('shows one growing bar over two files', () => {
    const m = new ProgressMeter()
    expect(m.formats(`${FORMATS} [900, 100] ["137", "140"]`)).toBe(true)
    const at = (l: string): number | undefined => m.update(parseProgress(`${PROGRESS} ${l}`)!)
    expect(at('downloading 450 900 NA 1000 3 137')).toBeCloseTo(0.45)
    expect(at('finished 900 900 NA NA NA 137')).toBeCloseTo(0.9)
    expect(at('downloading 50 100 NA NA NA 140')).toBeCloseTo(0.95)
    expect(parseProgress('[download] 5%')).toBeNull()
    expect(formatEta(3725)).toBe('1:02:05')
  })
})

describe('error messages', () => {
  const cases: [string, string][] = [
    ['ERROR: [youtube] x: Private video. Sign in if you\'ve been granted access to this video', 'private'],
    ['ERROR: [youtube] x: Video unavailable. This video has been removed by the uploader', 'removed'],
    ['ERROR: [youtube] x: Sign in to confirm your age. This video may be inappropriate for some users.', 'age'],
    ['ERROR: [youtube] x: Sign in to confirm you’re not a bot. Use --cookies-from-browser or --cookies', 'bot'],
    ['ERROR: [youtube] x: Video unavailable. The uploader has not made this video available in your country', 'geo'],
    ['ERROR: [youtube] x: This live event will begin in 3 hours.', 'upcoming'],
    ['ERROR: [youtube] x: Premieres in 2 days', 'upcoming'],
    ["ERROR: [youtube] x: Join this channel to get access to members-only content like this video", 'members'],
    ['ERROR: [youtube] x: Unable to download API page: [Errno -3] Temporary failure in name resolution (caused by ...)', 'network'],
    ['ERROR: unable to download video data: HTTP Error 403: Forbidden', 'outdated'],
    ['WARNING: [youtube] x: n challenge solving failed: Some formats may be missing.\nERROR: [youtube] x: Requested format is not available. Use --list-formats', 'outdated'],
    ['ERROR: [youtube] x: Requested format is not available. Use --list-formats', 'format'],
    ['ERROR: unable to write data: [Errno 28] No space left on device', 'disk'],
    ['ERROR: Unsupported URL: https://example.com/', 'unsupported'],
    ['ERROR: [youtube] x: This video is DRM protected', 'drm'],
    ['ERROR: could not find firefox cookies database in "/home/x"', 'cookies'],
    ['ERROR: something new', 'other'],
  ]
  it.each(cases)('%s', (stderr, kind) => {
    const r = classify(stderr)
    expect(r.kind).toBe(kind)
    expect(r.message).not.toMatch(/ERROR|\[youtube\]/)
  })
  it('names the cookie setting where it helps', () => {
    expect(classify(cases[3][0]).message).toMatch(/Settings/)
  })
})

describe('managed yt-dlp', () => {
  it('knows its file and checksum', () => {
    expect(ytdlpAsset('linux', 'x64')).toBe('yt-dlp_linux')
    expect(ytdlpAsset('linux', 'arm64')).toBe('yt-dlp_linux_aarch64')
    expect(ytdlpAsset('darwin', 'arm64')).toBe('yt-dlp_macos')
    const sums = `${'a'.repeat(64)}  yt-dlp_linux.zip\n${'b'.repeat(64)}  yt-dlp_linux\n`
    expect(checksumFor(sums, 'yt-dlp_linux')).toBe('b'.repeat(64))
    expect(checksumFor(sums, 'yt-dlp.exe')).toBeUndefined()
  })
})
