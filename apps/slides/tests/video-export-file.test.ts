// The file a video is exported into: whole under the name picked, or nothing at all.
import { EventEmitter } from 'node:events'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const handlers = vi.hoisted(() => new Map<string, (...args: never[]) => unknown>())
vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, fn: (...args: never[]) => unknown) => handlers.set(channel, fn),
  },
}))
vi.mock('../src/main/i18n-main', () => ({ tm: (key: string) => key }))

import { registerVideoExportIpc } from '../src/main/video-export'

let dir: string
let picked: string | null
const page = (id: number) => Object.assign(new EventEmitter(), { id })
let sender = page(1)
const call = <T>(channel: string, ...args: unknown[]): Promise<T> => {
  const handler = handlers.get(`slides:video-file-${channel}`) as (...args: unknown[]) => Promise<T>
  return handler({ sender }, ...args)
}
const write = (id: number, text: string, position: number) =>
  call('write', { id, data: new TextEncoder().encode(text), position })

registerVideoExportIpc(async () => picked)
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'video-file-'))
  picked = join(dir, 'show.mp4')
  sender = page(1)
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('exporting into a file', () => {
  it('is whole under its name at the end, headers filled in last', async () => {
    writeFileSync(picked!, 'the one before')
    const { id, path } = await call<{ id: number; path: string }>('open', 'show.mp4')
    expect(path).toBe(picked)
    await write(id, '----video', 0)
    await write(id, 'head', 0)
    expect(readFileSync(picked!, 'utf8')).toBe('the one before')
    await call('close', id, true)
    expect(readFileSync(picked!, 'utf8')).toBe('headvideo')
    expect(readdirSync(dir)).toEqual(['show.mp4'])
  })

  it('leaves what was there when it is given up, and nothing of its own', async () => {
    writeFileSync(picked!, 'the one before')
    const { id } = await call<{ id: number }>('open', 'show.mp4')
    await write(id, 'half', 0)
    await call('close', id, false)
    expect(readdirSync(dir)).toEqual(['show.mp4'])
    expect(readFileSync(picked!, 'utf8')).toBe('the one before')
    await expect(write(id, 'more', 4)).rejects.toThrow()
  })

  it('goes when its window does', async () => {
    await call('open', 'show.mp4')
    expect(readdirSync(dir)).toHaveLength(1)
    sender.emit('destroyed')
    await vi.waitFor(() => expect(readdirSync(dir)).toEqual([]))
  })

  it('is written by the window that opened it alone, and not at all when no place was picked', async () => {
    const { id } = await call<{ id: number }>('open', 'show.mp4')
    const owner = sender
    sender = page(2)
    await expect(write(id, 'x', 0)).rejects.toThrow()
    await call('close', id, true)
    sender = owner
    await write(id, 'mine', 0)
    await call('close', id, false)
    picked = null
    expect(await call('open', 'show.mp4')).toBeNull()
  })
})
