/// Surgical hyperlink editing for a worksheet part and its .rels sibling.
/// External targets live as TargetMode="External" relationships referenced by
/// r:id; internal anchors use the `location` attribute and need no rel.

import { escapeRegExp, nextFreeRelationshipId } from './xlsx-sheets'

export { ensureRelationshipNamespace } from './xlsx-namespace'

export class HyperlinkEditError extends Error {}

export interface HyperlinkEdit {
  readonly row: number
  readonly column: number
  /// '#Sheet!A1' = internal anchor (leading '#' stripped into `location`);
  /// anything else = external URL; null removes the link.
  readonly target: string | null
}

export interface HyperlinkPatch {
  readonly worksheetXml: string
  /// null when the sheet had no rels file and still needs none.
  readonly relsXml: string | null
  readonly relsChanged: boolean
}

const HYPERLINK_REL_TYPE =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink'
const EMPTY_RELS =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  '</Relationships>'

export function applyHyperlinkEdits(
  worksheetXml: string,
  relsXml: string | null,
  edits: readonly HyperlinkEdit[],
): HyperlinkPatch {
  let xml = worksheetXml
  let rels = relsXml
  let relsChanged = false
  const emptied: string[] = []

  const relIdsInUse = (): Set<string> => {
    const used = new Set<string>()
    for (const element of xml.matchAll(/<hyperlink\b[^>]*?\br:id="([^"]+)"/g)) {
      if (element[1]) used.add(element[1])
    }
    return used
  }
  const dropUnusedRel = (relId: string): void => {
    if (rels === null || relIdsInUse().has(relId)) return
    // Quote-agnostic like the id scan in xlsx-sheets.ts: a single-quoted
    // r:id is document-controlled; unescaped it could match every relationship.
    const next = rels.replace(
      new RegExp(`<Relationship\\b[^>]*\\bId=["']${escapeRegExp(relId)}["'][^>]*/>`),
      '',
    )
    if (next !== rels) {
      rels = next
      relsChanged = true
    }
  }
  const allocateRel = (target: string): string => {
    if (rels === null) {
      rels = EMPTY_RELS
      relsChanged = true
    }
    const relId = nextFreeRelationshipId(rels)
    const element =
      `<Relationship Id="${relId}" Type="${HYPERLINK_REL_TYPE}" ` +
      `Target="${escapeXmlAttribute(target)}" TargetMode="External"/>`
    const close = rels.replace('</Relationships>', () => `${element}</Relationships>`)
    if (close !== rels) {
      rels = close
    } else {
      const emptyRoot = /<Relationships\b([^>]*)\/>/.exec(rels)
      if (emptyRoot) {
        rels = rels.replace(
          emptyRoot[0],
          `<Relationships${emptyRoot[1]}>${element}</Relationships>`,
        )
      }
    }
    relsChanged = true
    return relId
  }

  /// A second relationship to the same target: Excel gives each link its own.
  const cloneRel = (relId: string): string => {
    const source = rels?.match(
      new RegExp(`<Relationship\\b[^>]*\\bId=["']${escapeRegExp(relId)}["'][^>]*/>`),
    )?.[0]
    if (rels === null || source === undefined) return relId
    const cloneId = nextFreeRelationshipId(rels)
    const clone = source.replace(/\bId=(["'])[^"']*\1/, () => `Id="${cloneId}"`)
    rels = rels.replace('</Relationships>', () => `${clone}</Relationships>`)
    relsChanged = true
    return cloneId
  }

  xml = excludeFromRangedLinks(xml, edits, { cloneRel, dropUnusedRel: (id) => emptied.push(id) })
  for (const relId of emptied) dropUnusedRel(relId)

  const linkedRefs = new Set<string>()
  for (const element of xml.matchAll(/<hyperlink\b[^>]*?\bref="([^"]+)"/g)) {
    if (element[1]) linkedRefs.add(element[1])
  }
  for (const edit of edits) {
    const ref = toA1(edit.row, edit.column)
    // Clearing a wide range reports every cell, most without a link of its own.
    if (edit.target === null && !linkedRefs.has(ref)) continue
    linkedRefs.add(ref)
    const existingPattern = new RegExp(`<hyperlink\\b[^>]*?\\bref="${ref}"[^>]*/>`)
    const existing = existingPattern.exec(xml)?.[0]
    const existingRelId =
      existing === undefined ? undefined : /\br:id="([^"]+)"/.exec(existing)?.[1]
    if (existing !== undefined) {
      xml = xml.replace(existingPattern, '')
    }
    if (existingRelId !== undefined) dropUnusedRel(existingRelId)
    if (edit.target === null) continue

    const element = edit.target.startsWith('#')
      ? `<hyperlink ref="${ref}" location="${escapeXmlAttribute(edit.target.slice(1))}"/>`
      : `<hyperlink ref="${ref}" r:id="${allocateRel(edit.target)}"/>`
    xml = insertHyperlinkElement(xml, element)
  }

  // An emptied section must go — Excel repairs `<hyperlinks/>` with no children.
  xml = xml.replace(/<hyperlinks>\s*<\/hyperlinks>/, '')
  return { worksheetXml: xml, relsXml: rels, relsChanged }
}

interface CellArea {
  readonly startRow: number
  readonly endRow: number
  readonly startColumn: number
  readonly endColumn: number
}

