// The names a compressing tool packed away (edit/packedNames.ts): which files are looked through,
// what is found in the ways object streams are written, and that it happens once.
import { deflateSync, inflateSync } from 'node:zlib'
import { PDFDocument, PDFName } from 'pdf-lib'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { packedNames, placeOf } from '../src/renderer/editors/pdf/edit/packedNames'
import {
  findsOwnKey,
  lookInPacked,
  mayNameMore,
  namesInk,
  namesOwnKey,
  onNamesKnown,
} from '../src/renderer/editors/pdf/edit/studyParts'
import { packed } from './helpers/packedPdf'

afterEach(() => vi.unstubAllGlobals())

const text = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0))
const join = (...parts: (Uint8Array | string)[]) =>
  new Uint8Array(Buffer.concat(parts.map((p) => (typeof p === 'string' ? text(p) : p))))
const TAPE = '/GenOfficeTape'
const zip = (s: string) => new Uint8Array(deflateSync(text(s)))
/** One object stream as some tool writes it. */
const stream = (
  dict: (length: number) => string,
  data: Uint8Array,
  { open = '\n', close = '\n' } = {},
) =>
  join(
    `%PDF-1.7\n5 0 obj\n<<${dict(data.length)}>>stream${open}`,
    data,
    `${close}endstream\nendobj\n%%EOF`,
  )
const flate = (length: number | string) =>
  `/Type/ObjStm/N 1/First 4/Length ${length}/Filter/FlateDecode`
const found = async (file: Uint8Array, names = [TAPE, '/Ink']) => [
  ...(await packedNames(file, names)),
]

/** Browsers may give what they have before they refuse the rest, or nothing: this one is strict. */
class StrictUnpacker extends TransformStream<Uint8Array, Uint8Array> {
  constructor() {
    const parts: Uint8Array[] = []
    super({
      transform: (part) => void parts.push(part),
      flush(controller) {
        const all = Buffer.concat(parts)
        const { buffer, engine } = inflateSync(all, { info: true }) as unknown as {
          buffer: Buffer
          engine: { bytesWritten: number }
        }
        if (engine.bytesWritten !== all.length) throw new TypeError('junk after the data')
        controller.enqueue(new Uint8Array(buffer))
      },
    })
  }
}

describe('names in packed parts', () => {
  const data = zip(`1 0 <<${TAPE}<</V 1>>>>`)

  it('are found however the stream is written down', async () => {
    expect(await found(stream(flate, data))).toEqual([TAPE])
    // the length in another object, before the type, wrong, or left out
    expect(await found(stream(() => flate('7 0 R'), data))).toEqual([TAPE])
    expect(
      await found(stream((n) => `/Filter [ /FlateDecode ] /Length ${n} /Type /ObjStm`, data)),
    ).toEqual([TAPE])
    expect(await found(stream(() => flate(3), data))).toEqual([TAPE])
    expect(await found(stream(() => '/Type/ObjStm/Filter/FlateDecode', data))).toEqual([TAPE])
    // other line ends, and none
    for (const close of ['\r\n', '\r', '']) {
      expect(await found(stream(() => flate('7 0 R'), data, { open: '\r\n', close }))).toEqual([
        TAPE,
      ])
    }
  })

  it('are found when the packed data itself ends like a line', async () => {
    // the last byte of the data is a line end: the one after it is not part of it
    let n = 0
    let odd = data
    while (odd.at(-1) !== 10) odd = zip(`${n++} <<${TAPE}>>`)
    expect(await found(stream(() => flate('7 0 R'), odd))).toEqual([TAPE])
    expect(await found(stream(() => flate('7 0 R'), odd, { close: '' }))).toEqual([TAPE])
  })

  it('are found where the web view gives nothing of data with a byte too many', async () => {
    vi.stubGlobal('DecompressionStream', StrictUnpacker)
    for (const close of ['\n', '\r\n', '\r', '']) {
      expect(await found(stream(() => flate('7 0 R'), data, { close }))).toEqual([TAPE])
    }
  })

  it('are found across the pieces a large stream comes in, and in the last stream of many', async () => {
    const noise = (length: number) => Array.from({ length }, (_, i) => (i * 7919) % 9973).join(' ')
    for (const before of [65_530, 65_536, 131_066]) {
      const long = noise(40_000).slice(0, before)
      expect(await found(stream(flate, zip(`${long}${TAPE} ${noise(3_000)}`)))).toEqual([TAPE])
    }
    const many = Array.from({ length: 300 }, () => stream(flate, zip(noise(500))))
    expect(await found(join(...many, stream(flate, data)))).toEqual([TAPE])
    expect(await found(join(...many))).toEqual([])
  })

  it('leaves out what it cannot unpack, and goes on after it', async () => {
    const good = stream(flate, data)
    const broken = stream(flate, text('not packed at all'))
    const cut = stream(flate, data.slice(0, 9))
    const other = stream(() => '/Type/ObjStm/Filter[/ASCII85Decode/FlateDecode]', data)
    expect(await found(join(broken, cut, other, '/ObjStm', good))).toEqual([TAPE])
    expect(await found(join(broken, cut, other, '/ObjStm'))).toEqual([])
    expect(await found(good.slice(0, good.length - 40))).toEqual([])
  })

  it('leaves the file as it was', async () => {
    const file = stream(flate, data)
    const before = file.slice()
    await found(file)
    expect(file).toEqual(before)
  })
})

