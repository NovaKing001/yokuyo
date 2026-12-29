// Collects the license texts of the libraries that are bundled into the app: node scripts/build-licenses.mjs
// Run it again after adding, removing or updating a dependency. The result goes into licenses/libraries.txt.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dirname, '..')
const read = (...p) => readFileSync(join(root, ...p), 'utf8')
const lock = JSON.parse(read('package-lock.json')).packages
const SELF = new Set(['ffmpeg-static']) // a program of its own, see THIRD-PARTY-NOTICES.md; its npm helpers only run at install time

const mit = (holder) => `MIT License

Copyright (c) ${holder}

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`
// Packages that come without a license file of their own.
const apache = readFileSync(join(root, 'node_modules/flatbuffers/LICENSE'), 'utf8').trim()
const MISSING = { abslink: apache, 'lfa-ponyfill': mit('ThaUnknown'), throughput: mit('ThaUnknown'), 'onnxruntime-web': mit('Microsoft Corporation'), 'onnxruntime-common': mit('Microsoft Corporation') }

/** The folder that `name` resolves to when it is required from `from`, as npm lays them out. */
const find = (name, from) => {
  for (let at = from; ; at = at.slice(0, Math.max(0, at.lastIndexOf('/node_modules/')))) {
    const p = `${at ? at + '/' : ''}node_modules/${name}`
    if (lock[p]) return p
    if (!at) return undefined
  }
}
const seen = new Map()
const walk = (name, from) => {
  const at = find(name, from)
  if (!at || seen.has(at) || SELF.has(name) || name.startsWith('@types/')) return
  seen.set(at, name)
  Object.keys(lock[at].dependencies ?? {}).forEach((d) => walk(d, at))
}
Object.keys(lock[''].dependencies).forEach((d) => walk(d, ''))

const texts = [...seen].sort((a, b) => a[1].localeCompare(b[1])).map(([at, name]) => {
  const dir = join(root, at), pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
  const files = readdirSync(dir).filter((f) => /^(licen[cs]e|notice|copying)/i.test(f))
  const text = files.length ? files.map((f) => readFileSync(join(dir, f), 'utf8').trim()).join('\n\n') : MISSING[name]
  const author = typeof pkg.author === 'string' ? pkg.author : pkg.author?.name
  if (!text) console.warn(`No license text in ${name} (${lock[at].license})`)
  return `${'='.repeat(78)}\n${name} ${pkg.version}   ${lock[at].license ?? pkg.license}\n${'='.repeat(78)}\n\n${text ?? `The package names the ${lock[at].license} license and the author ${author ?? 'unknown'}, and comes without a text.`}\n`
})
writeFileSync(join(root, 'licenses/libraries.txt'), `Licenses of the libraries that are part of Yokuyo. Made by scripts/build-licenses.mjs.\n\n${texts.join('\n')}`)
console.log(`${texts.length} libraries`)
