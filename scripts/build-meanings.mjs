/**
 * Compiles English meanings for the words of the accent list into public/dict/meanings.txt.gz.
 *   node scripts/build-meanings.mjs path/to/jmdict-eng-3.x.x.json path/to/jamdict.db
 * Source: JMdict (https://www.edrdg.org), as JSON from https://github.com/scriptin/jmdict-simplified/releases
 * (jmdict-eng, not jmdict-eng-common). The JMdict licence asks for regular updates: run this with the newest
 * file before a release. jamdict.db only says how often a word is used and can stay the same; it is JMdict too, inside
 * the PyPI package jamdict-data 1.5 (pip download --no-deps jamdict-data, then unpack jamdict.db.xz).
 * Output lines: surface TAB kana TAB rank TAB kind TAB meaning.
 *   rank: 0 (most frequent) to 9, then x for words that JMdict doesn't count as common
 *   kind: n noun, v verb, a adjective, o anything else
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { gunzipSync, gzipSync } from 'node:zlib'
import { resolve } from 'node:path'
import { EXTRA } from '../src/engine/text/extra-words.ts'
const [, , src, marks] = process.argv
if (!marks) { console.error('usage: node scripts/build-meanings.mjs <jmdict-eng.json> <jamdict.db>'); process.exit(1) }
const dict = resolve(import.meta.dirname, '../public/dict')
const LONGEST = 90

const toHira = (s) => s.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
const jm = JSON.parse(readFileSync(src, 'utf8'))
/** surface -> { entry, kana } of every spelling and reading */
const bySurface = new Map()
const put = (s, x) => (bySurface.has(s) ? bySurface.get(s).push(x) : bySurface.set(s, [x]))
for (const w of jm.words) {
  for (const k of w.kana) {
    for (const j of w.kanji) if (k.appliesToKanji.some((a) => a === '*' || a === j.text)) put(j.text, { w, kana: k, kanji: j })
    put(k.text, { w, kana: k })
    if (toHira(k.text) !== k.text) put(toHira(k.text), { w, kana: k })
  }
}
const usuallyKana = (w) => !w.kanji.length || w.sense[0]?.misc.includes('uk')
/** The entry that is most likely meant by this spelling and reading. */
function find(surface, kana) {
  const all = (bySurface.get(surface) ?? []).filter((x) => toHira(x.kana.text) === kana)
  const score = (x) => (x.kana.common || x.kanji?.common ? 2 : 0) + (!x.kanji && usuallyKana(x.w) ? 3 : 0) - (/** archaic, obsolete */ x.w.sense[0]?.misc.some((m) => m === 'arch' || m === 'obs') ? 2 : 0) - (x.kanji?.tags.length || x.kana.tags.length ? 1 : 0)
  return all.sort((a, b) => score(b) - score(a))[0]
}
function meaning({ w, kana, kanji }) {
  // slang, insults and dead senses only when the word has nothing else to say
  const odd = (s) => s.misc.some((m) => /^(vulg|derog|sl|arch|obs|rare|X)$/.test(m))
  const fits = w.sense.filter((s, i) => (!i || !odd(s)) && (!kanji || s.appliesToKanji.some((a) => a === '*' || a === kanji.text)) && s.appliesToKana.some((a) => a === '*' || a === kana.text))
  let out = ''
  for (const s of fits.slice(0, 3)) {
    const own = s.gloss.slice(0, 2).map((g) => g.text).join(', ')
    if (out && out.length + own.length + 2 > LONGEST) break
    out += (out ? '; ' : '') + own
  }
  return out.length > LONGEST + 30 ? `${out.slice(0, LONGEST).replace(/\s+\S*$/, '')}…` : out
}
function kind({ w }) {
  const p = w.sense[0]?.partOfSpeech ?? []
  if (/^adv/.test(p[0])) return 'o'
  return p.some((x) => /^v(1|5|k|z|s-|n|r)/.test(x)) ? 'v' : p.some((x) => /^adj-(i|ix)$/.test(x)) ? 'a' : p.some((x) => /^(n|pn|n-t|num)$/.test(x)) ? 'n' : 'o'
}

// How often a word is used: the newspaper ranks (nf01, the most frequent 500, to nf48) and the basic vocabulary (ichi1)
// that JMdict marks. Its JSON edition leaves them out, so they come from an SQLite one.
const often = new Map()
{
  const db = new DatabaseSync(marks, { readOnly: true })
  const read = db.prepare(`SELECT j.text AS surface, k.text AS kana, (SELECT group_concat(text) FROM KJP WHERE kid = j.ID) AS a, (SELECT group_concat(text) FROM KNP WHERE kid = k.ID) AS b
    FROM Kana k LEFT JOIN Kanji j ON j.idseq = k.idseq WHERE EXISTS (SELECT 1 FROM KNP WHERE kid = k.ID)`)
  for (const { surface, kana, a, b } of read.iterate()) {
    const all = `${surface ? a ?? '' : b}`
    if (!all) continue
    const nf = Number(/nf(\d+)/.exec(all)?.[1] ?? 40), n = /ichi1/.test(all) ? Math.min(6, nf / 2) : nf + 4
    for (const s of surface ? [surface] : [kana, toHira(kana)]) {
      const key = `${s}\t${toHira(kana)}`
      often.set(key, Math.min(n, often.get(key) ?? Infinity))
    }
  }
}

const seen = new Set(), found = []
for (const line of [...EXTRA, ...gunzipSync(readFileSync(resolve(dict, 'accents.txt.gz'))).toString('utf8').split('\n')]) {
  const [surface, k = ''] = line.split('\t')
  const kana = toHira(k || surface), key = `${surface}\t${kana}`
  if (seen.has(key)) continue
  seen.add(key)
  const hit = find(surface, kana)
  if (!hit) continue
  const common = hit.kana.common && (!hit.kanji || hit.kanji.common)
  found.push({ surface, k, common, often: (often.get(key) ?? 60) + (hit.w.sense[0]?.misc.some((m) => /^(vulg|col|sl|male|derog)$/.test(m)) ? 15 : 0), kind: kind(hit), text: meaning(hit) })
}
const order = found.filter((f) => f.common).sort((a, b) => a.often - b.often)
order.forEach((f, i) => { f.rank = Math.floor((i / order.length) * 10) })
const out = found.map((f) => [f.surface, f.k, f.rank ?? 'x', f.kind, f.text.replace(/\s+/g, ' ')].join('\t'))
const gz = gzipSync(out.join('\n'), { level: 9 })
writeFileSync(resolve(dict, 'meanings.txt.gz'), gz)
writeFileSync(resolve(dict, 'MEANINGS-LICENSE.txt'), `meanings.txt.gz is made from JMdict (edition of ${jm.dictDate}), the property of the
Electronic Dictionary Research and Development Group, and used in conformance with the Group's licence.
https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project
https://www.edrdg.org/edrdg/licence.html
Licence: Creative Commons Attribution-ShareAlike 4.0 International
https://creativecommons.org/licenses/by-sa/4.0/
Taken as JSON from https://github.com/scriptin/jmdict-simplified.
Changes: only words of the accent list, one entry for each, the first meanings shortened
(scripts/build-meanings.mjs). The compiled file is shared under the same licence.
`)
console.log(`${out.length} meanings for ${seen.size} words, ${order.length} common, ${(gz.length / 1e6).toFixed(2)} MB`)
