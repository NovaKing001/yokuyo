import { describe, expect, it } from 'vitest'
import { countSigns, drawnScript, fontsUsed, packedFonts } from '../../src/main/signs/script'
import { parseProbe } from '../../src/main/media/probe'
import { fontFolders, fontNames, installedFonts, pickFont } from '../../src/main/signs/fonts'
import { assEvents } from '../../src/main/subtitles/ass'
import { parseAss } from '../../src/main/subtitles/parse'

const head = `[Script Info]
PlayResX: 1280

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic
Style: Default,Open Sans,48,&H0,&H0,&H0,&H0,0,0
Style: Sign,@Kumo Sign,48,&H0,&H0,&H0,&H0,-1,0
Style: OP-Kanji,Umi Song,48,&H0,&H0,&H0,&H0,0,0
`
const file = (lines: string[], more = ''): string => `${head}${more}
[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${lines.join('\n')}`
const say = (from: number, to: number, style: string, text: string, effect = ''): string => `Dialogue: 0,0:00:${from.toFixed(2).padStart(5, '0')},0:00:${to.toFixed(2).padStart(5, '0')},${style},,0,0,0,${effect},${text}`
const talk = Array.from({ length: 12 }, (_, i) => say(30 + i, 31 + i, 'Default', `Line ${i}, spoken`))

describe('signs and songs of .ass files', () => {
  it('tells dialogue, signs and songs apart', () => {
    const roles = assEvents(file([
      ...talk, say(1, 2, 'Sign', 'Harbor'), say(1, 2, 'Default', '{\\pos(10,10)}Café'), say(1, 2, 'Default', '{\\p1}m 0 0 l 9 0 9 9{\\p0}'),
      say(3, 5, 'OP-Kanji', '青い空'), say(3, 5, 'Default', '{\\k20}ao{\\k20}i'), say(3, 5, 'Default', '{\\pos(1,1)}青', 'fx'), say(6, 7, 'Default', '{\\an8}Up here'), say(6, 7, 'Rubi', 'あお'),
    ])).slice(12).map((e) => e.role)
    expect(roles).toEqual(['sign', 'sign', 'sign', 'song', 'song', 'song', 'spoken'])
  })
  it('does not take ordinary names of styles for songs', () => {
    expect(assEvents(file([say(1, 2, 'Edward', 'a'), say(1, 2, 'Opposite', 'b'), say(1, 2, 'Default', 'c')])).map((e) => e.role)).toEqual(['spoken', 'spoken', 'spoken'])
  })
  it('keeps a sign that moves out of practice, however many lines it has', () => {
    const moving = Array.from({ length: 200 }, (_, i) => say(1 + i / 24, 1 + (i + 1) / 24, 'Default', `{\\pos(${i},10)}Bus stop`))
    const text = file([...talk, ...moving])
    expect(parseAss(text).map((c) => c.text)).not.toContain('Bus stop')
    expect(countSigns(text)).toEqual({ signs: 200, songs: 0 })
    expect(drawnScript(text, 'all', new Map()).lines).toHaveLength(1)
  })
  it('leaves captions from Japanese TV alone, which place every line', () => {
    const text = file(Array.from({ length: 9 }, (_, i) => say(i, i + 1, 'Default', `{\\pos(${i},500)}${i}番の線です`)))
    expect(countSigns(text)).toEqual({ signs: 0, songs: 0 })
    expect(parseAss(text)).toHaveLength(9)
  })
  it('writes a script with only the lines to draw, and other fonts where they are missing', () => {
    const text = file([...talk, say(1, 2, 'Sign', '{\\fnRare One\\b1}Harbor, {\\fnKumo Sign}Café'), say(3, 5, 'OP-Kanji', '青い空')], '\n[Fonts]\nfontname: a.ttf\n!!!!\n')
    expect([...fontsUsed(text, 'all')]).toEqual([['kumo sign', { name: 'Kumo Sign', bold: true }], ['rare one', { name: 'Rare One', bold: true }], ['umi song', { name: 'Umi Song', bold: false }]])
    expect([...fontsUsed(text, 'signs').keys()]).not.toContain('umi song')
    const { ass, lines } = drawnScript(text, 'signs', new Map([['rare one', 'Inter'], ['kumo sign', 'Liberation Sans']]))
    expect(ass).not.toMatch(/spoken|青い空|\[Fonts\]|!!!!/)
    expect(ass).toContain('{\\fnInter\\b1}Harbor, {\\fnLiberation Sans}Café')
    expect(ass).toContain('Style: Sign,@Liberation Sans,48,')
    expect(lines).toEqual([{ start: 1, end: 2, text: 'Harbor, Café' }])
    expect(drawnScript(text, 'all', new Map()).lines[1]).toEqual({ start: 3, end: 5, text: '青い空', song: true })
  })
  it('reads fonts out of the script, and finds none in what is not a font', async () => {
    const [f] = packedFonts('[Fonts]\nfontname: a_0.ttf\n1OQM\n;G\n[Events]\nDialogue: x')
    expect(f.name).toBe('a_0.ttf')
    expect(f.bytes).toHaveLength(4)
    expect(await fontNames(new Uint8Array([0, 1, 0, 0, 0, 9]))).toEqual([])
    expect(await fontNames(new Uint8Array())).toEqual([])
  })
  it('finds the installed face that was asked for, where there is no fontconfig', () => {
    const face = (path: string, family: string[], full: string[], style: string[]) => ({ path, face: { family, full, style } })
    const fonts = [face('i', ['arial'], ['arial italic'], ['italic']), face('b', ['arial'], ['arial bold'], ['bold']), face('r', ['arial'], ['arial'], ['regular']), face('m', ['ｍｓ ゴシック', 'ms gothic'], ['ms-gothic'], ['regular'])]
    expect(pickFont(fonts, 'Arial', false)?.path).toBe('r')
    expect(pickFont(fonts, 'Arial', true)?.path).toBe('b')
    expect(pickFont(fonts, 'Arial Bold', false)?.path).toBe('b')
    expect(pickFont(fonts, 'ＭＳ ゴシック', false)).toEqual({ family: 'ＭＳ ゴシック', path: 'm', exact: true })
    expect(pickFont(fonts, 'Comic Sans', false)).toBeNull()
  })
  it('looks through the fonts of Windows and macOS', async () => {
    const folders = fontFolders()
    if (!folders.length) return expect(['linux', 'freebsd']).toContain(process.platform)
    const fonts = await installedFonts(folders)
    expect(fonts.length).toBeGreaterThan(20)
    expect(pickFont(fonts, 'Arial', true)?.path).toMatch(/arial.*b/i)
  })
  it('lists what is attached to a video', () => {
    const p = parseProbe(`Input #0, matroska,webm, from 'a.mkv':
  Duration: 00:01:00.02, start: 0.000000, bitrate: 1 kb/s
  Stream #0:0(eng): Subtitle: ass (ssa)
      Metadata:
        title           : Full
  Stream #0:1: Attachment: ttf
      Metadata:
        filename        : ../../kumo.ttf
        mimetype        : application/x-truetype-font
At least one output file must be specified`)!
    expect(p.attachments).toEqual([{ index: 1, codec: 'ttf', filename: '../../kumo.ttf', mime: 'application/x-truetype-font' }])
    expect(p.subtitles[0].title).toBe('Full')
  })
})
