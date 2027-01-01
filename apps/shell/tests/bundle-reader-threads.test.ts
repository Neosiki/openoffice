/** The real worker in real threads, bundled as the app's build does it */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'esbuild'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { readerOver } from '../src/main/projects/bundle/reader'
import type { BundleReader } from '../src/main/projects/bundle/types'
import type { NamedValue } from '../src/main/projects/bundle/changed-values'
import { WorkerPool } from '../src/main/projects/bundle/worker-pool'
import { hangul5, para } from './helpers/bundle-hangul5'
import { DAY, HALL, hangulX, lookFor, workbook } from './helpers/bundle-reader'

let dir: string
let reader: BundleReader
beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'bundle-threads-'))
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
  reader = readerOver(new WorkerPool(workerPath), {})
}, 120_000)
afterAll(() => {
  reader?.close()
  rmSync(dir, { recursive: true, force: true })
})

const save = (relPath: string, data: string | Uint8Array) => {
  const path = join(dir, relPath)
  writeFileSync(path, data)
  return { relPath, path, ext: relPath.split('.').pop()! }
}

it('look at several documents at once, and hand over the bytes of a rewritten one', async () => {
  const lines = ['모임 3월 13일(토)', '시민회관']
  const documents = [
    save('a.md', lines.join('\n')),
    save('b.hwpx', hangulX(lines, '[민감정보 가리기] 이름')),
    save('c.hwp', hangul5(lines.map((line) => para(line)))),
    save('d.xlsx', workbook({ 표: { A1: lines[0]!, A2: lines[1]!, A3: '합계', B3: 5000 } })),
    save('e.csv', lines.join('\n')),
  ]
  const what = lookFor([DAY, HALL])
  const looks = await Promise.all(documents.map((document) => reader.look(document, what)))
  for (const [n, result] of looks.entries()) {
    if (result.status !== 'ok') throw new Error(`${documents[n]!.relPath}: ${result.why}`)
    const { places, hides, hash } = result.look
    expect(places.map(({ was }) => was)).toEqual(['3월 13일(토)', '시민회관'])
    expect(hides).toBe(n === 1)
    expect(await reader.hashOf(documents[n]!.path)).toBe(hash)
    const rewritten = await reader.rewrite(documents[n]!, { hash, places })
    if (documents[n]!.ext === 'csv') {
      expect(rewritten.status).toBe('refused')
      continue
    }
    if (rewritten.status !== 'ok') throw new Error(JSON.stringify(rewritten))
    expect(rewritten.after).toBeInstanceOf(Uint8Array)
    expect(rewritten.changed.map(({ now }) => now)).toEqual(['3월 21일(일)', '문화센터'])
    writeFileSync(documents[n]!.path, rewritten.after)
    expect(await reader.hashOf(documents[n]!.path)).toBe(rewritten.afterHash)
  }
  // what a document held goes to a worker and comes back
  const shared: NamedValue[] = [{ ...DAY, name: '날짜' }]
  const asked = { shared, kept: [], linked: [], own: [] }
  const first = await reader.compare(documents[1]!, { ...asked, before: null })
  if (first.status !== 'ok') throw new Error(first.why)
  writeFileSync(documents[1]!.path, hangulX(['모임 3월 28일(일)', '시민회관']))
  const second = await reader.compare(documents[1]!, { ...asked, before: first.held })
  expect(second).toMatchObject({ changed: [{ id: 'day', value: '2027-03-28' }] })

  const book = documents[3]!
  expect(await reader.amountCells(book, [5000])).toEqual([
    { value: 5000, sheet: '표', cell: 'B3', label: '합계' },
  ])
  expect(await reader.holdOld(lines, [HALL])).toEqual([false, true])
  expect(await reader.values(book)).toMatchObject({ status: 'ok', found: { values: [{}] } })
})
