import { closeSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import JSZip from 'jszip'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { run } from './helpers'
import { book, cells } from './xlsx-helpers'

const stdin = vi.hoisted(() => ({ fd: undefined as number | undefined }))

vi.mock('node:fs', async (original) => {
  const fs = await original<typeof import('node:fs')>()
  return {
    ...fs,
    readFileSync(
      path: Parameters<typeof fs.readFileSync>[0],
      options?: Parameters<typeof fs.readFileSync>[1],
    ) {
      if (path === 0) {
        if (stdin.fd === undefined) throw new Error('test stdin was not prepared')
        return fs.readFileSync(stdin.fd, options)
      }
      return fs.readFileSync(path, options)
    },
    readSync(
      fd: number,
      buffer: Uint8Array,
      offset: number,
      length: number,
      position: number | null,
    ) {
      if (fd === 0 && stdin.fd === undefined) throw new Error('test stdin was not prepared')
      return fs.readSync(fd === 0 ? stdin.fd! : fd, buffer, offset, length, position)
    },
  }
})

const dirs: string[] = []
const utf16le = (text: string) =>
  Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')])
const utf16be = (text: string) =>
  Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from(text, 'utf16le').swap16()])

function input(bytes: Uint8Array): string {
  const dir = mkdtempSync(join(tmpdir(), 'ieumoffice-stdin-spec-'))
  dirs.push(dir)
  const file = join(dir, 'stdin.bin')
  writeFileSync(file, bytes)
  stdin.fd = openSync(file, 'r')
  return dir
}

function env(dir: string): NodeJS.ProcessEnv {
  return {
    ...process.env,
    GENOFFICE_HOME: dir,
    GENOFFICE_USER_DATA: dir,
    GENOFFICE_AI_SETTINGS: '',
    GENOFFICE_ALLOWED_ROOTS: '',
    GENOFFICE_AUDIT_LOG: 'off',
  }
}

afterEach(() => {
  if (stdin.fd !== undefined) closeSync(stdin.fd)
  stdin.fd = undefined
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const spec = JSON.stringify({
  pages: [
    {
      elements: [
        {
          type: 'text',
          x: 80,
          y: 80,
          w: 800,
          h: 80,
          paragraphs: [{ runs: [{ text: '한글 슬라이드', sizePt: 28 }] }],
        },
      ],
    },
  ],
})

describe('BOM-declared UTF-16 stdin for spec and sheet JSON', () => {
  it.each([
    ['UTF-16LE', utf16le],
    ['UTF-16BE', utf16be],
  ] as const)('builds a deck from create --spec - saved as %s', async (_name, encode) => {
    const dir = input(encode(spec))
    const output = join(dir, 'deck.pptx')
    const result = await run(
      ['create', '--type', 'pptx', '--spec', '-', '--out', output, '--json'],
      { env: env(dir) },
    )
    expect(result.code, result.stdout).toBe(0)
    const xml = await (
      await JSZip.loadAsync(readFileSync(output))
    )
      .file('ppt/slides/slide1.xml')!
      .async('string')
    expect(xml).toContain('한글 슬라이드')
  })

  it.each([
    ['UTF-16LE', utf16le],
    ['UTF-16BE', utf16be],
  ] as const)('applies sheet --ops - saved as %s', async (_name, encode) => {
    const dir = input(encode(JSON.stringify([{ op: 'set_cell', address: 'A1', value: '한글' }])))
    const workbook = await book(dir, [['x']])
    const result = await run(['sheet', 'apply', workbook, '--ops', '-', '--json'], {
      env: env(dir),
    })
    expect(result.code, result.stdout).toBe(0)
    expect((await cells(workbook, 'xl/worksheets/sheet1.xml')).get('A1')?.value).toBe('한글')
  })
})
