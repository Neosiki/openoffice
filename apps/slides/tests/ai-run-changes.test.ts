/**
 * The slides AI run's receipt and marks: what changed is read by diffing the
 * deck before and after the run; the card's states follow the rollback ring.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { RenderNode, RenderSlide } from '@genoffice/pptx-render'
import type { AlignMark } from '@genoffice/project-store/align-marks'
import {
  alignedDeckMarks,
  deckChanges,
  deckFingerprint,
  joinDeckMarks,
  markedNodeIds,
  markRolledBack,
  markUnrevertable,
  revertsLater,
  type RunChanges,
} from '../src/renderer/ai/run-changes'

function node(
  durableId: string,
  sourceId: string,
  extra: Record<string, unknown> = {},
): RenderNode {
  return {
    id: `n-${sourceId}`,
    type: 'shape',
    sourceId,
    durableId,
    box: { x: 10, y: 10, w: 100, h: 50, rotationDeg: 0 },
    ...extra,
  } as unknown as RenderNode
}

function slide(partPath: string, nodes: RenderNode[], extra: Record<string, unknown> = {}) {
  return {
    widthPx: 960,
    heightPx: 540,
    scale: 1,
    background: { kind: 'solid', color: '#ffffff' },
    nodes,
    partPath,
    ...extra,
  } as unknown as RenderSlide
}

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')

describe('deckChanges', () => {
  it('marks changed and added elements, counts removed ones, and leaves untouched slides out', () => {
    const before = [
      slide('s1.xml', [node('e_1', '1', { fill: 'a' }), node('e_2', '2'), node('e_3', '3')]),
      slide('s2.xml', [node('e_4', '4')]),
    ]
    const after = [
      // e_1 recoloured, e_3 removed, e_5 added
      slide('s1.xml', [node('e_1', '1', { fill: 'b' }), node('e_2', '2'), node('e_5', '5')]),
      slide('s2.xml', [node('e_4', '4')]),
    ]
    const { marks, count, lines } = deckChanges(deckFingerprint(before), after)
    expect(count).toBe(3)
    expect([...marks.keys()]).toEqual(['s1.xml'])
    expect([...marks.get('s1.xml')!].sort()).toEqual(['e_1', 'e_5'])
    expect(lines.filter((l) => l.showable)).toHaveLength(2)
    expect(lines.some((l) => l.kind === 'delete' && !l.showable)).toBe(true)
    expect(markedNodeIds(after[0], 0, marks).sort()).toEqual(['1', '5'])
    expect(markedNodeIds(after[1], 1, marks)).toEqual([])
  })

  it('ignores parse ids: a reparse that renumbers every element changes nothing', () => {
    const before = [slide('s1.xml', [node('e_1', '1'), node('e_2', '2')])]
    const after = [slide('s1.xml', [node('e_1', '91'), node('e_2', '92')])]
    const { marks, count } = deckChanges(deckFingerprint(before), after)
    expect(count).toBe(0)
    expect(marks.size).toBe(0)
  })

  it('counts an element once when its first edit reissued its durable id', () => {
    // the engine gives an edited element a creation id: e_3 becomes e_5ef01f3a, parse id kept
    const before = [slide('s1.xml', [node('e_2', 'sp_0'), node('e_3', 'sp_1', { text: 'old' })])]
    const after = [
      slide('s1.xml', [node('e_2', 'sp_0'), node('e_5ef01f3a', 'sp_1', { text: 'new' })]),
    ]
    const { marks, count } = deckChanges(deckFingerprint(before), after)
    expect(count).toBe(1)
    expect([...marks.get('s1.xml')!]).toEqual(['e_5ef01f3a'])
  })

  it('a new slide is marked with all its elements; a removed slide counts once', () => {
    const before = [slide('s1.xml', [node('e_1', '1')]), slide('s2.xml', [node('e_2', '2')])]
    const after = [slide('s1.xml', [node('e_1', '1')]), slide('s3.xml', [node('e_7', '7')])]
    const { marks, count } = deckChanges(deckFingerprint(before), after)
    expect(count).toBe(2)
    expect([...marks.get('s3.xml')!]).toEqual(['e_7'])
    expect(marks.has('s2.xml')).toBe(false)
  })

  it('a slide-level change (background) marks the thumbnail without element marks', () => {
    const before = [slide('s1.xml', [node('e_1', '1')])]
    const after = [
      slide('s1.xml', [node('e_1', '1')], { background: { kind: 'solid', color: '#000000' } }),
    ]
    const { marks } = deckChanges(deckFingerprint(before), after)
    expect(marks.get('s1.xml')?.size).toBe(0)
    expect(markedNodeIds(after[0], 0, marks)).toEqual([])
  })

  it('reads a swapped picture even when its data URL is long', () => {
    const big = (tail: string) => `data:image/png;base64,${'A'.repeat(4000)}${tail}`
    const before = [slide('s1.xml', [node('e_1', '1', { dataUrl: big('xx') })])]
    const after = [slide('s1.xml', [node('e_1', '1', { dataUrl: big('yy') })])]
    expect(deckChanges(deckFingerprint(before), after).count).toBe(1)
  })

  it('decoration (master/layout) nodes are never marked', () => {
    const before = [slide('s1.xml', [])]
    const after = [slide('s1.xml', [node('e_9', '9', { decoration: true })])]
    const { marks, count } = deckChanges(deckFingerprint(before), after)
    expect(count).toBe(0)
    expect(marks.size).toBe(0)
  })
})

describe('the places an alignment changed', () => {
  const DAY = 'March 21, 2027'
  const mark = (before: string, after: string): AlignMark => ({ now: DAY, before, after })
  /** laid out: one line per string; a string that starts with + goes on the paragraph before it */
  const text = (...lines: string[]) => ({
    lines: lines.map((line, i) => ({
      paraStart: !line.startsWith('+'),
      runs: [
        ...(i === 0 ? [{ text: '1.', isBullet: true }] : []),
        ...line
          .replace('+', '')
          .split(/(?<= )/)
          .map((word) => ({ text: word })),
      ],
    })),
  })
  const deck = [
    slide('s1.xml', [
      node('e_0', '0', { text: text(`Footer ${DAY}`), decoration: true }),
      node('e_1', '1', { text: text('Outing', 'We leave on March', '+21, 2027 at nine') }),
      node('e_2', '2', { text: text(`The last one was on ${DAY} too`) }),
    ]),
    slide('s2.xml', [
      node('e_3', '3', {
        type: 'group',
        children: [node('e_4', '4', { text: text(`${DAY} (Sunday)`) })],
      }),
      node('e_5', '5', {
        type: 'table',
        cells: [{ text: text('Date') }, { text: text(DAY) }, { text: text('Place') }],
      }),
      node('e_6', '6', { type: 'chart', labels: [{ text: `Until ${DAY}` }] }),
    ]),
    slide('s3.xml', [node('e_7', '7', { text: text('Thanks') })]),
  ]

  it('mark the elements that show them, a group for what is in it, and their slides', () => {
    const marks = alignedDeckMarks(deck, [
      mark('Weleaveon', 'atnine'),
      mark('', 'Sunday'),
      mark('Date', ''),
      mark('Until', ''),
      mark('Footer', ''),
    ])
    expect(marks).toEqual(
      new Map([
        ['s1.xml', new Set(['e_1'])],
        ['s2.xml', new Set(['e_3', 'e_5', 'e_6'])],
      ]),
    )
    expect(markedNodeIds(deck[1], 1, marks)).toEqual(['3', '5', '6'])
    expect(alignedDeckMarks(deck, [])).toBeNull()
    expect(alignedDeckMarks(deck, [mark('Nowhere', '')])).toBeNull()
  })

  it('stand beside those of an AI run', () => {
    const own = new Map([['s1.xml', new Set(['e_1'])]])
    expect(joinDeckMarks(own, null)).toBe(own)
    expect(joinDeckMarks(null, own)).toBe(own)
    expect(
      joinDeckMarks(
        own,
        new Map([
          ['s1.xml', new Set(['e_2'])],
          ['s3.xml', new Set<string>()],
        ]),
      ),
    ).toEqual(
      new Map([
        ['s1.xml', new Set(['e_1', 'e_2'])],
        ['s3.xml', new Set()],
      ]),
    )
  })

  it('are asked for with every deck that is opened, and only drawn by the app', () => {
    const app = read('../src/renderer/App.tsx').replace(/\s+/g, ' ')
    expect(app).toContain('useAlignMarks(hasDoc ? aiPanelKey : null, (marks) =>')
    expect(app).toContain('const shownMarks = joinDeckMarks(aiMarks, alignedMarks)')
    expect(app).toContain('aiMarkedIds={markedNodeIds(slide, current, shownMarks)}')
    // neither the panel nor a tool is told
    expect(app.match(/alignedMarks/g)).toHaveLength(2)
  })
})

