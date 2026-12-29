import type { EditParagraph } from '../shared/ipc'

/** No characters at all (PowerPoint discards a click-to-type box left empty). */
export function paragraphsBlank(paragraphs: EditParagraph[]): boolean {
  return paragraphs.every((p) => p.runs.every((r) => r.text === ''))
}
