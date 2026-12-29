/**
 * What every value finder needs of a text: a twin in plain digits, the addresses no
 * value is counted in, and which of several overlapping finds stays.
 *
 * A paragraph may be a megabyte long, so every pattern of the finders starts at a
 * place it cannot start at twice and repeats blanks and digits a bounded number of
 * times: the time taken grows with the length of the text and nothing else.
 */

export interface Span {
  start: number
  end: number
}

/** The digit zero in the other scripts the app's languages write numbers in */
const ZEROS = [0x0660, 0x06f0, 0x0966, 0x0e50, 0xff10]
const FULL_WIDTH = 0xfee0
const TWINNED = /[\u0660-\u0669\u06f0-\u06f9\u0966-\u096f\u0e50-\u0e59\u2010\u2011\uff01-\uff5e]/g

const zeroOf = (code: number) => ZEROS.find((zero) => code >= zero && code < zero + 10)

/** The same text, offset for offset, with full-width signs and other digits as plain ones */
export function plainTwin(text: string): string {
  return text.replace(TWINNED, (char) => {
    const code = char.charCodeAt(0)
    if (code > 0xff00) return String.fromCharCode(code - FULL_WIDTH)
    const zero = zeroOf(code)
    return zero === undefined ? '-' : String(code - zero)
  })
}

/** `plain` in the digits and the signs of `model`: full-width ones where the text has those */
export function inDigitsOf(model: string, plain: string): string {
  if (/^[\0-\x7f]*$/.test(model)) return plain
  const zero = [...model]
    .map((char) => zeroOf(char.charCodeAt(0)))
    .find((found) => found !== undefined)
  return plain.replace(/[!-~]/g, (char) => {
    if (/\d/.test(char)) return zero ? String.fromCharCode(zero + Number(char)) : char
    const wide = String.fromCharCode(char.charCodeAt(0) + FULL_WIDTH)
    return model.includes(wide) || (zero === 0xff10 && !model.includes(char)) ? wide : char
  })
}

/**
 * A match cut into its groups, as the text (not its twin) has them. The pattern must
 * put every character it takes into exactly one group.
 */
export function piecesOf(text: string, match: RegExpExecArray): string[] {
  let at = match.index
  return match.slice(1).map((group: string | undefined) => {
    const piece = text.slice(at, at + (group?.length ?? 0))
    at += piece.length
    return piece
  })
}

/** Runs a sticky pattern at one offset */
export function matchAt(pattern: RegExp, text: string, at: number): RegExpExecArray | null {
  pattern.lastIndex = at
  return pattern.exec(text)
}

/**
 * Of finds that overlap the longest stays, and of equally long ones the first. Finds
 * of exactly the same characters stay together. In the order of the text.
 */
export function keepLongest<T extends Span>(finds: readonly T[]): T[] {
  const apart = finds.every(({ start, end }, i) => {
    const last = finds[i - 1]
    return !last || start >= last.end || (start === last.start && end === last.end)
  })
  if (apart) return [...finds]
  const byLength = new Map<number, T[]>()
  let size = 0
  for (const find of finds) {
    size = Math.max(size, find.end)
    const same = byLength.get(find.end - find.start)
    if (same) same.push(find)
    else byLength.set(find.end - find.start, [find])
  }
  const kept: T[] = []
  const taken = new Uint8Array(size)
  /** Where a kept find starts, its end */
  const ends = new Uint32Array(size)
  for (const length of [...byLength.keys()].sort((a, b) => b - a))
    for (const find of byLength.get(length)!.sort((a, b) => a.start - b.start)) {
      if (ends[find.start] !== find.end) {
        // whatever was kept before is at least as long, so it covers an end of this one
        if (taken[find.start] || taken[find.end - 1]) continue
        taken.fill(1, find.start, find.end)
        ends[find.start] = find.end
      }
      kept.push(find)
    }
  return kept.sort((a, b) => a.start - b.start)
}

// ---------------------------------------------------------------------------
// Addresses and paths

