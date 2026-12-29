// What several hooks add to the PDF Workspace, joined into one.
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { joinPdfChrome } from '../src/renderer/editors/pdf/edit/joinChrome'
import type { PdfWorkspaceChrome } from '../src/renderer/editors/pdf/view'
import type { PdfPageOverlayContext } from '../src/renderer/editors/pdf/view/PdfViewer'

const row = (id: string) => ({ id, label: id, onPress: () => {} })
const page = { pageIndex: 0 } as PdfPageOverlayContext

describe('joinPdfChrome', () => {
  it('gives back what one part has', () => {
    const base: PdfWorkspaceChrome = {
      moreItems: [row('a')],
      showDefaultEditToolbar: false,
      hiddenAnnotIds: new Map([[0, ['x']]]),
      keepPage: 0,
    }
    const joined = joinPdfChrome(base, {})
    expect(joined.moreItems).toBe(base.moreItems)
    expect(joined.hiddenAnnotIds).toBe(base.hiddenAnnotIds)
    expect(joined.showDefaultEditToolbar).toBe(false)
    expect(joined.keepPage).toBe(0)
    expect(joinPdfChrome({}, {}).showDefaultEditToolbar).toBeUndefined()
  })

  it('puts rows and buttons one after the other', () => {
    const joined = joinPdfChrome(
      { moreItems: [row('a')], viewTools: [row('eye')] },
      { moreItems: [row('b'), row('c')] },
      { viewTools: [row('mark')] },
    )
    expect(joined.moreItems!.map(({ id }) => id)).toEqual(['a', 'b', 'c'])
    expect(joined.viewTools!.map(({ id }) => id)).toEqual(['eye', 'mark'])
  })

  it('draws every layer and every sheet', () => {
    const joined = joinPdfChrome(
      { stageExtras: <i>1</i>, renderPageOverlay: (p) => <b>{p.pageIndex}</b> },
      { stageExtras: false },
      { stageExtras: <i>2</i>, renderPageOverlay: () => <u>u</u> },
    )
    expect(renderToStaticMarkup(<>{joined.stageExtras}</>)).toBe('<i>1</i><i>2</i>')
    expect(renderToStaticMarkup(<>{joined.renderPageOverlay!(page)}</>)).toBe('<b>0</b><u>u</u>')
  })

  it('shows the first bottom bar only', () => {
    const joined = joinPdfChrome(
      { bottomBar: null },
      { bottomBar: 'first' },
      { bottomBar: 'second' },
    )
    expect(joined.bottomBar).toBe('first')
  })

  it('adds up the annotations to hide, the same map for the same parts', () => {
    const a = new Map([[0, ['x', 'y']]])
    const b = new Map([
      [0, ['y', 'z']],
      [3, ['w']],
    ])
    const { hiddenAnnotIds } = joinPdfChrome({ hiddenAnnotIds: a }, { hiddenAnnotIds: b })
    expect([...hiddenAnnotIds!]).toEqual([
      [0, ['x', 'y', 'z']],
      [3, ['w']],
    ])
    expect(joinPdfChrome({ hiddenAnnotIds: a }, { hiddenAnnotIds: b }).hiddenAnnotIds).toBe(
      hiddenAnnotIds,
    )
    expect(a.get(0)).toEqual(['x', 'y'])
  })

  it('fills in the text selection field by field', () => {
    const own = () => {}
    const other = () => {}
    const full = { enabled: false, modeKey: 'm', onNoTextAtHold: undefined }
    expect(
      joinPdfChrome({ textSelection: full }, { textSelection: { onNoTextAtHold: other } })
        .textSelection,
    ).toEqual({ enabled: false, modeKey: 'm', onNoTextAtHold: other })
    expect(
      joinPdfChrome(
        { textSelection: { onNoTextAtHold: own } },
        { textSelection: { enabled: true, onNoTextAtHold: other } },
      ).textSelection,
    ).toEqual({ enabled: true, onNoTextAtHold: own })
  })
})
