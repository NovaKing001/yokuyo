import { UserError } from '../errors'
import { tail } from '../media/ffmpeg'

export type FailureKind =
  | 'private' | 'members' | 'age' | 'bot' | 'removed' | 'geo' | 'live' | 'upcoming' | 'drm' | 'network' | 'rate'
  | 'outdated' | 'disk' | 'unsupported' | 'cookies' | 'format' | 'other'

const COOKIES = 'choose the browser you use for YouTube under Settings → YouTube cookies'

/** First match wins, so the more specific ones come first. */
const RULES: [FailureKind, RegExp, string][] = [
  ['disk', /No space left on device|\[Errno 28\]|ENOSPC/i, 'The disk is full. Free up some space and try again.'],
  ['cookies', /could not find .* cookies database|failed to decrypt|unsupported browser|Could not copy .* cookie database|cookies? .*keyring|secretstorage/i, "Yokuyo couldn't read cookies from the browser chosen in Settings. Close that browser and try again, pick another one, or turn cookies off."],
  ['private', /Private video|This video is private/i, 'This video is private, so only people its owner invited can watch it.'],
  ['members', /members[- ]only|Join this channel|available to this channel's members|requires payment|purchase|rental/i, `This video is for paying members only. If you have access, ${COOKIES}.`],
  ['age', /confirm your age|age[- ]restricted|inappropriate for some users/i, `This video is age-restricted, so YouTube wants you signed in. To use your own sign-in, ${COOKIES}.`],
  ['bot', /not a bot|Please sign in|Sign in to|LOGIN_REQUIRED|only available for registered users/i, `YouTube is asking for a sign-in before it hands out this video. Wait a few minutes and try again, or ${COOKIES}.`],
  ['live', /live event (?:is|has not)? ?(?:currently )?(?:live|ongoing)|is_live|currently live/i, 'This is live right now. It can be downloaded after the stream has ended.'],
  ['upcoming', /Premieres in|live event will begin|is_upcoming|Premiere will begin|has not started/i, "This video hasn't started yet. Try again after it has been shown."],
  ['drm', /DRM protected|\bDRM\b/, "This video is copy-protected and can't be downloaded."],
  ['geo', /not available (?:from your location|in your country)|geo[- ]?restrict|blocked it in your country|not made this video available in your country/i, "This video isn't available in your country."],
  ['format', /Requested format is not available|No video formats found|Only images are available/i, "No playable version of this video was offered. Update yt-dlp in Settings, or try another video."],
  ['removed', /has been removed|no longer available|account .*terminated|Video unavailable|video does not exist|is not available|HTTP Error 404|HTTP Error 410|This playlist does not exist/i, "This video isn't available. It may have been removed, or the link is incomplete."],
  ['rate', /HTTP Error 429|Too Many Requests|rate[- ]limited/i, 'YouTube is limiting requests from your connection. Wait a while and try again.'],
  ['network', /getaddrinfo|Name or service not known|Temporary failure in name resolution|nodename nor servname|Network is unreachable|No route to host|Connection refused|Failed to establish a new connection|timed out|Connection (?:reset|aborted)|Failed to resolve|Unable to connect to proxy|Tunnel connection failed|IncompleteRead|RemoteDisconnected|CERTIFICATE_VERIFY_FAILED/i, "Yokuyo couldn't reach the site. Check your internet connection and try again."],
  ['outdated', /HTTP Error 403|nsig|n challenge|signature (?:extraction|solving)|Unable to extract|Failed to extract any player response|Precondition check failed|The page needs to be reloaded|challenge solving failed|No supported JavaScript runtime/i, 'The site refused the download. That usually means YouTube has changed something and yt-dlp has to catch up. Update yt-dlp in Settings and try again.'],
  ['unsupported', /Unsupported URL|is not a valid URL|no suitable InfoExtractor/i, "This link doesn't lead to a video that Yokuyo can download."],
]

/** The lines yt-dlp marks as errors; warnings mention the same words without being the reason. */
export function classify(stderr: string): { kind: FailureKind; message: string } {
  const lines = stderr.split(/\r?\n/)
  const errors = lines.filter((l) => /^(ERROR|OSError|.*Error:|yt-dlp: error)/.test(l)).join('\n')
  // a missing format is only the symptom when a warning says the challenge couldn't be solved
  if (/Requested format is not available|Only images are available|No video formats/i.test(errors) && /n challenge|signature solving|nsig|JavaScript runtime/i.test(stderr)) {
    return { kind: 'outdated', message: RULES.find((r) => r[0] === 'outdated')![2] }
  }
  for (const [kind, re, message] of RULES) if (re.test(errors || stderr)) return { kind, message }
  return { kind: 'other', message: "The download didn't work. The details below say what yt-dlp reported." }
}

export class YtdlpError extends UserError {
  readonly kind: FailureKind
  constructor(stderr: string) {
    const { kind, message } = classify(stderr)
    super(message, tail(stderr, 15))
    this.kind = kind
  }
}
