import { describe, expect, it } from 'vitest'
import { pageSource } from '../src/main/document-text'

/** "한글 본문" in CP949 */
const KOREAN = Buffer.from([0xc7, 0xd1, 0xb1, 0xdb, 0x20, 0xba, 0xbb, 0xb9, 0xae])
const page = (head: string, body: Uint8Array) =>
  Buffer.concat([
    Buffer.from(`<html><head>${head}</head><body>`),
    body,
    Buffer.from('</body></html>'),
  ])

describe('pageSource', () => {
  it('reads a page in the encoding it declares and declares UTF-8 for the save', () => {
    expect(pageSource(page('<meta charset="euc-kr">', KOREAN))).toBe(
      '<html><head><meta charset="utf-8"></head><body>한글 본문</body></html>',
    )
    expect(
      pageSource(
        page(
          '<meta http-equiv="Content-Type" content="text/html; charset=ks_c_5601-1987">',
          KOREAN,
        ),
      ),
    ).toBe(
      '<html><head><meta http-equiv="Content-Type" content="text/html; charset=utf-8"></head><body>한글 본문</body></html>',
    )
  })

  it('reads a Korean page that declares nothing, or the wrong thing', () => {
    expect(pageSource(page('', KOREAN))).toContain('한글 본문')
    expect(pageSource(page('<meta charset="utf-8">', KOREAN))).toContain('한글 본문')
  })

  it('leaves a UTF-8 page as it is, whatever it declares', () => {
    const source = '\ufeff<html><head><meta charset="euc-kr"></head><body>한글</body></html>'
    expect(pageSource(Buffer.from(source))).toBe(source)
  })
})
