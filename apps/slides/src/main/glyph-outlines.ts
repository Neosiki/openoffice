/**
 * Outlines of single glyphs, which equations are drawn with. opentype.js reads them, from a copy of
 * the face with no more tables than that takes and each glyph once it is asked for: all of Cambria
 * Math at once is 20MB of objects.
 */
import { parse } from 'opentype.js'
import type { GlyphOutline } from '@genoffice/pptx-render'
import { copyTables } from './face-reader'

const TABLES = ['OS/2', 'cmap', 'head', 'hhea', 'hmtx', 'maxp', 'name', 'post']
const OUTLINES = ['CFF ', 'glyf', 'loca']

export type OutlineReader = (char: string) => GlyphOutline | null

export function outlineReader(path: string, offset: number): OutlineReader {
  const font = parse(copyTables(path, offset, [...TABLES, ...OUTLINES]), { lowMemory: true })
  return (char) => {
    const index = font.charToGlyphIndex(char)
    if (!index) return null
    const glyph = font.glyphs.get(index)
    const path = glyph.getPath(0, 0, 1000)
    const box = path.getBoundingBox()
    const ink = path.commands.length > 0
    return {
      d: ink ? path.toPathData(0) : '',
      advance: ((glyph.advanceWidth ?? 0) * 1000) / font.unitsPerEm,
      top: ink ? -box.y1 : 0,
      bottom: ink ? box.y2 : 0,
    }
  }
}
