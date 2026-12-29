import type { AboutApp, ToolStatus, WhisperStatus } from '@shared/types'

const tool = (t: ToolStatus['ytdlp'] | ToolStatus['ffmpeg']) => (t.ok ? `${t.version ?? 'unknown version'} (${t.source ?? 'unknown source'})` : 'not working or not installed')

/** Nothing in here says whose computer it is: no paths, names or titles. */
export function reportText(about: AboutApp, tools: ToolStatus, whisper: WhisperStatus): string {
  const gpu = whisper.gpu
  return [
    `Yokuyo ${about.version}`,
    `System: ${about.system}, ${about.kernel}`,
    ...(about.desktop ? [`Desktop: ${about.desktop}`] : []),
    `yt-dlp: ${tool(tools.ytdlp)}`,
    `ffmpeg: ${tool(tools.ffmpeg)}`,
    `Whisper: ${!whisper.ok ? 'can’t be started' : whisper.active ? `model ${whisper.active}` : 'no model'}${whisper.custom ? ', own program' : ''}`,
    `Graphics card for Whisper: ${gpu?.name ? `${gpu.name} (${gpu.state})` : 'none found'}`,
  ].join('\n')
}

export async function report(): Promise<string> {
  const api = window.yokuyo
  return reportText(...(await Promise.all([api.about(), api.tools.status(), api.whisper.status()])))
}
