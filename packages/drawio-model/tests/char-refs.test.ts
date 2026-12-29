import { describe, expect, it } from 'vitest'
import { htmlLabelToText, readDiagramTable } from '../src/index'
import { model, mxfile, open, page, vertex } from './helpers'

describe('a character reference that names no character', () => {
  it('does not keep the AI and the search index from reading the diagram', () => {
    const cells = vertex(
      'a',
      'Order &amp;#9999999999; &amp;#xD800; &amp;#65;',
      'html=1;',
      '0,0,9,9',
    )
    const read = readDiagramTable(open(mxfile(page('p', 'Page', model(cells)))).state)
    expect('page' in read && read.page.shapes[0]!.label).toBe('Order \ufffd \ufffd A')
  })

  it('reads as a replacement character, as in a browser', () => {
    expect(htmlLabelToText('<b>a</b>&#9999999999;&#xFFFFFFFF;&#x1F600;')).toBe('a\ufffd\ufffd😀')
  })
})