describe('where letters stand', () => {
  it('is within the bounds that are asked for', () => {
    const file = text('a/Ink b/Ink')
    expect(placeOf(file, '/Ink')).toBe(1)
    expect(placeOf(file, '/Ink', 2)).toBe(7)
    expect(placeOf(file, '/Ink', 2, 7)).toBe(-1)
    // it begins inside and may end outside
    expect(placeOf(file, '/Ink', 2, 8)).toBe(7)
    expect(placeOf(file, '/Inks')).toBe(-1)
  })
})

/** An open file with one of this app's bookmarks' keys on its page, packed or not. */
async function open(pack: boolean, over: { encrypted?: boolean } = {}) {
  const doc = await PDFDocument.create()
  doc.addPage().node.set(PDFName.of('GenOfficeTape'), doc.context.obj({ V: 1 }))
  const plain = await doc.save({ useObjectStreams: false })
  return {
    originalBytes: pack ? await packed(plain) : plain,
    encrypted: false,
    password: null,
    ...over,
  }
}

/** How many streams are unpacked from now on. */
function countLooks(): () => number {
  let looks = 0
  vi.stubGlobal(
    'DecompressionStream',
    class extends DecompressionStream {
      constructor(format: CompressionFormat) {
        super(format)
        looks++
      }
    },
  )
  return () => looks
}

describe('what is known of an open file', () => {
  it('needs no look when nothing is packed', async () => {
    const model = await open(false)
    expect(mayNameMore(model)).toBe(false)
    expect(namesOwnKey(model, 'tape')).toBe(true)
    expect(namesOwnKey(model, 'recordings')).toBe(false)
    const looks = countLooks()
    await lookInPacked(model)
    expect(looks()).toBe(0)
  })

  it('grows with one look, which is told', async () => {
    const model = await open(true)
    const told = vi.fn()
    const stop = onNamesKnown(model, told)
    expect([mayNameMore(model), namesOwnKey(model, 'tape')]).toEqual([true, false])
    const looks = countLooks()
    const asked = [
      findsOwnKey(model, 'tape'),
      findsOwnKey(model, 'recordings'),
      lookInPacked(model),
    ]
    expect(await Promise.all(asked)).toEqual([true, false, undefined])
    const before = looks()
    expect(before).toBeGreaterThan(0)
    expect(told).toHaveBeenCalledTimes(1)
    expect([mayNameMore(model), namesOwnKey(model, 'tape'), namesInk(model)]).toEqual([
      false,
      true,
      false,
    ])
    await lookInPacked(model)
    expect(looks()).toBe(before)
    stop()
  })

  it('stays as it was in a protected file, and where the phone cannot unpack', async () => {
    const locked = await open(true, { encrypted: true })
    expect(mayNameMore(locked)).toBe(false)
    expect(await findsOwnKey(locked, 'tape')).toBe(false)
    vi.stubGlobal('DecompressionStream', undefined)
    const old = await open(true)
    expect(mayNameMore(old)).toBe(false)
    expect(await findsOwnKey(old, 'tape')).toBe(false)
  })
})
