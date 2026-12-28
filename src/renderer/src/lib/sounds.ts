/** The sounds of Japanese: how they are written in IPA, made, and told apart from their English neighbours. */
import type { OnsetTarget } from '@engine/core/onset'
import type { VowelId } from '@engine/core/vowel'
import { TONGUES, withParts, type P, type Shape, type Step } from '@/sounds/shapes'

export type Place = 'lips' | 'ridge' | 'behind' | 'palate' | 'velum' | 'back'
export type Manner = 'nasal' | 'stop' | 'affricate' | 'fricative' | 'tap' | 'glide'
export const PLACES: { id: Place; name: string }[] = [
  { id: 'lips', name: 'Lips' }, { id: 'ridge', name: 'Teeth and gums' }, { id: 'behind', name: 'Behind the gums' },
  { id: 'palate', name: 'Hard palate' }, { id: 'velum', name: 'Soft palate' }, { id: 'back', name: 'Further back' },
]
export const MANNERS: { id: Manner; name: string; about: string }[] = [
  { id: 'nasal', name: 'Nasal', about: 'Air goes through the nose' }, { id: 'stop', name: 'Stop', about: 'Air is shut off, then let go' },
  { id: 'affricate', name: 'Stop and hiss', about: 'Shut off, then let go slowly' }, { id: 'fricative', name: 'Hiss', about: 'Air squeezes through a gap' },
  { id: 'tap', name: 'Tap', about: 'One quick touch' }, { id: 'glide', name: 'Glide', about: 'A quick slide into the vowel' },
]
export interface Sound {
  id: string
  ipa: string
  /** the kana it is best known from, and all that begin with it */
  kana: string
  row: string
  name: string
  place?: Place
  manner?: Manner
  voiced?: boolean
  /** what to do, in order of importance */
  tips: string[]
  /** the English sound that tends to take its place */
  not?: { name: string; shape: Shape; text: string }
  steps: Step[]
  /** how a try is judged; absent = by ear only */
  judge?: { vowel: VowelId } | { onset: OnsetTarget } | { lesson: 'stop' | 'n' }
}

const T = TONGUES
const at = (x: number, y: number): P => [x, y]
const vowel = (shape: Shape, say: string): Step[] => [{ shape, say, ms: 900, voice: true, air: 'mouth' }]
const into = (shape: Shape): Step => ({ shape, say: 'Open into the vowel', ms: 420, voice: true, air: 'mouth' })

export const VOWELS: Sound[] = [
  { id: 'a', ipa: 'a', kana: 'あ', row: 'あ', name: 'Open a', judge: { vowel: 'a' }, steps: vowel(T.a, 'Jaw down, tongue low and relaxed'),
    tips: ['Let the jaw drop and leave the tongue flat.', 'It sits between the vowels of “cat” and “father”, and it stays short.'] },
  { id: 'i', ipa: 'i', kana: 'い', row: 'い', name: 'High front i', judge: { vowel: 'i' }, steps: vowel(T.i, 'Tongue high and forward, lips a little spread'),
    tips: ['Like “ee” in “see”, but short and still: don’t slide into it.', 'Keep the tip of the tongue behind the lower teeth.'] },
  { id: 'u', ipa: 'ɯ', kana: 'う', row: 'う', name: 'Flat-lipped u', judge: { vowel: 'u' }, steps: vowel(T.u, 'Tongue high in the middle, lips flat and close'),
    not: { name: '“oo” in food', shape: T.oo, text: 'English “oo” pushes the lips out and pulls the tongue back.' },
    tips: ['Leave the lips relaxed, almost closed. Don’t push them into a circle.', 'Say い, then draw the tongue back a little without moving the lips.', 'After す, つ and ず the tongue stays even further forward.'] },
  { id: 'e', ipa: 'e', kana: 'え', row: 'え', name: 'Middle e', judge: { vowel: 'e' }, steps: vowel(T.e, 'Tongue halfway up at the front'),
    tips: ['Like “e” in “bed”, with the tongue a little higher.', 'One steady sound. English “ay” slides towards い at the end; え doesn’t.'] },
  { id: 'o', ipa: 'o', kana: 'お', row: 'お', name: 'Rounded o', judge: { vowel: 'o' }, steps: vowel(T.o, 'Tongue back, lips gently rounded'),
    tips: ['Round the lips a little and keep them still.', 'English “oh” slides towards “oo” at the end; お stays where it is.'] },
]

