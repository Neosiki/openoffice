import { describe, expect, it } from 'vitest'
import type { DocumentTree, PageStatus } from '../../pdf-structure/src/tree/types'
import { onlyPageImages } from '../src/formats/pdf-structure'

const treeOf = (...statuses: PageStatus[]) =>
  ({ pages: statuses.map((status, i) => ({ page: i + 1, status })) }) as DocumentTree

describe('onlyPageImages', () => {
  it('leaves missing and contents pages out of the question', () => {
    expect(onlyPageImages(treeOf('scanned', 'degraded'))).toBe(true)
    expect(onlyPageImages(treeOf('scanned', 'lost'))).toBe(true)
    expect(onlyPageImages(treeOf('toc', 'scanned', 'scanned'))).toBe(true)
  })

  it('says no as soon as a page holds text, or when no page is left', () => {
    expect(onlyPageImages(treeOf('toc', 'scanned', 'text'))).toBe(false)
    expect(onlyPageImages(treeOf('toc'))).toBe(false)
  })
})
