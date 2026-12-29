// Handwriting to words, up to the engine and from it: which strokes make a line, that a line is
// known again after saving, how readings are remembered and searched, and the text box that takes
// the place of writing. The engine is a stand-in.
import { describe, expect, it, vi } from 'vitest'
import { HandwritingRefusal } from '@genoffice/mobile-bridge/handwriting'
import type { PageGeom } from '../../pdf/src/shared/page-geom'
import { roundInkCoord } from '../../pdf/src/shared/ink-fingerprint'
import type { InkStrokeItem } from '../src/renderer/editors/pdf/features/ink/layer/inkItems'
import { typedLook, typedText } from '../src/renderer/editors/pdf/features/ink/words/typedText'
import { WritingReader } from '../src/renderer/editors/pdf/features/ink/words/writingReader'
import { byPage, writingHits } from '../src/renderer/editors/pdf/features/ink/words/writingSearch'
import {
  writtenLines,
  type WrittenLine,
} from '../src/renderer/editors/pdf/features/ink/words/writtenLines'

const A4: PageGeom = { pw: 595, ph: 842, rot: 0 }

let made = 0
const stroke = (points: number[], over: Partial<InkStrokeItem> = {}): InkStrokeItem => ({
  key: `k${++made}`,
  pageIndex: 0,
  source: 'pending',
  pathIndex: 0,
  kind: 'ink',
  points,
  width: 1.5,
  tool: 'fountain',
  color: [0, 0, 0],
  ours: true,
  protected: false,
  painter: 'canvas',
  ...over,
})

/** `letters` letters of 12 points, each a slash and a backslash, from the left end of a line. */
const word = (x: number, y: number, letters: number, over: Partial<InkStrokeItem> = {}) =>
  Array.from({ length: letters }, (_, i) => [
    stroke([x + i * 11, y, x + i * 11 + 8, y + 12], over),
    stroke([x + i * 11 + 1, y + 11, x + i * 11 + 9, y + 0.5], over),
  ]).flat()

const line = (over: Partial<WrittenLine> = {}): WrittenLine => ({
  pageIndex: 0,
  items: [],
  strokes: [{ x: [0, 5], y: [0, 5] }],
  area: { width: 5, height: 5 },
  letter: 12,
  at: [0, 0],
  rect: [0, 0, 5, 5],
  mark: `m${++made}`,
  ...over,
})

describe('the lines on a page', () => {
  it('are found from the top, with their place in the page and in the view', () => {
    // PDF space grows upwards: the line at 700 is the upper one.
    const page = [...word(100, 600, 4), ...word(80, 700, 6)]
    const [upper, lower] = writtenLines(3, page, A4)
    expect([upper!.items.length, lower!.items.length]).toEqual([12, 8])
    expect(upper!.pageIndex).toBe(3)
    expect(upper!.rect).toEqual([80, 700, 80 + 5 * 11 + 9, 712])
    expect(upper!.at).toEqual([80, 842 - 712])
    expect(upper!.area).toEqual({ width: 64, height: 12 })
    expect(upper!.letter).toBe(12)
    // From its corner, downwards: the first stroke goes up from the lower left.
    expect(upper!.strokes[0]).toEqual({ x: [0, 8], y: [12, 0] })
  })

  it('leave out what is not writing', () => {
    const letters = word(100, 700, 3)
    const page = [
      ...letters,
      stroke([90, 706, 200, 706], { tool: 'highlighter', opacity: 0.4 }),
      stroke([100, 690, 220, 691]),
      stroke([100, 640, 140, 660], { kind: 'shape', painter: 'svg' }),
      stroke([100, 600, 160, 640], { protected: true }),
      stroke([0, 0, 90, 0, 90, 90, 0, 90, 0, 0], { kind: 'tape', painter: 'tape' }),
    ]
    const lines = writtenLines(0, page, A4)
    expect(lines).toHaveLength(1)
    expect(lines[0]!.items).toEqual(letters)
    expect(writtenLines(0, page.slice(6), A4)).toEqual([])
    expect(writtenLines(0, [], A4)).toEqual([])
  })

  it('are found on a page of print that was underlined and circled', () => {
    const rules = Array.from({ length: 20 }, (_, i) => stroke([60, 60 + i * 30, 300, 62 + i * 30]))
    const circle = stroke([80, 380, 200, 380, 200, 460, 80, 460, 80, 380])
    const note = word(400, 415, 3)
    const lines = writtenLines(0, [...rules, circle, ...note], A4)
    expect(lines.map(({ items }) => items)).toEqual([note])
    expect(lines[0]!.letter).toBe(12)
  })

  it('keep a dash that belongs to a letter', () => {
    const page = [...word(100, 700, 3), stroke([140, 706, 152, 706])]
    expect(writtenLines(0, page, A4)[0]!.items).toHaveLength(7)
  })

  it('have room for a letter also when they are a dash or a dot', () => {
    const [dash] = writtenLines(0, [stroke([100, 700, 130, 700])], A4)
    expect(dash!.area).toEqual({ width: 30, height: 15 })
    const [dot] = writtenLines(0, [stroke([100, 700])], A4)
    expect(dot!.area.width).toBeGreaterThan(0)
    expect(dot!.area.height).toBeGreaterThan(0)
  })

  it('stand upright on a page that is shown turned', () => {
    // A quarter turn: what runs up the page as stored runs to the right as shown.
    const turned = { ...A4, rot: 90 }
    const page = word(100, 600, 4).map((s) => ({
      ...s,
      points: s.points.map((_, i) => s.points[i ^ 1]!),
    }))
    const [only, ...more] = writtenLines(0, page, turned)
    expect(more).toEqual([])
    expect(only!.area.width).toBeGreaterThan(only!.area.height * 3)
    expect(only!.rect[3] - only!.rect[1]).toBe(only!.area.width)
  })

  it('are known again after they were saved, and told apart from others', () => {
    const wiggle = (seed: number) =>
      word(100, 700, 5).map((s, k) => ({
        ...s,
        points: s.points.map((v, i) => v + Math.sin(seed + k * 7 + i) / 3),
      }))
    const saved = (items: InkStrokeItem[]) =>
      items.map((s) => ({ ...s, key: `s:${s.key}`, points: s.points.map(roundInkCoord) }))
    const marks = Array.from({ length: 40 }, (_, seed) => {
      const page = wiggle(seed)
      const [before] = writtenLines(0, page, A4)
      const [after] = writtenLines(0, saved(page), A4)
      expect(after!.mark).toBe(before!.mark)
      return before!.mark
    })
    expect(new Set(marks).size).toBe(40)
    const [plain] = writtenLines(0, wiggle(1), A4)
    const [turned] = writtenLines(0, wiggle(1), { ...A4, rot: 180 })
    expect(turned!.mark).not.toBe(plain!.mark)
    const lower = wiggle(1).map((s) => ({ ...s, points: s.points.map((v, i) => v - (i % 2) * 50) }))
    expect(writtenLines(0, lower, A4)[0]!.mark).toBe(plain!.mark)
  })

  it('are worked out once for the same strokes, also when the page was laid out anew', () => {
    const page = word(100, 700, 3)
    expect(writtenLines(0, page, { ...A4 })).toBe(writtenLines(0, page, { ...A4 }))
    expect(writtenLines(0, page, { ...A4, rot: 90 })).not.toBe(writtenLines(0, page, A4))
  })
})

