/**
 * Cell addresses, the ranges charts name, what a formula says in words, and the lines
 * above and below a printed sheet.
 */
import { readSerial } from './sheet-dates'
import type { Piece } from './units'
import { rawOffsets, readChars } from './xml-text'

export interface CellPosition {
  row: number
  column: number
}

const CELL = /^\$?([A-Z]{1,3})\$?(\d{1,7})$/

export function parseCell(address: string): CellPosition | null {
  const [, letters, row] = CELL.exec(address) ?? []
  if (!letters) return null
  let column = 0
  for (const letter of letters) column = column * 26 + letter.charCodeAt(0) - 64
  return { row: Number(row), column }
}

export function cellAddress({ row, column }: CellPosition): string {
  let letters = ''
  for (let rest = column; rest > 0; rest = Math.floor((rest - 1) / 26)) {
    letters = String.fromCharCode(65 + ((rest - 1) % 26)) + letters
  }
  return `${letters}${row}`
}

export interface CellRange {
  sheet: string
  from: CellPosition
  to: CellPosition
}

/** Past a quoted run that begins at `from`; two quotes in a row stand for one inside it */
function quoteEnd(text: string, from: number): number {
  const quote = text[from]!
  for (let at = text.indexOf(quote, from + 1); at >= 0; at = text.indexOf(quote, at + 2)) {
    if (text[at + 1] !== quote) return at + 1
  }
  return -1
}

const ADDRESSES = /(\$?[A-Z]{1,3}\$?\d{1,7})(?::(\$?[A-Z]{1,3}\$?\d{1,7}))?(?=[),\s]|$)/y

/**
 * The cells a chart takes its texts from: `Sheet1!$A$2:$A$5`, or several of them in
 * brackets. Null when they are in another workbook. A range it cannot tell (a name, a
 * whole column) gives none: the program takes those from the cells when it opens the file.
 */
export function parseRanges(formula: string): CellRange[] | null {
  if (formula.includes('[')) return null
  const out: CellRange[] = []
  let at = 0
  while (at < formula.length) {
    if (/[(),=\s]/.test(formula[at]!)) {
      at++
      continue
    }
    let sheet: string
    if (formula[at] === "'") {
      const end = quoteEnd(formula, at)
      if (end < 0 || formula[end] !== '!') return []
      sheet = formula.slice(at + 1, end - 1).replaceAll("''", "'")
      at = end + 1
    } else {
      const mark = formula.indexOf('!', at)
      if (mark < 0) return []
      sheet = formula.slice(at, mark)
      at = mark + 1
    }
    ADDRESSES.lastIndex = at
    const [written, first, last = first] = ADDRESSES.exec(formula) ?? []
    if (!written) return []
    out.push({ sheet, from: parseCell(first!)!, to: parseCell(last!)! })
    at += written.length
  }
  return out
}

/** Where a point of these ranges comes from; more than one cell when the shape does not tell */
export function cellsOfPoint(
  ranges: readonly CellRange[],
  levels: number,
  { index, level }: { index: number; level: number },
): { sheet: string; address: string }[] {
  let before = 0
  for (const { sheet, from, to } of ranges) {
    const rows = to.row - from.row + 1
    const columns = to.column - from.column + 1
    const cells: CellPosition[] = []
    // headings of several levels lie side by side, the innermost next to the numbers
    if (columns === levels && index - before < rows) {
      cells.push({ row: from.row + index - before, column: to.column - level })
    }
    if (rows === levels && index - before < columns) {
      cells.push({ row: to.row - level, column: from.column + index - before })
    }
    if (cells.length > 0) return cells.map((cell) => ({ sheet, address: cellAddress(cell) }))
    before += columns === levels ? rows : columns
  }
  return []
}

const DATE_CALL = /(DATE|TIME)\(\s*(\d{1,4})\s*,\s*(\d{1,2})\s*,\s*(\d{1,2})\s*\)/iy

/** `DATE(2027,3,13)` as `DATE(2027-03-13)`: numbers in it are no date to anybody looking for one */
function readableCall([, name, a, b, c]: RegExpExecArray): string | null {
  const [first, second, third] = [Number(a), Number(b), Number(c)]
  if (name!.toUpperCase() === 'TIME') {
    if (first > 23 || second > 59 || third > 59) return null
    const seconds = first * 3600 + second * 60 + third
    return `${name}(${readSerial(seconds / 86_400, 'time', false)!.text})`
  }
  const date = new Date(Date.UTC(first, second - 1, third))
  const isDate = first >= 1900 && date.getUTCMonth() === second - 1 && date.getUTCDate() === third
  return isDate ? `${name}(${date.toISOString().slice(0, 10)})` : null
}

