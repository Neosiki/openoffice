/**
 * The parts of a package by their paths.
 *
 * A part is its bytes, or stands for bytes that are still in a file: the pictures and films of a
 * large deck stay where they are (package-file.ts) until something wants to look at them. PartMap
 * is a map of bytes to whoever reads one part. Who goes through all of them, to keep, compare or
 * write them, takes the parts themselves and reads nothing.
 */

/** Stands for bytes in a file. Other bytes are another part, so its identity tells them apart. */
export interface FilePart {
  /** How many bytes there are */
  readonly size: number
  /** All of them; throws when they can no longer be read */
  bytes(): Uint8Array
  /** All of them, read without holding up the app */
  load(): Promise<Uint8Array>
  /** The first of them, enough to see what they are */
  head(): Uint8Array
  /** Those from one place to another, PIECE by PIECE, without the rest */
  pieces(from: number, to: number): AsyncGenerator<Uint8Array>
}

export type Part = Uint8Array | FilePart

const read = (part: Part): part is Uint8Array => ArrayBuffer.isView(part)

export const partBytes = (part: Part): Uint8Array => (read(part) ? part : part.bytes())

export const partSize = (part: Part): number => (read(part) ? part.byteLength : part.size)

/** The first bytes, enough to see what they are */
export const partHead = (part: Part): Uint8Array => (read(part) ? part : part.head())

export const loadPart = async (part: Part): Promise<Uint8Array> => (read(part) ? part : part.load())

export const PIECE = 1024 * 1024

/** The bytes from one place to another, one piece after the other */
export async function* partPieces(
  part: Part,
  from: number,
  to: number,
): AsyncGenerator<Uint8Array> {
  if (!read(part)) yield* part.pieces(from, to)
  else for (let at = from; at < to; at += PIECE) yield part.subarray(at, Math.min(at + PIECE, to))
}

/** More than this is not read only to see whether it is the same as something else */
const COMPARED = 64 * 1024 * 1024

/** Whether two parts have the same bytes. Two long ones count as different unless they are one. */
export function sameParts(a: Part, b: Part): boolean {
  if (a === b) return true
  const size = partSize(a)
  if (size !== partSize(b) || size > COMPARED) return false
  const [one, other] = [partBytes(a), partBytes(b)]
  for (let i = 0; i < size; i++) if (one[i] !== other[i]) return false
  return true
}

export class PartMap extends Map<string, Uint8Array> {
  constructor(parts: Iterable<readonly [string, Part]> = []) {
    super()
    for (const [path, part] of parts) this.set(path, part)
  }

  /** The part itself, not read */
  part(path: string): Part | undefined {
    return super.get(path)
  }

  /** All of them with their paths, not read */
  parts(): IterableIterator<[string, Part]> {
    return super.entries()
  }

  /** All of them, not read */
  unread(): IterableIterator<Part> {
    return super.values()
  }

  /** Puts back what a copy of `parts()` held. */
  restore(parts: Iterable<readonly [string, Part]>): void {
    this.clear()
    for (const [path, part] of parts) this.set(path, part)
  }

  override set(path: string, part: Part): this {
    return super.set(path, part as Uint8Array)
  }

  override get(path: string): Uint8Array | undefined {
    const part = this.part(path)
    return part && partBytes(part)
  }

  override *entries(): MapIterator<[string, Uint8Array]> {
    for (const [path, part] of this.parts()) yield [path, partBytes(part)]
  }

  override *values(): MapIterator<Uint8Array> {
    for (const [, bytes] of this.entries()) yield bytes
  }

  override [Symbol.iterator](): MapIterator<[string, Uint8Array]> {
    return this.entries()
  }

  override forEach(
    callback: (bytes: Uint8Array, path: string, parts: Map<string, Uint8Array>) => void,
    thisArg?: unknown,
  ): void {
    for (const [path, bytes] of this.entries()) callback.call(thisArg, bytes, path, this)
  }
}
