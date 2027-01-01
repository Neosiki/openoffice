/**
 * What a cell can hold, and how Excel turns one kind of value into another,
 * compares two of them and tells whether one meets a criterion. Every rule here
 * was read off Excel's own results; where they depend on the computer's
 * settings or were not looked at, `UNSURE` is thrown and Univer's engine
 * calculates the cell.
 */
import { CellValueType, type ICellData, type Nullable } from '@univerjs/core'

import { digits15, doubt, soughtNumber, textNumber, UNSURE } from './text-numbers'
import { comparable, compareTexts as orderOfTexts } from './text-order'

export { datePartsOf, daySerial, digits15, LAST_DAY, textNumber, UNSURE } from './text-numbers'

export class FormulaError {
  static readonly NULL = new FormulaError('#NULL!')
  static readonly DIV = new FormulaError('#DIV/0!')
  static readonly VALUE = new FormulaError('#VALUE!')
  static readonly REF = new FormulaError('#REF!')
  static readonly NAME = new FormulaError('#NAME?')
  static readonly NUM = new FormulaError('#NUM!')
  static readonly NA = new FormulaError('#N/A')
  static readonly SPILL = new FormulaError('#SPILL!')
  static readonly CALC = new FormulaError('#CALC!')

  private constructor(readonly code: string) {}
}

const ERRORS = new Map(
  Object.values(FormulaError)
    .filter((value): value is FormulaError => value instanceof FormulaError)
    .map((error) => [error.code, error]),
)

export const formulaError = (text: string): FormulaError | undefined =>
  text.charCodeAt(0) === 35 ? ERRORS.get(text) : undefined

/** null: an empty cell */
export type Scalar = number | string | boolean | null | FormulaError

export const isError = (value: Scalar): value is FormulaError =>
  typeof value === 'object' && value !== null

export function cellScalar(cell: Nullable<ICellData>): Scalar {
  if (!cell) return null
  const { v, t } = cell
  if (typeof v === 'number') {
    if (t === CellValueType.BOOLEAN) return v !== 0
    return t === CellValueType.STRING || t === CellValueType.FORCE_STRING ? String(v) : v
  }
  if (typeof v === 'string') {
    if (t === CellValueType.NUMBER && v !== '' && Number.isFinite(Number(v))) return Number(v)
    return formulaError(v) ?? v
  }
  if (typeof v === 'boolean') return v
  const text = cell.p?.body?.dataStream
  return text === undefined ? null : text.replace(/\r\n$/, '')
}

/** The cell that holds a value. */
export function cellOfScalar(value: Exclude<Scalar, null>): ICellData {
  if (typeof value === 'boolean') return { v: value ? 1 : 0, t: CellValueType.BOOLEAN }
  if (typeof value === 'number') return { v: value, t: CellValueType.NUMBER }
  return { v: isError(value) ? value.code : value, t: CellValueType.STRING }
}

export function toNumber(value: Scalar): number | FormulaError {
  if (typeof value === 'number') return value
  if (typeof value === 'boolean') return value ? 1 : 0
  if (value === null) return 0
  return typeof value === 'string' ? (textNumber(value) ?? FormulaError.VALUE) : value
}

/** The text of a number joined to other text: 15 digits, at most 20 characters without an exponent. */
export function numberText(value: number): string {
  if (Number.isInteger(value) && Math.abs(value) < 1e15) return String(value === 0 ? 0 : value)
  const size = Math.abs(value)
  if (size >= 1e-3 && size < 1e15) return String(digits15(value))
  const [mantissa = '', power = '0'] = Number(size.toPrecision(15)).toExponential().split('e')
  const digits = mantissa.replace('.', '')
  const exponent = Number(power)
  const sign = value < 0 ? '-' : ''
  if (exponent >= 0 && exponent < 20) return sign + digits.padEnd(exponent + 1, '0')
  if (exponent < 0 && digits.length - 1 - exponent <= 18) {
    return `${sign}0.${'0'.repeat(-exponent - 1)}${digits}`
  }
  return `${sign}${mantissa}E${exponent < 0 ? '-' : '+'}${String(Math.abs(exponent)).padStart(2, '0')}`
}

export function toText(value: Scalar): string | FormulaError {
  if (typeof value === 'string') return value
  if (typeof value === 'number') return numberText(value)
  if (value === null) return ''
  return typeof value === 'boolean' ? (value ? 'TRUE' : 'FALSE') : value
}

export function toBoolean(value: Scalar): boolean | FormulaError {
  if (typeof value === 'boolean') return value
  if (typeof value === 'number') return value !== 0
  if (value === null) return false
  if (typeof value !== 'string') return value
  const upper = value.toUpperCase()
  return upper === 'TRUE' ? true : upper === 'FALSE' ? false : FormulaError.VALUE
}

export function compareNumbers(left: number, right: number): number {
  if (left === right) return 0
  if (Math.abs(left - right) < Math.abs(left) * 1e-14 && digits15(left) === digits15(right)) {
    return 0
  }
  return left < right ? -1 : 1
}

export const sameText = (left: string, right: string): boolean =>
  left === right || comparable(left) === comparable(right)

export function compareTexts(left: string, right: string): number {
  if (sameText(left, right)) return 0
  const order = orderOfTexts(left, right)
  if (order === null) throw UNSURE
  return order
}

