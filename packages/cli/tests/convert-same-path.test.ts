import { mkdtempSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseArgs } from '../src/args'
import { convertCommand } from '../src/commands/convert'
import { sameRealPath } from '../src/fs'
import { EXIT } from '../src/result'

/** Runs `fn` as if process.platform were `value`, then restores the real platform. */
function withPlatform<T>(value: NodeJS.Platform, fn: () => T): T {
  const original = Object.getOwnPropertyDescriptor(process, 'platform')!
  Object.defineProperty(process, 'platform', { value, configurable: true })
  try {
    return fn()
  } finally {
    Object.defineProperty(process, 'platform', original)
  }
}

const run = async (argv: string[], cwd: string) => {
  const ctx = { cwd, env: { ...process.env, GENOFFICE_ALLOWED_ROOTS: '' }, log: () => {} }
  try {
    await convertCommand.run(parseArgs(argv, new Set(['force'])), ctx as never)
  } catch (e) {
    return e as { code?: number; reason?: string; message: string }
  }
  return null
}

describe('convert refuses to write over its own input', () => {
  it('rejects --out equal to the input even with --force, also through a symlink', async () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'genoffice-convert-')))
    writeFileSync(join(dir, 'notes.md'), '# hi')
    symlinkSync(join(dir, 'notes.md'), join(dir, 'alias.md'))
    const direct = await run(['notes.md', '--to', 'html', '--out', 'notes.md', '--force'], dir)
    expect(direct).toMatchObject({ code: EXIT.usage, reason: 'invalid_argument' })
    const viaLink = await run(['notes.md', '--to', 'html', '--out', 'alias.md', '--force'], dir)
    expect(viaLink).toMatchObject({ code: EXIT.usage, reason: 'invalid_argument' })
  })

  it('rejects --out that differs from the input only in case, on case-insensitive platforms', () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'genoffice-convert-case-')))
    writeFileSync(join(dir, 'Report.pdf'), '%PDF-1.4')
    const differentCaseOut = join(dir, 'REPORT.PDF')

    // win32 and darwin default filesystems resolve paths case-insensitively, so this
    // --out would silently overwrite the input.
    withPlatform('win32', () =>
      expect(sameRealPath(join(dir, 'Report.pdf'), differentCaseOut)).toBe(true),
    )
    withPlatform('darwin', () =>
      expect(sameRealPath(join(dir, 'Report.pdf'), differentCaseOut)).toBe(true),
    )

    // linux defaults to a case-sensitive filesystem, so these are genuinely different files.
    withPlatform('linux', () =>
      expect(sameRealPath(join(dir, 'Report.pdf'), differentCaseOut)).toBe(false),
    )
  })
})
