import { describe, expect, it } from 'vitest'
import { documentText } from '../src/main/document-text'

describe('documentText', () => {
  it('reads a file in the Korean Windows encoding', () => {
    // "# 한글 본문" in CP949
    const bytes = Buffer.concat([
      Buffer.from('# '),
      Buffer.from([0xc7, 0xd1, 0xb1, 0xdb, 0x20, 0xba, 0xbb, 0xb9, 0xae]),
      Buffer.from('\r\n'),
    ])
    expect(documentText(bytes)).toBe('# 한글 본문\r\n')
  })

  it('reads UTF-16 with a byte order mark', () => {
    expect(documentText(Buffer.from('\ufeff한글', 'utf16le'))).toBe('한글')
    expect(documentText(Buffer.from('\ufeff한글', 'utf16le').swap16())).toBe('한글')
  })

  it('reads UTF-8 as it is, its mark and a broken byte included', () => {
    expect(documentText(Buffer.from('\ufeff한글 café'))).toBe('\ufeff한글 café')
    expect(documentText(Buffer.concat([Buffer.from('한글'), Buffer.from([0xff])]))).toBe(
      '한글\ufffd',
    )
  })
})
