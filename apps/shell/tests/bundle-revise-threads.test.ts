/** Documents changed in the threads they are read in, bundled as the app's build does it */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'esbuild'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { reviserOver } from '../src/main/projects/bundle/revise/reviser'
import { WorkerPool, WorkFailed, type WorkRunner } from '../src/main/projects/bundle/worker-pool'
import { textPara, officeFile, wordPart } from './helpers/bundle-office'

let dir: string
let pool: WorkerPool
beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'bundle-revise-'))
  const workerPath = join(dir, 'worker.cjs')
  await build({
    entryPoints: [join(__dirname, '../src/main/projects/bundle/worker.ts')],
    outfile: workerPath,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    tsconfig: join(__dirname, '../tsconfig.json'),
    logOverride: { 'empty-import-meta': 'silent' },
    logLevel: 'error',
  })
  pool = new WorkerPool(workerPath)
}, 120_000)
afterAll(() => {
  pool?.close()
  rmSync(dir, { recursive: true, force: true })
})

const word = (texts: readonly string[]) =>
  officeFile({ 'word/document.xml': wordPart('document', texts.map(textPara).join('')) })

it('a long document is changed without keeping the caller waiting', async () => {
  const reviser = reviserOver(pool)
  const texts = Array.from({ length: 20_000 }, (_, n) => (n % 4 ? `문단 ${n}의 글입니다` : '없음'))
  const base = word(texts)
  const now = word(texts.flatMap((text, n) => (n % 100 === 1 ? [`사람 ${n}`] : [text])))
  const view = await reviser.view('docx', base)
  if ('refused' in view) throw new Error(view.refused)
  expect(view.lines).toHaveLength(20_000)

  const changes = Array.from({ length: 2000 }, (_, n) => ({
    at: n * 10 + 2,
    text: `문단 ${n * 10 + 1}의 새 글입니다`,
  }))
  let [longest, last] = [0, performance.now()]
  const timer = setInterval(() => {
    longest = Math.max(longest, performance.now() - last)
    last = performance.now()
  }, 5)
  const result = await reviser.revise({ ext: 'docx', base, now, changes })
  clearInterval(timer)
  if (result.status !== 'ok') throw new Error(result.status)
  expect(result.left).toHaveLength(200)
  expect(result.made).toHaveLength(1800)
  expect(longest).toBeLessThan(500)
  // the caller has its bytes still
  expect(base.byteLength).toBeGreaterThan(0)
  expect(result.after.byteLength).toBe(result.after.buffer.byteLength)
}, 60_000)

describe('a lost worker', () => {
  const failing = (why: 'memory' | 'crashed'): WorkRunner => ({
    run: () => Promise.reject(new WorkFailed(why)),
    close: () => {},
  })
  const bytes = new Uint8Array(1)
  const input = { ext: 'docx', base: bytes, now: bytes, changes: [] }

  it('says nothing about the document, unless it was too large', async () => {
    const logged: string[] = []
    const log = (message: string) => void logged.push(message)
    const crashed = reviserOver(failing('crashed'), { log })
    expect(await crashed.view('docx', bytes)).toEqual({ refused: 'locked' })
    expect(await crashed.revise(input)).toMatchObject({ status: 'check-failed' })
    const filled = reviserOver(failing('memory'), { log })
    expect(await filled.view('docx', bytes)).toEqual({ refused: 'too-large' })
    expect(await filled.revise(input)).toEqual({ status: 'refused', why: 'too-large' })
    expect(logged).toHaveLength(4)
  })
})
