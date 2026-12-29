import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { decodeHtmlBytes } from '../src/formats/html-text'
import { decodeText } from '../src/fs'
import { run, tempDir } from './helpers'

const utf16le = (text: string) => Buffer.from(text, 'utf16le')
const utf16be = (text: string) => {
  const bytes = Buffer.from(text, 'utf16le')
  bytes.swap16()
  return bytes
}

describe('BOM-less UTF-16 text inputs', () => {
  it.each([
    ['little-endian', utf16le],
    ['big-endian', utf16be],
  ] as const)('decodeText reads %s JSON without a BOM', (_name, encode) => {
    expect(decodeText(encode('{"name":"한글"}'))).toBe('{"name":"한글"}')
  })

  it('leaves UTF-8, including a file with one NUL, unchanged', () => {
    expect(decodeText(Buffer.from('hello'))).toBe('hello')
    expect(decodeText(Buffer.from('hello\0world!'))).toBe('hello\0world!')
    expect(decodeText(Buffer.from('한글'))).toBe('한글')
  })

  it('create --type xlsx --from reads a BOM-less UTF-16 JSON table', async () => {
    const dir = tempDir()
    const source = join(dir, 'rows.json')
    const output = join(dir, 'rows.xlsx')
    writeFileSync(source, utf16le('[["이름","수량"],["사과",3]]'))
    const result = await run([
      'create',
      '--type',
      'xlsx',
      '--from',
      source,
      '--out',
      output,
      '--json',
    ])
    expect(result.code, result.stdout).toBe(0)
    const zip = await JSZip.loadAsync(readFileSync(output))
    const text = await zip.file('xl/worksheets/sheet1.xml')!.async('string')
    expect(text).toContain('이름')
    expect(text).toContain('사과')
  })

  it('info counts characters of a BOM-less UTF-16 text file', async () => {
    const dir = tempDir()
    const file = join(dir, 'note.txt')
    writeFileSync(file, utf16le('hello utf16'))
    const result = await run(['info', file, '--json'])
    expect(result.code, result.stdout).toBe(0)
    expect(result.json().detail.characters).toBe('hello utf16'.length)
    expect(result.json().detail.lines).toBe(1)
  })

  it('decodeHtmlBytes reads a BOM-less UTF-16 HTML fragment', () => {
    expect(decodeHtmlBytes(utf16le('<p>한글</p>'))).toBe('<p>한글</p>')
    expect(decodeHtmlBytes(utf16be('<p>한글</p>'))).toBe('<p>한글</p>')
  })
})
