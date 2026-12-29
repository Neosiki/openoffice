import type { Editor } from '@tiptap/core'
import * as engine from '@genoffice/docx-engine'
import { describe, expect, it, vi } from 'vitest'
import { pagePictureFinder } from '../src/renderer/editors/docx/editor/pagePictures'
import { docxSave } from '../src/renderer/editors/docx/save'
import { useDocxEditorFixtures } from './helpers/docxEditorFixtures'
import { NEW_PAGE, picture, pictureDocx, sectionEnd, words } from './helpers/docxPagePicture'

vi.mock('@genoffice/docx-engine', async (original) => ({ ...(await original<typeof engine>()) }))

const openFixture = useDocxEditorFixtures()
const open = async (...body: string[]) => {
  const fixture = await openFixture(await pictureDocx(...body))
  const page = fixture.element.querySelector<HTMLElement & { editor: Editor }>('.ProseMirror')!
  /** For each picture, whether it is shown as the page that it is. */
  const shown = () =>
    [...page.querySelectorAll('img')].map((img) => !!img.closest('.m-docx-page-picture'))
  return { ...fixture, tiptap: page.editor, shown }
}

describe('pictures of whole pages in the Word flow editor', () => {
  it('are found by having their page to themselves', async () => {
    const between = await open(words('One'), NEW_PAGE, picture(), NEW_PAGE, words('Two'))
    expect(between.shown()).toEqual([true])
    const all = await open(picture(), NEW_PAGE, picture())
    expect(all.shown()).toEqual([true, true])
    const sections = await open(
      words('One'),
      sectionEnd(800, 900),
      picture(),
      sectionEnd(800, 900),
      picture(),
    )
    expect(sections.shown()).toEqual([true, true])
  })

  it('are not backgrounds, small pictures or pictures with words beside them', async () => {
    expect((await open(picture(), words('Text over it'), NEW_PAGE)).shown()).toEqual([false])
    expect((await open(words('Text over it'), picture(), NEW_PAGE)).shown()).toEqual([false])
    expect((await open(NEW_PAGE, picture(0.5), NEW_PAGE)).shown()).toEqual([false])
    const beside = await open(NEW_PAGE, picture(1, 'Text over it'), NEW_PAGE)
    expect(beside.shown().some(Boolean)).toBe(false)
  })

  it('have the sections of the document read once, and only when there is such a picture', async () => {
    const read = vi.spyOn(engine, 'readSections')
    const typed = async (...body: string[]) => {
      const { tiptap, parsed } = await open(...body)
      read.mockClear()
      const find = pagePictureFinder(parsed)
      const found: number[] = []
      for (let i = 0; i < 3; i++) {
        tiptap.commands.insertContentAt(1, 'a')
        found.push(find(tiptap.state.doc).length)
      }
      return { found, times: read.mock.calls.length }
    }
    expect(await typed(words('One'))).toEqual({ found: [0, 0, 0], times: 0 })
    // the editor's own finder has read them when it was mounted
    const withPicture = await typed(words('One'), NEW_PAGE, picture())
    expect(withPicture).toEqual({ found: [1, 1, 1], times: 1 })
  })

  it('leave the file as it is, byte for byte', async () => {
    const { editor, originalBytes, shown } = await open(words('One'), NEW_PAGE, picture())
    expect(shown()).toEqual([true])
    expect(editor.isDirty()).toBe(false)
    const input = editor.getSaveInput()
    const saved = await docxSave.buildBytes(input, originalBytes)
    expect(Buffer.from(saved).equals(Buffer.from(originalBytes))).toBe(true)
  })

  it('are deleted and brought back, and follow what is written on their page', async () => {
    const { editor, tiptap, shown } = await open(words('One'), NEW_PAGE, picture())
    const at: number[] = []
    tiptap.state.doc.forEach((node, offset) => {
      if (node.type.name === 'docProtected') at.push(offset)
    })
    tiptap.commands.setNodeSelection(at[0]!)
    editor.commands.deleteSelection()
    expect(shown()).toEqual([])
    editor.commands.undo()
    expect(shown()).toEqual([true])
    // words on the page make it a background again
    tiptap.commands.insertContentAt(at[0]!, {
      type: 'docParagraph',
      content: [{ type: 'text', text: 'New words' }],
    })
    expect(shown()).toEqual([false])
  })
})
