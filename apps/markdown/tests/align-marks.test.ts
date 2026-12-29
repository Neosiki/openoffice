import { createElement, createRef } from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import type { AlignMark } from '@genoffice/project-store/align-marks'
import { buildExtensions } from '../src/renderer/editor/extensions'
import { runOps } from '../src/renderer/editor/ops'
import { aiMarks, clearAiHighlights } from '../src/renderer/editor/aiHighlight'
import { showAlignMarks } from '../src/renderer/editor/alignMarks'
import { buildPrintHtml } from '../src/renderer/export/printHtml'
import { PlainTextEditor, type PlainTextEditorHandle } from '../src/renderer/source/PlainTextEditor'

vi.mock('katex/dist/katex.min.css?inline', () => ({ default: '' }))
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/**
 * The places an alignment changed, marked in the document that was opened: in the block
 * editor beside the marks of the AI's changes, and in the source of a text file. They are
 * on the screen only.
 */

const NOW = 'March 21, 2027'
const mark = (before: string, after: string, now = NOW): AlignMark => ({ now, before, after })

const editors: Editor[] = []
const roots: Root[] = []
afterEach(() => {
  for (const e of editors.splice(0)) e.destroy()
  for (const root of roots.splice(0)) act(() => root.unmount())
})

function createEditor(md: string): Editor {
  const editor = new Editor({
    extensions: buildExtensions({
      slashController: { onOpen() {}, onUpdate() {}, onKeyDown: () => false, onClose() {} },
      slashItems: () => [],
    }),
    content: '',
  })
  editor.chain().setMeta('addToHistory', false).setContent(md, { contentType: 'markdown' }).run()
  editors.push(editor)
  return editor
}

const marked = (root: Element) =>
  [...root.querySelectorAll('.ai-changed-mark')].map((el) => el.textContent)

const MD = [
  '# March 21, 2027 outing',
  '',
  '1. Meet **March 21, 2027** at nine',
  '2. Read [the plan](https://example.org/outing-plan) by March 21, 2027.',
  '',
  '| When | Who |',
  '| --- | --- |',
  '| March 21, 2027 | all |',
  '',
  'The last one was on March 21, 2027 too.',
].join('\n')
const MARKS = [
  mark('', 'outing'),
  mark('1Meet', 'atnine'),
  mark('exampleorgoutingplanby', ''),
  mark('', 'all'),
]

describe('the places an alignment changed in a Markdown document', () => {
  it('are marked where they are, and nowhere else', () => {
    const editor = createEditor(MD)
    showAlignMarks(editor, MARKS)
    expect(marked(editor.view.dom)).toEqual([NOW, NOW, NOW, NOW])
    expect(
      [...editor.view.dom.querySelectorAll('.ai-changed-mark')].map(
        (el) => el.closest('h1, li, td, p')!.tagName + ':' + el.parentElement!.tagName,
      ),
    ).toEqual(['H1:H1', 'P:STRONG', 'P:P', 'P:P'])
    expect(marked(editor.view.dom.lastElementChild!)).toEqual([])
  })

  it('go when they are no longer told, and are not those of the AI', () => {
    const editor = createEditor(MD)
    showAlignMarks(editor, MARKS)
    expect(aiMarks(editor.state)).toEqual({ shown: false, blocks: 0, unmarked: false })
    runOps(editor, [{ op: 'replaceText', target: { start: 0 }, find: 'outing', replace: 'trip' }], {
      source: 'ai',
    })
    expect(marked(editor.view.dom)).toEqual([NOW, 'trip', NOW, NOW, NOW])
    // the panel going away with AI turned off takes the AI's marks only
    clearAiHighlights(editor)
    expect(marked(editor.view.dom)).toEqual([NOW, NOW, NOW, NOW])
    showAlignMarks(editor, MARKS.slice(1, 2))
    expect(marked(editor.view.dom)).toEqual([NOW])
    showAlignMarks(editor, [])
    expect(marked(editor.view.dom)).toEqual([])
  })

  it('change neither the document, its Markdown nor the undo history', () => {
    const editor = createEditor(MD)
    const markdown = editor.getMarkdown()
    const doc = editor.state.doc
    const updated = vi.fn()
    editor.on('update', updated)
    showAlignMarks(editor, MARKS)
    expect(updated).not.toHaveBeenCalled()
    expect(editor.state.doc).toBe(doc)
    expect(editor.can().undo()).toBe(false)
    expect(editor.getMarkdown()).toBe(markdown)
    expect(editor.getHTML()).not.toContain('ai-changed')
  })

  it('are not in what is printed, exported or copied', () => {
    const editor = createEditor(MD)
    const plain = buildPrintHtml(editor.view.dom, 'note')
    const slice = editor.state.doc.slice(0, editor.state.doc.content.size)
    const copied = editor.view.serializeForClipboard(slice).dom.innerHTML
    showAlignMarks(editor, MARKS)
    expect(buildPrintHtml(editor.view.dom, 'note')).not.toContain('ai-changed')
    expect(textOf(buildPrintHtml(editor.view.dom, 'note'))).toBe(textOf(plain))
    expect(editor.view.serializeForClipboard(slice).dom.innerHTML).toBe(copied)
  })
})

const textOf = (html: string) => new DOMParser().parseFromString(html, 'text/html').body.textContent

describe('the places an alignment changed in a text file', () => {
  const TEXT = 'Outing\n\nThe day is March 21, 2027 at nine.\nBefore: March 21, 2027\n'

  function open() {
    const host = document.createElement('div')
    const root = createRoot(host)
    roots.push(root)
    const ref = createRef<PlainTextEditorHandle>()
    const onChange = vi.fn()
    act(() =>
      root.render(
        createElement(PlainTextEditor, {
          ref,
          initialText: TEXT,
          mode: 'plain',
          spellcheck: false,
          onChange,
        }),
      ),
    )
    return { host, editor: ref.current!, onChange }
  }

  it('are marked in the source, with no edit and no undo step', () => {
    const { host, editor, onChange } = open()
    editor.showAlignMarks([mark('Thedayis', 'atnine')])
    expect(marked(host)).toEqual([NOW])
    expect(host.querySelector('.ai-changed-mark')!.parentElement!.textContent).toContain('The day')
    expect(onChange).not.toHaveBeenCalled()
    expect(editor.canUndo()).toBe(false)
    editor.showAlignMarks([])
    expect(marked(host)).toEqual([])
    editor.showAlignMarks([mark('Before', '')])
    expect(host.querySelector('.ai-changed-mark')!.parentElement!.textContent).toContain('Before')
  })
})

describe('the Markdown editor', () => {
  it('asks for them once the document is on the screen, on either surface', () => {
    const app = readFileSync(join(__dirname, '../src/renderer/App.tsx'), 'utf8').replace(
      /\s+/g,
      ' ',
    )
    expect(app).toContain("useAlignMarks(status === 'ready' ? textMode : null, (marks) => {")
  })
})
