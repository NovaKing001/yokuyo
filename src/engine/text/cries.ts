import { toHira } from './kana'

/** Cries, sighs and laughs, as subtitles write them. The dictionaries know few of them and cut the others into words that only look alike: うわっ is not 植わる, and はぁ no 葉. */
const PARTS = [
  'う+わ+[あぁー]*', 'う[うぅおぉー]*', '[あぁ][あぁー]*', 'わ[あぁー]*', 'は[あぁー]*', 'う?え[えぇー]*', 'え[えぇー]*[えぇー]い', 'へ[えぇー]*', 'お[おぉー]*',
  '[ふむぬ][うぅー]*', 'ぬ(?:お[おぉー]*|ぐ+)', 'ひ[いぃー]*', 'おっと(?:っと)*', '[きぎ]ゃ[あぁー]*', 'ぐ[うぅぐっわあぁー]*', 'ん[んー]*', '(?:[あうえおはひふぐく]っ){2,}',
  // laughs; はは and ほほ alone are 母 and 頬
  '[あいうえおぐげ]+(?:は{2,}|ひ{2,}|ふ{2,}|へ{2,}|ほ{2,})', 'は{3,}', 'ほ{3,}', 'ひ{2,}', 'ふ{2,}', 'へ{2,}', 'く{3,}',
]
/** Without the っ these are, or could be, words: 食う, 遠, 矢. */
const CUT = ['く[うぅ]*', 'や[あぁ]*', 'と[おぉー]+', 'ち', 'い[いぃー]*', 'つ', '[でと]や', 'よ[おぉ]']
const CRY = new RegExp(`^(?:(?:${PARTS.join('|')})っ*|(?:${CUT.join('|')})っ+)$`)
export const isCry = (s: string): boolean => CRY.test(toHira(s))

/** What a cry can stand between. Not after a closing bracket, where は belongs to what is in it. */
export const OPENS_CRY = /^(?:\s|[！？!?…‥。、「『（(♪♬・〜～\-－―—])*$/u
export const CLOSES_CRY = /^(?:\s|[！？!?…‥。、」』）)♪♬・〜～\-－―—])*$/u
