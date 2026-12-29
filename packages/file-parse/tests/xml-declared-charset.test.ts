import { describe, expect, it } from 'vitest'
import { parseFileToText } from '../src/parse'
import { writeFixture } from './helpers/fixtures'

describe('parseFileToText XML declared charset', () => {
  it('decodes an EUC-KR XML attachment using its encoding declaration', async () => {
    const bytes = Buffer.concat([
      Buffer.from('<?xml version="1.0" encoding="euc-kr"?><r>'),
      Buffer.from([0xc7, 0xd1, 0xb1, 0xdb]),
      Buffer.from('</r>'),
    ])
    const result = await parseFileToText(writeFixture('euckr.xml', bytes))
    expect(result.ok).toBe(true)
    expect(result.text).toContain('한글')
    expect(result.text).not.toContain('ÇÑ±Û')
  })

  it('decodes a windows-1252 XML attachment using its encoding declaration', async () => {
    const bytes = Buffer.concat([
      Buffer.from('<?xml version="1.0" encoding="windows-1252"?><r>caf'),
      Buffer.from([0xe9]),
      Buffer.from('</r>'),
    ])
    const result = await parseFileToText(writeFixture('latin1.xml', bytes))
    expect(result).toEqual({
      ok: true,
      kind: 'text',
      text: '<?xml version="1.0" encoding="windows-1252"?><r>café</r>',
    })
  })

  it('still reads UTF-8 XML and a UTF-8 BOM before the declaration', async () => {
    const utf8 = '<?xml version="1.0" encoding="UTF-8"?><r>한글</r>'
    expect(await parseFileToText(writeFixture('utf8.xml', utf8))).toEqual({
      ok: true,
      kind: 'text',
      text: utf8,
    })
    const bom = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(utf8)])
    expect(await parseFileToText(writeFixture('bom.xml', bom))).toEqual({
      ok: true,
      kind: 'text',
      text: utf8,
    })
  })
})
