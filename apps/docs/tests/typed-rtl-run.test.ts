import { Editor } from '@tiptap/core'
import { undo } from '@tiptap/pm/history'
import { buildBlankDocx, parseDocx, saveDocx, type Run } from '@genoffice/docx-engine'
import JSZip from 'jszip'
import { afterEach, describe, expect, it } from 'vitest'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { blocksToPmDoc, pmDocToSavePlan, type PmNode } from '../src/renderer/editor/convert'
import { rtlParagraphSides, setParagraphDirection } from '../src/renderer/editor/direction'
import { editorExtensions } from '../src/renderer/editor/extensions'

// Hebrew typed into the editor used to carry no w:rtl. Word 16 lays such text out
// as one left-to-right item inside the RTL paragraph, and so does the canvas: the
// closing period of the sentence stood at its right end (#1156).
const HELLO = 'שלום'
const WORLD = 'עולם'

let editor: Editor
afterEach(() => editor?.destroy())

function open(content: unknown = { type: 'doc', content: [{ type: 'docParagraph' }] }): Editor {
  editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: content as never,
  })
  editor.commands.setTextSelection(editor.state.doc.content.size - 1)
  return editor
}

/** One transaction per character, as the keyboard makes them. */
function type(text: string): void {
  for (const ch of text) editor.view.dispatch(editor.state.tr.insertText(ch))
}

/** The text of the first paragraph with its rtl runs in brackets. */
function runs(index = 0): string {
  let out = ''
  editor.state.doc.child(index).descendants((node) => {
    if (!node.isText) return
    out += node.marks.some((m) => m.attrs.rtl === true) ? `<${node.text}>` : node.text
  })
  return out.replaceAll('><', '')
}

const wrapped = () => editor.view.dom.querySelector('.doc-ltr-runs') !== null

describe('rtlParagraphSides', () => {
  const sides = (text: string) =>
    rtlParagraphSides([...text])
      .map((side) => (side === 'rtl' ? 'R' : 'L'))
      .join('')

  it('gives neutrals to the paragraph unless both neighbours are Latin', () => {
    expect(sides('א. b c.')).toBe('RRRLLLR')
    expect(sides('"א" ab')).toBe('RRRRLL')
  })

  it('keeps digits with the Latin word before them only', () => {
    expect(sides('א 12.')).toBe('RRRRR')
    expect(sides('a 12.')).toBe('LLLLR')
  })

  it('gives a bracket pair one side', () => {
    expect(sides('א (b)')).toBe('RRRLR')
    expect(sides('a (b).')).toBe('LLLLLR')
    expect(sides('a (א)')).toBe('LRRRR')
  })
})

