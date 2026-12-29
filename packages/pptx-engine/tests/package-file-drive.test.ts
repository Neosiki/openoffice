/** A large deck on a drive or in a network folder that goes away for a while and comes back. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const drive = vi.hoisted(() => ({ gone: false, lost: new Set<number>(), opened: [] as number[] }))

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>()
  const error = () => Object.assign(new Error('EIO: i/o error'), { code: 'EIO' })
  const check = (fd: number): void => {
    if (drive.lost.has(fd)) throw error()
  }
  const remember = (fd: number): number => {
    drive.lost.delete(fd)
    drive.opened.push(fd)
    return fd
  }
  type Opened = (error: Error | null, fd?: number) => void
  const changed = {
    openSync: (path: string, flags: string) => {
      if (drive.gone) throw error()
      return remember(actual.openSync(path, flags))
    },
    open: (path: string, flags: string, done: Opened) => {
      if (drive.gone) done(error())
      else actual.open(path, flags, (failed, fd) => done(failed, failed ? fd : remember(fd)))
    },
    fstatSync: (fd: number) => {
      check(fd)
      return actual.fstatSync(fd)
    },
    readSync: (fd: number, ...rest: [Buffer, number, number, number]) => {
      check(fd)
      return actual.readSync(fd, ...rest)
    },
  }
  return { ...actual, ...changed, default: { ...actual, ...changed } }
})

import JSZip from 'jszip'
import { createBlankPptx, openPptx, type FilePart, type OpenedPptx } from '../src/index'
import { closeFilesOf, moveToSaved, openPptxFile, savePptxToFile } from '../src/package-file'

const FILM = 'ppt/media/film1.mp4'
const film = Uint8Array.from({ length: 300_000 }, (_, i) => (i * i) >>> 8)

let dir: string
let deck: string
let opened: OpenedPptx

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'package-drive-'))
  deck = join(dir, 'deck.pptx')
  const zip = await JSZip.loadAsync(await createBlankPptx())
  zip.file(FILM, film, { compression: 'STORE' })
  writeFileSync(deck, await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }))
  opened = await openPptxFile(deck, 0)
})

afterEach(() => {
  drive.gone = false
  drive.lost.clear()
  closeFilesOf(opened.archive.entries.unread(), [])
  rmSync(dir, { recursive: true, force: true })
})

/** What was open cannot be read any more, not even when the drive is there again */
function goAway(): void {
  drive.gone = true
  for (const fd of drive.opened.splice(0)) drive.lost.add(fd)
}

const part = () => opened.archive.entries.part(FILM) as FilePart
const isFilm = (bytes: Uint8Array) => Buffer.compare(bytes, film) === 0

it.each([
  ['at once', async () => part().bytes()],
  ['on another thread', () => part().load()],
])('is read again %s when it is back', async (_, read) => {
  goAway()
  await expect(read()).rejects.toThrow('EIO')
  drive.gone = false
  expect(isFilm(await read())).toBe(true)
})

it('is saved again when it is back', async () => {
  goAway()
  const written = join(dir, 'written')
  await expect(savePptxToFile(opened, written)).rejects.toThrow('EIO')
  drive.gone = false
  await moveToSaved(await savePptxToFile(opened, written), written, deck, [])
  expect(isFilm((await openPptx(readFileSync(written))).archive.readBytes(FILM)!)).toBe(true)
  expect(isFilm(await part().load())).toBe(true)
})
