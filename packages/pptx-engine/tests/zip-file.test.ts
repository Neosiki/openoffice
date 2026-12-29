import { describe, expect, it } from 'vitest'
import type { FileHandle } from 'node:fs/promises'
import { crc32, deflateRawSync } from 'node:zlib'
import JSZip from 'jszip'
import { inMemory, readDirectory, unpack, ZipWriter, type Source } from '../src/zip-file'

const MB = 1024 * 1024

const ZEROS = new Uint8Array(4 * MB)

/** A file of any length: it only counts the zeros that are written to it in pieces like that. */
class Tape {
  size = 0
  private readonly pieces: Array<{ at: number; bytes: Buffer }> = []

  readonly handle = {
    write: async (bytes: Uint8Array, from: number) => {
      const piece = bytes.subarray(from)
      if (piece.buffer !== ZEROS.buffer)
        this.pieces.push({ at: this.size, bytes: Buffer.from(piece) })
      this.size += piece.length
      return { bytesWritten: piece.length }
    },
  } as unknown as FileHandle

  source(): Source {
    const read = (at: number, length: number): Buffer => {
      const out = Buffer.alloc(length)
      for (const piece of this.pieces) {
        const from = Math.max(at, piece.at)
        const to = Math.min(at + length, piece.at + piece.bytes.length)
        if (from < to) piece.bytes.copy(out, from - at, from - piece.at, to - piece.at)
      }
      return out
    }
    return {
      size: this.size,
      read,
      load: async (into, at) => void read(at, into.length).copy(into),
    }
  }
}

const file = (name: string, bytes: Uint8Array) => ({
  name,
  size: bytes.length,
  packed: bytes.length,
  crc: crc32(bytes),
  deflated: false,
})

describe('zip archives in files', () => {
  it('have a film longer than 4 GB, and what comes after it', async () => {
    const tape = new Tape()
    const zip = new ZipWriter(tape.handle)
    const words = Buffer.from('words')
    await zip.add(file('first.xml', words))
    await zip.write(words)
    const film = { name: 'film.mp4', size: 4.5 * 1024 * MB, packed: 4.5 * 1024 * MB, crc: 7 }
    const start = await zip.add({ ...film, deflated: false })
    for (let at = 0; at < film.size; at += ZEROS.length) await zip.write(ZEROS)
    const last = await zip.add(file('last.xml', words))
    await zip.write(words)
    const hash = await zip.end()

    const directory = readDirectory(tape.source())
    expect(directory.hash).toBe(hash)
    expect(directory.items.map(({ name }) => name)).toEqual(['first.xml', 'film.mp4', 'last.xml'])
    expect(directory.items[1]).toEqual({ ...start, ...film })
    expect(directory.items[2]).toEqual(last)
    expect(last.header).toBeGreaterThan(2 ** 32)
    // the header in front of the film says its length too, for readers that go from file to file
    const header = tape.source().read(start.header, 30 + 8 + 20)
    expect(header.readUInt32LE(18)).toBe(0xffffffff)
    expect(header.readUInt16LE(38)).toBe(1)
    expect(Number(header.readBigUInt64LE(42))).toBe(film.size)
  })

  it('have more files than 16 bits count', async () => {
    const tape = new Tape()
    const zip = new ZipWriter(tape.handle)
    for (let i = 0; i < 70_000; i++) await zip.add(file(`${i}`, new Uint8Array()))
    await zip.end()
    expect(readDirectory(tape.source()).items).toHaveLength(70_000)
  })

  it('are read by others', async () => {
    const tape = new Tape()
    const zip = new ZipWriter(tape.handle)
    const text = Buffer.from('<a/>'.repeat(500))
    const packed = deflateRawSync(text)
    await zip.add({ ...file('그림/글.xml', text), packed: packed.length, deflated: true })
    await zip.write(packed)
    await zip.add(file('plain.bin', text))
    await zip.write(text)
    await zip.end()
    const source = tape.source()
    const other = await JSZip.loadAsync(source.read(0, source.size), { checkCRC32: true })
    expect(await other.file('그림/글.xml')!.async('string')).toBe(text.toString())
    expect(await other.file('plain.bin')!.async('string')).toBe(text.toString())
  })

  it('name files as the reader of small decks does', async () => {
    const zip = new JSZip()
    for (const name of ['a//b/./c.xml', '/ppt/d.xml', 'ppt/../e.xml', 'ppt/f.xml'])
      zip.file(name, name)
    zip.folder('ppt/empty')
    const archive = await zip.generateAsync({ type: 'nodebuffer' })
    const other = await JSZip.loadAsync(archive)
    const names = Object.values(other.files).filter(({ dir }) => !dir)
    expect(
      readDirectory(inMemory(archive))
        .items.map(({ name }) => name)
        .sort(),
    ).toEqual(names.map(({ name }) => name).sort())
  })

  it('do not unpack to more or less than they say', () => {
    const data = deflateRawSync(Buffer.alloc(5000))
    const item = { name: 'part.xml', deflated: true }
    expect(unpack({ ...item, size: 5000 }, data)).toHaveLength(5000)
    expect(() => unpack({ ...item, size: 300 }, data)).toThrow('inflates past that')
    expect(() => unpack({ ...item, size: 6000 }, data)).toThrow('has 5000 bytes, not 6000')
    expect(() => unpack({ ...item, size: 5000 }, Buffer.from('no such thing'))).toThrow(
      'cannot be inflated',
    )
  })

  it('are refused when they are protected, or packed in a way no one reads', async () => {
    const zip = new JSZip()
    zip.file('part.xml', '<a/>')
    const archive = await zip.generateAsync({ type: 'nodebuffer' })
    const record = archive.indexOf(Buffer.from('PK\x01\x02', 'latin1'))
    const with16 = (at: number, value: number) => {
      const other = Buffer.from(archive)
      other.writeUInt16LE(value, record + at)
      return () => readDirectory(inMemory(other))
    }
    expect(with16(8, 1)).toThrow('encrypted')
    expect(with16(10, 9)).toThrow('unsupported compression method 9')
  })
})
