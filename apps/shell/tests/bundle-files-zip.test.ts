/**
 * The zip around an office file, for changing a few characters in it: what is read, what
 * is refused, and that an entry nobody named is copied over as it was, to the byte.
 */
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import {
  FileRefusal,
  isOleFile,
  MAX_FILE_BYTES,
  openZip,
  replaceEntries,
} from '../src/main/projects/bundle/files/zip'
import { changedParts, packZip, zipRecords } from './helpers/bundle-files'

const text = (bytes: Uint8Array | undefined) => Buffer.from(bytes ?? []).toString('utf8')

/** what opening these bytes (and reading every entry) is refused with, or null */
function refusal(bytes: Uint8Array): string | null {
  try {
    for (const entry of openZip(bytes).entries) entry.read()
    return null
  } catch (error) {
    if (error instanceof FileRefusal) return error.reason
    throw error
  }
}

const office = () =>
  packZip(
    [
      { name: 'mimetype', data: 'application/hwp+zip', stored: true },
      { name: 'Contents/', data: '', stored: true },
      { name: 'Contents/a.xml', data: '<a>one</a>'.repeat(50), time: 0x4321, date: 0x5a21 },
      {
        name: 'BinData/picture.png',
        data: Uint8Array.from({ length: 900 }, (_, n) => (n * 37) % 251),
        streamed: true,
      },
      {
        name: '[Content_Types].xml',
        data: '<Types/>',
        localExtra: Uint8Array.from([0x20, 0xa2, 4, 0, 0x28, 0xa0, 0, 0]),
        centralExtra: Uint8Array.from([0x55, 0x54, 1, 0, 0]),
      },
      { name: 'Contents/b.xml', data: '<b>two</b>', flags: 0x800 },
    ],
    'a comment that stays',
  )

describe('opening a zip', () => {
  it('gives the entries in order, each with its own bytes', () => {
    const zip = openZip(office())
    expect(zip.entries.map((entry) => entry.name)).toEqual([
      'mimetype',
      'Contents/',
      'Contents/a.xml',
      'BinData/picture.png',
      '[Content_Types].xml',
      'Contents/b.xml',
    ])
    expect(text(zip.get('mimetype')?.read())).toBe('application/hwp+zip')
    expect(text(zip.get('Contents/b.xml')?.read())).toBe('<b>two</b>')
    expect(zip.get('BinData/picture.png')?.read()).toHaveLength(900)
    expect(zip.get('nothing.xml')).toBeUndefined()
  })

  it('reads what another zip writer makes', async () => {
    const other = new JSZip()
    other.file('한글.xml', '<a>가</a>')
    other.file('empty.xml', '')
    const zip = openZip(await other.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }))
    expect(text(zip.get('한글.xml')?.read())).toBe('<a>가</a>')
    expect(zip.get('empty.xml')?.read()).toHaveLength(0)
  })

  it('refuses a file over the size limit without looking into it', () => {
    expect(refusal(new Uint8Array(MAX_FILE_BYTES + 1))).toBe('too-large')
  })

  it('refuses what declares more than the shared zip limits allow, before inflating', () => {
    expect(refusal(packZip([{ name: 'a.xml', data: 'a', claims: 600 * 1024 * 1024 }]))).toBe(
      'too-large',
    )
    const three = Array.from({ length: 4 }, (_, n) => ({
      name: `${n}.xml`,
      data: 'a',
      claims: 500 * 1024 * 1024,
    }))
    expect(refusal(packZip(three))).toBe('too-large')
  })

  it('stops at the size an entry claims, however much its data would inflate to', () => {
    const bomb = packZip([{ name: 'a.xml', data: Buffer.alloc(40_000_000), claims: 100 }])
    const before = process.memoryUsage().rss
    expect(refusal(bomb)).toBe('damaged')
    expect(process.memoryUsage().rss - before).toBeLessThan(30_000_000)
  })

  it('refuses entries it cannot take at their word', () => {
    expect(refusal(packZip([{ name: 'a.xml', data: 'abc', claims: 9 }]))).toBe('damaged')
    expect(refusal(packZip([{ name: 'a.xml', data: 'abc', crc: 1 }]))).toBe('damaged')
    expect(refusal(packZip([{ name: 'a.xml', data: 'abc', stored: true, claims: 2 }]))).toBe(
      'damaged',
    )
    expect(
      refusal(
        packZip([
          { name: 'a.xml', data: 'one' },
          { name: 'a.xml', data: 'two' },
        ]),
      ),
    ).toBe('damaged')
    expect(refusal(packZip([{ name: 'a.xml', data: 'abc', method: 14 }]))).toBe('unsupported')
    expect(refusal(packZip([{ name: 'a.xml', data: 'abc', flags: 1 }]))).toBe('password')
  })

  it('refuses bytes that are no zip, and a zip cut anywhere', () => {
    expect(refusal(new Uint8Array())).toBe('damaged')
    expect(refusal(Buffer.from('plain text, not a document'))).toBe('damaged')
    const whole = office()
    for (let end = 0; end < whole.length; end += 7) {
      expect(refusal(whole.subarray(0, end))).toBe('damaged')
    }
  })

  it('never throws anything but a refusal, whatever byte is wrong', () => {
    const whole = office()
    for (let at = 0; at < whole.length; at++) {
      const broken = whole.slice()
      broken[at] = broken[at]! ^ 0xff
      expect(() => refusal(broken)).not.toThrow()
    }
  })

  it('is not taken in by a second end record in the comment', () => {
    const empty = packZip([])
    const inner = Buffer.from(empty).toString('latin1')
    const zip = packZip([{ name: 'a.xml', data: 'abc' }], inner)
    expect(openZip(zip).entries.map((entry) => entry.name)).toEqual(['a.xml'])
  })

  it('knows an OLE file, the container of an encrypted office file', () => {
    const ole = Uint8Array.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0])
    expect(isOleFile(ole)).toBe(true)
    expect(isOleFile(office())).toBe(false)
    expect(isOleFile(ole.subarray(0, 4))).toBe(false)
  })
})