export const CONSONANTS: Sound[] = [
  { id: 'm', ipa: 'm', kana: 'ま', row: 'まみむめも', name: 'm', place: 'lips', manner: 'nasal', voiced: true, tips: ['The same as English m.'],
    steps: [{ shape: withParts('a', { lips: 0, jaw: 8, nose: 1 }), say: 'Lips shut, hum through the nose', ms: 320, voice: true, air: 'nose', spot: at(68, 194), touch: 'closed' }, into(T.a)] },
  { id: 'n', ipa: 'n', kana: 'な', row: 'なぬねの', name: 'n', place: 'ridge', manner: 'nasal', voiced: true, tips: ['Like English n, with the tongue flat against the back of the upper teeth.'],
    steps: [{ shape: withParts('t', { nose: 1 }), say: 'Tongue against the teeth, hum through the nose', ms: 300, voice: true, air: 'nose', spot: at(112, 167), touch: 'closed' }, into(T.a)] },
  { id: 'ny', ipa: 'ɲ', kana: 'に', row: 'に にゃ にゅ にょ', name: 'Soft n', place: 'palate', manner: 'nasal', voiced: true, tips: ['Press the middle of the tongue up, not only the tip. Like “ny” in “canyon”.'],
    steps: [{ shape: withParts('tch', { nose: 1 }), say: 'Middle of the tongue against the roof, hum', ms: 300, voice: true, air: 'nose', spot: at(146, 140), touch: 'closed' }, into(T.i)] },
  { id: 'N', ipa: 'ɴ', kana: 'ん', row: 'ん', name: 'The beat ん', place: 'back', manner: 'nasal', voiced: true, judge: { lesson: 'n' },
    not: { name: 'n in “ten”', shape: withParts('t', { nose: 1 }), text: 'English n always puts the tip of the tongue behind the teeth.' },
    tips: ['Hum it for a whole beat, as long as any other kana.', 'At the end of a sentence the back of the tongue rises and the tip touches nothing.', 'Before another sound it gets ready for that one: さんぽ [m], みんな [n], りんご [ŋ]. Before a vowel, as in ほんや, the tongue touches nothing at all.'],
    steps: [{ shape: T.a, say: 'The vowel before it', ms: 380, voice: true, air: 'mouth' }, { shape: T.uvular, say: 'Back of the tongue up, hum for a whole beat', ms: 620, voice: true, air: 'nose', spot: at(289, 184), touch: 'closed' }] },
  { id: 'p', ipa: 'p', kana: 'ぱ', row: 'ぱぴぷぺぽ', name: 'p', place: 'lips', manner: 'stop', tips: ['Like English p with less of a puff of air: closer to the p in “spin”.'],
    steps: [{ shape: withParts('a', { lips: 0, jaw: 10 }), say: 'Lips shut, air waits behind them', ms: 300, spot: at(68, 194), touch: 'closed' }, into(T.a)] },
  { id: 'b', ipa: 'b', kana: 'ば', row: 'ばびぶべぼ', name: 'b', place: 'lips', manner: 'stop', voiced: true, tips: ['Let the voice sound while the lips are still shut. Between vowels the lips may only come close.'],
    steps: [{ shape: withParts('a', { lips: 0, jaw: 10 }), say: 'Lips shut, voice already on', ms: 280, voice: true, spot: at(68, 194), touch: 'closed' }, into(T.a)] },
  { id: 't', ipa: 't', kana: 'た', row: 'たてと', name: 't', place: 'ridge', manner: 'stop', tips: ['The tongue touches the back of the upper teeth, further forward than English t.', 'With only a small puff of air, like the t in “stop”.'],
    steps: [{ shape: T.t, say: 'Tongue flat against the upper teeth', ms: 300, spot: at(112, 167), touch: 'closed' }, into(T.a)] },
  { id: 'd', ipa: 'd', kana: 'だ', row: 'だでど', name: 'd', place: 'ridge', manner: 'stop', voiced: true, tips: ['Tongue against the upper teeth with the voice on, held longer and pressed wider than ら.'],
    steps: [{ shape: T.t, say: 'Tongue flat against the upper teeth, voice on', ms: 280, voice: true, spot: at(112, 167), touch: 'closed' }, into(T.a)] },
  { id: 'k', ipa: 'k', kana: 'か', row: 'かきくけこ', name: 'k', place: 'velum', manner: 'stop', tips: ['Like English k with less of a puff of air, as in “sky”.'],
    steps: [{ shape: T.k, say: 'Back of the tongue against the soft palate', ms: 300, spot: at(260, 141), touch: 'closed' }, into(T.a)] },
  { id: 'g', ipa: 'ɡ', kana: 'が', row: 'がぎぐげご', name: 'g', place: 'velum', manner: 'stop', voiced: true, tips: ['Like g in “go”.', 'Inside a word some speakers, mostly older ones, let it through the nose: [ŋ], as in “singer”.'],
    steps: [{ shape: T.k, say: 'Back of the tongue up, voice on', ms: 280, voice: true, spot: at(260, 141), touch: 'closed' }, into(T.a)] },
  { id: 'ts', ipa: 'ts', kana: 'つ', row: 'つ', name: 'As in “cats”', place: 'ridge', manner: 'affricate', judge: { onset: 'ts' },
    not: { name: 's in “soup”', shape: withParts('s', { round: 12, lips: 8 }), text: 'Without the stop first, つ turns into す.' },
    tips: ['Shut off the air first, then let it hiss. The end of “cats” is the same sound.', 'Say “cats”, hold the end, and add a short う.', 'Keep the lips flat all the way through.'],
    steps: [{ shape: T.t, say: 'Tongue shuts off the air behind the teeth', ms: 260, spot: at(112, 167), touch: 'closed' }, { shape: T.s, say: 'It drops a hair’s breadth: the air hisses', ms: 280, air: 'mouth', spot: at(116, 168), touch: 'narrow' }, into(T.u)] },
  { id: 'ch', ipa: 'tɕ', kana: 'ち', row: 'ち ちゃ ちゅ ちょ', name: 'Soft ch', place: 'behind', manner: 'affricate', judge: { onset: 'ch' },
    not: { name: 'ch in “cheese”', shape: T.esh, text: 'English “ch” pushes the lips out and uses the tip of the tongue.' },
    tips: ['Start as if to say い, then press the flat of the tongue up behind the teeth.', 'Tip of the tongue down, lips spread, not pushed out.'],
    steps: [{ shape: T.tch, say: 'Flat of the tongue shuts off the air', ms: 260, spot: at(142, 144), touch: 'closed' }, { shape: T.sh, say: 'It opens a little: the air hisses', ms: 280, air: 'mouth', spot: at(146, 143), touch: 'narrow' }, into(T.i)] },
  { id: 'f', ipa: 'ɸ', kana: 'ふ', row: 'ふ ふぁ ふぃ ふぇ ふぉ', name: 'Blown f', place: 'lips', manner: 'fricative', judge: { onset: 'f' },
    not: { name: 'f in “food”', shape: withParts('oo', { lips: 1, round: -5, jaw: 2 }), text: 'English f puts the lower lip on the upper teeth.' },
    tips: ['Blow gently between both lips, as if cooling soup.', 'Teeth and lower lip never touch.', 'It is soft: softer than English f and than “who”.'],
    steps: [{ shape: withParts('u', { lips: 4, jaw: 5 }), say: 'Both lips nearly shut, air blows between them', ms: 420, air: 'mouth', spot: at(66, 194), touch: 'narrow' }, into(T.u)] },
  { id: 's', ipa: 's', kana: 'さ', row: 'さすせそ', name: 's', place: 'ridge', manner: 'fricative', tips: ['Like English s, a little softer.', 'し doesn’t belong here: it has a sound of its own.'],
    steps: [{ shape: T.s, say: 'A narrow gap behind the teeth', ms: 380, air: 'mouth', spot: at(116, 168), touch: 'narrow' }, into(T.a)] },
  { id: 'z', ipa: 'dz', kana: 'ず', row: 'ざずぜぞ づ', name: 'z', place: 'ridge', manner: 'affricate', voiced: true, judge: { onset: 'z' },
    tips: ['At the start of a word the tongue shuts off the air for a moment, as in “kids”: [dz].', 'Between vowels it is often a plain z.', 'Keep the tongue flat and forward, or it turns into じ.'],
    steps: [{ shape: T.t, say: 'Tongue against the teeth, voice on', ms: 200, voice: true, spot: at(112, 167), touch: 'closed' }, { shape: T.s, say: 'It opens a little: the air buzzes', ms: 260, voice: true, air: 'mouth', spot: at(116, 168), touch: 'narrow' }, into(T.u)] },
  { id: 'sh', ipa: 'ɕ', kana: 'し', row: 'し しゃ しゅ しょ', name: 'Soft sh', place: 'behind', manner: 'fricative', judge: { onset: 'sh' },
    not: { name: 'sh in “she”', shape: T.esh, text: 'English “sh” pushes the lips out and lifts the tip of the tongue.' },
    tips: ['Start from い: tongue high and forward, tip down behind the lower teeth.', 'Now blow without the voice. Lips stay spread.', 'It sounds brighter and thinner than “she”.'],
    steps: [{ shape: T.sh, say: 'Flat of the tongue close to the roof: the air hisses', ms: 420, air: 'mouth', spot: at(146, 143), touch: 'narrow' }, into(T.i)] },
  { id: 'zh', ipa: 'dʑ', kana: 'じ', row: 'じ じゃ じゅ じょ ぢ', name: 'Soft j', place: 'behind', manner: 'affricate', voiced: true, tips: ['Like ち with the voice on.', 'Tip of the tongue down and lips spread, unlike the j in “jeep”.', 'Between vowels it is often a plain hiss, [ʑ].'],
    steps: [{ shape: T.tch, say: 'Flat of the tongue up, voice on', ms: 220, voice: true, spot: at(142, 144), touch: 'closed' }, { shape: T.sh, say: 'It opens a little: the air buzzes', ms: 260, voice: true, air: 'mouth', spot: at(146, 143), touch: 'narrow' }, into(T.i)] },
  { id: 'hy', ipa: 'ç', kana: 'ひ', row: 'ひ ひゃ ひゅ ひょ', name: 'Hissed h', place: 'palate', manner: 'fricative', judge: { onset: 'hy' },
    not: { name: 'h in “he”', shape: withParts('i', { lips: 16, jaw: 10 }), text: 'English h is only breath. ひ hisses against the roof of the mouth.' },
    tips: ['Hold い and whisper it, then push more air through.', 'It is the sound at the start of “huge”.', 'Tongue further back than for し, so that the two don’t get mixed up.'],
    steps: [{ shape: T.hi, say: 'Middle of the tongue close to the roof: the air hisses', ms: 420, air: 'mouth', spot: at(182, 133), touch: 'narrow' }, into(T.i)] },
  { id: 'h', ipa: 'h', kana: 'は', row: 'はへほ', name: 'h', place: 'back', manner: 'fricative', tips: ['The same as English h: only breath, with the mouth ready for the vowel.'],
    steps: [{ shape: T.a, say: 'Breath, with the mouth already in place', ms: 320, air: 'mouth' }, into(T.a)] },
  { id: 'r', ipa: 'ɾ', kana: 'ら', row: 'らりるれろ', name: 'The tap', place: 'ridge', manner: 'tap', voiced: true, judge: { onset: 'r' },
    not: { name: 'r in “red”', shape: T.er, text: 'English r curls or bunches the tongue and touches nothing.' },
    tips: ['Flick the tip of the tongue against the ridge behind the upper teeth, once, and let go at once.', 'Americans say it in the middle of “water” and “ladder”.', 'Lips stay out of it. Holding the touch turns it into l or だ.'],
    steps: [{ shape: T.tapUp, say: 'Tip ready, close to the ridge', ms: 160, voice: true, air: 'mouth' }, { shape: T.tap, say: 'One quick touch', ms: 110, voice: true, spot: at(121, 158), touch: 'closed' }, into(T.a)] },
  { id: 'y', ipa: 'j', kana: 'や', row: 'やゆよ', name: 'y', place: 'palate', manner: 'glide', voiced: true, tips: ['Like y in “yes”: a very short い that slides into the vowel.'],
    steps: [{ shape: T.j, say: 'Start where い is', ms: 220, voice: true, air: 'mouth' }, into(T.a)] },
  { id: 'w', ipa: 'w', kana: 'わ', row: 'わ', name: 'w', place: 'velum', manner: 'glide', voiced: true, tips: ['Start from う with flat lips. English w rounds them much more.'],
    steps: [{ shape: withParts('u', { lips: 5 }), say: 'Start where う is', ms: 220, voice: true, air: 'mouth' }, into(T.a)] },
]
/** っ is a length, not a place, so it stands outside the chart. */
export const SMALL_TSU: Sound = {
  id: 'Q', ipa: 'ː', kana: 'っ', row: 'っ', name: 'The silent beat', judge: { lesson: 'stop' },
  tips: ['Get ready for the next sound, and wait there for a whole beat.', 'きって is き, a beat of silence with the tongue already in place for て, then て.', 'Before さ and し it isn’t silent: the hiss itself is held, as in ざっし.'],
  steps: [{ shape: T.i, say: 'The vowel before it stops short', ms: 260, voice: true, air: 'mouth' }, { shape: T.t, say: 'Tongue in place, silence for a whole beat', ms: 650, spot: at(112, 167), touch: 'closed' }, { shape: T.e, say: 'Let go into the next kana', ms: 420, voice: true, air: 'mouth' }],
}
export const SOUNDS: Sound[] = [...VOWELS, ...CONSONANTS, SMALL_TSU]
export const soundById = (id: string): Sound => SOUNDS.find((s) => s.id === id)!
/** Those that English speakers tend to replace with something else. */
export const HARD = ['u', 'r', 'f', 'sh', 'hy', 'ts', 'N', 'Q']

