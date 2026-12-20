/**
 * A kit whose engine is a few lines of JavaScript. It "hears" one word for every
 * second that is not silent, the word being the loudness of that second, so the
 * text of a sound tells which seconds were heard, and how often. The content
 * of the model's file says how it misbehaves.
 */
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const ENGINE = `
import { readFileSync, appendFileSync } from 'node:fs'
const RATE = 16000
const wait = (ms) => new Promise((done) => setTimeout(done, ms))
class OutputTruncated extends Error {}
export class TranscribeModel {
  static async load(file) {
    if (file.endsWith('silero-vad-v6.2-F32.gguf')) return new TranscribeModel({})
    const how = JSON.parse(readFileSync(file, 'utf8'))
    if (how.log) appendFileSync(how.log, 'load ' + process.pid + '\\n')
    if (how.broken) throw new Error('cannot load ' + file)
    return new TranscribeModel(how)
  }
  constructor(how) { this.how = how }
  createVadSession() {
    return {
      async run(pcm) {
        const segments = []
        for (let at = 0; at < pcm.length; at += RATE) {
          if (pcm.subarray(at, at + RATE).some((x) => Math.abs(x) > 0.001)) {
            segments.push({ startSample: at, endSample: Math.min(pcm.length, at + RATE) })
          }
        }
        return { segments }
      },
    }
  }
  createDiarizeSession({ nThreads }) {
    const how = this.how
    return {
      async stream() {
        let samples = 0
        const segments = () => [
          { speakerId: 2, t0Ms: 1000.4, t1Ms: samples / 16 + 900 },
          { speakerId: 1, t0Ms: 0, t1Ms: 1000.4 },
        ]
        return {
          async feed(pcm) {
            samples += pcm.length
            if (how.slow) await wait(how.slow)
            if (how.dieInVoices) process.exit(7)
            return { segments: segments() }
          },
          async flush() { return { segments: samples === 0 ? [] : segments() } },
        }
      },
    }
  }
  createSession() {
    const how = this.how
    let runs = 0
    return {
      async run(pcm, options) {
        runs++
        if (how.slow) await wait(how.slow)
        if (how.dieAt === runs) process.exit(7)
        const words = []
        for (let at = 0; at < pcm.length; at += RATE) {
          const loud = pcm.subarray(at, at + RATE).reduce((a, b) => Math.max(a, Math.abs(b)), 0)
          if (loud < 0.001) continue
          const text = String(Math.round(loud * 1000)) + (options.language ?? '')
          words.push({ text: ' ' + text, t0Ms: at / 16 + 100, t1Ms: at / 16 + 600, segIndex: 0 })
        }
        const text = words.map((word) => word.text).join('')
        return { text, words, segments: text ? [{ t0Ms: 0, t1Ms: pcm.length / 16, text }] : [] }
      },
    }
  }
}
export const getAvailableBackends = () => [{ kind: 'cpu' }]
`

export async function makeKit(dir: string): Promise<string> {
  const engine = join(dir, 'node_modules', 'transcribe-cpp')
  await mkdir(join(engine, 'dist'), { recursive: true })
  await writeFile(join(engine, 'package.json'), '{"type":"module"}')
  await writeFile(join(engine, 'dist', 'index.js'), ENGINE)
  await writeFile(join(dir, '.stamp'), 'x')
  return dir
}

/** Bare s16 numbers: every second as loud as its number says, 0 being silence. */
export function seconds(loudness: readonly number[]): Buffer {
  const out = Buffer.alloc(loudness.length * 16000 * 2)
  loudness.forEach((loud, second) => {
    for (let i = 0; i < 16000; i++) {
      out.writeInt16LE(
        (i % 2 ? -1 : 1) * Math.round((loud / 1000) * 32768),
        (second * 16000 + i) * 2,
      )
    }
  })
  return out
}
