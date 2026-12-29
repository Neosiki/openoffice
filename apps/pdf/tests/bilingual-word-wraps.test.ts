/**
 * Sentence links of a paragraph whose source lines cut Korean words: the ends stored for its
 * translation count the text with a space at each cut (pdf-structure's tree/word-wraps), those of
 * an earlier version too, and the view shows the sentences of the text with the words whole.
 */
import { describe, expect, it } from 'vitest'
import { translationBlockKeys } from '../../../packages/pdf-structure/src/store/keys'
import { translationUnits } from '../../../packages/pdf-structure/src/translate'
import { runsText } from '../../../packages/pdf-structure/src/tree/inline'
import type { DocumentTree, InlineRun } from '../../../packages/pdf-structure/src/tree/types'
import { buildBilingualModel, splitRunsAtEnds } from '../src/renderer/bilingual/model'
import { sentenceTargets } from '../src/renderer/bilingual/sentence-geometry'
import type { PdfStoredTranslation } from '../src/shared/ipc'

const NOW: InlineRun[] = [
  { kind: 'text', text: '비가 내렸다. ', wordWraps: [5] },
  { kind: 'text', text: '우물이 차올랐다.', bold: true, wordWraps: [1, 7] },
]
/** the same paragraph as the version before read it */
const BEFORE = '비가 내렸 다. 우 물이 차올랐 다.'
const SHOWN = 'It rained. The well filled up.'

const tree = (runs: InlineRun[]): DocumentTree =>
  ({
    version: 1,
    variant: 'original',
    info: {},
    sourcePageCount: 1,
    pages: [{ page: 1, fingerprint: 'fp1', status: 'ok', widthPt: 600, heightPt: 800 }],
    blocks: [
      {
        kind: 'paragraph',
        id: 'p1.1',
        page: 1,
        pageFingerprint: 'fp1',
        source: 'pdf',
        regions: [{ page: 1, box: { x0: 0, y0: 0, x1: 500, y1: 100 } }],
        runs,
      },
    ],
    footnotes: [],
    outline: [],
    toc: [],
    footnoteLinkFailedPages: [],
    warnings: [],
  }) as unknown as DocumentTree

const storedBefore = (sourceSentenceEnds: number[]): PdfStoredTranslation =>
  ({
    blocks: [
      {
        key: translationBlockKeys(translationUnits(tree([{ kind: 'text', text: BEFORE }])))[0]!,
        status: 'translated',
        text: SHOWN,
        sourceSentenceEnds,
        sentenceEnds: [10, SHOWN.length],
      },
    ],
  }) as unknown as PdfStoredTranslation

const unitOf = (stored: PdfStoredTranslation) => {
  const model = buildBilingualModel(tree(NOW), stored)
  const item = model.itemsById.get('p1.1')
  if (item?.kind !== 'text') throw new Error('no paragraph')
  return { model, unit: item.unit }
}

describe('a translation stored before the words were whole', () => {
  it('is found, with its sentences', () => {
    const { model, unit } = unitOf(storedBefore([8, BEFORE.length]))
    expect(unit.state).toBe('translated')
    expect(unit.sentenceEnds).toEqual({ source: [7, 17], translated: [10, SHOWN.length] })
    expect(sentenceTargets(model)[0]!.sentences).toEqual(['비가내렸다.', '우물이차올랐다.'])
  })

  it('has no sentences when their ends are not those of this text', () => {
    const { unit } = unitOf(storedBefore([7, runsText(NOW).length]))
    expect(unit.state).toBe('translated')
    expect(unit.sentenceEnds).toBeUndefined()
  })
})

it('gives the parts of a run no places that were counted in the whole of it', () => {
  expect(splitRunsAtEnds(NOW, [7, 17])).toEqual([
    [{ kind: 'text', text: '비가 내렸다.' }],
    [
      { kind: 'text', text: ' ' },
      { kind: 'text', text: '우물이 차올랐다.', bold: true },
    ],
  ])
})