/** What a try was taken for, by the name the check gives it. */
export const HEARD: Record<string, string> = {
  s: 'す or さ, a plain s', ch: 'ち, a soft ch', t: 'た or て, a plain t', ts: 'つ', sh: 'し, a soft sh', k: 'a k', h: 'は, a plain h', hy: 'ひ', f: 'ふ',
  p: 'a p', d: 'だ, a d', n: 'な, an n', w: 'わ, a w', y: 'や, a y', j: 'じ, a soft j', r: 'ら', z: 'ず',
}
/** What to change, by the sound that was wanted and the one that was heard. */
export const ONSET_TIP: Partial<Record<OnsetTarget, Record<string, string>>> = {
  ts: { s: 'Shut off the air completely first. The tongue has to touch before it hisses.', ch: 'Bring the tongue further forward, right behind the teeth, and keep the lips flat.', t: 'Let go slowly, so that the air hisses after the touch.' },
  ch: { sh: 'Shut off the air first, then let it hiss.', t: 'Press with the flat of the tongue, not the tip, and let go slowly.', ts: 'Raise the middle of the tongue, as for い.', k: 'Touch further forward, just behind the gums.' },
  sh: { s: 'Raise the middle of the tongue, as for い, and put the tip down.', ch: 'Don’t touch the roof of the mouth. Only a narrow gap stays open.', hy: 'Move the gap forward, just behind the gums.' },
  z: { j: 'Keep the tongue flat and forward. Its middle must not rise.', s: 'Let the voice sound all the way through.', d: 'Let go slowly, so that the air buzzes after the touch.' },
  f: { h: 'Bring the lips closer together, so that you feel the air between them.', k: 'Leave the back of the tongue alone. Only the lips work here.', p: 'Don’t shut the lips. Leave a gap for the air.', s: 'The air is squeezed by the lips, not by the tongue.' },
  hy: { sh: 'Move the gap back, to the middle of the roof of the mouth. Tip down.', h: 'Bring the tongue up as for い, so that the air hisses.', k: 'Don’t touch the roof of the mouth.' },
  r: { d: 'Touch more lightly and shorter. Only the tip, and off again at once.', n: 'Let the air out through the mouth, not the nose, and touch only for an instant.', w: 'Leave the lips out of it. The tip of the tongue has to touch.', y: 'The tip of the tongue has to touch the ridge behind the teeth.', t: 'Keep the voice going, and touch only for an instant.' },
}
