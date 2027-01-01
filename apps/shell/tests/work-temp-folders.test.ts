/** The folders of the converters: gone after use, and after an app that ended in the middle */
import { mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { createTempFolders } from '../src/main/projects/work/temp-folders'

let dir: string
beforeEach(() => void (dir = mkdtempSync(join(tmpdir(), 'temp-folders-'))))
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const logged: string[] = []
const folders = () =>
  createTempFolders({
    dir,
    isRunning: (pid) => pid === 77 || pid === process.pid,
    log: (message) => void logged.push(message),
  })
const make = (name: string, ageHours = 0) => {
  mkdirSync(join(dir, name))
  writeFileSync(join(dir, name, 'book.xlsx'), 'a workbook')
  const at = Date.now() / 1000 - ageHours * 3600
  utimesSync(join(dir, name), at, at)
}

it('a folder is there while it is used, and gone after it', async () => {
  const { withTempDir, sweep } = folders()
  await withTempDir(async (own) => {
    writeFileSync(join(own, 'book.xlsx'), 'a workbook')
    await sweep()
    expect(readdirSync(dir)).toEqual([basename(own)])
  })
  await expect(withTempDir(() => Promise.reject(new Error('stopped')))).rejects.toThrow('stopped')
  expect(readdirSync(dir)).toEqual([])
  expect(logged).toEqual([])
})

it('only those of an app that is gone are swept', async () => {
  make('ieumoffice-work-55-abcdef')
  make('ieumoffice-work-77-abcdef')
  // another program has the number by now
  make('ieumoffice-work-77-ghijkl', 25)
  make('ieumoffice-work-abcdef')
  make('ieumoffice-work-ghijkl', 25)
  make('somebody-else', 25)
  writeFileSync(join(dir, 'ieumoffice-work-55-file'), 'no folder')
  await folders().sweep()
  expect(readdirSync(dir).sort()).toEqual([
    'ieumoffice-work-55-file',
    'ieumoffice-work-77-abcdef',
    'ieumoffice-work-abcdef',
    'somebody-else',
  ])
})
