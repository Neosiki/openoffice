import { HANGUL_X_LINES } from './hangul-x-lines'
import { MARKDOWN_LINES } from './markdown-lines'
import { SLIDES_LINES } from './slides-lines'
import { hangul5Lines } from './hangul5-lines'
import type { LineFormat } from './types'
import { WORD_LINES } from './word-lines'
import { xmlLines } from './xml-edit'

/** By extension, lowercase, without the dot. A workbook has its own way (`revise/sheet.ts`) */
export const LINE_FORMATS: ReadonlyMap<string, LineFormat> = new Map([
  ['docx', xmlLines(WORD_LINES)],
  ['hwpx', xmlLines(HANGUL_X_LINES)],
  ['pptx', xmlLines(SLIDES_LINES)],
  ['md', MARKDOWN_LINES],
  ['markdown', MARKDOWN_LINES],
  ['hwp', hangul5Lines(() => LINE_FORMATS.get('hwpx'))],
])
