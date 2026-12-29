import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as opentype from 'opentype.js'
import { afterAll, describe, expect, it } from 'vitest'
import { sfntTables } from '@genoffice/pptx-render'
import { readFace, readTables, type Face } from '../src/main/face-reader'

const ROOT = join(__dirname, '../../..')
const TEMPLATE = join(ROOT, 'packages/ui/template-fonts')
const LIBERATION = join(ROOT, 'apps/docs/src/renderer/fonts/LiberationSans-Regular.ttf')
const CARLITO = join(ROOT, 'packages/ui/src/fonts/Carlito-Regular.ttf')

const dir = mkdtempSync(join(tmpdir(), 'ieum-face-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))
const written = (name: string, bytes: Buffer): string => {
  const path = join(dir, name)
  writeFileSync(path, bytes)
  return path
}

type Tables = Map<string, Buffer>

const tablesOf = (file: Buffer): Tables =>
  new Map(
    Array.from({ length: file.readUInt16BE(4) }, (_, i) => {
      const at = 12 + 16 * i
      const [from, length] = [file.readUInt32BE(at + 8), file.readUInt32BE(at + 12)]
      return [file.toString('latin1', at, at + 4), file.subarray(from, from + length)]
    }),
  )

/** A table directory and its tables, for a place in a file */
function face(tables: Tables, at = 0): Buffer {
  const directory = Buffer.alloc(12 + 16 * tables.size)
  directory.writeUInt32BE(0x00010000, 0)
  directory.writeUInt16BE(tables.size, 4)
  let end = directory.length
  ;[...tables].forEach(([tag, bytes], i) => {
    directory.write(tag, 12 + 16 * i, 'latin1')
    directory.writeUInt32BE(at + end, 12 + 16 * i + 8)
    directory.writeUInt32BE(bytes.length, 12 + 16 * i + 12)
    end += bytes.length
  })
  return Buffer.concat([directory, ...tables.values()])
}

const u16 = (...values: number[]): Buffer => {
  const out = Buffer.alloc(2 * values.length)
  values.forEach((v, i) => out.writeUInt16BE(v & 0xffff, 2 * i))
  return out
}
const u32 = (...values: number[]): Buffer => u16(...values.flatMap((v) => [v >>> 16, v]))

const LETTERS = [
  ...'ABCXYZabcxyz 0123456789.,:;!?()[]“”‘’–—…éÄßŁΩЖ가각힣漢字ぁア한글',
  '\u00a0',
  '\ufb01',
  '\uf041',
  '😀',
]

describe('a face read from the tables of its file', () => {
  const files = [
    LIBERATION,
    CARLITO,
    join(TEMPLATE, 'GowunDodum-Regular.ttf'),
    join(TEMPLATE, 'Pretendard-Regular.otf'),
    join(TEMPLATE, 'PlayfairDisplay[wght].ttf'),
    join(TEMPLATE, 'SourceSerif4[opsz,wght].ttf'),
  ]
  it.each(files.map((f) => [f.split(/[\\/]/).pop()!, f]))('%s is what opentype.js has', (_n, f) => {
    const bytes = readFileSync(f)
    const theirs = opentype.parse(
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    ) as unknown as Face & { kerningPairs: Record<string, number> }
    const ours = readFace(f, 0)
    for (const key of ['unitsPerEm', 'ascender', 'descender', 'outlinesFormat'] as const)
      expect([key, ours[key]]).toEqual([key, theirs[key]])
    expect(theirs.tables.os2).toMatchObject(ours.tables.os2!)
    expect(ours.tables.hhea.lineGap).toBe(theirs.tables.hhea.lineGap)
    expect(ours.tables.post!.italicAngle).toBeCloseTo(theirs.tables.post!.italicAngle, 3)
    for (const c of LETTERS) {
      const { index, advanceWidth } = theirs.charToGlyph(c)
      expect([c, ours.charToGlyph(c)]).toEqual([c, { index, advanceWidth }])
    }
    const pairs = Object.keys(theirs.kerningPairs).length ? theirs.kerningPairs : undefined
    for (const [a, b] of ['AV', 'To', 'P.', 'nn', '가나'].map((s) => [...s] as [string, string])) {
      const [l, r] = [a, b].map((c) => theirs.charToGlyphIndex(c))
      expect(ours.kernValue(a, b)).toBe(pairs ? (pairs[`${l},${r}`] ?? 0) : null)
    }
    // An axis of opentype.js is a hair off where its ends are no whole numbers
    const axes = theirs.tables.fvar?.axes.map((a) => [a.tag, a.minValue, a.maxValue])
    expect(ours.tables.fvar?.axes.map((a) => [a.tag, a.minValue, a.maxValue])).toEqual(axes)
    for (const wght of axes ? [400, 555, 700, 900] : [])
      for (const c of LETTERS) {
        const glyph = { ...theirs.charToGlyph(c) }
        const moved = theirs.variation!.getTransform(glyph, { wght })
        expect([c, wght, ours.variation!.getTransform(ours.charToGlyph(c), { wght })]).toEqual([
          c,
          wght,
          { index: glyph.index, advanceWidth: moved.advanceWidth },
        ])
      }
  })

  it('has the kerning of its GPOS table as HarfBuzz applies it', () => {
    const kern = (file: string, pair: string): number => {
      const own = readFace(file, 0)
      const [a, b] = [...pair].map((c) => own.charToGlyph(c)) as [
        ReturnType<Face['charToGlyph']>,
        ReturnType<Face['charToGlyph']>,
      ]
      return own.getKerningValue(a, b)
    }
    // Pairs of glyphs and of classes, behind an extension
    expect(['AV', 'To', 'P.', 'LT', '“A', 'r,', 'nn'].map((p) => kern(CARLITO, p))).toEqual([
      -89, -182, -261, -150, -172, -176, 0,
    ])
    const pretendard = join(TEMPLATE, 'Pretendard-Regular.otf')
    expect(['AV', 'To', 'P.', 'LT', '11'].map((p) => kern(pretendard, p))).toEqual([
      -138, -158, -68, -192, 0,
    ])
    // Without GPOS it is that of the `kern` table
    expect(['AV', 'To', 'P.', 'nn'].map((p) => kern(LIBERATION, p))).toEqual([-152, -227, -264, 0])
  })

  it('may be one of several in a file', () => {
    const [a, b] = [LIBERATION, CARLITO].map((f) => {
      const all = tablesOf(readFileSync(f))
      return new Map(
        ['OS/2', 'cmap', 'head', 'hhea', 'hmtx', 'maxp', 'post'].map((t) => [t, all.get(t)!]),
      )
    }) as [Tables, Tables]
    const first = 20
    const second = first + face(a).length
    const file = written(
      'two.ttc',
      Buffer.concat([
        Buffer.from('ttcf'),
        u32(0x00010000, 2, first, second),
        face(a, first),
        face(b, second),
      ]),
    )
    for (const [at, alone] of [
      [first, LIBERATION],
      [second, CARLITO],
    ] as const) {
      const [ours, own] = [readFace(file, at), readFace(alone, 0)]
      expect(LETTERS.map((c) => ours.charToGlyph(c))).toEqual(
        LETTERS.map((c) => own.charToGlyph(c)),
      )
      expect(ours.ascender).toBe(own.ascender)
      expect(ours.kernValue('A', 'V')).toBeNull()
    }
  })

  const base = tablesOf(readFileSync(LIBERATION))
  const withTable = (tag: string, bytes: Buffer): Face =>
    readFace(written(`${tag.trim()}.ttf`, face(new Map([...base, [tag, bytes]]))), 0)

  it('has a character map of any format', () => {
    const map = (platform: number, encoding: number, table: Buffer): Face =>
      withTable('cmap', Buffer.concat([u16(0, 1, platform, encoding), u32(12), table]))
    const glyphs = (own: Face, ...chars: string[]): number[] =>
      chars.map((c) => own.charToGlyphIndex(c))

    const bytes = Buffer.alloc(256)
    bytes[65] = 7
    expect(glyphs(map(1, 0, Buffer.concat([u16(0, 262, 0), bytes])), 'A', 'B', '가')).toEqual([
      7, 0, 0,
    ])
    expect(glyphs(map(1, 0, u16(6, 14, 0, 65, 2, 8, 9)), '@', 'A', 'B', 'C')).toEqual([0, 8, 9, 0])
    const groups = (format: number) =>
      Buffer.concat([u16(format, 0), u32(16 + 24, 0, 2, 65, 67, 20, 0x1f600, 0x1f601, 30)])
    expect(glyphs(map(3, 10, groups(12)), 'A', 'C', 'D', '😀', '😁')).toEqual([20, 22, 0, 30, 31])
    expect(glyphs(map(3, 10, groups(13)), 'A', 'C', 'D', '😀', '😁')).toEqual([20, 20, 0, 30, 30])
    // Hanyang's fonts have glyph 65535 where they have none
    const last = u16(4, 32, 0, 4, 4, 1, 0, 66, 0xffff, 0, 65, 0xffff, 0xffff - 66, 1, 0, 0)
    expect(glyphs(map(3, 1, last), 'A', 'B', 'C')).toEqual([0, 0, 0])
    expect(() => map(3, 1, u16(2, 6, 0))).toThrow()
  })

  it('has pairs that are in no order, and no more of them than there are', () => {
    const own = readFace(LIBERATION, 0)
    const [a, v, t, o] = [...'AVTo'].map((c) => own.charToGlyphIndex(c)) as [
      number,
      number,
      number,
      number,
    ]
    const kern = (...pairs: number[]): Buffer =>
      u16(0, 1, 0, 14 + 2 * pairs.length, 1, pairs.length / 3 + 5, 0, 0, 0, ...pairs)
    const mixed = withTable('kern', kern(t, o, -50, a, v, -60))
    expect([mixed.kernValue('T', 'o'), mixed.kernValue('A', 'V')]).toEqual([-50, -60])
    expect(mixed.kernValue('V', 'A')).toBe(0)
    expect(withTable('kern', u16(0, 0)).kernValue('A', 'V')).toBeNull()
  })

  it('is refused where there is none', () => {
    expect(() => readFace(written('empty.ttf', Buffer.alloc(0)), 0)).toThrow()
    expect(() => readFace(written('noise.ttf', Buffer.alloc(4096, 0x5a)), 0)).toThrow()
    expect(() => readFace(join(dir, 'absent.ttf'), 0)).toThrow()
    const short = new Map(base)
    short.delete('hmtx')
    expect(() => readFace(written('short.ttf', face(short)), 0)).toThrow('incomplete')
  })
})

describe('the tables of a face', () => {
  it('are read alone, the rest being named only', () => {
    const file = readTables(LIBERATION, 0, ['hhea', 'maxp'])
    const whole = readFileSync(LIBERATION)
    const all = tablesOf(whole)
    expect([...sfntTables(file, 0).keys()]).toEqual([...all.keys()])
    const own = tablesOf(Buffer.from(file.buffer, file.byteOffset, file.byteLength))
    for (const [tag, bytes] of own)
      expect([
        tag,
        bytes.equals(tag === 'hhea' || tag === 'maxp' ? all.get(tag)! : Buffer.of()),
      ]).toEqual([tag, true])
    expect(file.byteLength).toBeLessThan(1000)
  })
})