describe('replacing entries', () => {
  it('changes the named ones and copies every other record as it was', () => {
    const before = office()
    const after = replaceEntries(
      before,
      new Map([['Contents/a.xml', Buffer.from('<a>changed</a>')]]),
    )
    expect(changedParts(before, after)).toEqual(['Contents/a.xml'])
    const was = zipRecords(before)
    const now = zipRecords(after)
    expect(now.map(({ name, method, time, date }) => ({ name, method, time, date }))).toEqual(
      was.map(({ name, method, time, date }) => ({ name, method, time, date })),
    )
    // the streamed picture keeps its flag and the sizes behind its data
    expect(now[3]!.flags).toBe(8)
    expect(now[2]!.content.toString()).toBe('<a>changed</a>')
    expect(Buffer.from(after).toString('latin1').endsWith('a comment that stays')).toBe(true)
  })

  it('gives back the same bytes when nothing is named', () => {
    const before = office()
    expect(Buffer.from(replaceEntries(before, new Map())).equals(Buffer.from(before))).toBe(true)
  })

  it('keeps a stored entry stored and a streamed one readable', async () => {
    const before = office()
    const picture = Uint8Array.from({ length: 5 }, () => 7)
    const after = replaceEntries(
      before,
      new Map<string, Uint8Array>([
        ['mimetype', Buffer.from('application/other')],
        ['BinData/picture.png', picture],
      ]),
    )
    const now = zipRecords(after)
    expect(now[0]).toMatchObject({ name: 'mimetype', method: 0 })
    expect(now[0]!.stored.toString()).toBe('application/other')
    // its sizes now stand in the header, so the flag that says they follow is gone
    expect(now[3]!.flags & 8).toBe(0)
    const read = await JSZip.loadAsync(after, { checkCRC32: true })
    expect(await read.file('BinData/picture.png')!.async('uint8array')).toEqual(picture)
    expect(await read.file('Contents/b.xml')!.async('string')).toBe('<b>two</b>')
  })

  it('keeps the two orders of a zip whose directory lists the entries another way', () => {
    const ordered = Buffer.from(
      packZip([
        { name: 'one', data: '1111' },
        { name: 'two', data: '2222' },
      ]),
    )
    // swap the two directory records (46 bytes and a 3-letter name each)
    const at = ordered.readUInt32LE(ordered.length - 6)
    const swapped = Buffer.concat([
      ordered.subarray(0, at),
      ordered.subarray(at + 49, at + 98),
      ordered.subarray(at, at + 49),
      ordered.subarray(at + 98),
    ])
    const after = replaceEntries(swapped, new Map([['one', Buffer.from('first')]]))
    expect(openZip(after).entries.map((entry) => entry.name)).toEqual(['two', 'one'])
    expect(text(openZip(after).get('one')?.read())).toBe('first')
    expect(text(openZip(after).get('two')?.read())).toBe('2222')
    expect(Buffer.from(after).indexOf('one')).toBeLessThan(Buffer.from(after).indexOf('two'))
  })

  it('throws for a name the zip does not have', () => {
    expect(() => replaceEntries(office(), new Map([['new.xml', new Uint8Array()]]))).toThrow(
      /new\.xml/,
    )
  })
})

it('leaves the bytes it was given as they are, a Node buffer too', () => {
  const file = Buffer.from(office())
  const before = Buffer.copyBytesFrom(file)
  replaceEntries(file, new Map([['Contents/a.xml', Buffer.from('<a>another text</a>')]]))
  expect(file.equals(before)).toBe(true)
})
