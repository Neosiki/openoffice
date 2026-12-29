/**
 * Words as Word counts them: characters of Chinese, Japanese and Korean one by one, and runs of
 * letters and digits in every other script.
 */
const ASIAN =
  /[ᄀ-ᇿ⺀-⿟、-〿぀-ヿ㄀-ㄯ㄰-㆏㇀-ㇿ㐀-䶿一-鿿가-힯豈-﫿！-｠￠-￦]|[\uD840-\uD8BF][\uDC00-\uDFFF]/g
const OTHER_WORD = /[\p{L}\p{M}\p{N}]+(?:['’-][\p{L}\p{M}\p{N}]+)*/gu

export function countWords(text: string): number {
  // a Mac may hand over Hangul and accents in their parts
  const whole = text.normalize('NFC')
  const asian = whole.match(ASIAN)?.length ?? 0
  return asian + (whole.replace(ASIAN, ' ').match(OTHER_WORD)?.length ?? 0)
}