/** Numbers come before texts, texts before booleans; an empty cell is whatever it is compared to. */
export function compareScalars(
  left: Exclude<Scalar, FormulaError>,
  right: Exclude<Scalar, FormulaError>,
): number {
  if (left === null && right === null) return 0
  const a = left ?? (typeof right === 'string' ? '' : typeof right === 'boolean' ? false : 0)
  const b = right ?? (typeof left === 'string' ? '' : typeof left === 'boolean' ? false : 0)
  if (typeof a === 'number') return typeof b === 'number' ? compareNumbers(a, b) : -1
  if (typeof a === 'string') {
    return typeof b === 'string' ? compareTexts(a, b) : typeof b === 'number' ? 1 : -1
  }
  return typeof b === 'boolean' ? Number(a) - Number(b) : 1
}

export const hasWildcard = (text: string): boolean => /[*?~]/.test(text)

/** Matches a whole text, or with `anywhere` a part of one. */
export function wildcardPattern(text: string, anywhere = false): RegExp {
  let source = ''
  for (let at = 0; at < text.length; at += 1) {
    const character = text[at]!
    const next = text[at + 1]
    if (character === '~' && next !== undefined && '*?~'.includes(next)) {
      source += next === '~' ? '~' : `\\${next}`
      at += 1
    } else if (character === '*') source += '.*'
    else if (character === '?') source += '.'
    else source += character.replace(/[\\^$.|+()[\]{}/]/, '\\$&')
  }
  return new RegExp(anywhere ? source : `^${source}$`, 'isu')
}

/** One value to look for in COUNTIF and its kin: a text that stands for a number is that number. */
export type MatchKey = number | string | boolean

/** A text that may stand for a number is found as the text it is; see `Criterion.doubt`. */
export function matchKey(value: Scalar): MatchKey | null {
  if (typeof value === 'number') return digits15(value)
  if (typeof value === 'string') return numberOrNull(value) ?? comparable(value)
  return isError(value) ? value.code : value
}

function numberOrNull(text: string): number | null {
  try {
    const number = soughtNumber(text)
    return number === null ? null : digits15(number)
  } catch (error) {
    if (error !== UNSURE) throw error
    return null
  }
}

export interface Criterion {
  test(value: Scalar): boolean
  /** The one value it asks for, when it asks for one. */
  readonly key?: MatchKey
  /**
   * The key is a text that may stand for one of these numbers, or for any
   * (null). It asks for the same text at any rate, and for more only where a
   * cell may hold the number as well.
   */
  readonly doubt?: readonly number[] | null
}

const CRITERION = /^(<>|<=|>=|=|<|>)?([\s\S]*)$/

/** What SUMIF, COUNTIF and their kin take a criterion to mean. */
export function criterionOf(value: Scalar): Criterion {
  if (typeof value !== 'string') return equalTo(matchKey(value ?? 0)!)
  const [, operator, operand = ''] = CRITERION.exec(value)!
  if (operand === '') {
    if (operator === undefined) return { test: (cell) => cell === null || cell === '' }
    if (operator === '=') return { test: (cell) => cell === null }
    if (operator === '<>') return { test: (cell) => cell !== null }
    throw UNSURE
  }
  const isEquality = operator === undefined || operator === '='
  if (isEquality) {
    const numbers = doubt(operand)
    if (numbers !== undefined) return doubtful(comparable(operand), numbers)
  }
  const number = soughtNumber(operand)
  const upper = operand.toUpperCase()
  const flag = upper === 'TRUE' ? true : upper === 'FALSE' ? false : undefined
  if (isEquality) {
    if (number !== null) return equalTo(digits15(number))
    if (flag !== undefined) return equalTo(flag)
    if (formulaError(operand)) return equalTo(operand)
    return hasWildcard(operand) ? like(operand) : equalTo(comparable(operand))
  }
  if (operator === '<>') {
    // A text "5" is not the number 5 here, though it is for "=5".
    if (number !== null) {
      return { test: (cell) => typeof cell !== 'number' || compareNumbers(cell, number) !== 0 }
    }
    const { test } = criterionOf(operand)
    return { test: (cell) => !test(cell) }
  }
  if (flag !== undefined) throw UNSURE
  const holds = (order: number): boolean =>
    order === 0 ? operator.length === 2 : order < 0 === (operator[0] === '<')
  if (number !== null) {
    return { test: (cell) => typeof cell === 'number' && holds(compareNumbers(cell, number)) }
  }
  if (hasWildcard(operand)) throw UNSURE
  return { test: (cell) => typeof cell === 'string' && holds(compareTexts(cell, operand)) }
}

function equalTo(key: MatchKey): Criterion {
  if (typeof key === 'boolean') return { key, test: (cell) => cell === key }
  const test = (cell: Scalar): boolean => {
    const found = matchKey(cell)
    if (found === key) return true
    if (typeof key === 'number' && typeof found === 'string' && doubt(found)?.includes(key)) {
      throw UNSURE
    }
    return false
  }
  return { key, test }
}

function doubtful(key: string, numbers: readonly number[] | null): Criterion {
  const test = (cell: Scalar): boolean => {
    const found = matchKey(cell)
    if (found === key) return true
    const others =
      typeof found === 'string' ? doubt(found) : typeof found === 'number' ? [found] : []
    if (others === undefined) return false
    const meet = !numbers || !others || others.some((number) => numbers.includes(number))
    if (meet && others?.length !== 0) throw UNSURE
    return false
  }
  return { key, doubt: numbers, test }
}

function like(text: string): Criterion {
  const pattern = wildcardPattern(text)
  return { test: (cell) => typeof cell === 'string' && pattern.test(cell) }
}