const WEB_START = /(?<![\w.])(?:(?:https?|ftp|file):\/\/|mailto:|www\.)/gi
const WEB_RUN = /[^\s<>"'`()（）「」『』]+/y
const WEB_GROUP = /\([^\s<>"'`()]{0,200}\)/y

const MAIL_LEFT = /[\w.%+-]/
const MAIL_RIGHT = /[A-Za-z0-9-]{1,63}(?:\.[A-Za-z0-9-]{1,63}){1,8}/y

const DRIVE_START = /(?<![A-Za-z0-9])[A-Za-z]:[\\/](?![\\/])|(?<!\\)\\\\(?=[^\\\s])/g
const DRIVE_FOLDER = /[^\\/:*?"<>|\r\n\t]{1,255}[\\/]/y
/** The last part may hold blanks when an extension ends it */
const DRIVE_FILE = /[^\\/:*?"<>|\r\n\t]{0,120}?\.[A-Za-z][A-Za-z0-9]{1,4}(?![A-Za-z0-9])/y
const DRIVE_NAME = /[^\\/:*?"<>|\s]*/y

const ROOT_PATH =
  /(?<![\p{L}\p{N}_.~/\\-])(?:~|\.{1,2})?\/(?=[\p{L}_.])(?:[^\s/"'<>|()]+\/){2,}[^\s/"'<>|()]*/gu

const TOKEN = /[^\s"'<>|,;:*?]+/g
const EXTENSION = /\.([A-Za-z][A-Za-z0-9]{1,4})(?![A-Za-z0-9])/g
const DOMAIN = /^(?:[A-Za-z0-9-]{1,63}\.){1,8}[A-Za-z]{2,24}\//
const FILE_TYPES = new Set(
  (
    'doc docx docm dotx hwp hwpx hwt odt ods odp rtf txt md markdown pdf epub ppt pptx pptm ppsx ' +
    'xls xlsx xlsm xlsb csv tsv xmind drawio html htm xml json yaml yml js ts tsx jsx css py java ' +
    'sql log ini cfg png jpg jpeg gif bmp webp svg heic tif tiff psd mp3 m4a wav mp4 mov avi mkv ' +
    'zip 7z rar tar gz exe msi dmg apk eml msg ics'
  ).split(' '),
)

/** Where a path or a file name inside a token without blanks starts and ends */
function fileIn(token: string): Span | null {
  if (DOMAIN.test(token)) return { start: 0, end: token.length }
  let end = 0
  for (const match of token.matchAll(EXTENSION))
    if (FILE_TYPES.has(match[1]!.toLowerCase())) end = match.index + match[0].length
  if (!end) return null
  // "3/13(notice.docx)": the name starts inside the bracket that is still open at its end
  const open: number[] = []
  for (let i = 0; i < end; i++) {
    if (token[i] === '(') open.push(i + 1)
    else if (token[i] === ')') open.pop()
  }
  return { start: open.at(-1) ?? 0, end }
}

function webAddresses(text: string, out: Span[]): void {
  WEB_START.lastIndex = 0
  for (let match; (match = WEB_START.exec(text));) {
    let end = WEB_START.lastIndex
    for (;;) {
      if (matchAt(WEB_RUN, text, end)) end = WEB_RUN.lastIndex
      if (!matchAt(WEB_GROUP, text, end)) break
      end = WEB_GROUP.lastIndex
    }
    out.push({ start: match.index, end })
    WEB_START.lastIndex = end
  }
}

function mailAddresses(text: string, out: Span[]): void {
  for (let at = text.indexOf('@'); at >= 0; at = text.indexOf('@', at + 1)) {
    if (!matchAt(MAIL_RIGHT, text, at + 1)) continue
    let start = at
    while (start > 0 && at - start < 64 && MAIL_LEFT.test(text[start - 1]!)) start--
    if (start < at) out.push({ start, end: MAIL_RIGHT.lastIndex })
  }
}

function drivePaths(text: string, out: Span[]): void {
  DRIVE_START.lastIndex = 0
  for (let match; (match = DRIVE_START.exec(text));) {
    let end = DRIVE_START.lastIndex
    while (matchAt(DRIVE_FOLDER, text, end)) end = DRIVE_FOLDER.lastIndex
    if (matchAt(DRIVE_FILE, text, end)) end = DRIVE_FILE.lastIndex
    else if (matchAt(DRIVE_NAME, text, end)) end = DRIVE_NAME.lastIndex
    out.push({ start: match.index, end })
    DRIVE_START.lastIndex = Math.max(end, DRIVE_START.lastIndex)
  }
}

/** Web and mail addresses, file paths and file names: a value in one of them is not counted */
export function addressesIn(text: string): Span[] {
  const found: Span[] = []
  if (/[@.\\/:]/.test(text)) {
    webAddresses(text, found)
    mailAddresses(text, found)
    drivePaths(text, found)
    for (const match of text.matchAll(ROOT_PATH))
      found.push({ start: match.index, end: match.index + match[0].length })
    for (const { index, 0: token } of text.matchAll(TOKEN)) {
      const file = /\.[A-Za-z]/.test(token) ? fileIn(token) : null
      if (file) found.push({ start: index + file.start, end: index + file.end })
    }
  }
  return joinSpans(found)
}

/** The same characters in as few spans as they need, in order and apart */
export function joinSpans(spans: readonly Span[]): Span[] {
  const joined: Span[] = []
  for (const { start, end } of [...spans].sort((a, b) => a.start - b.start)) {
    const last = joined.at(-1)
    if (last && start < last.end) last.end = Math.max(last.end, end)
    else joined.push({ start, end })
  }
  return joined
}

/** Tells whether a find lies inside one of `spans`, which are in order and apart */
export function insideOf(spans: readonly Span[]): (find: Span) => boolean {
  return (find) => {
    let low = 0
    let high = spans.length
    while (low < high) {
      const middle = (low + high) >> 1
      if (spans[middle]!.end <= find.start) low = middle + 1
      else high = middle
    }
    const span = spans[low]
    return span !== undefined && span.start <= find.start && find.end <= span.end
  }
}
