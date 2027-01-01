/**
 * A kit whose engine is a few lines of JavaScript, which tells voices apart. The
 * content of the model's file says how it misbehaves. Speech is written down by
 * `fake-ear.mjs`.
 *
 * With `tones` it tells voices apart by their pitch (`tones` below): the number
 * of a voice is what the model's file says for that many turns of the wave in
 * a tenth of a second.
 */
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

/** For `SpeechSetup.ear`. */
export const EAR = [process.execPath, join(import.meta.dirname, 'fake-ear.mjs')]

const ENGINE = `
import { readFileSync, appendFileSync } from 'node:fs'
const wait = (ms) => new Promise((done) => setTimeout(done, ms))
export class TranscribeModel {
  static async load(file) {
    const how = JSON.parse(readFileSync(file, 'utf8'))
    if (how.log) appendFileSync(how.log, 'load ' + process.pid + '\\n')
    if (how.broken) throw new Error('cannot load ' + file)
    return new TranscribeModel(how)
  }
  constructor(how) { this.how = how }
  createDiarizeSession({ nThreads }) {
    const how = this.how
    return {
      async stream() {
        let samples = 0
        const heard = []
        const listen = (pcm) => {
          for (let at = 0; at < pcm.length; at += 1600) {
            let turns = 0
            const until = Math.min(pcm.length, at + 1600)
            for (let i = at + 1; i < until; i++) if (pcm[i] * pcm[i - 1] < 0) turns++
            const speakerId = how.tones[turns]
            const t0Ms = (samples + at) / 16
            if (speakerId !== undefined) heard.push({ speakerId, t0Ms, t1Ms: t0Ms + 100 })
          }
        }
        const segments = () => how.tones ? heard : [
          { speakerId: 2, t0Ms: 1000.4, t1Ms: samples / 16 + 900 },
          { speakerId: 1, t0Ms: 0, t1Ms: 1000.4 },
        ]
        return {
          async feed(pcm) {
            if (how.tones) listen(pcm)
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

/** How many turns the wave of a voice has in a tenth of a second. */
export const pitchOf = (voice: number): number => 1600 / HALF_WAVE[voice]! - 1
const HALF_WAVE: Record<number, number> = { 1: 8, 2: 10, 3: 16 }

/** Bare s16 numbers in which every voice has a pitch of its own. Times are whole tenths of a second. */
export function tones(
  stretches: readonly { voice: number; startMs: number; endMs: number }[],
  durationMs: number,
): Buffer {
  const out = new Int16Array(durationMs * 16)
  for (const { voice, startMs, endMs } of stretches) {
    const half = HALF_WAVE[voice]!
    for (let i = startMs * 16; i < endMs * 16; i++) {
      out[i] = Math.floor(i / half) % 2 ? -9000 : 9000
    }
  }
  return Buffer.from(out.buffer)
}
