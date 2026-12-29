/**
 * What the paragraphs look like that are left when text is deleted across them.
 *
 * fixtures/deleted-text-shapes.hwp has seven short paragraphs, each with an alignment, a line
 * spacing and a letter size of its own. deleted-text-shapes.json is what Hangul Office 2024 left of
 * them on 2026-12-27 for eighteen selections: alignment and line spacing, the size at the start, the
 * text. When a selection begins at the start of a paragraph and ends in a later one, the later one
 * stays as it is; the engine gave it the shape of the first.
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import init, { HwpDocument } from '@rhwp/core'

const require = createRequire(import.meta.url)

beforeAll(async () => {
  const wasm = join(dirname(require.resolve('@rhwp/core')), 'rhwp_bg.wasm')
  await init({ module_or_path: readFileSync(wasm) })
})

const fixture = (name: string) => readFileSync(join(import.meta.dirname, 'fixtures', name))

interface Deletion {
  from: [number, number]
  to: [number, number]
  left: string[]
}
const HANGUL: { before: string[]; after: Deletion[] } = JSON.parse(
  String(fixture('deleted-text-shapes.json')),
)

const LETTERS: Record<string, string> = { left: 'l', right: 'r', center: 'c', justify: 'j' }

/** Every paragraph as the answers write it: "c200 14 마바사아". */
const looksOf = (doc: HwpDocument): string[] =>
  Array.from({ length: doc.getParagraphCount(0) }, (_, para) => {
    const { alignment, lineSpacing } = JSON.parse(doc.getParaPropertiesAt(0, para))
    const { fontSize } = JSON.parse(doc.getCharPropertiesAt(0, para, 0))
    const text = doc.getTextRange(0, para, 0, 99)
    return `${LETTERS[alignment]}${lineSpacing} ${fontSize / 100} ${text}`
  })

describe('deleting a selection', () => {
  it('begins with paragraphs that all look different', () => {
    expect(looksOf(new HwpDocument(fixture('deleted-text-shapes.hwp')))).toEqual(HANGUL.before)
  })

  it.each(HANGUL.after.map((one) => [`${one.from} – ${one.to}`, one] as const))(
    'leaves what Hangul leaves: %s',
    (_, { from, to, left }) => {
      const doc = new HwpDocument(fixture('deleted-text-shapes.hwp'))
      doc.deleteRange(0, ...from, ...to)
      expect(looksOf(doc)).toEqual(left)
      expect(looksOf(new HwpDocument(doc.exportHwp()))).toEqual(left)
    },
  )
})
