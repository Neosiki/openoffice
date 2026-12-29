/*
 * MicroType Express LZ decoder — TypeScript port of libeot's src/lzcomp
 * (ahuff.c, bitio.c, lzcomp.c, liblzcomp.c). libeot is MPL-2.0 (see LICENSE).
 * Decompression side only; the compressor and the size-limited copy window are not ported.
 */

export class MtxError extends Error {}

/** MSB-first bit writer (BITIO in write mode); only the round-trip tests encode. */
export class BitWriter {
  private out: number[] = []
  private cur = 0
  private count = 0
  outputBit(bit: boolean): void {
    this.cur = (this.cur << 1) | (bit ? 1 : 0)
    if (++this.count === 8) {
      this.out.push(this.cur)
      this.cur = 0
      this.count = 0
    }
  }
  writeValue(value: number, numberOfBits: number): void {
    for (let i = numberOfBits - 1; i >= 0; i--) this.outputBit(((value >>> i) & 1) === 1)
  }
  bytes(): Uint8Array {
    const tail = this.count ? [this.cur << (8 - this.count)] : []
    return new Uint8Array([...this.out, ...tail])
  }
}

/** MSB-first bit reader over a byte buffer (BITIO in read mode). */
export class BitReader {
  /** The next byte, and how many bits of the one before are still to come */
  idx = 0
  bitCount = 0
  bitBuffer = 0
  constructor(readonly bytes: Uint8Array) {}

  inputBit(): boolean {
    if (this.bitCount === 0) {
      if (this.idx >= this.bytes.length) throw new MtxError('unexpected end of LZ stream')
      this.bitBuffer = this.bytes[this.idx++]!
      this.bitCount = 8
    }
    return ((this.bitBuffer >> --this.bitCount) & 1) !== 0
  }

  readValue(numberOfBits: number): number {
    let value = 0
    for (let i = 0; i < numberOfBits; i++) {
      value = (value << 1) | (this.inputBit() ? 1 : 0)
    }
    return value >>> 0
  }
}

function bitsUsed(x: number): number {
  let n = 0
  while (x > 0) {
    n++
    x >>>= 1
  }
  return n
}

/**
 * Adaptive Huffman coder (AHUFF): sibling-property tree, leaves carry symbol codes.
 *
 * Of the arrays of the original (up, left, right, code) two are left: the children of a node stand
 * side by side and always stay so, since nodes trade places with all that is below them.
 */
export class AHuff {
  /** Of a node: its first child, or for a leaf the complement of its symbol */
  private readonly down: Int32Array
  /** Of a pair of siblings: their parent */
  private readonly up: Int32Array
  private readonly weight: Int32Array
  private readonly symbolIndex: Int32Array
  private static readonly ROOT = 1

  constructor(
    private readonly bits: BitReader | null,
    private readonly range: number,
  ) {
    let bitCount2 = 0
    if (range > 256 && range < 512) bitCount2 = bitsUsed(range - 256 - 1) + 1
    this.down = new Int32Array(2 * range)
    this.up = new Int32Array(range)
    this.weight = new Int32Array(2 * range)
    this.symbolIndex = new Int32Array(range)
    for (let i = 1; i < range; i++) {
      this.down[i] = 2 * i
      this.up[i] = i
    }
    for (let i = 0; i < range; i++) {
      this.down[range + i] = ~i
      this.weight[range + i] = 1
      this.symbolIndex[i] = range + i
    }
    for (let i = range - 1; i >= AHuff.ROOT; i--)
      this.weight[i] = this.weight[2 * i]! + this.weight[2 * i + 1]!
    if (bitCount2 !== 0) {
      this.updateWeight(this.symbolIndex[256]!)
      this.updateWeight(this.symbolIndex[257]!)
      for (let i = 0; i < 12; i++) this.updateWeight(this.symbolIndex[range - 3]!)
      for (let i = 0; i < 6; i++) this.updateWeight(this.symbolIndex[range - 2]!)
    } else {
      for (let j = 0; j < 2; j++) {
        for (let i = 0; i < range; i++) this.updateWeight(this.symbolIndex[i]!)
      }
    }
  }

