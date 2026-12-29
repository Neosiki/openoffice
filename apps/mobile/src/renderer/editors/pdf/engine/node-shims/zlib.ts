/**
 * Stand-in for `node:zlib` inside the PC PDF save code and pdf2docx on the
 * phone. Two calls are used. brotliDecompressSync is font-metrics' WOFF2
 * reader; the pure-JS decoder is registered by engine/fonts.ts right before
 * the first WOFF2 decode, so it is downloaded only when text is first inserted
 * or edited. deflateSync at level 6 is pdf2docx's PNG encoder; the packed
 * bytes may differ from Node's (its zlib finds other matches), what they
 * unpack to does not.
 */
import { Buffer } from 'buffer'
import { PDFContext } from 'pdf-lib'
import { notOnMobile } from './unsupported'

type BrotliDecoder = (input: Uint8Array) => Uint8Array

let decoder: BrotliDecoder | null = null

export function registerBrotliDecoder(next: BrotliDecoder): void {
  decoder = next
}

export function brotliDecompressSync(input: Uint8Array): Buffer {
  if (!decoder) throw new Error('brotli decoder not loaded yet (engine/fonts.ts loads it)')
  const out = decoder(input)
  return Buffer.from(out.buffer, out.byteOffset, out.byteLength)
}

/** The level pdf-lib's own deflate (pako) packs at, and the only one asked for */
const DEFLATE_LEVEL = 6

export function deflateSync(input: Uint8Array, options: { level?: number } = {}): Buffer {
  const level = options.level ?? DEFLATE_LEVEL
  if (level !== DEFLATE_LEVEL) notOnMobile(`zlib.deflateSync at level ${level}`)
  const out = PDFContext.create().flateStream(input).getContents()
  return Buffer.from(out.buffer, out.byteOffset, out.byteLength)
}

export const inflateSync = (): never => notOnMobile('zlib.inflateSync')
export const gzipSync = (): never => notOnMobile('zlib.gzipSync')
export const gunzipSync = (): never => notOnMobile('zlib.gunzipSync')
export const brotliCompressSync = (): never => notOnMobile('zlib.brotliCompressSync')

export default {
  brotliDecompressSync,
  inflateSync,
  deflateSync,
  gzipSync,
  gunzipSync,
  brotliCompressSync,
}
