/**
 * Stands in for `ieum-voice-tool hear`, with the same answers. It "hears" a word
 * for every stretch of one loudness, which is that loudness and the language, so a
 * text tells what was heard and how often. What is said while somebody speaks is
 * one sentence. The content of the model's file says how it misbehaves.
 */
import { appendFileSync, readFileSync } from 'node:fs'

/** @param {string} name */
const option = (name) => process.argv[process.argv.indexOf(name) + 1] ?? ''
const how = JSON.parse(readFileSync(option('--model'), 'utf8'))
const language = option('--language')
/** @param {object} answer */
const tell = (answer) => void process.stdout.write(JSON.stringify(answer) + '\n')
/** Less is what is left around a voice. */
const LEAST = 0.2 * 16000

/** @param {Float32Array} pcm */
function wordsIn(pcm) {
  /** @type {[string, number, number, boolean][]} */
  const words = []
  let from = 0
  for (let i = 1; i <= pcm.length; i++) {
    const loud = Math.round(Math.abs(pcm[from]) * 1000)
    if (i < pcm.length && Math.round(Math.abs(pcm[i]) * 1000) === loud) continue
    if (loud > 0 && i - from >= LEAST)
      words.push([`${loud}${language}`, from / 16 + 100, i / 16, false])
    from = i
  }
  return words
}

if (how.log) appendFileSync(how.log, `load ${process.ppid}\n`)
if (how.broken) {
  process.stderr.write('{"error":"model","message":"the model could not be loaded"}\n')
  process.exit(16)
}
tell({ ready: true })

let runs = 0
/** @type {number[]} */
let said = []
/** @param {string} what @param {Float32Array} pcm */
async function answer(what, pcm) {
  if (what === 'S') return void said.push(...pcm)
  if (how.slow) await new Promise((done) => setTimeout(done, how.slow))
  if (how.dieAt === ++runs) process.exit(7)
  if (what === 'P') return tell({ words: wordsIn(pcm) })
  const words = wordsIn(Float32Array.from(said)).map(([text]) => text)
  said = []
  if (words.length > 0) {
    const all = words.join(' ')
    // The end of what is heard first turns out to be another word.
    tell({ saying: all.slice(0, -3) })
    tell({ saying: all })
    tell({ said: all })
  }
  tell({ over: true })
}

let rest = Buffer.alloc(0)
let last = Promise.resolve()
process.stdin.on('data', (chunk) => {
  rest = Buffer.concat([rest, chunk])
  while (rest.length >= 5) {
    const size = 5 + rest.readUInt32LE(1) * 4
    if (rest.length < size) return
    const what = String.fromCharCode(rest[0])
    const pcm = new Float32Array(rest.buffer.slice(rest.byteOffset + 5, rest.byteOffset + size))
    rest = rest.subarray(size)
    last = last.then(() => answer(what, pcm))
  }
})
process.stdin.on('end', () => process.exit(0))
