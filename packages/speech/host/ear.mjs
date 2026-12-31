/**
 * The program that writes down speech (`ieum-voice-tool hear`): started with the
 * model of one language, it stays and is given sound on stdin. How the two talk
 * is told in `packages/voice-recorder/native/tool/src/hear.rs`.
 */
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'

/** The model is there and cannot be loaded, or does not have the language. */
export class EarModelError extends Error {}
class EarError extends Error {}

/** `[text, fromMs, toMs, joined]`; a joined one is written without a space before it. */
/** @typedef {[text: string, fromMs: number, toMs: number, joined: boolean]} Token */
/** @typedef {{ saying: string } | { said: string }} Told */

export class Ear {
  /** What came and nobody has asked for yet, and whoever waits. */
  /** @type {any[]} */
  answers = []
  /** @type {{ done: (answer: any) => void, fail: (error: Error) => void } | null} */
  waiting = null
  /** @type {Error | null} */
  failure = null

  /**
   * @param {object} how
   * @param {readonly string[]} how.ear the program, and what stands before its arguments
   * @param {string} how.model
   * @param {string} how.language
   * @param {number} how.threads
   */
  static async open({ ear, model, language, threads }) {
    const one = new Ear(ear, [
      ...['hear', '--model', model, '--language', language],
      ...['--threads', `${threads}`],
    ])
    try {
      await one.next()
      return one
    } catch (error) {
      one.close()
      throw error
    }
  }

  /** @param {readonly string[]} program @param {string[]} args */
  constructor([program, ...before], args) {
    this.child = spawn(program, [...before, ...args], {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    })
    let said = ''
    this.child.stderr.on('data', (chunk) => (said += chunk))
    // it is told of by `close`
    this.child.stdin.on('error', () => {})
    this.child.on('error', () => this.fail(new EarError('it did not start')))
    this.child.on('close', () => {
      const isModel = /"error":"model"/.test(said)
      this.fail(isModel ? new EarModelError('model') : new EarError('it ended'))
    })
    createInterface({ input: this.child.stdout }).on('line', (line) => {
      const { waiting } = this
      this.waiting = null
      if (waiting) waiting.done(JSON.parse(line))
      else this.answers.push(JSON.parse(line))
    })
  }

  /** @param {Error} error */
  fail(error) {
    this.failure ??= error
    this.waiting?.fail(this.failure)
    this.waiting = null
  }

  /** @returns {Promise<any>} */
  next() {
    if (this.answers.length > 0) return Promise.resolve(this.answers.shift())
    if (this.failure) return Promise.reject(this.failure)
    return new Promise((done, fail) => (this.waiting = { done, fail }))
  }

  /** @param {'P' | 'S' | 'F'} what @param {Float32Array} [pcm] */
  ask(what, pcm = NOTHING) {
    const head = Buffer.alloc(5)
    head.write(what, 'latin1')
    head.writeUInt32LE(pcm.length, 1)
    this.child.stdin.write(head)
    // Every computer this runs on keeps its numbers in the order the program reads.
    this.child.stdin.write(Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength))
  }

  /** The words of a whole sound. @param {Float32Array} pcm @returns {Promise<Token[]>} */
  async hear(pcm) {
    this.ask('P', pcm)
    return (await this.next()).words
  }

  /** What is told while somebody speaks (`ask` with S), until `F` was answered. @returns {AsyncGenerator<Told>} */
  async *told() {
    for (;;) {
      const answer = await this.next()
      if (answer.over) return
      yield answer
    }
  }

  close() {
    this.child.kill()
  }
}

const NOTHING = new Float32Array(0)
