import { describe, expect, it } from 'vitest'

import { presetPath } from '../../../packages/pptx-render/src/preset-geometry'
import { SHAPE_GALLERY_GROUPS } from '../../../packages/ui/src/shape-gallery'
import { ADDABLE_SHAPE_TYPES } from '@genoffice/xlsx-gateway/shared/shape-types'

// The ribbon gallery (ExcelShell's SHEET_SHAPE_GROUPS) is the shared groups minus Lines
const galleryPrsts = SHAPE_GALLERY_GROUPS.filter(
  (group) => group.groupKey !== 'ribbonShapeGroupLines',
).flatMap((group) => group.shapes.map((shape) => shape.prst))

describe('shape gallery', () => {
  it('every gallery prst is saveable (in ADDABLE_SHAPE_TYPES)', () => {
    const addable = new Set<string>(ADDABLE_SHAPE_TYPES)
    expect(galleryPrsts.filter((prst) => !addable.has(prst))).toEqual([])
  })

  it('every gallery prst has render geometry (no fallback chips)', () => {
    expect(galleryPrsts.filter((prst) => !presetPath(prst, 100, 100))).toEqual([])
  })

  it('has no duplicate prsts', () => {
    expect(new Set(galleryPrsts).size).toBe(galleryPrsts.length)
  })
})
