import { act, createElement, createRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AlignMark } from '@genoffice/project-store/align-marks'
import { changedElements } from '../src/renderer/ai/change-marks'
import { alignedSourceRanges } from '../src/renderer/document/align-marks'
import { buildParseMap } from '../src/renderer/document/parse-map'
import { SourceEditor, type SourceEditorHandle } from '../src/renderer/source/SourceEditor'

/**
 * The places an alignment changed, marked in the page that was opened: in the source and,
 * as boxes of the frame, in the preview. They are on the screen only.
 */

const PAGE = `<!doctype html>
<html><head><title>Outing</title><script>const day = 'March 21, 2027'</script></head>
<body>
  <h1>March 21, 2027 outing</h1>
  <p>We leave <b>March&nbsp;21</b>, 2027 at <a href="/plan">nine</a>.</p>
  <table><tr><td>Date</td><td>March 21, 2027</td></tr><tr><td>Signed</td><td>March 21, 2027</td></tr></table>
  <p>Food &amp; drinks by March 21, 2027</p>
  <p>The last one was on March 21, 2027 too.</p>
</body></html>`
const NOW = 'March 21, 2027'
const MARKS: AlignMark[] = [
  { now: NOW, before: '', after: 'outing' },
  { now: NOW, before: 'Weleave', after: 'atnine' },
  { now: NOW, before: 'Date', after: '' },
  { now: NOW, before: 'Fooddrinksby', after: '' },
]
const map = buildParseMap(PAGE, 1, null)

describe('where an alignment changed a page', () => {
  it('is found in its source, across tags and entities, and never in a script', () => {
    const ranges = alignedSourceRanges(map, PAGE, MARKS)
    expect(ranges.map(([from, to]) => PAGE.slice(from, to))).toEqual([
      NOW,
      'March&nbsp;21</b>, 2027',
      NOW,
      NOW,
    ])
    expect(ranges.map(([from]) => PAGE.lastIndexOf('\n', from))).toEqual(
      ['<h1>', '<p>We', '<table>', '<p>Food'].map((tag) =>
        PAGE.lastIndexOf('\n', PAGE.indexOf(tag)),
      ),
    )
    expect(alignedSourceRanges(map, PAGE, [])).toEqual([])
  })

  it('is marked in the preview at the elements that hold it', () => {
    const { sids } = changedElements(map, PAGE, alignedSourceRanges(map, PAGE, MARKS))
    expect(sids.map((sid) => map.bySid.get(sid)!.tag).sort()).toEqual(['h1', 'p', 'p', 'td'])
  })
})

describe('the source pane', () => {
  let root: Root
  let host: HTMLElement
  let editor: SourceEditorHandle
  const onChange = vi.fn()

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    onChange.mockClear()
    host = document.createElement('div')
    root = createRoot(host)
    const ref = createRef<SourceEditorHandle>()
    act(() =>
      root.render(
        createElement(SourceEditor, { ref, initialText: PAGE, onChange, onCursor: () => {} }),
      ),
    )
    editor = ref.current!
  })
  afterEach(() => {
    act(() => root.unmount())
    vi.unstubAllGlobals()
  })
  const marked = () =>
    [...host.querySelectorAll('.ai-changed-mark')].map((el) => el.textContent).join('|')

  it('shows them apart from those of the AI, with no edit and no undo step', () => {
    editor.markAligned(alignedSourceRanges(map, PAGE, MARKS.slice(0, 1)))
    expect(marked()).toBe(NOW)
    expect(editor.alignedRanges()).toHaveLength(1)
    // the card of an AI run counts its own marks only
    expect(editor.aiRanges()).toEqual([])
    expect(onChange).not.toHaveBeenCalled()
    expect(editor.canUndo()).toBe(false)

    const at = PAGE.indexOf('Food')
    editor.applyPatches([{ from: at, to: at + 4, text: 'Lunch' }], true)
    expect(marked()).toBe(`${NOW}|Lunch`)
    editor.clearHighlights()
    expect(marked()).toBe(NOW)
    editor.markAligned([])
    expect(marked()).toBe('')
    expect(editor.alignedRanges()).toEqual([])
  })
})

describe('the HTML editor', () => {
  it('asks for them once the page is open, and shows them in both panes', () => {
    const app = readFileSync(join(__dirname, '../src/renderer/App.tsx'), 'utf8').replace(
      /\s+/g,
      ' ',
    )
    expect(app).toContain("useAlignMarks(status === 'ready' ? status : null, (marks) => {")
    expect(app).toContain('[...(source?.aiRanges() ?? []), ...(source?.alignedRanges() ?? [])]')
  })
})
