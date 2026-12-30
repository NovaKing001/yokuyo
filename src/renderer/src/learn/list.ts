import type { BookWords } from '@shared/books'
import type { WordEntry } from '@shared/types'
import { useMining } from '@/anki/mine'
import { missingFrom, unmarked, type NewWord } from '@/books/count'
import { ownInUse } from '@/dictionary/own'
import { findExactly } from '@/dictionary/WordDialog'
import { useKnownWords } from '@/known/marks'
import { engine } from '@/lib/engine'
import { useApp } from '@/store/app'

/** The most common words, for which Anki is asked whether they have a card. A rarer one that has one is left out when the cards are made. */
const ASK = 500
/** How many the dictionaries are asked for at once. */
const MANY = 500
const SOME = 40

/** Whether a dictionary in use has the word: without a definition there is no card. */
const inDictionary = new Map<string, boolean>()
/** Whether Anki has a card for it, as it was after the last change that Yokuyo made there. */
const onCard = new Map<string, boolean>()
/** The spelling on the card, where the text has another one: 子犬 for 仔犬. Known once the word was looked up. */
const spelled = new Map<string, string>()
const names = (form: string): string[] => { const s = spelled.get(form); return s && s !== form ? [form, s] : [form] }
useApp.subscribe((s, before) => {
  if (s.dictionaries !== before.dictionaries) inDictionary.clear()
  if (s.settings.anki !== before.settings.anki) onCard.clear()
})
useMining.subscribe((s, before) => { if (s.changes !== before.changes) onCard.clear() })

async function askDictionaries(forms: string[]): Promise<void> {
  const list = forms.filter((f) => !inDictionary.has(f))
  const own = ownInUse(useApp.getState().dictionaries)
  for (let i = 0; i < list.length; i += MANY) {
    const some = list.slice(i, i + MANY)
    const found = await engine.haveEntry(some.map((f) => ({ surface: f, lemma: f })))
    const rest = own ? some.filter((_, k) => !found[k]) : []
    const more = new Set<string>()
    for (let k = 0; k < rest.length; k += SOME) for (const w of await window.yokuyo.dictionaries.known(rest.slice(k, k + SOME))) more.add(w)
    some.forEach((f, k) => inDictionary.set(f, found[k] || more.has(f)))
  }
}
async function askAnki(forms: string[]): Promise<void> {
  const list = forms.filter((f) => !onCard.has(f))
  if (!list.length || !useApp.getState().settings.anki.enabled) return
  const { changes } = useMining.getState()
  const found = await window.yokuyo.anki.findAll(list.flatMap(names)).catch(() => null)
  // While Anki is closed nothing is known, so it is asked again the next time.
  if (!found || changes !== useMining.getState().changes) return
  const has = new Set(found)
  for (const f of list) onCard.set(f, names(f).some((n) => has.has(n)))
}

/** The words that have neither a status nor a card, the most common first. null while the statuses aren't loaded. `again`: whoever deleted a card in Anki has the word back */
export async function toLearn(words: BookWords, again = false): Promise<NewWord[] | null> {
  const missing = await missingFrom(words)
  const levels = useKnownWords.getState().words
  if (!levels) return null
  if (again) onCard.clear()
  let list = unmarked(words, levels, missing)
  await askDictionaries(list.map((w) => w.form))
  const waiting = new Set(useMining.getState().waiting.map((w) => w.title))
  list = list.filter((w) => inDictionary.get(w.form) && !names(w.form).some((n) => waiting.has(n)))
  await askAnki(list.slice(0, ASK).map((w) => w.form))
  return list.filter((w) => !onCard.get(w.form))
}

/** With its reading and kind, which tell 人 from the 人 of 日本人. */
export async function entryOf(form: string): Promise<WordEntry | null> {
  const [t, more] = (await engine.analyzeText(form)).tokens
  const entry = (await engine.wordEntry({ surface: form, lemma: form, ...(t && !more ? { reading: t.reading, pos: t.pos } : {}) }))
    ?? (await engine.wordEntry({ surface: form, lemma: form })) ?? (await findExactly(form))
  if (entry) spelled.set(form, entry.word.word)
  return entry
}
