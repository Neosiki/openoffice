import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import JSZip from 'jszip'
import {
  addElement,
  commitSaved,
  openPptx,
  savePptx,
  setSlideNotes,
  type OpenedPptx,
  type Part,
} from '../src/index'
import {
  closeFilesOf,
  deckFileHash,
  keepInMemory,
  moveToSaved,
  openPptxFile,
  openRecoveryCopy,
  savePptxToFile,
  writeRecoveryCopy,
} from '../src/package-file'
import { inMemory, readDirectory } from '../src/zip-file'

const FILM = 'ppt/media/film1.mp4'
const DRAWING = 'ppt/media/drawing1.emf'

let dir: string
let deck: string
const open: OpenedPptx[] = []

/** A deck with a film, which is stored, and a drawing, which is packed */
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'package-file-'))
  deck = join(dir, 'deck.pptx')
  const fixture = join(
    dirname(fileURLToPath(import.meta.url)),
    'fixtures/01_standard_business.pptx',
  )
  const zip = await JSZip.loadAsync(readFileSync(fixture))
  zip.file(FILM, noise(300_000), { compression: 'STORE' })
  zip.file(DRAWING, new Uint8Array(200_000).fill(7), { compression: 'DEFLATE' })
  writeFileSync(deck, await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }))
})

afterEach(() => {
  for (const opened of open.splice(0)) closeFilesOf(parts(opened), [])
  rmSync(dir, { recursive: true, force: true })
})

function noise(length: number, seed = 0x2545f491): Uint8Array {
  const out = new Uint8Array(length)
  for (let i = 0; i < length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    out[i] = seed >>> 24
  }
  return out
}

/** The same deck as another program would write it: another order, and what was packed is not */
async function rewritten(path: string): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(readFileSync(path))
  const other = new JSZip()
  other.file('ppt/media/new.png', noise(50_000, 1), { compression: 'STORE' })
  for (const { name, dir } of Object.values(zip.files).reverse()) {
    if (dir) continue
    const packed = name === FILM || /\.(xml|rels)$/.test(name)
    other.file(name, await zip.file(name)!.async('uint8array'), {
      compression: packed ? 'DEFLATE' : 'STORE',
    })
  }
  return other.generateAsync({ type: 'uint8array' })
}

async function joined(pieces: AsyncIterable<Uint8Array>): Promise<Uint8Array> {
  const all: Uint8Array[] = []
  for await (const piece of pieces) all.push(piece)
  return new Uint8Array(Buffer.concat(all))
}

/** toEqual takes half a second for a film */
const same = (bytes: Uint8Array | null, others: Uint8Array): boolean =>
  bytes !== null && Buffer.compare(bytes, others) === 0

const parts = (opened: OpenedPptx): Part[] => [...opened.archive.entries.unread()]
const film = (opened: OpenedPptx): Part => opened.archive.entries.part(FILM)!
const inFile = (part: Part): boolean => !(part instanceof Uint8Array)

/** The deck with everything but its XML left in the file */
async function openLarge(path = deck): Promise<OpenedPptx> {
  const opened = await openPptxFile(path, 0)
  open.push(opened)
  return opened
}

/** Saves over `target` as the app does: beside it first, then in its place */
async function save(opened: OpenedPptx, target = deck, kept: Part[] = []): Promise<void> {
  const written = `${target}.tmp`
  const saved = await savePptxToFile(opened, written)
  await moveToSaved(saved, written, target, [...parts(opened), ...kept])
  renameSync(written, target)
  commitSaved(opened)
}

/** What must not be there when another file takes the place of this one, on Windows */
const isLetGo = (path: string): boolean => {
  const other = `${path}.other`
  writeFileSync(other, readFileSync(path))
  try {
    renameSync(other, path)
    return true
  } catch {
    unlinkSync(other)
    return process.platform !== 'win32'
  }
}

