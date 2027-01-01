/**
 * A freeform escape segment names a vertex count in the low 8 bits. Those
 * vertices belong to the escape, so a later lineTo must start after them.
 */
import { describe, expect, it } from 'vitest'
import { parseSpContainer, freeformPath } from '../src/escher'
import { walkRecords } from '../src/records'

const u16 = (n: number): number[] => [n & 0xff, (n >> 8) & 0xff]
const u32 = (n: number): number[] => [...u16(n & 0xffff), ...u16((n >>> 16) & 0xffff)]

function freeformShape(points: Array<[number, number]>, segments: number[]): Uint8Array {
  const vertices = [
    ...u16(points.length),
    ...u16(points.length),
    ...u16(0xfff0),
    ...points.flatMap(([x, y]) => [...u16(x), ...u16(y)]),
  ]
  const segmentBytes = [
    ...u16(segments.length),
    ...u16(segments.length),
    ...u16(2),
    ...segments.flatMap((word) => u16(word)),
  ]
  const opt = [
    ...u16(0x0145 | 0x8000),
    ...u32(vertices.length),
    ...u16(0x0146 | 0x8000),
    ...u32(segmentBytes.length),
    ...u16(0x0142),
    ...u32(40),
    ...u16(0x0143),
    ...u32(30),
    ...vertices,
    ...segmentBytes,
  ]
  const optRecord = [...u16((4 << 4) | 3), ...u16(0xf00b), ...u32(opt.length), ...opt]
  const sp = [...u16((0 << 4) | 2), ...u16(0xf00a), ...u32(8), ...u32(1), ...u32(0xa00)]
  return Uint8Array.from([
    ...u16(0xf),
    ...u16(0xf004),
    ...u32(sp.length + optRecord.length),
    ...sp,
    ...optRecord,
  ])
}

describe('freeform escape segments', () => {
  it('advances past the vertices an escape segment owns', () => {
    // moveTo (0,0); escape with 3 vertices; lineTo (40,0); close; end
    const container = freeformShape(
      [
        [0, 0],
        [10, 10],
        [20, 20],
        [30, 30],
        [40, 0],
      ],
      [0x4000, 0xa003, 0x0001, 0x6001, 0x8000],
    )
    const [record] = [...walkRecords(container)]
    const path = freeformPath(parseSpContainer(container, record!))
    expect(path?.commands.map((c) => c.kind)).toEqual(['move', 'line', 'close'])
    expect(path?.commands[1]!.points).toEqual([[40, 0]])
  })
})
