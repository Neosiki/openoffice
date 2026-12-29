import { describe, expect, it } from 'vitest'
import { parseFileToText } from '../src/parse'
import { writeFixture } from './helpers/fixtures'

const utf16le = (text: string) => Buffer.from(text, 'utf16le')
const utf16be = (text: string) => {
  const bytes = Buffer.from(text, 'utf16le')
  bytes.swap16()
  return bytes
}

describe('parseFileToText BOM-less UTF-16 attachments', () => {
  it.each([
    ['note.txt', 'hello utf16'],
    ['note.md', '# Title\nbody'],
    ['note.json', '{"name":"한글"}'],
    ['note.xml', '<r>한글</r>'],
    ['note.html', '<p>한글</p>'],
    ['note.log', 'log line'],
    ['note.py', 'print(1)'],
  ] as const)('reads %s saved as UTF-16LE without a BOM', async (name, content) => {
    const result = await parseFileToText(writeFixture(`le-${name}`, utf16le(content)))
    expect(result).toEqual({ ok: true, kind: 'text', text: content })
  })

  it('reads a UTF-16BE JSON attachment without a BOM', async () => {
    const content = '{"name":"한글"}'
    const result = await parseFileToText(writeFixture('be.json', utf16be(content)))
    expect(result).toEqual({ ok: true, kind: 'text', text: content })
  })

  it('still reads UTF-8 text and GBK bytes the way it did before', async () => {
    expect(await parseFileToText(writeFixture('utf8.txt', 'plain text hello'))).toEqual({
      ok: true,
      kind: 'text',
      text: 'plain text hello',
    })
    const gbk = await parseFileToText(
      writeFixture('gbk.txt', Buffer.from([0xd6, 0xd0, 0xce, 0xc4])),
    )
    expect(gbk.ok).toBe(true)
    expect(gbk.text?.length).toBe(4)
  })
})