describe('reading', () => {
  const engineOf = (say: (mark: number) => string[]) => {
    const recognize = vi.fn(({ strokes }: { strokes: readonly { x: readonly number[] }[] }) =>
      Promise.resolve({ candidates: say(strokes[0]!.x[0]!).map((text) => ({ text })) }),
    )
    return { recognize, reader: new WritingReader({ recognize }) }
  }
  const numbered = (n: number, pageIndex = 0) =>
    line({ pageIndex, mark: `n${n}`, strokes: [{ x: [n], y: [0] }] })

  it('asks once for a line, and keeps the three likeliest readings', async () => {
    const { recognize, reader } = engineOf(() => ['수학 ', '', '수학', '수힉', '소학', '수확'])
    const one = numbered(1)
    expect(reader.known('ko', one)).toBeUndefined()
    const both = await Promise.all([reader.read('ko', one), reader.read('ko', one)])
    expect(both).toEqual([
      ['수학', '수힉', '소학'],
      ['수학', '수힉', '소학'],
    ])
    expect(await reader.read('ko', numbered(1))).toEqual(both[0])
    expect(recognize).toHaveBeenCalledTimes(1)
    expect(reader.known('en-US', one)).toBeUndefined()
    await reader.read('en-US', one)
    expect(recognize).toHaveBeenCalledTimes(2)
  })

  it('remembers that a line cannot be read, but not that the engine refused', async () => {
    const { recognize, reader } = engineOf(() => [])
    expect(await reader.read('ko', numbered(1))).toEqual([])
    expect(reader.known('ko', numbered(1))).toEqual([])
    recognize.mockRejectedValueOnce(new Error('no-model'))
    await expect(reader.read('ko', numbered(2))).rejects.toThrow('no-model')
    expect(await reader.read('ko', numbered(2))).toEqual([])
  })

  it('reads a document from the page in view outwards, and stops when asked', async () => {
    const { recognize, reader } = engineOf((n) => [`text ${n}`])
    const lines = [0, 1, 2, 3, 4].map((page) => numbered(10 + page, page))
    await reader.read('ko', lines[3]!)
    const left: number[] = []
    const stop = new AbortController()
    await reader.readAll('ko', lines, {
      nearPage: 2,
      signal: stop.signal,
      onRead: (n) => {
        left.push(n)
        if (n === 1) stop.abort()
      },
    })
    expect(recognize.mock.calls.map(([{ strokes }]) => strokes[0]!.x[0])).toEqual([13, 12, 11, 10])
    expect(left).toEqual([3, 2, 1])
    expect(reader.known('ko', lines[4]!)).toBeUndefined()
  })
})

