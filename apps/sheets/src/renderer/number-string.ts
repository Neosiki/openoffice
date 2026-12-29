/**
 * NUMBERSTRING in Korean.
 *
 * Excel writes the numerals in its own language; Univer's builtin knows only
 * the simplified Chinese ones. An amount in words that stays at the file's
 * cached text, or turns Chinese, is a wrong amount on a quote or a contract,
 * so with a Korean screen, or in a workbook whose cached results are Hangul,
 * the numerals are written the way Korean Excel does. Everything else keeps
 * the builtin and the cached results as before.
 */
import {
  FUNCTION_NAMES_TEXT,
  IFunctionService,
  StringValueObject,
  functionText,
  type BaseFunction,
  type BaseValueObject,
} from '@univerjs/engine-formula'

import { getLang } from './i18n/locale'
import type { UniverRuntime } from './univer-state'

interface Numerals {
  readonly digits: string
  readonly units: readonly string[]
  readonly groups: readonly string[]
}

const HANGUL: Numerals = {
  digits: '영일이삼사오육칠팔구',
  units: ['', '십', '백', '천'],
  groups: ['', '만', '억', '조'],
}
/**
 * The formal numerals of type 2; Korean Excel mixes some plain ones in. Zero,
 * three, six and ten are its compatibility characters (KS X 1001), written as
 * escapes because an editor may normalize them away.
 */
const HANJA: Numerals = {
  digits: '\uF9B2壹貳\uF96B四伍\uF9D1七八九',
  units: ['', '\uF973', '百', '阡'],
  groups: ['', '萬', '億', '兆'],
}

/** A whole number in the numerals of Korean Excel; `type` is the function's 1, 2 or 3. */
export function koreanNumberString(value: number, type: 1 | 2 | 3): string {
  const { digits, units, groups } = type === 2 ? HANJA : HANGUL
  // Excel rounds to 15 significant digits and fills up with zeros.
  const [mantissa, exponent] = value.toExponential(14).split('e')
  const length = Number(exponent) + 1
  const text = mantissa!.replace('.', '').slice(0, length).padEnd(length, '0')
  const spell = (part: string): string => [...part].map((digit) => digits[Number(digit)]).join('')
  if (type === 3 || text === '0') return spell(text)
  let result = ''
  let rest = text
  // From 17 digits on, all that stands before the last twelve is read digit by digit.
  if (text.length > 16) {
    result = spell(text.slice(0, -12)) + groups[3]!
    rest = text.slice(-12)
  }
  for (let end = rest.length, group = 0, words = ''; ; end -= 4, group += 1) {
    if (end <= 0) return result + words
    const part = rest.slice(Math.max(0, end - 4), end)
    let word = ''
    for (let index = 0; index < part.length; index += 1) {
      if (part[index] !== '0')
        word += digits[Number(part[index])]! + units[part.length - 1 - index]!
    }
    if (word) words = word + groups[group]! + words
  }
}

const matchesOutsideText = (formula: string, call: RegExp): boolean =>
  formula.split('"').some((text, index) => index % 2 === 0 && call.test(text.toUpperCase()))

const NUMBERSTRING_CALL = /(?:^|[^A-Z0-9_.])NUMBERSTRING\s*\(/
const DOLLAR_CALL = /(?:^|[^A-Z0-9_.])DOLLAR\s*\(/

export const callsNumberString = (formula: string): boolean =>
  matchesOutsideText(formula, NUMBERSTRING_CALL)

export const callsDollar = (formula: string): boolean => matchesOutsideText(formula, DOLLAR_CALL)

const HAS_HANGUL = /[\uAC00-\uD7A3]/
let executorInstalled = false
let workbookIsKorean = false

/** A workbook opens: what the last one said about its language is void. */
export function forgetWorkbookNumerals(): void {
  workbookIsKorean = false
}

/** Takes the workbook's language from the result a NUMBERSTRING formula was saved with. */
export function noteWorkbookNumerals(formula: string, cached: unknown): void {
  if (workbookIsKorean || typeof cached !== 'string' || !HAS_HANGUL.test(cached)) return
  workbookIsKorean = callsNumberString(formula)
}

/** Whether the engine's NUMBERSTRING results can stand for the file's cached ones. */
export function calculatesNumberString(): boolean {
  return executorInstalled && (workbookIsKorean || getLang() === 'ko')
}

type NumberStringBuiltin = BaseFunction & {
  _handleSingleObject(number: BaseValueObject, type: BaseValueObject): BaseValueObject
}

/** The builtin reads its arguments and reports their errors as Excel does; only the words change. */
export function createNumberStringExecutor(): BaseFunction | null {
  const Builtin = functionText.find(
    ([, name]) => name === FUNCTION_NAMES_TEXT.NUMBERSTRING,
  )?.[0] as unknown as (new (name: string) => NumberStringBuiltin) | undefined
  if (typeof Builtin?.prototype._handleSingleObject !== 'function') return null
  class KoreanNumberString extends Builtin {
    override _handleSingleObject(number: BaseValueObject, type: BaseValueObject): BaseValueObject {
      const result = super._handleSingleObject(number, type)
      if (result.isError() || !calculatesNumberString()) return result
      const value = Math.round(Number(number.convertToNumberObjectValue().getValue()))
      const kind = Math.trunc(Number(type.convertToNumberObjectValue().getValue()))
      return StringValueObject.create(koreanNumberString(value, kind as 1 | 2 | 3))
    }
  }
  return new KoreanNumberString(FUNCTION_NAMES_TEXT.NUMBERSTRING)
}

export function installNumberString(runtime: UniverRuntime): { dispose(): void } {
  const functionService = runtime.univer.__getInjector().get(IFunctionService)
  const name = FUNCTION_NAMES_TEXT.NUMBERSTRING
  const original = functionService.getExecutor(name) ?? undefined
  const executor = createNumberStringExecutor()
  if (!executor) return { dispose() {} }
  functionService.registerExecutors(executor)
  executorInstalled = true
  // The builtin set may land after this; take the name back once.
  const timer = setTimeout(() => {
    if (functionService.getExecutor(name) !== executor) functionService.registerExecutors(executor)
  }, 0)
  return {
    dispose() {
      clearTimeout(timer)
      executorInstalled = false
      if (original) functionService.registerExecutors(original)
    },
  }
}
