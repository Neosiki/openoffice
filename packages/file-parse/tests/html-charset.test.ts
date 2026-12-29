import { describe, expect, it } from 'vitest'
import { decodeHtmlBytes } from '../src/html-charset'
import { parseFileToText } from '../src/parse'
import { writeFixture } from './helpers/fixtures'

let fixtureSeq = 0
function readHtml(content: Buffer) {
  return parseFileToText(writeFixture(`${++fixtureSeq}-page.html`, content))
}

describe('parseFileToText HTML charset', () => {
  it('decodes a page from its meta charset instead of falling back to windows-1252', async () => {
    const korean = '한글 본문'
    // EUC-KR bytes for that phrase (Buffer cannot encode euc-kr by name here)
    const body = Buffer.from([0xc7, 0xd1, 0xb1, 0xdb, 0x20, 0xba, 0xbb, 0xb9, 0xae])
    const html = Buffer.concat([
      Buffer.from('<!doctype html><html><head><meta charset="euc-kr"></head><body><p>', 'ascii'),
      body,
      Buffer.from('</p></body></html>', 'ascii'),
    ])
    const result = await parseFileToText(writeFixture('notice.html', html))
    expect(result.ok).toBe(true)
    expect(result.text).toContain(korean)
  })

  // the maintainer's two requested cases for PR #346: a declared UTF-16 is
  // never genuine without a real BOM (one would already have been caught),
  // and the HTML editor always writes UTF-8, so valid UTF-8 bytes win over
  // whatever charset a page happens to declare.
  it('keeps a redaction mark readable past a UTF-16 meta charset on an otherwise plain UTF-8 page', async () => {
    const html = Buffer.from(
      '<!doctype html><html><head><meta charset="utf-16"></head>' +
        '<body><span data-gx-redact="client phone">13800138000</span></body></html>',
      'utf-8',
    )
    const result = await readHtml(html)
    expect(result.ok).toBe(true)
    expect(result.text).toContain('{{client phone}}')
    expect(result.text).not.toContain('13800138000')
  })

  it('reads valid UTF-8 intact past a stale EUC-KR meta charset', async () => {
    const korean = '한글 본문'
    const html = Buffer.from(
      `<!doctype html><html><head><meta charset="euc-kr"></head><body><p>${korean}</p></body></html>`,
      'utf-8',
    )
    const result = await readHtml(html)
    expect(result.ok).toBe(true)
    expect(result.text).toContain(korean)
  })

  it('never honors a label mapped to the WHATWG "replacement" encoding', () => {
    // real UTF-8 bytes that are invalid as some other charset, so the decoder
    // falls through to the declared label; iso-2022-kr always maps to the
    // replacement encoding (U+FFFD only) and must be skipped, same as UTF-16
    const invalidUtf8 = Buffer.from([0xff, 0x41, 0x42])
    const html = Buffer.concat([
      Buffer.from('<html><head><meta charset="iso-2022-kr"></head><body>', 'ascii'),
      invalidUtf8,
      Buffer.from('</body></html>', 'ascii'),
    ])
    const text = decodeHtmlBytes(html)
    // the "replacement" decoder collapses an entire stream to one U+FFFD and
    // discards the rest; skipping the label keeps the surrounding markup and
    // the trailing "AB" instead
    expect(text).not.toBe('�')
    expect(text).toContain('iso-2022-kr')
    expect(text).toContain('AB')
  })

  it('never honors "x-user-defined", which would scatter bytes into the PUA', () => {
    // real EUC-KR bytes, invalid as UTF-8, so the decoder falls through to
    // the declared label; x-user-defined would map every high byte to a
    // Private Use Area code point instead of a readable character
    const korean = Buffer.from([0xc7, 0xd1, 0xb1, 0xdb]) // "한글" in EUC-KR
    const html = Buffer.concat([
      Buffer.from('<html><head><meta charset="x-user-defined"></head><body>', 'ascii'),
      korean,
      Buffer.from('</body></html>', 'ascii'),
    ])
    const text = decodeHtmlBytes(html)
    // skipping the label falls through to windows-1252, which never produces
    // a PUA code point (U+F780-U+F7FF, x-user-defined's range for 0x80-0xFF)
    expect(text).not.toMatch(/[-]/)
  })

  it('prefers whichever declaration form comes first in the document, not meta-charset by default', async () => {
    const korean = '한글 본문'
    // http-equiv declares euc-kr and comes first; a later meta charset
    // declares utf-8. The page's actual bytes are EUC-KR, so document order
    // (not type-based priority) must pick the http-equiv declaration.
    const eucKrBody = Buffer.from([0xc7, 0xd1, 0xb1, 0xdb, 0x20, 0xba, 0xbb, 0xb9, 0xae])
    const html = Buffer.concat([
      Buffer.from(
        '<!doctype html><html><head>' +
          '<meta http-equiv="Content-Type" content="text/html; charset=euc-kr">' +
          '<meta charset="utf-8">' +
          '</head><body><p>',
        'ascii',
      ),
      eucKrBody,
      Buffer.from('</p></body></html>', 'ascii'),
    ])
    const result = await readHtml(html)
    expect(result.ok).toBe(true)
    expect(result.text).toContain(korean)
  })

  it('prefers a meta-charset that comes first over a later http-equiv declaration', async () => {
    const korean = '한글 본문'
    const eucKrBody = Buffer.from([0xc7, 0xd1, 0xb1, 0xdb, 0x20, 0xba, 0xbb, 0xb9, 0xae])
    const html = Buffer.concat([
      Buffer.from(
        '<!doctype html><html><head>' +
          '<meta charset="euc-kr">' +
          '<meta http-equiv="Content-Type" content="text/html; charset=utf-8">' +
          '</head><body><p>',
        'ascii',
      ),
      eucKrBody,
      Buffer.from('</p></body></html>', 'ascii'),
    ])
    const result = await readHtml(html)
    expect(result.ok).toBe(true)
    expect(result.text).toContain(korean)
  })

  it('never leaks a redaction mark through an iso-2022-jp declaration', async () => {
    const html = Buffer.concat([
      Buffer.from('<html><head><meta charset="iso-2022-jp"></head><body><p>', 'ascii'),
      Buffer.from([0xff, 0x20]),
      Buffer.from([0x1b, 0x24, 0x42]),
      Buffer.from('<span data-gx-redact="tel">13800138000</span></p></body></html>', 'ascii'),
    ])
    const r = await parseFileToText(writeFixture('jis.html', html))
    expect(r).toMatchObject({ ok: true })
    expect(r.text).toContain('{{tel}}')
    expect(r.text ?? '').not.toContain('13800138000')
  })

  it('refuses the read when a mark in the bytes is not in the text', async () => {
    // a UTF-16 byte order mark in front of ASCII: every pair of letters reads as one character
    const html = Buffer.concat([
      Buffer.from([0xff, 0xfe]),
      Buffer.from('<p><span data-gx-redact="tel">13800138000</span></p>', 'ascii'),
    ])
    expect(() => decodeHtmlBytes(html)).toThrow(/Redaction marks/)
    const r = await parseFileToText(writeFixture('mark-lost.html', html))
    expect(r.ok).toBe(false)
    expect(r.text).toBeUndefined()
  })

  it('takes only a real declaration for one', () => {
    const korean = Buffer.from([0xc7, 0xd1, 0xb1, 0xdb]) // 한글 in EUC-KR
    for (const head of [
      '<!-- <meta charset="shift_jis"> --><meta charset="euc-kr">',
      '<meta name="description" content="a > b" charset="euc-kr">',
      '<meta name="description" content="charset=shift_jis"><meta charset="euc-kr">',
      '<meta data-charset="shift_jis"><meta charset="euc-kr">',
      '<?xml version="1.0" encoding="euc-kr"?><html>',
    ]) {
      expect(decodeHtmlBytes(Buffer.concat([Buffer.from(head, 'ascii'), korean])), head).toBe(
        `${head}한글`,
      )
    }
  })
})

describe('a page that declares no usable charset', () => {
  // "한글 본문 한글" in CP949
  const korean = Buffer.from([
    0xc7, 0xd1, 0xb1, 0xdb, 0x20, 0xba, 0xbb, 0xb9, 0xae, 0x20, 0xc7, 0xd1, 0xb1, 0xdb,
  ])

  it('is read as Korean when its text is', () => {
    for (const head of ['', '<meta charset="no-such-charset">']) {
      const page = Buffer.concat([Buffer.from(`${head}<p>`), korean, Buffer.from('</p>')])
      expect(decodeHtmlBytes(page)).toBe(`${head}<p>한글 본문 한글</p>`)
    }
  })

  it('is read as windows-1252 otherwise', () => {
    expect(decodeHtmlBytes(Buffer.from('<p>caf\xe9 ni\xf1o</p>', 'latin1'))).toBe(
      '<p>café niño</p>',
    )
  })
})