  private updateWeight(a: number): void {
    const { up, down, weight, symbolIndex } = this
    for (; a !== AHuff.ROOT; a = up[a >> 1]!) {
      const weightA = weight[a]!
      let b = a - 1
      // keep the sibling property: jump over the block of equal weights
      if (weight[b] === weightA) {
        do {
          b--
        } while (weight[b] === weightA)
        b++
        if (b > AHuff.ROOT) {
          const [ofA, ofB] = [down[a]!, down[b]!]
          down[a] = ofB
          down[b] = ofA
          if (ofA < 0) symbolIndex[~ofA] = b
          else up[ofA >> 1] = b
          if (ofB < 0) symbolIndex[~ofB] = a
          else up[ofB >> 1] = a
          a = b
        }
      }
      weight[a] = weightA + 1
    }
    weight[AHuff.ROOT]!++
  }

  /** Encoder mirror of readSymbol (MTX_AHUFF_WriteSymbol); used by the round-trip tests. */
  writeSymbol(out: BitWriter, symbol: number): void {
    const leaf = this.symbolIndex[symbol]!
    const path: boolean[] = []
    for (let a = leaf; a !== AHuff.ROOT; a = this.up[a >> 1]!) path.push((a & 1) === 1)
    for (let i = path.length - 1; i >= 0; i--) out.outputBit(path[i]!)
    this.updateWeight(leaf)
  }

  readSymbol(): number {
    const { down } = this
    const bits = this.bits!
    const { bytes } = bits
    let { bitBuffer, bitCount } = bits
    let a = 0
    let next = down[AHuff.ROOT]!
    do {
      if (bitCount === 0) {
        if (bits.idx >= bytes.length) throw new MtxError('unexpected end of LZ stream')
        bitBuffer = bytes[bits.idx++]!
        bitCount = 8
      }
      a = next + ((bitBuffer >> --bitCount) & 1)
      next = down[a]!
    } while (next >= 0)
    bits.bitBuffer = bitBuffer
    bits.bitCount = bitCount
    this.updateWeight(a)
    return ~next
  }
}

/** Run-length layer decoder (RUNLENGTHCOMP::SaveBytes): the first byte is the escape, then one
 *  stands for a count and the byte to repeat, or with a count of 0 for itself. */
function expandRuns(packed: Uint8Array): Uint8Array {
  const out = new ByteSink(packed.length)
  const escape = packed[0]
  for (let i = 1; i < packed.length; i++) {
    const value = packed[i]!
    if (value !== escape) {
      out.push(value)
      continue
    }
    const count = packed[++i]
    if (count === undefined) break
    if (count === 0) out.push(escape)
    else if (++i < packed.length) for (let k = count; k > 0; k--) out.push(packed[i]!)
  }
  return out.bytes()
}

class ByteSink {
  private buf: Uint8Array
  length = 0
  constructor(capacity: number) {
    this.buf = new Uint8Array(Math.max(capacity, 16))
  }
  push(v: number): void {
    if (this.length >= this.buf.length) {
      const next = new Uint8Array(this.buf.length + (this.buf.length >> 1) + 16)
      next.set(this.buf)
      this.buf = next
    }
    this.buf[this.length++] = v
  }
  bytes(): Uint8Array {
    return this.buf.slice(0, this.length)
  }
}

const PRELOAD_SIZE = 2 * 32 * 96 + 4 * 256
const LEN_WIDTH = 3
const DIST_WIDTH = 3
const BIT_RANGE = LEN_WIDTH - 1
const LEN_MIN = 2
const DIST_MIN = 1
const MAX_2BYTE_DIST = 512

/** Bytes a block may have after its end */
const PADDING = 3

/**
 * Inflate one LZCOMP block (MTX_LZCOMP_UnPackMemory).
 *
 * A block says its length in 24 bits. PowerPoint embeds fonts of 16MB and more all the same
 * (함초롬바탕, Noto Sans CJK KR Bold), cannot read them back, and draws their text with the font it
 * has for missing ones. Here they are refused too: much of the block is left when the length is up.
 */
