/**
 * Binary Hangul files whose counts are all right, for the tests that add and remove lines,
 * and what the paragraphs and tables of a file say of themselves.
 */
import { control, counted, para, rec, recordsIn, u16, u32, type Rec } from './bundle-hangul5'

/** Paragraphs of one place: only the last of them says that it is */
export function together(paragraphs: Rec[]): Rec[] {
  paragraphs.forEach(({ data }, n) => {
    const length = data.readUInt32LE(0) & 0x7fffffff
    data.writeUInt32LE((length | (n === paragraphs.length - 1 ? 0x80000000 : 0)) >>> 0, 0)
  })
  return paragraphs
}

/** An empty paragraph has no text record */
export function empty(shape = 1): Rec {
  const paragraph = para('', { shapes: [[0, shape]] })
  paragraph.below = paragraph.below.filter(({ tag }) => tag !== 67)
  return paragraph
}

export const listOf = (paragraphs: Rec[], head: Buffer = Buffer.alloc(16)): Rec[] => [
  rec(72, Buffer.concat([u16(paragraphs.length), head.subarray(2)])),
  ...together(paragraphs),
]

export interface CellOptions {
  rows?: number
  columns?: number
  height?: number
  border?: number
  /** the name of a cell that is a field */
  name?: string
  flags?: number
}
export type CellMade = [content: string | Rec[], options?: CellOptions]

/** first row, first column, last row, last column, border */
export type Zone = [number, number, number, number, number]

const contentOf = (content: string | Rec[]) => {
  if (typeof content !== 'string') return content
  return [content ? para(content) : empty()]
}

/** A table as Hangul writes it. `rows`: the cells that begin in each row, by their column */
export function grid(rows: Record<number, CellMade>[], zones: Zone[] = [], caption: Rec[] = []) {
  let height = 0
  const columns = Object.entries(rows[0]!).reduce(
    (sum, [, [, options]]) => sum + (options?.columns ?? 1),
    0,
  )
  const cells = rows.flatMap((row, address) => {
    const own = Object.entries(row)
    height += Math.max(...own.map(([, [, options]]) => options?.height ?? 1000))
    return own.flatMap(([column, [content, options = {}]]) => {
      const { flags = 0, border = 3, name } = options
      const head = Buffer.concat([
        u16(0, 0, 0x20, flags, Number(column), address, options.columns ?? 1, options.rows ?? 1),
        u32(5000, options.height ?? 1000),
        u16(141, 141, 141, 141, border),
        u32(4700),
        ...(name === undefined
          ? [Buffer.alloc(9)]
          : [Buffer.from('ff1b020100000000400100', 'hex'), counted(name), u32(0, 0)]),
      ])
      return listOf(contentOf(content), head)
    })
  })
  const head = Buffer.concat([u32(0, 0, 0, 5000, height, 0), u16(0, 0, 0, 0), u32(1234, 0), u16(0)])
  return control(11, 'tbl ', head, [
    ...(caption.length > 0 ? listOf(caption) : []),
    rec(
      77,
      Buffer.concat([
        u32(6),
        u16(rows.length, columns, 0, 0, 0, 0, 0),
        u16(...rows.map((row) => Object.keys(row).length)),
        u16(3, zones.length, ...zones.flat()),
      ]),
    ),
    ...cells,
  ])
}

const textIn = (data: Buffer) => data.toString('utf16le').replace(/\r$/, '')

/** Every paragraph header, with the text and the shapes after it */
export function paragraphsIn(bytes: Uint8Array) {
  const records = recordsIn(bytes)
  return records.flatMap(({ tag, data }, n) => {
    if (tag !== 66) return []
    const next = (wanted: number) => {
      for (let at = n + 1; at < records.length && records[at]!.tag > 66; at++) {
        if (records[at]!.tag === wanted) return records[at]!.data
        if (records[at]!.tag > 70) break
      }
      return undefined
    }
    const shapes = next(68)
    return [
      {
        text: textIn(next(67) ?? Buffer.alloc(0)),
        length: data.readUInt32LE(0) & 0x7fffffff,
        isLast: data.readUInt32LE(0) >>> 31 === 1,
        controls: data.readUInt32LE(4),
        look: [data.readUInt16LE(8), data.readUInt8(10)],
        breaks: data.readUInt8(11),
        id: data.readUInt32LE(18),
        shapes: shapes
          ? Array.from({ length: shapes.length / 4 }, (_, k) => shapes.readUInt32LE(k * 4))
          : [],
        lines: [data.readUInt16LE(16), next(69) === undefined ? 0 : 1],
      },
    ]
  })
}

/** What the tables of a file say: their height, the sizes of their rows, their zones and cells */
export function tablesIn(bytes: Uint8Array) {
  const out: {
    height: number
    sizes: number[]
    zones: number[][]
    cells: string[]
    spans: number[][]
  }[] = []
  let height = 0
  for (const { tag, data } of recordsIn(bytes)) {
    if (tag === 71 && data.toString('latin1', 0, 4) === ' lbt') height = data.readUInt32LE(20)
    if (tag === 77) {
      const rows = data.readUInt16LE(4)
      const sizes = Array.from({ length: rows }, (_, n) => data.readUInt16LE(18 + n * 2))
      const zones = Array.from({ length: data.readUInt16LE(20 + rows * 2) }, (_, n) =>
        Array.from({ length: 5 }, (_, k) => data.readUInt16LE(22 + rows * 2 + n * 10 + k * 2)),
      )
      out.push({ height, sizes, zones, cells: [], spans: [] })
    }
    if (tag !== 72 || data.length < 47) continue
    const [count, flags, column, row] = [0, 6, 8, 10].map((at) => data.readUInt16LE(at))
    const border = data.readUInt16LE(32)
    out.at(-1)!.cells.push(`${row},${column} p${count} b${border} f${flags} ${data.length}`)
    out.at(-1)!.spans.push([row, column, data.readUInt16LE(14), data.readUInt32LE(20)])
  }
  return out
}
