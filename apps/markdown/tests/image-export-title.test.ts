import { expect, it } from 'vitest'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ImageExportSessions } from '../src/main/image-export'
it.each([78, 79])('keeps a valid folder prefix after %i units', async (size) => {
  const root = await mkdtemp(join(tmpdir(), 'export-title-'))
  const sessions = new ImageExportSessions()
  try {
    const base = 'x'.repeat(size)
    await sessions.start(1, root, base + '📖text')
    const [dir] = await readdir(root)
    expect(dir?.startsWith(base + (size === 78 ? '📖' : '') + '-images-')).toBe(true)
  } finally {
    await sessions.dispose(1)
    await rm(root, { recursive: true, force: true })
  }
})