describe('a deck opened from its file', () => {
  it('has the parts and slides it has when it is opened from memory', async () => {
    const small = await openPptxFile(deck)
    const large = await openLarge()
    const memory = await openPptx(readFileSync(deck))
    for (const opened of [small, large]) {
      expect([...opened.archive.entries.keys()]).toEqual([...memory.archive.entries.keys()])
      for (const [path, bytes] of memory.archive.entries)
        expect(Buffer.compare(opened.archive.readBytes(path)!, bytes), path).toBe(0)
      expect(opened.deck.slides.map((s) => s.originalXml)).toEqual(
        memory.deck.slides.map((s) => s.originalXml),
      )
      expect(opened.deck.size).toEqual(memory.deck.size)
    }
  })

  it('leaves pictures and films in a large one, and lets go of the file of a small one', async () => {
    const small = await openPptxFile(deck)
    expect(parts(small).some(inFile)).toBe(false)
    expect(isLetGo(deck)).toBe(true)

    const large = await openLarge()
    for (const [path, part] of large.archive.entries.parts())
      expect(inFile(part), path).toBe(!/\.(xml|rels)$/.test(path))
  })

  it('reads the start and pieces of a part, packed or not', async () => {
    const { entries } = (await openLarge()).archive
    const all = noise(300_000)
    const stored = entries.part(FILM) as Exclude<Part, Uint8Array>
    expect(stored.size).toBe(all.length)
    expect(stored.head()).toEqual(all.slice(0, 64))
    expect(await joined(stored.pieces(299_990, 300_000))).toEqual(all.slice(299_990))
    expect(same(await stored.load(), all)).toBe(true)
    const packed = entries.part(DRAWING) as Exclude<Part, Uint8Array>
    expect(packed.head()).toEqual(new Uint8Array(64).fill(7))
    expect(await joined(packed.pieces(10, 15))).toEqual(new Uint8Array(5).fill(7))
    expect(same(await packed.load(), new Uint8Array(200_000).fill(7))).toBe(true)
  })

  it('stays readable when another program puts a file in its place, or deletes it', async () => {
    const opened = await openLarge()
    // what Word, PowerPoint and Explorer do: the old file goes out of the way first
    renameSync(deck, `${deck}.old`)
    writeFileSync(deck, 'another file')
    unlinkSync(`${deck}.old`)
    expect(same(opened.archive.readBytes(FILM), noise(300_000))).toBe(true)
  })

  it('finds its parts again when another program writes over the file', async () => {
    const opened = await openLarge()
    const drawing = opened.archive.entries.part(DRAWING)!
    const zip = await JSZip.loadAsync(readFileSync(deck))
    // the film under another name, behind something new; the drawing is gone
    zip.remove(FILM)
    zip.remove(DRAWING)
    zip.file('ppt/media/new.png', noise(50_000, 1))
    zip.file('ppt/media/media9.mp4', noise(300_000))
    writeFileSync(deck, await zip.generateAsync({ type: 'uint8array' }))
    expect(same(opened.archive.readBytes(FILM), noise(300_000))).toBe(true)
    expect(() => (drawing as Exclude<Part, Uint8Array>).bytes()).toThrow('no longer in the file')
  })

  it('reads them as they are packed there now', async () => {
    const other = await rewritten(deck)
    for (const read of [
      (part: Exclude<Part, Uint8Array>) => part.bytes(),
      (part: Exclude<Part, Uint8Array>) => part.load(),
      (part: Exclude<Part, Uint8Array>) => joined(part.pieces(0, part.size)),
    ]) {
      const { entries } = (await openLarge()).archive
      const [stored, packed] = [FILM, DRAWING].map((path) => entries.part(path)!)
      const before = readFileSync(deck)
      writeFileSync(deck, other)
      expect(same(await read(stored as Exclude<Part, Uint8Array>), noise(300_000))).toBe(true)
      expect(
        same(await read(packed as Exclude<Part, Uint8Array>), new Uint8Array(200_000).fill(7)),
      ).toBe(true)
      writeFileSync(deck, before)
    }
    const opened = await openLarge()
    writeFileSync(deck, other)
    await save(opened, join(dir, 'other.pptx'))
    const { archive } = await openPptx(readFileSync(join(dir, 'other.pptx')))
    expect(same(archive.readBytes(FILM), noise(300_000))).toBe(true)
    expect(same(archive.readBytes(DRAWING), new Uint8Array(200_000).fill(7))).toBe(true)
  })

  it('refuses what is no archive, is cut off or says one thing and has another', async () => {
    const bad = async (bytes: Uint8Array) => {
      const path = join(dir, 'bad.pptx')
      writeFileSync(path, bytes)
      await expect(openPptxFile(path)).rejects.toThrow(/zip|pptx/)
      expect(isLetGo(path)).toBe(true)
    }
    const good = readFileSync(deck)
    await bad(new Uint8Array(100))
    await bad(good.subarray(0, good.length - 500))
    // the first record of the directory says its XML is shorter than it is
    const lie = Buffer.from(good)
    lie.writeUInt32LE(300, lie.indexOf(Buffer.from('PK\x01\x02', 'latin1')) + 24)
    await bad(lie)
  })
})

