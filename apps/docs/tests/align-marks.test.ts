/**
 * The places an alignment changed, marked in the document that was opened: the
 * `aiChanged` attr of their paragraphs. Like the marks of an AI's change they are on
 * the screen only: no edit, no undo step, and the same saved file, copy and AI text.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Editor } from '@tiptap/core'
import { undoDepth } from '@tiptap/pm/history'
import type { Transaction } from '@tiptap/pm/state'
import { parseDocx, saveDocx } from '@genoffice/docx-engine'
import type { AlignMark } from '@genoffice/project-store/align-marks'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { showAlignMarks } from '../src/renderer/ai/align-marks'
import { buildDocContext } from '../src/renderer/ai/protocol'
import {
  clearAiMarksTransaction,
  countAiMarkedBlocks,
  isAiMarksClear,
  sliceWithoutAiMarks,
} from '../src/renderer/ai/run-changes'
import { executeTool, markDocSeen } from '../src/renderer/ai/tools'
import { blocksToPmDoc, pmDocToSavePlan, type PmNode } from '../src/renderer/editor/convert'
import { editorExtensions } from '../src/renderer/editor/extensions'

const p = (text: string) => `<w:p><w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`
const BODY =
  p('Spring outing plan') +
  p('The outing is on March 21, 2027 at the lake.') +
  '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>March 21, 2027</w:t></w:r></w:p>' +
  '<w:p><w:r><w:t xml:space="preserve">Bus leaves </w:t></w:r><w:del w:id="1" w:author="a"><w:r><w:delText xml:space="preserve">early </w:delText></w:r></w:del>' +
  '<w:r><w:t xml:space="preserve">on March 21, 2027.</w:t></w:r></w:p>' +
  '<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="4000"/><w:gridCol w:w="4000"/></w:tblGrid>' +
  `<w:tr><w:tc><w:tcPr/>${p('Date')}</w:tc><w:tc><w:tcPr/>${p('Sunday, March 21, 2027')}</w:tc></w:tr>` +
  `<w:tr><w:tc><w:tcPr/>${p('Signed')}</w:tc><w:tc><w:tcPr/>${p('March 21, 2027')}</w:tc></w:tr></w:tbl>` +
  p('An earlier outing was on March 21, 2027 too.')

const NOW = 'March 21, 2027'
const MARKS: AlignMark[] = [
  { now: NOW, before: 'Theoutingison', after: 'atthelake' },
  { now: NOW, before: 'Busleaveson', after: '' },
  { now: NOW, before: 'Sunday', after: '' },
]

beforeEach(() => {
  vi.useFakeTimers({ now: Date.UTC(2027, 2, 1), toFake: ['Date'] })
})
afterEach(() => {
  vi.useRealTimers()
})

async function open() {
  const parsed = await parseDocx(await buildDocx({ bodyXml: BODY }))
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: blocksToPmDoc(parsed.blocks) as never,
    editorProps: { transformCopied: sliceWithoutAiMarks },
  })
  const save = () =>
    saveDocx(parsed, pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks).saveBlocks)
  return { editor, parsed, save }
}

const markedTexts = (editor: Editor) =>
  [...editor.view.dom.querySelectorAll('.ai-changed')].map((el) => el.textContent)
const type = (editor: Editor, text: string) =>
  editor.view.dispatch(editor.state.tr.insertText(text, 1))

describe('the places an alignment changed in a Word document', () => {
  it('are marked where they are, in cells too, and nowhere else', async () => {
    const { editor } = await open()
    showAlignMarks(editor, MARKS)
    expect(markedTexts(editor)).toEqual([
      'The outing is on March 21, 2027 at the lake.',
      'Bus leaves early on March 21, 2027.',
      'Sunday, March 21, 2027',
    ])
    editor.destroy()
  })

  it('has nothing to do when none is told or found', async () => {
    const { editor } = await open()
    const seen = vi.fn()
    editor.on('transaction', seen)
    showAlignMarks(editor, [])
    showAlignMarks(editor, [{ now: 'May 5', before: 'on', after: '' }])
    expect(seen).not.toHaveBeenCalled()
    editor.destroy()
  })

  it('go when they are no longer told, one by one', async () => {
    const { editor } = await open()
    showAlignMarks(editor, MARKS)
    showAlignMarks(editor, MARKS.slice(2))
    expect(markedTexts(editor)).toEqual(['Sunday, March 21, 2027'])
    showAlignMarks(editor, [])
    expect(countAiMarkedBlocks(editor.state.doc)).toBe(0)
    showAlignMarks(editor, MARKS)
    expect(markedTexts(editor)).toHaveLength(3)
    // what the AI panel does with a new request finds them like the AI's own
    editor.view.dispatch(clearAiMarksTransaction(editor.view.state)!)
    expect(markedTexts(editor)).toEqual([])
    editor.destroy()
  })

  it('are no edit and no undo step, and undo works across them', async () => {
    const { editor } = await open()
    const seen: Transaction[] = []
    editor.on('update', ({ transaction }) => seen.push(transaction))
    showAlignMarks(editor, MARKS)
    expect(undoDepth(editor.state)).toBe(0)
    // the app counts no update as an edit that says it is about the marks
    expect(seen.map(isAiMarksClear)).toEqual([true])
    type(editor, 'x')
    expect(undoDepth(editor.state)).toBe(1)
    showAlignMarks(editor, [])
    editor.commands.undo()
    expect(editor.state.doc.firstChild!.textContent).toBe('Spring outing plan')
    expect(undoDepth(editor.state)).toBe(0)
    expect(markedTexts(editor)).toEqual([])
    editor.destroy()
  })

  it('do not look like an edit to an AI that read the document before', async () => {
    const { editor } = await open()
    markDocSeen(editor)
    showAlignMarks(editor, MARKS)
    const write = await executeTool(
      editor,
      { id: '1', name: 'insert_content', input: { afterBlockIndex: 0, html: '<p>New</p>' } },
      { bullet: null, ordered: null },
    )
    expect(write.output).toContain('Inserted 1 block')
    editor.destroy()
  })

  it('leave the saved bytes as they are, with and without an edit', async () => {
    const marked = await open()
    const plain = await open()
    showAlignMarks(marked.editor, MARKS)
    expect(await marked.save()).toEqual(await plain.save())
    for (const { editor } of [marked, plain]) {
      type(editor, 'Our ')
      let cell = -1
      editor.state.doc.descendants((node, pos) => {
        if (node.isTextblock && node.textContent.startsWith('Sunday')) cell = pos + 1
      })
      editor.view.dispatch(editor.state.tr.insertText('On ', cell))
    }
    expect(markedTexts(marked.editor)).toHaveLength(3)
    expect(await marked.save()).toEqual(await plain.save())
    marked.editor.destroy()
    plain.editor.destroy()
  })

  it('are not in what is copied or told to an AI', async () => {
    const marked = await open()
    const plain = await open()
    showAlignMarks(marked.editor, MARKS)
    const copied = ({ editor }: typeof marked) =>
      editor.view.serializeForClipboard(editor.state.doc.slice(0, editor.state.doc.content.size))
        .dom.innerHTML
    expect(copied(marked)).toBe(copied(plain))
    marked.editor.commands.selectAll()
    plain.editor.commands.selectAll()
    expect(buildDocContext(marked.editor)).toBe(buildDocContext(plain.editor))
    marked.editor.destroy()
    plain.editor.destroy()
  })

  it('are asked for once the document is there to its end, with AI on or off', () => {
    const app = readFileSync(join(__dirname, '../src/renderer/App.tsx'), 'utf8').replace(
      /\s+/g,
      ' ',
    )
    expect(app).toContain(
      'useAlignMarks(editor && doc && !docLoading ? aiPanelKey : null, (marks) => {',
    )
  })
})