describe('text typed into an RTL paragraph', () => {
  it('is an rtl run with its closing period, so the line keeps its RTL base', () => {
    open()
    type(`${HELLO} ${WORLD}.`)
    expect(editor.state.doc.child(0).attrs.bidi).toBe(true)
    expect(runs()).toBe(`<${HELLO} ${WORLD}.>`)
    expect(wrapped()).toBe(false)
  })

  it('takes in the neutrals typed before the first letter', () => {
    open()
    type(`(${HELLO}).`)
    expect(runs()).toBe(`<(${HELLO}).>`)
  })

  it('leaves a Latin phrase out of it, spaces included', () => {
    open()
    type(`${HELLO} open source.`)
    expect(runs()).toBe(`<${HELLO} >open source<.>`)
    type(` ${WORLD}`)
    expect(runs()).toBe(`<${HELLO} >open source<. ${WORLD}>`)
  })

  it('works for Arabic and for pasted text', () => {
    open()
    editor.view.dispatch(editor.state.tr.insertText('مرحبا بالعالم.'))
    expect(runs()).toBe('<مرحبا بالعالم.>')
  })

  it('marks a long paste in a few steps', () => {
    open()
    let steps = 0
    editor.on('transaction', ({ appendedTransactions }) => {
      for (const tr of appendedTransactions) steps += tr.steps.length
    })
    editor.view.dispatch(editor.state.tr.insertText(`${HELLO} abc. `.repeat(500)))
    expect(runs().startsWith(`<${HELLO} >abc<. ${HELLO} >abc`)).toBe(true)
    expect(steps).toBeLessThan(1_100)
  })

  it('follows the paragraph when it is turned by hand', () => {
    open()
    type(`abc ${HELLO}`)
    expect(runs()).toBe(`abc ${HELLO}`)
    setParagraphDirection(editor, 'rtl')
    expect(runs()).toBe(`abc< ${HELLO}>`)
  })

  it('leaves Latin and left-to-right paragraphs alone', () => {
    open()
    type(`Hello ${HELLO}.`)
    expect(runs()).toBe(`Hello ${HELLO}.`)

    open({ type: 'doc', content: [{ type: 'docParagraph', attrs: { bidi: true } }] })
    setParagraphDirection(editor, 'rtl')
    type('123.')
    expect(runs()).toBe('123.')
  })

  it('does not reorder a file run that carries no w:rtl until RTL text is typed there', () => {
    open({
      type: 'doc',
      content: [
        {
          type: 'docParagraph',
          attrs: { bidi: true },
          content: [{ type: 'text', text: `${HELLO} (LATIN)` }],
        },
      ],
    })
    type(' x')
    expect(runs()).toBe(`${HELLO} (LATIN) x`)
    expect(wrapped()).toBe(true)
  })

  it('does not carry over to the Latin paragraph typed after it', () => {
    open()
    type(`${HELLO}.`)
    const carried = editor.state.doc.child(0).lastChild!.marks
    editor.commands.splitBlock()
    editor.view.dispatch(editor.state.tr.setStoredMarks(carried))
    type('1. Hello world.')
    expect(editor.state.doc.child(1).attrs.bidi).toBe(false)
    expect(runs(1)).toBe('1. Hello world.')
  })

  it('keeps a phrase whole when typing goes on in an rtl run of an LTR paragraph', () => {
    const marks = [{ type: 'docTextStyle', attrs: { rtl: true, cs: true } }]
    open({
      type: 'doc',
      content: [
        {
          type: 'docParagraph',
          content: [
            { type: 'text', text: 'see ' },
            { type: 'text', text: HELLO, marks },
          ],
        },
      ],
    })
    type(` ${WORLD} ok`)
    expect(runs()).toBe(`see <${HELLO} ${WORLD} >ok`)
  })

  it('takes a line drawn as one LTR item back to its RTL base', () => {
    open({
      type: 'doc',
      content: [
        {
          type: 'docParagraph',
          attrs: { bidi: true },
          content: [{ type: 'text', text: `${HELLO}.` }],
        },
      ],
    })
    // styles.css drops the isolation of a wrapper that holds an rtl run
    const released = () => editor.view.dom.querySelector('.doc-ltr-runs [data-rtl]') !== null
    expect(wrapped()).toBe(true)
    expect(released()).toBe(false)
    type(` ${WORLD}.`)
    expect(released()).toBe(true)
  })

  it('keeps the rest of the formatting of the run', () => {
    open({
      type: 'doc',
      content: [
        {
          type: 'docParagraph',
          content: [
            {
              type: 'text',
              text: '1',
              marks: [{ type: 'docTextStyle', attrs: { sizeHalfPoints: 40, color: 'FF0000' } }],
            },
          ],
        },
      ],
    })
    type(HELLO)
    const attrs = editor.state.doc.child(0).lastChild!.marks[0]!.attrs
    expect(attrs).toMatchObject({ sizeHalfPoints: 40, color: 'FF0000', rtl: true, cs: true })
  })

  it('is undone together with the typing', () => {
    open()
    type(HELLO)
    while (undo(editor.state, editor.view.dispatch)) {
      /* back to the start */
    }
    expect(editor.state.doc.textContent).toBe('')
    expect(editor.state.doc.child(0).attrs.bidi).toBe(false)
  })

  it('is not recorded as a format change while changes are tracked', () => {
    open()
    const track = (editor.storage as unknown as Record<string, { enabled?: boolean }>).trackChanges
    expect(track).toBeTruthy()
    track!.enabled = true
    type(`${HELLO}.`)
    const names = new Set<string>()
    editor.state.doc.descendants((node) => node.marks.forEach((m) => names.add(m.type.name)))
    expect(runs()).toBe(`<${HELLO}.>`)
    expect(names.has('ins')).toBe(true)
    expect(names.has('rprChange')).toBe(false)
  })

  it('waits for an IME composition to end', () => {
    open()
    type(`${HELLO} `)
    editor.view.dispatch(editor.state.tr.insertText('한').setMeta('composition', 1))
    expect(runs()).toBe(`<${HELLO} 한>`)
    // the transaction scriptFonts sends after compositionend
    editor.view.dispatch(editor.state.tr)
    expect(runs()).toBe(`<${HELLO} >한`)
  })
})

