/**
 * Compiles the kanjium accent list into public/dict/accents.txt.gz.
 *   node scripts/build-accents.mjs path/to/accents.txt
 * Source: https://github.com/mifunetoshiro/kanjium (data/source_files/raw/accents.txt), CC BY-SA 4.0.
 * Input lines: surface TAB kana (empty when the same) TAB positions, commonest first.
 * Output lines: surface TAB kana TAB up to two positions; readings of one surface stay in input order.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { resolve } from 'node:path'
const src = process.argv[2]
if (!src) { console.error('usage: node scripts/build-accents.mjs <accents.txt>'); process.exit(1) }
const seen = new Set(), out = []
for (const line of readFileSync(src, 'utf8').split(/\r?\n/)) {
  const [surface, kana = '', pos = ''] = line.split('\t')
  const n = [...pos.matchAll(/\d+/g)].map((m) => Number(m[0]))
  if (!surface || !n.length) continue
  const k = kana === surface ? '' : kana, key = `${surface}\t${k}`
  if (seen.has(key)) continue
  seen.add(key)
  out.push(`${key}\t${[...new Set(n)].slice(0, 2).join(',')}`)
}
const dict = resolve(import.meta.dirname, '../public/dict')
const gz = gzipSync(out.join('\n'), { level: 9 })
writeFileSync(resolve(dict, 'accents.txt.gz'), gz)
writeFileSync(resolve(dict, 'ACCENTS-LICENSE.txt'), `accents.txt.gz is compiled from the pitch accent list of the kanjium project
by mifunetoshiro and contributors: https://github.com/mifunetoshiro/kanjium
Licence: Creative Commons Attribution-ShareAlike 4.0 International
https://creativecommons.org/licenses/by-sa/4.0/
Changes: duplicate rows removed, at most two accent positions kept per reading,
part-of-speech marks removed, compressed with gzip (scripts/build-accents.mjs).
The compiled file is shared under the same licence.
`)
console.log(`${out.length} entries, ${(gz.length / 1e6).toFixed(2)} MB`)