describe('an engine that breaks', () => {
  const lines = Array.from({ length: 8 }, (_, i) => line({ mark: `b${i}`, pageIndex: i }))
  const all = { nearPage: 0, signal: new AbortController().signal }
  const reading = (answers: (string | null)[]) => {
    const recognize = vi.fn(() => {
      const text = answers.shift()
      return text === null || text === undefined
        ? Promise.reject(new HandwritingRefusal(text === null ? 'failed' : 'no-model'))
        : Promise.resolve({ candidates: [{ text }] })
    })
    return { recognize, reader: new WritingReader({ recognize }) }
  }

  it('on some lines leaves those out, and they are tried again the next time', async () => {
    const { reader } = reading(['a', null, null, 'd', null, null, 'g', 'h'])
    const left: number[] = []
    await reader.readAll('ko', lines, { ...all, onRead: (n) => left.push(n) })
    expect(left).toEqual([7, 6, 5, 4, 3, 2, 1, 0])
    expect(lines.map((l) => reader.known('ko', l)?.[0])).toEqual([
      'a',
      undefined,
      undefined,
      'd',
      undefined,
      undefined,
      'g',
      'h',
    ])
  })

  it('on one line after the other is not asked for all of them', async () => {
    const { reader, recognize } = reading(['a', ...Array<null>(7).fill(null)])
    await expect(reader.readAll('ko', lines, { ...all, onRead: () => {} })).rejects.toThrow(
      'failed',
    )
    expect(recognize).toHaveBeenCalledTimes(4)
  })

  it('stops at once without its model', async () => {
    const { reader, recognize } = reading(['a'])
    const run = reader.readAll('ko', lines, { ...all, onRead: () => {} })
    await expect(run).rejects.toThrow('no-model')
    expect(recognize).toHaveBeenCalledTimes(2)
  })
})

describe('finding a word', () => {
  const texts = new Map<string, string[]>()
  const said = (pageIndex: number, ...readings: string[]) => {
    const l = line({ pageIndex, rect: [pageIndex, 1, 2, 3] })
    texts.set(l.mark, readings)
    return l
  }
  const lines = [
    said(0, '이차 방정식의 풀이', '이차 방정식 풀이'),
    said(1, 'Newton 운동', 'Newtan 운동'),
    said(1, '관성', '관섬'),
    line({ pageIndex: 2 }),
  ]
  const find = (query: string) => writingHits(lines, (l) => texts.get(l.mark), query)

  it('pays no heed to spaces, case and width', () => {
    expect(find('방정식의풀이')).toEqual([
      { pageIndex: 0, rects: [[0, 1, 2, 3]], text: '이차 방정식의 풀이' },
    ])
    expect(find('NEWTON').map((h) => h.pageIndex)).toEqual([1])
    expect(find('ｎｅｗ ton').map((h) => h.pageIndex)).toEqual([1])
  })

  it('takes any of the readings, and marks a line once', () => {
    expect(find('관섬').map((h) => h.text)).toEqual(['관섬'])
    expect(find('방정식')).toHaveLength(1)
  })

  it('finds nothing in what was not read, nor for no word', () => {
    expect(find('힘')).toEqual([])
    expect(find('  ')).toEqual([])
  })

  it('stands among the hits of the text, page by page', () => {
    const inText = [0, 1, 1, 3].map((pageIndex, i) => ({ pageIndex, name: `t${i}` }))
    const inWriting = [0, 1, 2].map((pageIndex, i) => ({ pageIndex, name: `w${i}` }))
    expect(byPage(inText, inWriting).map((h) => h.name)).toEqual([
      't0',
      'w0',
      't1',
      't2',
      'w1',
      'w2',
      't3',
    ])
  })
})

describe('a text box in place of writing', () => {
  it('stands where the writing stood, as large and in its color', () => {
    const red: [number, number, number] = [0.9, 0.1, 0.1]
    const page = [...word(120, 700, 5, { color: red }), ...word(100, 670, 2)]
    const lines = writtenLines(0, page, A4)
    expect(lines).toHaveLength(2)
    expect(typedLook(lines)).toEqual({ at: [100, 842 - 712], fontSize: 12, color: red })
  })

  it('has a size that a text box can have', () => {
    const large = word(0, 0, 3).map((s) => ({ ...s, points: s.points.map((v) => v * 2.2) }))
    const small = word(0, 0, 3).map((s) => ({ ...s, points: s.points.map((v) => v / 4) }))
    const size = (page: InkStrokeItem[]) => typedLook(writtenLines(0, page, A4))!.fontSize
    expect([size(large), size(small)]).toEqual([24, 8])
    expect(typedLook([])).toBeNull()
  })

  it('has a line for each line, also for one that could not be read', () => {
    expect(typedText([['첫 줄', '첫 즐'], [], ['셋째 줄']])).toBe('첫 줄\n\n셋째 줄')
  })
})
