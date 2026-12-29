import type { Cue } from '@shared/types'

const two = (n: number): string => String(n).padStart(2, '0')
function stamp(t: number): string {
  const ms = Math.max(0, Math.round(t * 1000))
  return `${two(Math.floor(ms / 3.6e6))}:${two(Math.floor(ms / 6e4) % 60)}:${two(Math.floor(ms / 1000) % 60)},${String(ms % 1000).padStart(3, '0')}`
}

/** Lines without text, such as phrases found by pauses, are left out. '' when no line has any. */
export function toSrt(cues: Cue[]): string {
  return cues
    // an empty line inside the text would end the cue
    .map((c) => ({ ...c, text: c.text.split(/\r\n|\n|\r/).map((l) => l.trim()).filter(Boolean).join('\n') }))
    .filter((c) => c.text)
    .map((c, i) => `${i + 1}\n${stamp(c.start)} --> ${stamp(c.end)}\n${c.text}\n`)
    .join('\n')
}

/** A name for a new file that players match with the video, and that no file in the folder has yet: name.ja.srt, name.edited.ja.srt … */
export function srtName(stem: string, lang: string, taken: (name: string) => boolean): string {
  let base = stem.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/ {2,}/g, ' ').replace(/^[\s.]+/, '').trim()
  // file systems count bytes, and kana take three each
  while (Buffer.byteLength(base) > 200) base = [...base].slice(0, -1).join('')
  base = base.trim() || 'Subtitles'
  const end = lang && lang !== 'und' ? `.${lang}.srt` : '.srt'
  let name = base + end
  for (let n = 1; taken(name); n++) name = `${base}.edited${n > 1 ? n : ''}${end}`
  return name
}
