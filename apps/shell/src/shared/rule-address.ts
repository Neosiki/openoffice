/** Addresses in a sentence for the instructions: main and the screens tell them the same way */

const ADDRESS_START = /http|:\/\/|www\.|mailto:|xn--|[^\s@]@[^\s@]+\.\p{L}/iu
const IP_ADDRESS = /(?<![\d.])\d{1,3}(?:\.\d{1,3}){3}(?![\d.])/
/** Names with a dot in them. Browsers take the ideographic full stop for a dot as well */
const DOTTED = /[\p{L}\p{N}_-]+(?:(?:\.[\p{L}\p{N}-]+)+|\u3002[a-z]{2,})/giu
/** The end of a file name, a Korean particle after it or not. None of these is a domain */
const FILE_ENDING =
  /\.(?:docx?|hwpx?|xls[xm]?|pptx?|pdf|txt|csv|tsv|od[ts]|html?|json|epub|xmind|png|jpe?g)(?![a-z\d-])[^.]*$/i

/** Whether a sentence holds an address of the internet, written out or as a bare domain */
export function hasAddress(text: string): boolean {
  const plain = text.normalize('NFKC').replace(/\p{Cf}/gu, '')
  if (ADDRESS_START.test(plain) || IP_ADDRESS.test(plain)) return true
  return (plain.match(DOTTED) ?? []).some(
    (name) => /[.\u3002]\p{L}[\p{L}-]*\p{L}$/u.test(name) && !FILE_ENDING.test(name),
  )
}
