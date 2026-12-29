/**
 * The preview in a Hangul file: the beginning of its text, which other programs show and
 * search without opening the document. A line per paragraph, `<...>` around a cell or a
 * text box, and nothing that says where a line comes from. So the two texts are laid side
 * by side, and what changes in the one changes in the other at the same place.
 */
import type { PieceChanges, Parts } from './parts'
import type { PlaceArea } from './types'
import type { Piece, UnitSource } from './units'

const PREVIEW = 'Preview/PrvText.txt'

/** Hangul cuts the preview after so many characters */
const LENGTH = 1022

const SHOWN: ReadonlySet<PlaceArea> = new Set(['body', 'table', 'textbox'])

/** What the two texts do not agree on: spaces, and the brackets the preview adds */
const SILENT = /[\s<>]+/g
const heard = (text: string) => text.replace(SILENT, '')

/** How far to look for the next characters that are the same, and how many it takes */
const REACH = 2000
const ENOUGH = 6

/** For each character of a text its place in the preview; -1 for one the preview does not have */
function placesIn(preview: string, text: string): Int32Array {
  const places = new Int32Array(text.length).fill(-1)
  let at = 0
  let next = 0
  while (at < text.length && next < preview.length) {
    let same = 0
    while (at + same < text.length && text[at + same] === preview[next + same]) same++
    const isEnd = at + same === text.length || next + same === preview.length
    if (same < ENOUGH && !isEnd) {
      // One of the two has something here that the other has not: a number, a field, an
      // object. The few characters that are the same are so by chance.
      const more = preview.slice(next, next + REACH).indexOf(text.slice(at, at + ENOUGH))
      const less = text.slice(at, at + REACH).indexOf(preview.slice(next, next + ENOUGH))
      if (more >= 0 || less >= 0) {
        if (less < 0 || (more >= 0 && more <= less)) next += more
        else at += less
        continue
      }
    }
    for (let n = 0; n < same; n++) places[at + n] = next + n
    // one character stands for another, or a longer stretch of the same has come to its end
    const other = same < ENOUGH ? 1 : 0
    at += same + other
    next += same + other
  }
  return places
}

/** The preview in one of the encodings it is found in; undefined for anything else */
function decodePreview(bytes: Uint8Array): { text: string; encoding: 'utf8' | 'utf16le' } | null {
  for (const encoding of ['utf8', 'utf16le'] as const) {
    try {
      const decoder = new TextDecoder(encoding === 'utf8' ? 'utf-8' : 'utf-16le', {
        fatal: true,
        ignoreBOM: true,
      })
      const text = decoder.decode(bytes)
      if (!text.includes('\0')) return { text, encoding }
    } catch {
      // not in this one
    }
  }
  return null
}

const byPosition = (a: Piece, b: Piece) => a.start - b.start

/** The pieces the preview is made of, in the order of the document */
function shownPieces(sources: readonly UnitSource[]): Piece[] {
  const parts = new Map<string, Piece[]>()
  for (const { unit, runs } of sources) {
    if (!SHOWN.has(unit.where.area)) continue
    for (const run of runs) {
      if ('fixed' in run) continue
      const pieces = parts.get(run.part)
      if (pieces) pieces.push(run)
      else parts.set(run.part, [run])
    }
  }
  return [...parts.values()].flatMap((pieces) => pieces.sort(byPosition))
}

/** A text as the preview writes it, all in one line */
const inOneLine = (text: string) => text.replace(/[\r\n]+/g, '').replace(/\s/g, ' ')

/** The preview after these changes of the document's text; no entry when it stays as it is */
export function changedPreview(
  file: Parts,
  sources: readonly UnitSource[],
  changes: PieceChanges,
): ReadonlyMap<string, Uint8Array> {
  const out = new Map<string, Uint8Array>()
  const decoded = decodePreview(file.zip.get(PREVIEW)?.read() ?? new Uint8Array())
  if (!decoded) return out
  const was = decoded.text
  /** where each heard character of the preview stands in it */
  const positions = Array.from(was.matchAll(/[^\s<>]/g), ({ index }) => index)
  const pieces = shownPieces(sources)
  const places = placesIn(heard(was), pieces.map(({ text }) => heard(text)).join(''))

  /** the stretch of the preview that shows these characters; null when it does not */
  const shown = (from: number, to: number): { from: number; to: number } | null => {
    let end = to
    while (end > from && places[end - 1]! < 0) end--
    const first = places[from] ?? -1
    const last = places[end - 1] ?? -1
    const isWhole = last - first === end - 1 - from && (end === to || last === positions.length - 1)
    if (end === from || first < 0 || !isWhole) return null
    return { from: positions[first]!, to: positions[last]! + 1 }
  }

  let now = ''
  let at = 0
  let start = 0
  for (const piece of pieces) {
    for (const { from, to, text } of changes.get(piece) ?? []) {
      const first = start + heard(piece.text.slice(0, from)).length
      const last = first + heard(piece.text.slice(from, to)).length
      let stretch = shown(first, last)
      if (first === last) {
        // nothing to be seen goes: the new text stands after the character before it
        const [before, after] = [shown(first - 1, first), shown(first, first + 1)]
        const place = first > start ? before?.to : after?.from
        stretch = place === undefined ? null : { from: place, to: place }
      }
      if (!stretch || stretch.from < at) continue
      now += was.slice(at, stretch.from) + inOneLine(text)
      at = stretch.to
    }
    start += heard(piece.text).length
  }
  now += was.slice(at)
  now = now.slice(0, Math.max(LENGTH, was.length))
  if (now !== was) out.set(PREVIEW, Buffer.from(now, decoded.encoding))
  return out
}