/// Takes the edited cells out of the links whose `ref` is a range
/// (`ref="A4:C4"`), so an edit of one cell leaves the link on the others. A
/// link no edit touches keeps its bytes.
function excludeFromRangedLinks(
  xml: string,
  edits: readonly HyperlinkEdit[],
  relationships: {
    readonly cloneRel: (relId: string) => string
    readonly dropUnusedRel: (relId: string) => void
  },
): string {
  const editedColumns = new Map<number, Set<number>>()
  for (const edit of edits) {
    const columns = editedColumns.get(edit.row)
    if (columns) columns.add(edit.column)
    else editedColumns.set(edit.row, new Set([edit.column]))
  }
  return xml.replace(
    /<hyperlink\b[^>]*?\bref="([A-Z]+)(\d+):([A-Z]+)(\d+)"[^>]*\/>/g,
    (element: string, c1: string, r1: string, c2: string, r2: string) => {
      const pieces = areasWithout(
        {
          startRow: Number(r1) - 1,
          endRow: Number(r2) - 1,
          startColumn: columnIndex(c1),
          endColumn: columnIndex(c2),
        },
        editedColumns,
      )
      if (!pieces) return element
      const relId = /\br:id="([^"]+)"/.exec(element)?.[1]
      if (pieces.length === 0 && relId !== undefined) relationships.dropUnusedRel(relId)
      return pieces
        .map((piece, index) => {
          const start = toA1(piece.startRow, piece.startColumn)
          const end = toA1(piece.endRow, piece.endColumn)
          const ref = start === end ? start : `${start}:${end}`
          const link = element.replace(/\bref="[^"]*"/, () => `ref="${ref}"`)
          if (index === 0) return link
          // The first piece stays the original link; its ids are not repeated.
          const copy = link.replace(/\s+xr:uid="[^"]*"/, '')
          if (relId === undefined) return copy
          const cloneId = relationships.cloneRel(relId)
          return copy.replace(/\br:id="[^"]*"/, () => `r:id="${cloneId}"`)
        })
        .join('')
    },
  )
}

/// The area minus the edited cells as rectangles, or null when no edited cell
/// lies in it. Works by edited row: a link may cover a million rows.
function areasWithout(
  area: CellArea,
  editedColumns: ReadonlyMap<number, ReadonlySet<number>>,
): CellArea[] | null {
  const whole: readonly (readonly [number, number])[] = [[area.startColumn, area.endColumn]]
  const bands: { startRow: number; endRow: number; spans: typeof whole }[] = []
  const push = (startRow: number, endRow: number, spans: typeof whole): void => {
    const last = bands.at(-1)
    if (last && String(last.spans) === String(spans)) last.endRow = endRow
    else bands.push({ startRow, endRow, spans })
  }
  let nextRow = area.startRow
  for (const row of [...editedColumns.keys()].sort((a, b) => a - b)) {
    if (row < area.startRow || row > area.endRow) continue
    const columns = [...(editedColumns.get(row) ?? [])]
      .filter((column) => column >= area.startColumn && column <= area.endColumn)
      .sort((a, b) => a - b)
    if (columns.length === 0) continue
    if (row > nextRow) push(nextRow, row - 1, whole)
    const spans: [number, number][] = []
    let nextColumn = area.startColumn
    for (const column of columns) {
      if (column > nextColumn) spans.push([nextColumn, column - 1])
      nextColumn = column + 1
    }
    if (nextColumn <= area.endColumn) spans.push([nextColumn, area.endColumn])
    push(row, row, spans)
    nextRow = row + 1
  }
  if (bands.length === 0) return null
  if (nextRow <= area.endRow) push(nextRow, area.endRow, whole)
  return bands.flatMap(({ startRow, endRow, spans }) =>
    spans.map(([startColumn, endColumn]) => ({ startRow, endRow, startColumn, endColumn })),
  )
}

function columnIndex(letters: string): number {
  let index = 0
  for (const letter of letters) index = index * 26 + letter.charCodeAt(0) - 64
  return index - 1
}

function insertHyperlinkElement(xml: string, element: string): string {
  if (xml.includes('</hyperlinks>')) {
    return xml.replace('</hyperlinks>', () => `${element}</hyperlinks>`)
  }
  const section = `<hyperlinks>${element}</hyperlinks>`
  // Schema order: hyperlinks follows dataValidations / conditionalFormatting /
  // mergeCells / sheetData and precedes print-related elements and drawings.
  const anchor =
    /<printOptions\b|<pageMargins\b|<pageSetup\b|<headerFooter\b|<rowBreaks\b|<colBreaks\b|<drawing\b|<legacyDrawing\b|<picture\b|<oleObjects\b|<tableParts\b|<extLst\b/.exec(
      xml,
    )
  if (anchor) {
    return xml.slice(0, anchor.index) + section + xml.slice(anchor.index)
  }
  const end = xml.lastIndexOf('</worksheet>')
  if (end === -1) throw new HyperlinkEditError('Worksheet has no closing element.')
  return xml.slice(0, end) + section + xml.slice(end)
}

function toA1(row: number, column: number): string {
  let letters = ''
  let remaining = column + 1
  while (remaining > 0) {
    remaining -= 1
    letters = String.fromCharCode(65 + (remaining % 26)) + letters
    remaining = Math.floor(remaining / 26)
  }
  return `${letters}${row + 1}`
}

function escapeXmlAttribute(input: string): string {
  return input
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}
