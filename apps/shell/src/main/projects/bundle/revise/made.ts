/** What the person is shown of the changes: each with where it is, what it was and what it says */
import type { PlaceWhere } from '../files/types'
import { around, inOneLine, paragraphHash } from '../paragraph'
import { markAt, spansAfter, type Span } from '../rewrite'
import { CONTEXT_CHARS } from '../types'
import { rowText } from './place'
import type { Step } from './steps'
import type { MadeChange } from './types'
import { isMarkdown, rowKey, type Line, type OpenDocument } from './view'
import { together } from './words'
import { LINE_MARKS, type Written } from './write'

const markOf = (text: string, span: Span, { area, sheet, cell }: PlaceWhere) => ({
  ...markAt(text, span),
  ...(area === 'cell' && sheet !== undefined && { sheet }),
  ...(area === 'cell' && cell !== undefined && { cell }),
})

/** A line there was none of before. An editor shows Markdown without the signs before it */
function added(ext: string, { text, where }: Line): MadeChange {
  const start = isMarkdown(ext) ? (LINE_MARKS.exec(text)?.[0].length ?? 0) : 0
  const mark = markOf(text, { start, end: text.length }, where)
  return { where, before: '', was: '', now: inOneLine(text), after: '', mark }
}

const removed = (where: PlaceWhere, text: string): MadeChange => ({
  where,
  before: '',
  was: inOneLine(text),
  now: '',
  after: '',
})

export function madeBy(
  before: OpenDocument,
  steps: readonly Step[],
  written: Written,
): { made: MadeChange[]; moved: { from: string; to: string }[] } {
  const moved = new Map<string, { from: string; to: string }>()

  const changesOf = (step: Step): MadeChange[] => {
    const was = before.lines[step.line]!
    const now = written.of.get(step)!.map((at) => written.lines[at]!)
    const [line] = now
    switch (step.kind) {
      case 'remove':
        return [removed(was.where, was.text)]
      case 'remove-row': {
        const row = before.rows.get(rowKey(was.table!))!
        return [removed(was.where, rowText(row.map((at) => before.lines[at]!.text)))]
      }
      case 'fill':
      case 'add':
        return now.map((one) => added(before.ext, one))
      case 'add-row':
        // a row without a text is told by its place only; else the editor marks its first cell
        if (line!.text === '')
          return [{ where: line!.where, before: '', was: '', now: '', after: '' }]
        return [
          { ...added(before.ext, line!), now: rowText(now.map(({ text }) => inOneLine(text))) },
        ]
      case 'text': {
        if (!line) return [removed(was.where, was.text)]
        const { text, words } = written.texts.get(step)!
        const move = { from: paragraphHash(was.text), to: paragraphHash(line.text) }
        moved.set(`${move.from} ${move.to}`, move)
        const shown = together(words, CONTEXT_CHARS)
        const spans = spansAfter(
          line.text,
          text,
          shown.map(({ from, to }) => ({ start: from, end: to })),
        )
        return spans.map(({ start, end }, n) => {
          const span = { start: Math.min(start, end), end }
          return {
            where: line.where,
            ...around(line.text, span.start, span.end),
            was: inOneLine(was.text.slice(shown[n]!.start, shown[n]!.end)),
            now: inOneLine(line.text.slice(span.start, span.end)),
            mark: markOf(line.text, span, line.where),
          }
        })
      }
    }
  }

  // in the order of the document; what is added after a line comes behind its own change
  const inOrder = [...steps].sort((a, b) => a.line - b.line)
  return { made: inOrder.flatMap(changesOf), moved: [...moved.values()] }
}