describe('card states', () => {
  const entry = (snapshotId: number, state: RunChanges['state'] = 'applied') => ({
    changes: { snapshotId, state },
  })

  it('rolling back an older run takes the later applied runs back too', () => {
    const chat: Array<{ changes?: RunChanges }> = [entry(3), {}, entry(5), entry(7, 'expired')]
    expect(revertsLater(chat, 3)).toBe(true)
    expect(revertsLater(chat, 5)).toBe(false)
    const next = markRolledBack(chat, 3)
    expect(next.map((e) => e.changes?.state ?? null)).toEqual([
      'reverted',
      null,
      'reverted',
      'expired',
    ])
  })

  it('an earlier run stays applied when a later one is rolled back', () => {
    const next = markRolledBack([entry(3), entry(5)], 5)
    expect(next.map((e) => e.changes.state)).toEqual(['applied', 'reverted'])
  })

  it('a point gone from the ring turns its card expired, and only that card', () => {
    const next = markUnrevertable([entry(3), entry(5)], new Set([3]), 'expired')
    expect(next.map((e) => e.changes.state)).toEqual(['expired', 'applied'])
  })
})

describe('marks stay on the screen', () => {
  it('only the edit canvas and the thumbnail list draw them', () => {
    for (const path of [
      '../src/renderer/SlideThumb.tsx',
      '../src/renderer/export-render.tsx',
      '../src/renderer/export-svg.ts',
      '../src/renderer/components/SlideShowView.tsx',
      '../src/renderer/components/PresenterView.tsx',
      '../src/renderer/NodeBody.tsx',
    ]) {
      expect(read(path)).not.toMatch(/aiMarkedIds|AiChangedMarks|thumb-ai-changed|aiChangedMark/)
    }
    expect(read('../src/renderer/SlideCanvas.tsx')).toMatch(
      /listening=\{false\}>\s*<AiChangedMarks/,
    )
  })
})