describe('saving', () => {
  it('copies what stayed in the file as it is, and packs the rest', async () => {
    const opened = await openLarge()
    setSlideNotes(opened, 0, 'New notes')
    const target = join(dir, 'copy.pptx')
    await savePptxToFile(opened, target)
    const items = (path: string) =>
      new Map(readDirectory(inMemory(readFileSync(path))).items.map((item) => [item.name, item]))
    const [before, after] = [items(deck), items(target)]
    for (const [path, part] of opened.archive.entries.parts()) {
      if (!inFile(part)) continue
      const { size, packed, crc, deflated } = before.get(path)!
      expect(after.get(path), path).toMatchObject({ size, packed, crc, deflated })
    }
    const again = await openPptx(readFileSync(target))
    for (const [path, bytes] of opened.archive.entries)
      expect(Buffer.compare(again.archive.readBytes(path)!, bytes), path).toBe(0)
  })

  it('goes on reading from the file that took the place of the deck', async () => {
    const opened = await openLarge()
    const part = film(opened)
    for (let i = 0; i < 3; i++) {
      addElement(opened.deck.slides[0]!, {
        kind: 'textbox',
        offset: { x: 0, y: 0, cx: 914400, cy: 914400 },
        paragraphs: [{ runs: [{ text: `Saved ${i}` }] }],
      })
      await save(opened)
      // the same part, so that what is shown of it stays
      expect(film(opened)).toBe(part)
      expect(same(opened.archive.readBytes(FILM), noise(300_000))).toBe(true)
    }
    const again = await openPptx(readFileSync(deck))
    expect(again.archive.readText(again.deck.slides[0]!.path)).toContain('Saved 2')
  })

  it('keeps what an undo may bring back, though the deck has it no more', async () => {
    const opened = await openLarge()
    const before = new Map(opened.archive.entries.parts())
    opened.archive.entries.delete(FILM)
    await save(opened, deck, [...before.values()])
    expect((await openPptx(readFileSync(deck))).archive.has(FILM)).toBe(false)

    opened.archive.entries.restore(before)
    expect(same(opened.archive.readBytes(FILM), noise(300_000))).toBe(true)
    await save(opened)
    expect(same((await openPptx(readFileSync(deck))).archive.readBytes(FILM), noise(300_000))).toBe(
      true,
    )
  })

  it('lets go of the deck when it was saved under another name', async () => {
    const opened = await openLarge()
    const other = join(dir, 'other.pptx')
    await save(opened, other)
    expect(isLetGo(deck)).toBe(true)
    unlinkSync(deck)
    expect(same(opened.archive.readBytes(FILM), noise(300_000))).toBe(true)
  })

  it('does not take a part from another deck that is read from the same file', async () => {
    const [one, two] = [await openLarge(), await openLarge()]
    one.archive.entries.delete(FILM)
    await save(one, deck, parts(two))
    expect(same(two.archive.readBytes(FILM), noise(300_000))).toBe(true)
    // and a part that both have goes with the first, and stays when that is closed
    const shared = film(two)
    one.archive.entries.set('ppt/media/shared.mp4', shared)
    await save(one, deck, parts(two))
    closeFilesOf(parts(one), parts(two))
    expect(same(two.archive.readBytes(FILM), noise(300_000))).toBe(true)
    // it has the name it has there, not the one it came with
    const { archive } = await openPptx(readFileSync(deck))
    expect(same(archive.readBytes('ppt/media/shared.mp4'), noise(300_000))).toBe(true)
    expect(archive.has(FILM)).toBe(false)
  })

  it('fails when another program writes over the file while it is copied', async () => {
    const long = new Uint8Array(new Uint32Array(3_000_000).map((_, i) => i >> 4).buffer)
    const zip = await JSZip.loadAsync(readFileSync(deck))
    zip.file(FILM, long, { compression: 'STORE' })
    writeFileSync(deck, await zip.generateAsync({ type: 'uint8array' }))
    const other = await rewritten(deck)

    const opened = await openLarge()
    const written = `${deck}.tmp`
    const saved = savePptxToFile(opened, written)
    while (!existsSync(written) || statSync(written).size < 5_000_000)
      await new Promise((resolve) => setImmediate(resolve))
    writeFileSync(deck, other)
    await expect(saved).rejects.toThrow()
    // the next one takes it as it is now
    await save(opened)
    expect(same((await openPptxFile(deck)).archive.readBytes(FILM), long)).toBe(true)
  }, 20_000)

  it('can be read on after a save that did not land', async () => {
    const opened = await openLarge()
    const written = `${deck}.tmp`
    const saved = await savePptxToFile(opened, written)
    await moveToSaved(saved, written, deck, parts(opened))
    // the new file could not take the place of the old one
    unlinkSync(written)
    expect(same(opened.archive.readBytes(FILM), noise(300_000))).toBe(true)
    await save(opened)
    expect(same(opened.archive.readBytes(FILM), noise(300_000))).toBe(true)
  })

  it('has everything in memory before a protected deck takes its place', async () => {
    const opened = await openLarge()
    keepInMemory(deck, parts(opened))
    expect(isLetGo(deck)).toBe(true)
    writeFileSync(deck, 'protected')
    expect(same(opened.archive.readBytes(FILM), noise(300_000))).toBe(true)
    await save(opened)
    expect(same((await openPptx(readFileSync(deck))).archive.readBytes(FILM), noise(300_000))).toBe(
      true,
    )
  })

  it('tells the deck on disk from another by the directory of it', async () => {
    const opened = await openLarge()
    expect(await deckFileHash(deck)).toBe(opened.deck.originalHash)
    const { hash } = await savePptxToFile(opened, join(dir, 'copy.pptx'))
    expect(await deckFileHash(join(dir, 'copy.pptx'))).toBe(hash)
    expect(hash).not.toBe(opened.deck.originalHash)
    // a protected deck is no zip
    writeFileSync(join(dir, 'protected.pptx'), noise(100_000))
    expect(await deckFileHash(join(dir, 'protected.pptx'))).toMatch(/^[0-9a-f]{64}$/)
  })
})

