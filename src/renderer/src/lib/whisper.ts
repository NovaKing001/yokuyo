import type { WhisperStatus } from '@shared/types'

/** Said wherever a long recording can be handed to Whisper, so that a long wait is no surprise. Empty with a graphics card at work. */
export function slowNote(whisper: WhisperStatus): string {
  switch (whisper.gpu?.state) {
    case 'off': return 'The graphics card is turned off in Settings, so this can take a while.'
    case 'none': case 'failed': return 'Whisper runs on your processor, so this can take a while. A GPU is recommended.'
    default: return ''
  }
}