// Phone keyboards compose every word and Korean is always composed. The first letter
// then came in while the paragraph could not be turned, and later ones no longer count.
describe('a paragraph whose first letter is composed by an IME', () => {
  const composing = (on: boolean) => {
    ;(editor.view as unknown as { input: { composing: boolean } }).input.composing = on
  }
  const compose = (text: string, from = editor.state.selection.from) => {
    composing(true)
    editor.view.dispatch(
      editor.state.tr.insertText(text, from, editor.state.selection.from).setMeta('composition', 1),
    )
  }
  /** The transaction scriptFonts sends after compositionend. */
  const end = () => {
    composing(false)
    editor.view.dispatch(editor.state.tr)
  }
  const bidi = (index = 0) => editor.state.doc.child(index).attrs.bidi

  it('turns right-to-left once the composition is over, with its period', () => {
    open()
    compose('ש')
    compose(HELLO, 1)
    expect(bidi()).toBe(false)
    end()
    expect(bidi()).toBe(true)
    type(` ${WORLD}.`)
    expect(runs()).toBe(`<${HELLO} ${WORLD}.>`)
  })

  it('turns back to left-to-right for Korean typed below a Hebrew paragraph', () => {
    open()
    type(`${HELLO}.`)
    editor.commands.splitBlock()
    expect(bidi(1)).toBe(true)
    compose('한')
    end()
    expect(bidi(0)).toBe(true)
    expect(bidi(1)).toBe(false)
  })

  it('leaves a paragraph that already had a letter alone', () => {
    open()
    type('a')
    compose(HELLO)
    end()
    expect(bidi()).toBe(false)
  })

  it('leaves the paragraph alone when the composition is cancelled or the choice was made', () => {
    open()
    compose(HELLO)
    editor.view.dispatch(editor.state.tr.delete(1, 1 + HELLO.length).setMeta('composition', 1))
    end()
    expect(bidi()).toBe(false)

    open()
    compose('한')
    setParagraphDirection(editor, 'rtl')
    end()
    expect(bidi()).toBe(true)
  })

  it('turns the right paragraph when another one above it goes away meanwhile', () => {
    open({
      type: 'doc',
      content: [
        { type: 'docParagraph', content: [{ type: 'text', text: 'abc' }] },
        { type: 'docParagraph' },
      ],
    })
    compose(HELLO)
    editor.view.dispatch(editor.state.tr.delete(0, 5).setMeta('composition', 1))
    end()
    expect(editor.state.doc.childCount).toBe(1)
    expect(bidi()).toBe(true)
  })

  it('is undone together with the typing', () => {
    open()
    compose(HELLO)
    end()
    while (undo(editor.state, editor.view.dispatch)) {
      /* back to the start */
    }
    expect(editor.state.doc.textContent).toBe('')
    expect(bidi()).toBe(false)
  })
})

