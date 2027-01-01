/** A project of thirty documents read in the real threads: the app's own thread stays free */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'esbuild'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { readerOver } from '../src/main/projects/bundle/reader'
import { WorkerPool } from '../src/main/projects/bundle/worker-pool'
import { officeFile, textPara, wordPart } from './helpers/bundle-office'
import { hangulX, workbook, type Cell } from './helpers/bundle-reader'
import { ServiceWorld } from './helpers/bundle-service'

let dir: string
let world: ServiceWorld
beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'bundle-service-threads-'))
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
  world = new ServiceWorld()
  world.start({ reader: readerOver(new WorkerPool(workerPath), {}) })
}, 120_000)
afterAll(() => {
  world?.dispose()
  rmSync(dir, { recursive: true, force: true })
})

const DOCUMENTS = 30
const PARAGRAPHS = 1_500

/** Lines as documents have them, with values of their own among those all of them share */
const lines = (document: number) =>
  Array.from({ length: PARAGRAPHS }, (_, n) => {
    if (n % 50 === 0) return `일시: 2027년 3월 13일(토) 오후 2시, 시민회관에서 엽니다`
    if (n % 7 === 0) return `${(n % 12) + 1}월 ${(n % 28) + 1}일 지출 ${n * 10 + document},000원`
    return `${document}번째 문서의 ${n}번째 문단은 모임을 준비하는 사람들이 읽는 긴 글입니다`
  })

function bytesOf(ext: string, document: number): string | Uint8Array {
  const own = lines(document)
  if (ext === 'md') return own.join('\n')
  if (ext === 'hwpx') return hangulX(own)
  if (ext === 'docx') {
    return officeFile({ 'word/document.xml': wordPart('document', own.map(textPara).join('')) })
  }
  const cells = own.flatMap((line, n): [string, Cell][] => [
    [`A${n + 1}`, line],
    [`B${n + 1}`, 1_000 * n],
  ])
  return workbook({ 표: Object.fromEntries(cells) })
}

it('is read without holding up the app', { timeout: 120_000 }, async () => {
  const paths = Array.from({ length: DOCUMENTS }, (_, n) => {
    const ext = ['docx', 'hwpx', 'xlsx', 'md'][n % 4]!
    const path = `문서 ${n}.${ext}`
    world.write(path, bytesOf(ext, n))
    return path
  })
  await world.add()

  let last = performance.now()
  let longest = 0
  const timer = setInterval(() => {
    const now = performance.now()
    longest = Math.max(longest, now - last)
    last = now
  }, 1)
  const times: Record<string, [took: number, held: number]> = {}
  const measured = async <T>(name: string, task: () => Promise<T>): Promise<T> => {
    longest = 0
    last = performance.now()
    const start = last
    const answer = await task()
    await new Promise((resolve) => setTimeout(resolve, 20))
    times[name] = [Math.round(performance.now() - start), Math.round(longest)]
    return answer
  }
  try {
    await measured('pick', () => world.make(...paths))
    const first = await measured('open', () => world.snapshot())
    expect(first.made).toHaveLength(DOCUMENTS)
    expect(first.suggestionCount).toBeGreaterThan(5)
    const add = [{ key: 'date:2027-03-13', name: '날짜', link: false }]
    await measured('add', () => world.service.addSuggestions(world.id, add))
    const [day] = world.bundle().shared
    const input = { id: day!.id, kind: 'date', name: '날짜', raw: '2027-03-21' } as const
    const change = await measured('change', () => world.service.saveShared(world.id, input))
    expect(change).toMatchObject({ toAlign: DOCUMENTS * 30 })
    await measured('open again', () => world.snapshot())
    await measured('preview', () => world.preview())
    const shared = await measured('for an AI', () =>
      world.service.sharedForAi({ id: world.id }, { kind: 'home', docPath: null, hiding: false }),
    )
    expect(shared.items).toHaveLength(1)
  } finally {
    clearInterval(timer)
  }
  console.info('took, held up (ms):', JSON.stringify(times))
  // about 60 on a PC with nothing else to do; one that is busy holds everybody up
  const isFree = Object.entries(times).map(([name, [, held]]) => [name, held < 1_000])
  expect(isFree).toEqual(Object.keys(times).map((name) => [name, true]))
})