/**
 * A formula when it says something in words (a quoted text, a date in numbers), else
 * null. The names of sheets and table columns in it are left out: they follow by
 * themselves when the sheet or the column gets another name.
 */
export function formulaText(formula: string): string | null {
  let out = ''
  let says = false
  let at = 0
  while (at < formula.length) {
    const char = formula[at]!
    if (char === '"') {
      const end = quoteEnd(formula, at)
      if (end < 0) return says ? out + formula.slice(at) : null
      const text = formula.slice(at, end)
      if (/[^\s"]/.test(text)) says = true
      out += text
      at = end
    } else if (char === "'") {
      const end = quoteEnd(formula, at)
      if (end < 0) return says ? out : null
      at = formula[end] === '!' ? end + 1 : end
    } else if (char === '[') {
      const end = formula.indexOf(']', at)
      if (end < 0) return says ? out : null
      out += '[]'
      at = end + 1
    } else if (/[A-Za-z]/.test(char)) {
      let end = at + 1
      while (end < formula.length && /[\p{L}\d_.]/u.test(formula[end]!)) end++
      DATE_CALL.lastIndex = at
      const call = DATE_CALL.exec(formula)
      const readable = call && readableCall(call)
      if (readable) {
        says = true
        out += readable
        at = DATE_CALL.lastIndex
      } else {
        out += formula.slice(at, end)
        at = end
      }
    } else {
      out += char
      at++
      // a letter right after one of these is inside a name, not the start of DATE
      if (/[\p{L}\d_.]/u.test(char)) {
        while (at < formula.length && /[\p{L}\d_.]/u.test(formula[at]!)) out += formula[at++]
      }
    }
  }
  return says ? out : null
}

/** The codes of a printed line: a font, a colour, a size, or one letter (`&P` with a number to add) */
const CODE = /&(?:"[^"]*"|K(?:[0-9A-Fa-f]{6}|\d\d[+-]\d{3})|\d+|P(?:[+-]\d+)?|[^&])/y

/**
 * The texts of a printed line, one for each of its left, middle and right parts, without
 * the codes in them. `pieces`: the characters of the element as they are written.
 */
export function printedTexts(xml: string, pieces: readonly Piece[]): Piece[][] {
  const parts = new Map<string, Piece[]>()
  // what comes before any of the three codes stands in the middle
  let part = 'C'
  for (const piece of pieces) {
    const { text } = piece
    const shown: { part: string; from: number; to: number; afterDigit: boolean }[] = []
    let from = 0
    let afterDigit = false
    let at = 0
    while (at < text.length) {
      if (text[at] !== '&') {
        at++
        continue
      }
      CODE.lastIndex = at
      const code = CODE.exec(text)?.[0]
      if (!code) {
        // two of them stand for one
        at += 2
        continue
      }
      if (from < at) shown.push({ part, from, to: at, afterDigit })
      at += code.length
      from = at
      afterDigit = /\d$/.test(code) && !code.startsWith('&K')
      if (/^&[LCR]$/.test(code)) part = code[1]!
    }
    if (from < text.length) shown.push({ part, from, to: text.length, afterDigit })

    const raw = xml.slice(piece.start, piece.end)
    const offsets = rawOffsets(
      raw,
      shown.flatMap(({ from: start, to }) => [start, to]),
      piece.style,
    )
    const style = piece.style === 'cdata' ? 'cdata' : 'sheet-header'
    shown.forEach(({ part: name, afterDigit: digit }, n) => {
      const start = piece.start + offsets[2 * n]!
      const end = piece.start + offsets[2 * n + 1]!
      const added: Piece = {
        ...piece,
        start,
        end,
        style,
        text: readChars(xml.slice(start, end), style),
      }
      if (digit) added.afterDigit = true
      const own = parts.get(name)
      if (own) own.push(added)
      else parts.set(name, [added])
    })
  }
  return ['L', 'C', 'R'].flatMap((name) => (parts.has(name) ? [parts.get(name)!] : []))
}
