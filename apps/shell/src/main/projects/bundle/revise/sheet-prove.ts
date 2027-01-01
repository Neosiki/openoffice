/**
 * Reads a changed workbook again: every cell holds what it has to, and everything around the
 * cells is there. What the formulas give now is looked at for errors, which the AI has to mend.
 */
import { OfficeFile } from '../files/ooxml'
import {
  cellAt,
  isInside,
  readGrid,
  type Grid,
  type GridCell,
  type GridSheet,
} from '../files/sheet-grid'
import { cellAddress, parseCell } from '../files/sheet-refs'
import { sameMarkup } from '../files/xml-text'
import { pointsFurther } from './outside'
import { errorsIn } from './sheet-errors'
import type { SheetDone, SheetPlan, Wanted } from './sheet-ops'
import type { SheetSteps } from './sheet-steps'
import { holdsSomething } from './sheet-view'
import type { Wrong } from './steps'
import { LINK_ADDED } from './types'
import { NotProven } from './write'

const solid = (text: string): string => text.replace(/\s+/g, '')

function holds({ was, content, formula }: Wanted, cell: GridCell | undefined): boolean {
  if (formula !== undefined) {
    return cell?.formula !== undefined && solid(cell.formula) === solid(formula)
  }
  if (cell?.formula !== undefined) return false
  const { kind = 'empty', text = '', number } = cell ?? {}
  if (content && 'number' in content) return kind === 'number' && number === content.number
  if (content && 'text' in content) return kind === 'text' && text === content.text
  if (content || !was) return kind === 'empty'
  const isNumber = kind === 'number' && Number.isFinite(number)
  return kind === was.kind && (isNumber ? number === was.number : text === was.text)
}

function proveSheet(sheet: GridSheet, wanted: ReadonlyMap<string, Wanted>): void {
  // an array and a pivot table fill their cells anew
  const isFilled = (cell: GridCell) =>
    [...sheet.arrays, ...sheet.pivots].some((area) => isInside(area, cell))
  const fail = (address: string): never => {
    throw new NotProven(`cell ${address} of a sheet does not hold what it should`)
  }
  for (const cells of sheet.rows.values()) {
    for (const cell of cells.values()) {
      const address = cellAddress(cell)
      if (holdsSomething(cell) && !wanted.has(address) && !isFilled(cell)) fail(address)
    }
  }
  for (const [address, one] of wanted) {
    const cell = cellAt(sheet, parseCell(address)!)
    const isLike = one.style === undefined || (cell?.style ?? 0) === one.style
    const isDerived = cell !== undefined && cell.formula === undefined && isFilled(cell)
    if (!isLike || !(isDerived || holds(one, cell))) fail(address)
  }
}

/** The tags a part has, how often, without the cells of a sheet */
function tagsIn(xml: string): Map<string, number> {
  const out = new Map<string, number>()
  for (const [, name] of withoutCells(xml).matchAll(/<(?:[\w.-]+:)?([\w.-]+)/g)) {
    out.set(name!, (out.get(name!) ?? 0) + 1)
  }
  return out
}

const withoutCells = (xml: string): string =>
  xml
    .replace(/<((?:[\w.-]+:)?sheetData)(?=[\s/>]).*<\/\1>/s, '')
    .replace(/<(?:[\w.-]+:)?dimension\s[^>]*>/, '')

const CHAIN = /^xl\/calcChain\.xml$/i
/** Lists that name the parts, and the one of formats, to which a new format is added */
const LISTS = /^\[Content_Types\]\.xml$|^xl\/_rels\/workbook\.xml\.rels$|^xl\/styles\.xml$/i
/** What is on a sheet for some of its rows, and goes with the last of them */
const OF_ROWS =
  /^(?:hyperlinks?|conditionalFormatting|cfRule|formula[12]?|dataValidations?|mergeCells?|ignoredErrors?|protectedRanges?|brk|rowBreaks|colorScale|dataBar|iconSet|cfvo|color)$/

const count = (text: string, part: string): number => text.split(part).length - 1

/** Everything but the cells: charts, notes, pictures, rules, names and the other sheets */
function proveParts(before: OfficeFile, after: OfficeFile, { layouts }: SheetPlan): void {
  const moved = new Set(
    layouts.filter(({ moves }) => moves.length > 0).map(({ sheet }) => sheet.part),
  )
  const shrunk = new Set(
    layouts
      .filter(({ moves }) => moves.some(({ kind }) => kind === 'delete'))
      .map(({ sheet }) => sheet.part),
  )
  const sheets = new Set(layouts.map(({ sheet }) => sheet.part))
  const kept = before.names.filter((name) => !CHAIN.test(name))
  const lost = kept.find((name) => !after.has(name))
  if (lost !== undefined) throw new NotProven(`${lost} is gone`)
  const added = after.names.find((name) => !before.has(name))
  if (added !== undefined) throw new NotProven(`${added} was added`)
  for (const name of kept) {
    const [stored, other] = [before, after].map(({ zip }) => zip.get(name)!.read())
    if (Buffer.compare(stored!, other!) === 0) continue
    if (!/\.(?:xml|rels|vml)$/i.test(name)) throw new NotProven(`${name} changed`)
    if (LISTS.test(name)) continue
    const [was, now] = [before.xml(name), after.xml(name)]
    if (count(now, '#REF!') > count(was, '#REF!') && !sheets.has(name)) {
      throw new LosesCells(name)
    }
    const isSheet = sheets.has(name)
    if (isSheet && moved.size === 0 && sameMarkup(withoutCells(was), withoutCells(now))) continue
    const [tags, tagsNow] = [tagsIn(was), tagsIn(now)]
    for (const [tag, n] of tags) {
      const left = tagsNow.get(tag) ?? 0
      if (left < n && !(shrunk.has(name) && OF_ROWS.test(tag))) {
        throw new NotProven(`${name} has fewer ${tag}`)
      }
    }
  }
}

/** A chart or a name would show cells that are not there any more */
export class LosesCells extends Error {}

/** Throws `NotProven` for a file that must not be written */
export function proveSheets(
  before: Uint8Array,
  after: Uint8Array,
  steps: SheetSteps,
  plan: SheetPlan,
  done?: SheetDone,
): { grid: Grid; errors: Wrong[] } {
  const [old, file] = [new OfficeFile(before), new OfficeFile(after)]
  const grid = readGrid(file)
  const names = ({ sheets }: { sheets: readonly { name: string }[] }) =>
    JSON.stringify(sheets.map(({ name }) => name))
  if (names(grid) !== names({ sheets: plan.layouts.map(({ sheet }) => sheet) })) {
    throw new NotProven('the sheets are other ones')
  }
  for (const sheet of grid.sheets) proveSheet(sheet, plan.wanted.get(sheet.name)!)
  proveParts(old, file, plan)
  if (pointsFurther('xlsx', before, after)) throw new NotProven(LINK_ADDED)
  return { grid, errors: done ? errorsIn(grid, steps, plan, done) : [] }
}
