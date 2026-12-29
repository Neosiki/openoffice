import { StateEffect, StateField } from '@codemirror/state'
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view'
import { locateAlignMarks, type AlignMark } from '@genoffice/project-store/align-marks'
import { AI_MARK_CLASS } from '../editor/aiHighlight'

const setAligned = StateEffect.define<{ from: number; to: number }[]>()
const aligned = Decoration.mark({ class: AI_MARK_CLASS })

/** The places an alignment changed in a text file, in the look of what an AI changed */
export const alignHighlight = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(marks, tr) {
    marks = marks.map(tr.changes)
    for (const effect of tr.effects) {
      if (effect.is(setAligned)) {
        marks = Decoration.set(effect.value.map(({ from, to }) => aligned.range(from, to)))
      }
    }
    return marks
  },
  provide: (field) => EditorView.decorations.from(field),
})

export function showSourceAlignMarks(view: EditorView, marks: readonly AlignMark[]): void {
  const { doc } = view.state
  const places = marks.length > 0 ? locateAlignMarks([...doc.iterLines()], marks) : []
  const ranges = places.map(({ index, start, end }) => {
    const line = doc.line(index + 1).from
    return { from: line + start, to: line + end }
  })
  view.dispatch({ effects: setAligned.of(ranges) })
}
