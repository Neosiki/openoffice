/**
 * A large save runs in a process of its own (save-runner.ts, save-process.ts):
 * the same file comes out, what fails there fails here, and nothing stays behind.
 */
import { EventEmitter } from 'node:events'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import JSZip from 'jszip'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import {
  saveWorkbookViaSidecar,
  type ArchiveClient,
  type StreamingSaveRequest,
} from '@genoffice/xlsx-gateway/gateway/xlsx-package-io'
import { serveSave } from '../src/main/save-process'
import {
  isLargeSave,
  saveInOwnProcess,
  SaveProcessDidNotStart,
  type SaveProcess,
} from '../src/main/save-runner'
import { XlsxSidecarClient } from '../src/main/xlsx-sidecar-client'
import { buildEditFixture } from './fixture-builder'

/** The process as two ports in this one; what goes between them is copied, as between processes. */
function start() {
  const toParent = new EventEmitter()
  const toChild = new EventEmitter()
  const kill = vi.fn(() => true)
  const scratches: string[] = []
  const spawn = (serve: boolean) => (scratch: string) => {
    scratches.push(scratch)
    if (serve) {
      serveSave({
        on: (_event, listener) => toChild.on('message', (data) => listener({ data })),
        postMessage: (message) => {
          const copy = structuredClone(message)
          queueMicrotask(() => toParent.emit('message', copy))
        },
      })
    }
    return {
      postMessage: (message) => {
        const copy = structuredClone(message)
        queueMicrotask(() => toChild.emit('message', copy))
      },
      kill,
      on: (event: string, listener: Parameters<EventEmitter['on']>[1]) =>
        toParent.on(event, listener),
    } as SaveProcess
  }
  return { spawn, kill, scratches, end: (code: number) => toParent.emit('exit', code) }
}

describe('a save in a process of its own', () => {
  let directory: string
  let client: XlsxSidecarClient
  let request: Omit<StreamingSaveRequest, 'targetPath'>

  beforeAll(async () => {
    directory = await mkdtemp(join(tmpdir(), 'xlsx-save-runner-'))
    const binary = process.platform === 'win32' ? 'xlsx-sidecar.exe' : 'xlsx-sidecar'
    client = new XlsxSidecarClient(
      fileURLToPath(new URL(`../native/xlsx-engine/target/release/${binary}`, import.meta.url)),
    )
    const sourcePath = join(directory, 'source.xlsx')
    await writeFile(sourcePath, await buildEditFixture())
    const cell = { value: 'World' }
    const edits = [{ sheetName: 'Data', row: 0, column: 0, writeValue: true, cell }]
    request = { client, sourcePath, edits }
  })
  afterAll(async () => {
    client.stop()
    await rm(directory, { recursive: true, force: true })
  })

  it('writes what a save in place writes, and ends', async () => {
    const [here, there] = [join(directory, 'here.xlsx'), join(directory, 'there.xlsx')]
    const { spawn, kill, scratches } = start()
    const result = await saveInOwnProcess(spawn(true), { ...request, targetPath: there })
    expect(result).toEqual(await saveWorkbookViaSidecar({ ...request, targetPath: here }))
    const [left, right] = await Promise.all(
      [here, there].map(async (path) => JSZip.loadAsync(await readFile(path))),
    )
    expect(Object.keys(right!.files)).toEqual(Object.keys(left!.files))
    for (const name of Object.keys(left!.files)) {
      expect(await right!.file(name)?.async('text')).toBe(await left!.file(name)?.async('text'))
    }
    expect(kill).toHaveBeenCalledOnce()
    expect(scratches).toHaveLength(1)
    expect(existsSync(scratches[0]!)).toBe(false)
  })

  it('fails with the message the save failed with', async () => {
    const { spawn, kill } = start()
    const edits = [{ ...request.edits[0]!, sheetName: 'Elsewhere' }]
    const targetPath = join(directory, 'none.xlsx')
    await expect(saveInOwnProcess(spawn(true), { ...request, edits, targetPath })).rejects.toThrow(
      /Elsewhere/,
    )
    expect(kill).toHaveBeenCalledOnce()
  })

  it('passes on what the archive work was refused with', async () => {
    const locked: ArchiveClient = {
      archiveManifest: (path) => client.archiveManifest(path),
      readEntries: (input) => client.readEntries(input),
      scanEntries: (input) => client.scanEntries(input),
      saveArchive: () => Promise.reject(new Error('The disk is full.')),
    }
    const targetPath = join(directory, 'full.xlsx')
    await expect(
      saveInOwnProcess(start().spawn(true), { ...request, client: locked, targetPath }),
    ).rejects.toThrow('The disk is full.')
    expect(existsSync(targetPath)).toBe(false)
  })

  it('tells a process that never came up from one that broke off', async () => {
    const absent = start()
    const targetPath = join(directory, 'broken.xlsx')
    const never = saveInOwnProcess(absent.spawn(false), { ...request, targetPath })
    await vi.waitFor(() => expect(absent.scratches).toHaveLength(1))
    absent.end(1)
    await expect(never).rejects.toBeInstanceOf(SaveProcessDidNotStart)

    const broken = start()
    const held: ArchiveClient = {
      ...({} as ArchiveClient),
      archiveManifest: () => {
        broken.end(134)
        return new Promise(() => undefined)
      },
    }
    const save = saveInOwnProcess(broken.spawn(true), { ...request, client: held, targetPath })
    await expect(save).rejects.toThrow('The process that writes the workbook ended (134).')
    await expect(save).rejects.not.toBeInstanceOf(SaveProcessDidNotStart)
    expect(existsSync(broken.scratches[0]!)).toBe(false)
  })
})

describe('which save is a large one', () => {
  const edits = [{}]
  const column = { startRow: 0, endRow: 499_999, startColumn: 0, endColumn: 0 }

  it('goes by the worksheets of the file and by what is written', () => {
    expect(isLargeSave(200_000, { edits })).toBe(false)
    expect(isLargeSave(16 * 1024 * 1024, { edits })).toBe(true)
    expect(isLargeSave(200_000, { edits, bulkConstantFills: [column] })).toBe(true)
    expect(isLargeSave(200_000, { edits, rangeStyles: [{ ...column, endRow: 999 }] })).toBe(false)
  })
})
