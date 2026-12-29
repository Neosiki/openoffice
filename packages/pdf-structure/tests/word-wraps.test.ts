/**
 * Korean words that a source line cuts in two (pdf2docx's analyze/wordwrap) in the document tree:
 * whole in its text, while everything stored by that text is found as before.
 */
import { describe, expect, it } from 'vitest'
import type { Line, Span } from '../../pdf2docx/src/ir'
import { extractIrDocument } from '../../pdf2docx/src/pipeline'
import { buildKoreanPdf, cutAt, setLines, STORY } from '../../pdf2docx/tests/helpers/korean'
import { normalizeSourceText, translationBlockKeys } from '../src/store/keys'
import { splitSentences } from '../src/translate/sentences'
import {
  extractDocumentTree,
  fromStoredEnds,
  runsText,
  storedText,
  textUnits,
  toStoredEnds,
  type InlineRun,
} from '../src/tree'
import { linesToRuns } from '../src/tree/inline'
import { loadPdfium } from './helpers/fixtures'

const CTX = { pageNumberOf: (i: number) => i + 1 }
const treeOf = async (pages: string[][]) =>
  (await extractDocumentTree(await buildKoreanPdf(pages), { pdfium: await loadPdfium() })).tree

const line = (spans: Partial<Span>[], over: Partial<Line> = {}): Line => ({
  spans: spans.map((s) => ({ script: 'hangul', ...s }) as Span),
  box: { x0: 0, y0: 0, x1: 100, y1: 10 },
  baseline: 0,
  endsWithHyphen: false,
  ...over,
})
const goesOn = { continuesWord: true } as const

describe('the tree of a page that cuts words', () => {
  it('reads as it was written, and keeps the keys it had with a space at every line end', async () => {
    const pages = [setLines(STORY, 30, 'anywhere')]
    const units = textUnits(await treeOf(pages))
    expect(units.map((u) => runsText(u.runs))).toEqual([STORY])

    const ir = extractIrDocument(await buildKoreanPdf(pages), { pdfium: await loadPdfium() })
    const before = ir.irPages[0]!.blocks.flatMap((b) => (b.kind === 'text' ? b.lines : []))
    for (const l of before) delete l.continuesWord
    const old = linesToRuns(before, CTX)
    expect(runsText(old)).toContain('해마 다 가을이')
    expect(normalizeSourceText(units[0]!.runs)).toBe(runsText(old))
    const { pageFingerprint } = units[0]!
    expect(translationBlockKeys(units)).toEqual(
      translationBlockKeys([{ runs: old, pageFingerprint }]),
    )
  })

  it('puts a word together over the end of a page with columns', async () => {
    // pdf2docx leaves the end of such a page to the tree
    const text = Array<string>(8).fill(STORY).join(' ')
    const lines = setLines(text, 21, 'anywhere')
    const at = cutAt(lines, text, 100) + 1
    const half = at >> 1
    const pages = [
      [lines.slice(0, half), lines.slice(half, at)],
      [lines.slice(at, at + 9), lines.slice(at + 9, at + 18)],
    ]
    const pdf = await buildKoreanPdf(pages)
    const { irPages } = extractIrDocument(pdf, { pdfium: await loadPdfium() })
    expect(irPages[0]!.sections!.some((s) => s.columns.length === 2)).toBe(true)
    expect(irPages[1]!.flowsFromPrev).toBeUndefined()
    const { tree } = await extractDocumentTree(pdf, { pdfium: await loadPdfium() })
    const over = tree.blocks.find((b) => b.regions?.length === 2)
    if (over?.kind !== 'paragraph') throw new Error('no paragraph over the page end')
    // the story comes round again: the last place like this is the page end
    const joined = runsText(over.runs)
    const seam = joined.lastIndexOf(lines[at - 1]!.slice(-6) + lines[at]!.slice(0, 6)) + 6
    expect(joined.length - seam).toBeLessThan(STORY.length)
    expect(over.runs.flatMap((r) => (r.kind === 'text' ? (r.wordWraps ?? []) : []))).toContain(seam)
  })
})