export function unpackLz(data: Uint8Array, version: number): Uint8Array {
  const bits = new BitReader(data)
  const usingRunLength = version === 1 ? false : bits.inputBit()
  const distCoder = new AHuff(bits, 1 << DIST_WIDTH)
  const lenCoder = new AHuff(bits, 1 << LEN_WIDTH)
  const outLen = bits.readValue(24)

  // SetDistRange
  let numDistRanges = 1
  let distMax = DIST_MIN + (1 << (DIST_WIDTH * numDistRanges)) - 1
  while (distMax < outLen) {
    numDistRanges++
    distMax = DIST_MIN + (1 << (DIST_WIDTH * numDistRanges)) - 1
  }
  const DUP2 = 256 + (1 << LEN_WIDTH) * numDistRanges
  const DUP4 = DUP2 + 1
  const DUP6 = DUP4 + 1
  const NUM_SYMS = DUP6 + 1
  const symCoder = new AHuff(bits, NUM_SYMS)

  // InitializeModel: the history window starts with a fixed preload
  const window = new Uint8Array(PRELOAD_SIZE + outLen)
  let i = 0
  for (let k = 0; k < 32; k++) {
    for (let j = 0; j < 96; j++) {
      window[i++] = k
      window[i++] = j
    }
  }
  for (let j = 0; i < PRELOAD_SIZE && j < 256; j++) {
    window[i++] = j
    window[i++] = j
    window[i++] = j
    window[i++] = j
  }

  const mask = 1 << BIT_RANGE
  let pos = PRELOAD_SIZE
  const end = PRELOAD_SIZE + outLen
  while (pos < end) {
    const symbol = symCoder.readSymbol()
    if (symbol < 256) window[pos++] = symbol
    else if (symbol >= DUP2) {
      window[pos] = window[pos - 2 * (symbol - DUP2 + 1)]!
      pos++
    } else {
      // The length in groups of bits, the first of them in the symbol; then the distance
      let group = (symbol - 256) & ((1 << LEN_WIDTH) - 1)
      let value = group & ~mask
      while (group & mask) {
        group = lenCoder.readSymbol()
        value = (value << BIT_RANGE) | (group & ~mask)
      }
      let distance = 0
      for (let r = (symbol - 256) >> LEN_WIDTH; r >= 0; r--)
        distance = (distance << DIST_WIDTH) | distCoder.readSymbol()
      distance += DIST_MIN
      const length = value + LEN_MIN + (distance >= MAX_2BYTE_DIST ? 1 : 0)
      let from = pos - distance - length + 1
      if (from < 0) throw new MtxError('LZ copy before window start')
      for (const to = pos + length; pos < to; ) window[pos++] = window[from++]!
    }
  }
  if (data.length - bits.idx > PADDING) throw new MtxError('LZ block longer than it says')
  const out = window.subarray(PRELOAD_SIZE, end)
  return usingRunLength ? expandRuns(out) : out
}

function be24(b: Uint8Array, o: number): number {
  return (b[o]! << 16) | (b[o + 1]! << 8) | b[o + 2]!
}

/** Split an MTX payload into its three inflated CTF streams (unpackMtx). */
export function unpackMtx(buf: Uint8Array): [Uint8Array, Uint8Array, Uint8Array] {
  if (buf.length < 10) throw new MtxError('MTX header truncated')
  const version = buf[0]!
  const offsets = [10, be24(buf, 4), be24(buf, 7)]
  const sizes = [offsets[1]! - offsets[0]!, offsets[2]! - offsets[1]!, buf.length - offsets[2]!]
  const out: Uint8Array[] = []
  for (let k = 0; k < 3; k++) {
    if (sizes[k]! < 0 || offsets[k]! + sizes[k]! > buf.length) throw new MtxError('MTX block bounds')
    out.push(unpackLz(buf.subarray(offsets[k]!, offsets[k]! + sizes[k]!), version))
  }
  return out as [Uint8Array, Uint8Array, Uint8Array]
}
