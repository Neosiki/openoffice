// A page as the sentences that are read aloud. Footnotes and what the page repeats at its edges
// are left out; the cells of a table come one after another.
import { flowTexts, splitSentences, type FlowPage } from '../../flow'

export interface AloudSentence {
  readonly id: string
  readonly pageIndex: number
  /** The text it is in (`flowTexts`), and its place there. */
  readonly block: string
  readonly start: number
  readonly end: number
  readonly text: string
  readonly lang: string
}

export function aloudSentences(page: FlowPage, otherwise: string): AloudSentence[] {
  const { pageIndex, lang = otherwise } = page
  return flowTexts(page).flatMap(({ key, source, note }) =>
    note
      ? []
      : splitSentences(source.text, page.lang).map(({ start, end }) => ({
          id: `${pageIndex}/${key}/${start}`,
          pageIndex,
          block: key,
          start,
          end,
          text: source.text.slice(start, end),
          lang,
        })),
  )
}
