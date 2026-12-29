import type { RenderNode } from '@genoffice/pptx-render'
import { describe, expect, it } from 'vitest'
import {
  contextElementTypeForNode,
  contextTabsFor,
  contextualTabFor,
} from '../src/renderer/components/context-tabs'

describe('slides contextual ribbon tabs', () => {
  it('offers every selection type its own contextual tabs', () => {
    expect(contextTabsFor('picture')).toEqual(['pictureFormat'])
    expect(contextTabsFor('shape')).toEqual(['shapeFormat'])
    expect(contextTabsFor('textShape')).toEqual(['shapeFormat'])
    expect(contextTabsFor('table')).toEqual(['tableDesign', 'tableLayout'])
    expect(contextTabsFor('chart')).toEqual(['chartDesign'])
    expect(contextTabsFor('picture', 'media')).toEqual(['pictureFormat', 'playback'])
    // PowerPoint has SmartArt Design before Format
    expect(contextTabsFor('textShape', 'diagram')).toEqual(['smartArtDesign', 'shapeFormat'])
  })

  it('keeps picture-format for mixed selections so outline stays available', () => {
    expect(contextTabsFor('mixed')).toEqual(['pictureFormat'])
  })

  it('distinguishes text-bearing shapes and groups from ordinary shapes', () => {
    const visibleText = {
      lines: [{ runs: [{ text: 'Title' }] }],
    }
    const textShape = { type: 'shape', text: visibleText } as unknown as RenderNode
    const emptyTextShape = { type: 'shape', text: { lines: [] } } as unknown as RenderNode
    const plainText = { type: 'text', text: visibleText } as unknown as RenderNode
    const textGroup = { type: 'group', children: [plainText] } as unknown as RenderNode

    expect(contextElementTypeForNode(textShape)).toBe('textShape')
    expect(contextElementTypeForNode(emptyTextShape)).toBe('shape')
    expect(contextElementTypeForNode(textGroup)).toBe('textShape')
  })

  it('does not offer a contextual tab without a supported selection, and hands out one list each', () => {
    expect(contextTabsFor(null)).toEqual([])
    expect(contextTabsFor(null)).toBe(contextTabsFor(undefined))
    expect(contextTabsFor('table')).toBe(contextTabsFor('table'))
    expect(contextTabsFor('shape', 'diagram')).toBe(contextTabsFor('textShape', 'diagram'))
  })

  it('maps a node straight to the tab a double-click opens', () => {
    const node = (n: object) => n as unknown as RenderNode
    expect(contextualTabFor(node({ type: 'picture' }))).toBe('pictureFormat')
    expect(contextualTabFor(node({ type: 'picture', media: 'video' }))).toBe('pictureFormat')
    expect(contextualTabFor(node({ type: 'chart' }))).toBe('chartDesign')
    expect(contextualTabFor(node({ type: 'table' }))).toBe('tableDesign')
    expect(contextualTabFor(node({ type: 'shape', line: {} }))).toBe('shapeFormat')
    expect(contextualTabFor(node({ type: 'group', children: [] }))).toBe('shapeFormat')
    expect(contextualTabFor(node({ type: 'placeholder-chip' }))).toBeNull()
  })
})
