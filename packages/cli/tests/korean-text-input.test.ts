import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import JSZip from 'jszip'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { decodeText } from '../src/fs'
import { run, tempDir } from './helpers'

// "품목,금액\n라떼,5000\n" in code page 949
const CP949 = new Uint8Array([
  199, 176, 184, 241, 44, 177, 221, 190, 215, 10, 182, 243, 182, 188, 44, 53, 48, 48, 48, 10,
])

describe('text files in the Korean code page', () => {
  afterEach(() => vi.unstubAllEnvs())

  it.each(['ko', 'en'])('are read as Korean on a machine in %s', (lang) => {
    vi.stubEnv('GENOFFICE_LANG', lang)
    expect(decodeText(CP949)).toBe('품목,금액\n라떼,5000\n')
    expect(decodeText(Buffer.from('한글 café'))).toBe('한글 café')
  })

  it('go into a new document unbroken', async () => {
    const dir = tempDir()
    const source = join(dir, 'menu.md')
    writeFileSync(source, CP949)
    const made = await run(['convert', source, '--to', 'docx', '--json'])
    expect(made.code, made.stdout).toBe(0)
    const zip = await JSZip.loadAsync(readFileSync(made.json().output_path))
    expect(await zip.file('word/document.xml')!.async('string')).toContain('라떼')
  })
})
