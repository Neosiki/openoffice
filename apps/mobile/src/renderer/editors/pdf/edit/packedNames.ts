// The names in the packed parts of a PDF. A tool that compresses a file (this app's too) puts most
// objects into object streams (ISO 32000-1, 7.5.7), where nobody sees their names without
// unpacking. Only these streams are unpacked here, a little at a time: they are a small part of
// a file, whose size is in its pictures and fonts. No React, no PDF library.

import { breather, type Breathe } from './breather'

/** Looked through at once. */
const LOOK_BYTES = 1 << 20
/** Unpacked at once. */
const UNPACK_BYTES = 1 << 15
/** The dictionary of an object stream is shorter than this. */
const DICT_BYTES = 1024

/** What names an object stream in its dictionary, which is never packed itself. */
export const OBJECT_STREAM = '/ObjStm'
const STREAM_END = 'endstream'

/** Where these ASCII letters stand in the file, from `from` on and beginning before `to`; -1: nowhere. */
export function placeOf(file: Uint8Array, word: string, from = 0, to = file.length): number {
  const part = to < file.length ? file.subarray(0, to) : file
  const first = word.charCodeAt(0)
  const second = word.charCodeAt(1)
  for (let at = part.indexOf(first, from); at >= 0; at = part.indexOf(first, at + 1)) {
    // packed data is full of first letters: most end here
    if (word.length > 1 && file[at + 1] !== second) continue
    let same = 2
    while (same < word.length && file[at + same] === word.charCodeAt(same)) same++
    if (same >= word.length) return at
  }
  return -1
}

/** One character for each byte. */
const latin = new TextDecoder('latin1')
const textOf = (file: Uint8Array, from: number, to: number) =>
  latin.decode(file.subarray(Math.max(0, from), Math.max(0, to)))

/** Where the packed bytes may end: the length that is written, or the word after them. */
function endsOf(file: Uint8Array, start: number, dict: string): number[] {
  const length = /\/Length\s+(\d+)(?!\d|\s+\d+\s+R)/.exec(dict)
  if (length) {
    const end = start + Number(length[1])
    if (/^\s*endstream/.test(textOf(file, end, end + 12))) return [end]
  }
  const end = placeOf(file, STREAM_END, start)
  if (end < 0) return []
  // a line end before the word belongs to neither, but can look like the last byte of the data
  const before = textOf(file, end - 2, end)
  return [
    ...(before === '\r\n' ? [end - 2] : []),
    ...(/[\r\n]$/.test(before) ? [end - 1] : []),
    end,
  ]
}

/** Calls `seen` with the unpacked text, piece by piece; false when the bytes are no such data. */
async function unpack(
  packed: Uint8Array,
  seen: (text: string) => void,
  breathe: Breathe,
): Promise<boolean> {
  const { readable, writable } = new DecompressionStream('deflate')
  const writer = writable.getWriter()
  const feed = async () => {
    for (let at = 0; at < packed.length; at += UNPACK_BYTES) {
      // a copy: the file itself must not go anywhere
      await writer.write(packed.slice(at, at + UNPACK_BYTES))
    }
    await writer.close()
  }
  const fed = feed().then(
    () => true,
    () => false,
  )
  const reader = readable.getReader()
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return await fed
      seen(latin.decode(value))
      await breathe()
    }
  } catch {
    return false
  }
}

/** Old web views cannot unpack. */
export const canLookInPacked = (): boolean => typeof DecompressionStream === 'function'

/** Which of `names` stand in the packed parts of a file. What cannot be unpacked is left out. */
export async function packedNames(
  file: Uint8Array,
  names: readonly string[],
): Promise<ReadonlySet<string>> {
  const found = new Set<string>()
  if (!canLookInPacked()) return found
  const overlap = Math.max(...names.map((name) => name.length)) - 1
  const { breathe, done } = breather()

  const lookIn = async (at: number) => {
    const head = textOf(file, at - DICT_BYTES, at)
    const tail = textOf(file, at, at + DICT_BYTES)
    const opened = /stream\r?\n/.exec(tail)
    if (!opened) return
    const dict = head.slice(head.lastIndexOf('obj') + 3) + tail.slice(0, opened.index)
    // the usual filter alone; what is not packed is seen in the file itself
    if (!/\/Filter\s*(\/FlateDecode|\[\s*\/FlateDecode\s*\])/.test(dict)) return
    const start = at + opened.index + opened[0].length
    for (const end of endsOf(file, start, dict)) {
      let rest = ''
      const look = (text: string) => {
        const all = rest + text
        for (const name of names) if (!found.has(name) && all.includes(name)) found.add(name)
        rest = all.slice(-overlap)
      }
      if (await unpack(file.subarray(start, end), look, breathe)) return
    }
  }

  for (let from = 0; from < file.length && found.size < names.length; from += LOOK_BYTES) {
    const to = from + LOOK_BYTES
    let at = placeOf(file, OBJECT_STREAM, from, to)
    while (at >= 0 && found.size < names.length) {
      await lookIn(at)
      at = placeOf(file, OBJECT_STREAM, at + 1, to)
    }
    await breathe()
  }
  done()
  return found
}