describe('a recovery copy', () => {
  const copyOf = async (opened: OpenedPptx, ofDeck?: string): Promise<Buffer> => {
    const path = join(dir, 'copy')
    await writeRecoveryCopy(opened, path, ofDeck)
    return readFileSync(path)
  }

  it('leaves out what is in the deck, and finds it there again', async () => {
    const opened = await openLarge()
    opened.archive.entries.set('ppt/media/new.png', noise(1000, 5))
    setSlideNotes(opened, 0, 'Not saved yet')
    const copy = await copyOf(opened, deck)
    expect(copy.length).toBeLessThan(150_000)

    const back = await openRecoveryCopy(copy, deck)
    open.push(back.opened)
    expect(back.missing).toBe(0)
    expect([...back.opened.archive.entries.keys()].sort()).toEqual(
      [...opened.archive.entries.keys()].sort(),
    )
    for (const [path, bytes] of opened.archive.entries)
      expect(Buffer.compare(back.opened.archive.readBytes(path)!, bytes), path).toBe(0)
  })

  it('says how much is missing when the deck is gone', async () => {
    const opened = await openLarge()
    const left = parts(opened).filter(inFile).length
    const copy = await copyOf(opened, deck)
    const back = await openRecoveryCopy(copy, join(dir, 'gone.pptx'))
    expect(back.missing).toBe(left)
    expect(back.opened.archive.readBytes(FILM)).toEqual(new Uint8Array())
    expect(back.opened.deck.slides).toHaveLength(opened.deck.slides.length)
  })

  it('is a deck like any other when nothing was left out', async () => {
    const small = await openPptxFile(deck)
    const again = await openPptx(await copyOf(small, deck))
    expect(same(again.archive.readBytes(FILM), noise(300_000))).toBe(true)
    // of a file that is not the deck's, everything is taken along
    const large = await openLarge()
    renameSync(deck, join(dir, 'moved.pptx'))
    writeFileSync(deck, 'another file')
    expect(
      same((await openPptx(await copyOf(large, deck))).archive.readBytes(FILM), noise(300_000)),
    ).toBe(true)
  })

  it('is refused by a reader that does not know what was left out', async () => {
    const copy = await copyOf(await openLarge(), deck)
    await expect(openPptx(copy)).rejects.toThrow('zip64')
  })

  it('does not pass for the save that is under way', async () => {
    const opened = await openLarge()
    const box = (text: string) =>
      addElement(opened.deck.slides[0]!, {
        kind: 'textbox',
        offset: { x: 0, y: 0, cx: 914400, cy: 914400 },
        paragraphs: [{ runs: [{ text }] }],
      })
    box('In the save')
    const saved = savePptxToFile(opened, join(dir, 'saved.pptx'))
    box('Only in the copy')
    await copyOf(opened, deck)
    await saved
    commitSaved(opened)
    expect(opened.deck.slides[0]!.structureDirty).toBe(true)
    expect(Buffer.from(await savePptx(opened)).length).toBeGreaterThan(0)
  })
})

it('leaves no file behind of what it set aside', async () => {
  const aside = join(tmpdir(), 'genoffice-slides')
  mkdirSync(aside, { recursive: true })
  const opened = await openLarge()
  const before = parts(opened)
  opened.archive.entries.delete(FILM)
  await save(opened, deck, before)
  expect(existsSync(aside)).toBe(true)
  const { readdirSync } = await import('node:fs')
  expect(readdirSync(aside)).toEqual([])
})