describe('the runs of cut words', () => {
  it('remember the place in the run the word begins in', () => {
    const runs = linesToRuns(
      [
        line([{ text: '굵은 글과 책갈' }]),
        line([{ text: '피를 만들' }, { text: '었', bold: true }], goesOn),
        line([{ text: '다. 그해', bold: true }, { text: ' 여름' }], goesOn),
      ],
      CTX,
    )
    expect(runs).toEqual([
      { kind: 'text', text: '굵은 글과 책갈피를 만들', wordWraps: [8] },
      { kind: 'text', text: '었다. 그해', bold: true, wordWraps: [1] },
      { kind: 'text', text: ' 여름' },
    ])
    expect(storedText(runs)).toBe('굵은 글과 책갈 피를 만들었 다. 그해 여름')
  })

  it('keep their places when blanks before them go', () => {
    const runs = linesToRuns([line([{ text: '  책갈' }]), line([{ text: '피' }], goesOn)], CTX)
    expect(runs).toEqual([{ kind: 'text', text: '책갈피', wordWraps: [2] }])
  })

  it('have none where there never was a space: particles, Chinese characters, breaks', () => {
    const join = (a: Partial<Span>, b: Partial<Span>, over: Partial<Line> = goesOn) =>
      linesToRuns([line([a]), line([b], over)], CTX)
    expect(join({ text: '별도' }, { text: '의 심의' })).toEqual([
      { kind: 'text', text: '별도의 심의' },
    ])
    expect(join({ text: '法', script: 'cjk' }, { text: '律', script: 'cjk' })).toEqual([
      { kind: 'text', text: '法律' },
    ])
    expect(runsText(join({ text: '만들었' }, { text: '다.' }, { hardBreakBefore: true }))).toBe(
      '만들었\n다.',
    )
  })

  it('without a cut are as they were', () => {
    const runs = linesToRuns([line([{ text: '붉게 익은' }]), line([{ text: '감을' }])], CTX)
    expect(runs).toEqual([{ kind: 'text', text: '붉게 익은 감을' }])
    expect(storedText(runs)).toBe('붉게 익은 감을')
    expect(toStoredEnds(runs, [2, 8])).toEqual([2, 8])
  })
})

describe('sentence ends', () => {
  const runs: InlineRun[] = [
    { kind: 'text', text: '비가 내렸다. 우물이 ', wordWraps: [1, 5] },
    { kind: 'lineBreak' },
    { kind: 'text', text: '차올랐다. 끝.', bold: true, wordWraps: [3] },
  ]
  const old = '비 가 내렸 다. 우물이 \n차올랐 다. 끝.'

  it('count the characters of the text with the spaces, as those stored before', () => {
    expect(storedText(runs)).toBe(old)
    const ends = [7, 18, runsText(runs).length]
    const stored = toStoredEnds(runs, ends)
    expect(stored).toEqual([9, 21, old.length])
    let from = 0
    const parts = ends.map((end, i) => {
      const [was, now] = [old.slice(stored[i - 1] ?? 0, stored[i]), runsText(runs).slice(from, end)]
      from = end
      return [was.replace(/\s/g, ''), now.replace(/\s/g, '')]
    })
    for (const [was, now] of parts) expect(was).toBe(now)
    expect(fromStoredEnds(runs, stored)).toEqual(ends)
  })

  it('come back the same, wherever they are', () => {
    const all = Array.from({ length: runsText(runs).length }, (_, i) => i + 1)
    expect(fromStoredEnds(runs, toStoredEnds(runs, all))).toEqual(all)
  })

  it('come out of the splitting that way', () => {
    const text: InlineRun[] = [
      { kind: 'text', text: '비가 내렸다. 우물이 차올랐다.', wordWraps: [5, 15] },
    ]
    const plain: InlineRun[] = [{ kind: 'text', text: storedText(text) }]
    expect(plain[0]).toMatchObject({ text: '비가 내렸 다. 우물이 차올랐 다.' })
    const [now, before] = [splitSentences(text, 'ko'), splitSentences(plain, 'ko')]
    if (now.kind !== 'sentences' || before.kind !== 'sentences') throw new Error('not split')
    expect(now.sourceSentenceEnds).toEqual(before.sourceSentenceEnds)
    // what is sent has the words whole
    expect(now.sentences.map((s) => s.text)).toEqual(['비가 내렸다.', '우물이 차올랐다.'])
  })
})
