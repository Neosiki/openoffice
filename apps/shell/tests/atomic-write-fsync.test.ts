import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

const synced = vi.hoisted(() => [] as string[])
const syncError = vi.hoisted(() => ({ code: '' as string }))
const heldFor = vi.hoisted(() => ({ tries: 0 }))

vi.mock('node:fs/promises', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs/promises')>()
  return {
    ...real,
    rename: async (from: string, to: string) => {
      if (heldFor.tries-- > 0) throw Object.assign(new Error('held'), { code: 'EPERM' })
      await real.rename(from, to)
    },
    open: async (path: string, flags: string) => {
      const handle = await real.open(path, flags)
      const sync = handle.sync.bind(handle)
      handle.sync = async () => {
        synced.push(path)
        if (syncError.code)
          throw Object.assign(new Error('fsync refused'), { code: syncError.code })
        await sync()
      }
      return handle
    },
  }
})

import { atomicWriteFile } from '../src/main/atomic-write'

afterEach(() => {
  synced.length = 0
  syncError.code = ''
  heldFor.tries = 0
})

describe('the last look before a file is replaced', () => {
  const lookAt = async (tries: number, look: (target: string, n: number) => void) => {
    const dir = mkdtempSync(join(tmpdir(), 'genoffice-last-look-'))
    const target = join(dir, 'report.docx')
    let looks = 0
    try {
      writeFileSync(target, 'old')
      heldFor.tries = tries
      const done = await atomicWriteFile(target, new TextEncoder().encode('new'), async () =>
        look(target, ++looks),
      ).then(
        () => 'written',
        (error: Error) => error.message,
      )
      return { done, looks, text: readFileSync(target, 'utf8'), names: readdirSync(dir) }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }
  const names = ['report.docx']

  it('is taken again before every try', async () => {
    const result = await lookAt(2, () => {})
    expect(result).toEqual({ done: 'written', looks: 3, text: 'new', names })
  })

  it('keeps what another program saved while the file was held', async () => {
    const result = await lookAt(1, (target, n) => {
      if (n === 1) return
      writeFileSync(target, 'theirs')
      throw new Error('changed')
    })
    expect(result).toEqual({ done: 'changed', looks: 2, text: 'theirs', names })
  })

  it('may find the file held itself, which passes too', async () => {
    const held = () => {
      throw Object.assign(new Error('held'), { code: 'EBUSY' })
    }
    const once = await lookAt(0, (_target, n) => n === 1 && held())
    expect(once).toEqual({ done: 'written', looks: 2, text: 'new', names })
    const always = await lookAt(0, held)
    expect(always).toEqual({ done: 'held', looks: 5, text: 'old', names })
  })
})

describe('atomicWriteFile durability', () => {
  it('fsyncs the temporary file before the rename and the directory after it', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'genoffice-fsync-'))
    const target = join(dir, 'report.docx')
    try {
      await atomicWriteFile(target, new TextEncoder().encode('new'))
      expect(readFileSync(target, 'utf8')).toBe('new')
      expect(synced).toHaveLength(process.platform === 'win32' ? 1 : 2)
      expect(synced[0]).toMatch(/\.report\.docx\.[0-9a-f]{12}\.tmp$/)
      if (process.platform !== 'win32') expect(synced[1]).toBe(dir)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('replaces a file whose name is near the 255-byte file-name limit', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'genoffice-fsync-'))
    // 78 Hangul letters + ".docx" is 239 bytes; a temp name must not grow past 255
    const name = `${'가'.repeat(78)}.docx`
    const target = join(dir, name)
    try {
      writeFileSync(target, 'old')
      await atomicWriteFile(target, new TextEncoder().encode('new'))
      expect(readFileSync(target, 'utf8')).toBe('new')
      expect(readdirSync(dir)).toEqual([name])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('still publishes the file when the filesystem refuses the fsync', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'genoffice-fsync-'))
    const target = join(dir, 'report.docx')
    syncError.code = 'EINVAL'
    try {
      await atomicWriteFile(target, new TextEncoder().encode('new'))
      expect(readFileSync(target, 'utf8')).toBe('new')
      expect(synced.length).toBeGreaterThan(0)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('fails the write on an unexpected fsync error and leaves no temp file behind', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'genoffice-fsync-'))
    const target = join(dir, 'report.docx')
    syncError.code = 'EIO'
    try {
      await expect(atomicWriteFile(target, new TextEncoder().encode('new'))).rejects.toThrow()
      expect(readdirSync(dir)).toEqual([])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