describe('saving typed RTL text', () => {
  async function savedRuns(source: Uint8Array): Promise<Run[]> {
    const parsed = await parseDocx(source)
    open(blocksToPmDoc(parsed.blocks))
    type(`${HELLO} abc.`)
    const plan = pmDocToSavePlan(editor.state.doc.toJSON() as PmNode, parsed.blocks)
    const saved = await parseDocx(await saveDocx(parsed, plan.saveBlocks))
    const block = saved.blocks.find((b) => 'runs' in b && (b.runs as Run[]).length > 0)
    return (block as { runs: Run[] }).runs
  }

  it('writes w:rtl on the RTL runs only', async () => {
    const saved = await savedRuns(await buildBlankDocx())
    expect(saved.map((r) => [r.text, r.rtl ?? false])).toEqual([
      [`${HELLO} `, true],
      ['abc', false],
      ['.', true],
    ])
  })

  it('writes the size for complex scripts when the run it continues has none', async () => {
    const source = await buildDocx({
      bodyXml: '<w:p><w:r><w:rPr><w:sz w:val="40"/></w:rPr><w:t>1</w:t></w:r></w:p>',
    })
    const saved = await savedRuns(source)
    // an rtl run reads w:szCs alone, so a missing one would shrink the text in Word
    expect(saved.find((r) => r.text.includes(HELLO))).toMatchObject({
      rtl: true,
      sizeHalfPoints: 40,
    })
  })
})

// Word draws an rtl run in its w:cs face alone (Word 16: Courier New in the Latin
// slots of such a run is ignored)
describe('the font of typed RTL text', () => {
  const pick = (face: string) => {
    editor.commands.selectAll()
    editor.chain().setMark('docTextStyle', { fontAscii: face }).run()
  }
  const csFace = () => editor.state.doc.child(0).firstChild!.marks[0]!.attrs.csFont

  async function save(source: Uint8Array, edit: () => void) {
    const parsed = await parseDocx(source)
    open(blocksToPmDoc(parsed.blocks))
    edit()
    const plan = pmDocToSavePlan(editor.state.doc.toJSON() as PmNode, parsed.blocks)
    const bytes = await saveDocx(parsed, plan.saveBlocks)
    const xml = await (await JSZip.loadAsync(bytes)).file('word/document.xml')!.async('string')
    return { bytes, fonts: [...xml.matchAll(/<w:rFonts ([^>]*)\/>/g)].map((m) => m[1]) }
  }

  it('reaches the slot Word reads, when picked and when picked again after a reopen', async () => {
    const first = await save(await buildBlankDocx({ wordDefaults: true }), () => {
      type(`${HELLO}.`)
      pick('Courier New')
      expect(csFace()).toBe('Courier New')
    })
    expect(first.fonts).toEqual(['w:ascii="Courier New" w:hAnsi="Courier New" w:cs="Courier New"'])

    const second = await save(first.bytes, () => {
      pick('Tahoma')
      expect(csFace()).toBe('Tahoma')
    })
    expect(second.fonts).toHaveLength(1)
    expect(second.fonts[0]).toContain('w:cs="Tahoma"')
  })

  it('is the one the text was typed in', async () => {
    const { fonts } = await save(await buildBlankDocx(), () => {
      editor.commands.setMark('docTextStyle', { fontAscii: 'Tahoma' })
      type(`${HELLO} abc`)
    })
    expect(fonts).toEqual([
      'w:ascii="Tahoma" w:hAnsi="Tahoma" w:cs="Tahoma"',
      'w:ascii="Tahoma" w:hAnsi="Tahoma"',
    ])
  })

  it('stays the document default when none was picked', async () => {
    const { fonts } = await save(await buildBlankDocx({ wordDefaults: true }), () => type(HELLO))
    expect(fonts).toEqual([])
  })

  it("leaves a file run's own slots alone when only its text is edited", async () => {
    const run = (rPr: string, text: string) => `<w:r><w:rPr>${rPr}</w:rPr><w:t>${text}</w:t></w:r>`
    const source = await buildDocx({
      bodyXml:
        '<w:p><w:pPr><w:bidi/></w:pPr>' +
        run('<w:rFonts w:ascii="Tahoma" w:hAnsi="Tahoma"/><w:rtl/>', HELLO) +
        run('<w:rFonts w:ascii="Tahoma" w:hAnsi="Tahoma" w:cs="David"/><w:rtl/>', WORLD) +
        '</w:p>',
    })
    const { fonts } = await save(source, () => type(WORLD))
    expect(fonts).toEqual([
      'w:ascii="Tahoma" w:hAnsi="Tahoma"',
      'w:ascii="Tahoma" w:hAnsi="Tahoma" w:cs="David"',
    ])
  })
})
