import type { Editor } from '@tiptap/core'
import { locateAlignMarks, type AlignMark } from '@genoffice/project-store/align-marks'
import { liveText } from './doc-utils'
import { aiMarksTransaction } from './run-changes'
import { carryDocSeen } from './tools'

/**
 * Marks the paragraphs that hold the places an alignment changed (`useAlignMarks` of
 * @genoffice/ui), and takes the mark off every other one: these marks are shown only
 * while no AI run left its own. Text the document keeps outside its paragraphs (headers,
 * footers, text boxes) carries no mark, like after an AI's change.
 */
export function showAlignMarks(editor: Editor, marks: readonly AlignMark[]): void {
  const before = editor.state.doc
  const positions: number[] = []
  const texts: string[] = []
  if (marks.length > 0) {
    before.descendants((node, pos) => {
      if (!node.isTextblock) return
      positions.push(pos)
      texts.push(liveText(node, true))
    })
  }
  const places = new Set(locateAlignMarks(texts, marks).map(({ index }) => positions[index]!))
  const tr = aiMarksTransaction(editor.view.state, (pos) => places.has(pos))
  if (!tr) return
  editor.view.dispatch(tr)
  // the AI saw this document, if it saw the one without these marks
  carryDocSeen(editor, before)
}
