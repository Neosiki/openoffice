/**
 * Decks in files (Node only): opened without reading their pictures and films, saved without
 * packing those again.
 *
 * A deck of several hundred megabytes is almost all photographs and films, and one film can be
 * longer than what memory takes in one piece. Of such a deck only the XML is read. The other parts
 * stay in the file, which is held open as long as something needs them: another program can put a
 * new file in its place or delete it, and what was opened can still be read. When one writes over
 * the file instead, the parts are looked for in what is there then.
 */
import { createHash, randomUUID } from 'node:crypto'
import * as fs from 'node:fs'
import { open } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { constants, crc32, deflateRaw, inflateRawSync } from 'node:zlib'
import { assertDeclaredSizesWithinLimits } from '@genoffice/zip-gate'
import { forgetSave, partsToSave, readDeck, type OpenedPptx } from './index'
import { contentTypesAs } from './package-kind'
import { partBytes, PartMap, partPieces, PIECE, type FilePart, type Part } from './parts'
import { pruneDanglingContentTypeOverrides } from './resource-cleanup'
import { withThumbnailParts } from './thumbnail'
import { canonicalXmlBytes, isXmlPart, PackageArchive, PPTX_ZIP_LIMITS } from './zip'
import {
  dataStart,
  inMemory,
  readDirectory,
  unpack,
  unpackAside,
  ZipWriter,
  type Source,
  type ZipDirectory,
  type ZipItem,
} from './zip-file'

const MB = 1024 * 1024

/** Up to this much is no burden in memory, and the file does not have to stay open for it */
const LARGE = 64 * MB

const openAsync = promisify(fs.open)
const readAsync = promisify(fs.read)
const deflate = promisify<Uint8Array, { level: number }, Buffer>(deflateRaw)

/** An open file that is not closed while something is being read from it. */
class Handle {
  private reads = 0
  private over = false

  constructor(readonly fd: number) {}

  /** Fills `into`; throws when the file ends before */
  async load(into: Buffer, at: number): Promise<void> {
    this.reads++
    try {
      for (let done = 0; done < into.length;) {
        const length = into.length - done
        const { bytesRead } = await readAsync(this.fd, into, done, length, at + done)
        if (!bytesRead) throw new Error('zip: the file ends early')
        done += bytesRead
      }
    } finally {
      this.reads--
      this.shut()
    }
  }

  close(): void {
    this.over = true
    this.shut()
  }

  private shut(): void {
    if (!this.over || this.reads) return
    try {
      fs.closeSync(this.fd)
    } catch {
      // its drive is gone
    }
    this.over = false
  }
}

/** Closes the file of a deck that went away without closeFilesOf. */
const forgotten = new FinalizationRegistry<Handle>((handle) => handle.close())

/** Files of an archive by what is in them, under whatever names */
const byContent = (items: ZipItem[]) => new Map(items.map((item) => [contentKey(item), item]))
const contentKey = ({ size, crc }: Pick<ZipItem, 'size' | 'crc'>): string => `${size}:${crc}`

/** A file that parts are read from, as it is at the time. */
class HeldFile implements Source {
  size = 0
  /** Counted up when the file is found to have other contents */
  version = 0
  closed = false
  private mtimeMs = 0
  private handle!: Handle
  private found: ReturnType<typeof byContent> | undefined

  private constructor(public path: string) {}

  static async open(path: string): Promise<HeldFile> {
    const file = new HeldFile(path)
    file.hold(await openAsync(path, 'r'))
    return file
  }

  private hold(fd: number): void {
    const before: Handle | undefined = this.handle
    this.handle = new Handle(fd)
    forgotten.register(this, this.handle, this.handle)
    if (before) this.letGo(before)
    this.changed(fs.fstatSync(fd))
  }

  private changed({ size, mtimeMs }: Pick<fs.Stats, 'size' | 'mtimeMs'>): void {
    Object.assign(this, { size, mtimeMs })
    this.version++
    this.found = undefined
  }

  /** The version of what the file has in it now */
  look(): number {
    if (this.closed) throw new Error('pptx: the file of the deck is closed')
    const now = fs.fstatSync(this.handle.fd)
    if (now.size !== this.size || now.mtimeMs !== this.mtimeMs) this.changed(now)
    return this.version
  }

  /** Opens the file anew, after a drive or a network that was gone for a while. */
  again(): boolean {
    if (this.closed) return false
    try {
      this.hold(fs.openSync(this.path, 'r'))
      return true
    } catch {
      return false
    }
  }

  /** The same without holding up the app */
  async againAside(): Promise<boolean> {
    try {
      const fd = await openAsync(this.path, 'r')
      if (this.closed) fs.closeSync(fd)
      else this.hold(fd)
      return !this.closed
    } catch {
      return false
    }
  }

  /** What is in the archive, read without holding up the app: of a file that is still in the
   *  cloud, this fetches the first piece. */
  async directory(): Promise<ZipDirectory> {
    const end = Buffer.allocUnsafe(Math.min(this.size, MB))
    const start = this.size - end.length
    await this.load(end, start)
    return readDirectory({
      size: this.size,
      read: (at, length) =>
        at < start ? this.read(at, length) : inMemory(end).read(at - start, length),
    })
  }

  /** Where the file has these bytes now, under whatever name */
  find(part: Pick<ZipItem, 'size' | 'crc'>): ZipItem | undefined {
    this.found ??= byContent(readDirectory(this).items)
    return this.found.get(contentKey(part))
  }

  read(at: number, length: number): Buffer {
    const bytes = Buffer.allocUnsafe(length)
    for (let done = 0; done < length;) {
      const read = fs.readSync(this.handle.fd, bytes, done, length - done, at + done)
      if (!read) throw new Error('zip: the file ends early')
      done += read
    }
    return bytes
  }

  load(into: Buffer, at: number): Promise<void> {
    return this.handle.load(into, at)
  }

  /** Whether it is the file that has this path now, by whatever name it was opened */
  is(path: string): boolean {
    try {
      const there = fs.statSync(path, { bigint: true })
      const here = fs.fstatSync(this.handle.fd, { bigint: true })
      if (!here.ino || !there.ino) return resolve(path) === resolve(this.path)
      return here.ino === there.ino && here.dev === there.dev
    } catch {
      return false
    }
  }

  close(): void {
    if (this.closed) return
    this.closed = true
    this.letGo(this.handle)
  }

  private letGo(handle: Handle): void {
    forgotten.unregister(handle)
    handle.close()
  }
}

const FIRST_BYTES = 64

type Packing = Omit<ZipItem, 'name' | 'header'>

/** A part whose bytes are in a file. */
class StoredPart implements FilePart {
  readonly size: number
  private version: number
  /** Where its data starts in the file, once that was looked up */
  private at: number | undefined
  private first: Uint8Array | undefined
  private seen: WeakRef<Uint8Array> | undefined
  /** Its bytes, when they are in no file any more */
  private own: Uint8Array | undefined

  constructor(
    private from: HeldFile,
    private item: ZipItem,
  ) {
    this.size = item.size
    this.version = from.version
  }

  /** The file it is in, if any */
  get file(): HeldFile | undefined {
    return this.own ? undefined : this.from
  }

  get crc(): number {
    return this.item.crc
  }

  /** From now on it is read from here. */
  move(from: HeldFile, item: ZipItem): void {
    this.from = from
    this.item = item
    this.version = from.version
    this.at = undefined
  }

  /** From now on it is in memory. */
  keep(): void {
    this.own ??= this.bytes()
  }

  /** Looks for it where it is now, when another program wrote over the file. */
  private settle(): void {
    if (this.from.look() === this.version) return
    const item = this.from.find(this.item)
    if (!item) throw new Error(`pptx: ${this.item.name} is no longer in the file`)
    this.move(this.from, item)
  }

  /** Its data as it is in the file, or the first of it */
  private readData(most = Infinity): Buffer {
    const read = (): Buffer => {
      this.settle()
      const { from, item } = this
      this.at ??= dataStart(item, from.read(item.header, dataStart.needs))
      return from.read(this.at, Math.min(most, item.packed))
    }
    try {
      return read()
    } catch (error) {
      if (!this.from.again()) throw error
      return read()
    }
  }

  /** The same without holding up the app, and from anywhere in it */
  private async loadData(from = 0, most = Infinity): Promise<Buffer> {
    const load = async (): Promise<Buffer> => {
      this.settle()
      const { from: file, item, at } = this
      if (at === undefined) {
        const header = Buffer.allocUnsafe(dataStart.needs)
        await file.load(header, item.header)
        // A save may have moved it to another file meanwhile
        if (this.item === item) this.at = dataStart(item, header)
        return load()
      }
      const data = Buffer.allocUnsafe(Math.min(most, item.packed - from))
      await file.load(data, at + from)
      return data
    }
    try {
      return await load()
    } catch (error) {
      if (!(await this.from.againAside())) throw error
      return load()
    }
  }

  /** What the archive says about it, for another archive that takes it as it is */
  async packing(): Promise<Packing> {
    await this.loadData(0, 0)
    const { packed, size, crc, deflated } = this.item
    return { packed, size, crc, deflated }
  }

  /** Its data as it is in the file, for an archive that says it is packed so */
  async *copy({ packed, deflated }: Packing): AsyncGenerator<Buffer> {
    for (let at = 0; at < packed; at += COPIED) yield await this.loadData(at, COPIED)
    this.settle()
    if (this.item.packed !== packed || this.item.deflated !== deflated)
      throw new Error(`pptx: ${this.item.name} was packed in another way while it was copied`)
  }

  private known(): Uint8Array | undefined {
    const known = this.own ?? this.seen?.deref()
    const limit = PPTX_ZIP_LIMITS.maxPartBytes
    if (!known && this.size > limit)
      throw new Error(`pptx: ${this.item.name} has ${this.size} bytes, over the ${limit} limit`)
    return known
  }

  private remember(unpacked: Buffer): Uint8Array {
    const bytes = plain(unpacked)
    this.seen = new WeakRef(bytes)
    return bytes
  }

  bytes(): Uint8Array {
    const known = this.known()
    if (known) return known
    const data = this.readData()
    return this.remember(unpack(this.item, data))
  }

  async load(): Promise<Uint8Array> {
    const known = this.known()
    if (known) return known
    const data = await this.loadData()
    return this.remember(await unpackAside(this.item, data))
  }

  head(): Uint8Array {
    const known = this.first ?? this.own ?? this.seen?.deref()
    return known?.subarray(0, FIRST_BYTES) ?? this.firstOf(this.readData(1024))
  }

  /** Reads the first bytes before they are asked for. */
  async loadHead(): Promise<void> {
    if (!this.first) this.firstOf(await this.loadData(0, 1024))
  }

  private firstOf(data: Buffer): Uint8Array {
    // What there is of the data is unpacked, 1 KB to 1 MB at most
    const bytes = this.item.deflated
      ? inflateRawSync(data, { finishFlush: constants.Z_SYNC_FLUSH })
      : data
    return (this.first = new Uint8Array(bytes.subarray(0, FIRST_BYTES)))
  }

  async *pieces(from: number, to: number): AsyncGenerator<Uint8Array> {
    const whole = this.own || (await this.packing()).deflated
    if (whole) yield* partPieces(await this.load(), from, to)
    else
      for (let at = from; at < to; at += PIECE)
        yield await this.loadData(at, Math.min(PIECE, to - at))
  }
}

/** Reads the first bytes of the parts that are in a file: they are asked for while slides are
 *  drawn, one after another. What cannot be read now is tried again then. */
async function loadHeads(parts: Iterable<Part | undefined>): Promise<void> {
  const reads = Array.from(parts, (part) => part instanceof StoredPart && part.loadHead())
  await Promise.allSettled(reads)
}

/** Not a Buffer, whose slice() is no copy */
const plain = (bytes: Buffer): Uint8Array =>
  new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)

/** Files that stand together are read at once, up to this much */
const AT_ONCE = 8 * MB
/** Names and fields in front of the data of a file; PowerPoint leaves half a kilobyte of room */
const ROOM = 4096

/** Reads the files of an archive in the order they are in it, and hands out their data. */
async function loadItems(
  file: Source,
  items: ZipItem[],
  use: (item: ZipItem, data: Buffer) => void,
): Promise<void> {
  const inOrder = [...items].sort((a, b) => a.header - b.header)
  const endOf = (item: ZipItem) => Math.min(item.header + ROOM + item.packed, file.size)
  for (let next = 0; next < inOrder.length;) {
    const from = inOrder[next]!.header
    let last = next
    while (
      last + 1 < inOrder.length &&
      inOrder[last + 1]!.header <= endOf(inOrder[last]!) &&
      endOf(inOrder[last + 1]!) - from <= AT_ONCE
    )
      last++
    const piece = Buffer.allocUnsafe(endOf(inOrder[last]!) - from)
    await file.load(piece, from)
    for (; next <= last; next++) {
      const item = inOrder[next]!
      const at = dataStart(item, piece.subarray(item.header - from))
      let data = piece.subarray(at - from, at - from + item.packed)
      if (data.length < item.packed) await file.load((data = Buffer.allocUnsafe(item.packed)), at)
      use(item, data)
    }
  }
}

/** Reads the parts of an archive, of a large one in a file (`held`) only the XML. */
async function readParts(file: Source, items: ZipItem[], held?: HeldFile): Promise<PartMap> {
  const stays = ({ name }: ZipItem) => held !== undefined && !isXmlPart(name)
  assertDeclaredSizesWithinLimits(
    items.map((item) => ({ name: item.name, usize: stays(item) ? 0 : item.size })),
    PPTX_ZIP_LIMITS,
  )
  const read = new Map<ZipItem, Part>()
  await loadItems(
    file,
    items.filter((item) => !stays(item)),
    (item, data) => {
      const bytes = plain(unpack(item, data))
      if (isXmlPart(item.name)) read.set(item, canonicalXmlBytes(bytes))
      // What was not packed is still a piece of all that was read with it
      else read.set(item, item.deflated ? bytes : bytes.slice())
    },
  )
  return new PartMap(
    items.map((item) => [item.name, read.get(item) ?? new StoredPart(held!, item)]),
  )
}

/**
 * Opens a deck. When its pictures, films and fonts have more than `large` bytes they stay in the
 * file, and the file stays open until closeFilesOf.
 */
export async function openPptxFile(path: string, large = LARGE): Promise<OpenedPptx> {
  const file = await HeldFile.open(path)
  try {
    const { items, hash } = await file.directory()
    const others = items.reduce((sum, { name, size }) => sum + (isXmlPart(name) ? 0 : size), 0)
    const parts = await readParts(file, items, others > large ? file : undefined)
    if (others <= large) file.close()
    else await loadHeads(parts.unread())
    return readDeck(new PackageArchive(parts, hash))
  } catch (error) {
    file.close()
    throw error
  }
}

/**
 * Tells a deck on disk from another: of a zip the hash of its directory, which has the checksums of
 * all that is in it, so that no one reads gigabytes for it; of a protected deck that of the file.
 */
export async function deckFileHash(path: string): Promise<string> {
  const file = await HeldFile.open(path)
  try {
    return (await file.directory()).hash
  } catch {
    return hashFile(path)
  } finally {
    file.close()
  }
}

async function hashFile(path: string): Promise<string> {
  const hash = createHash('sha256')
  for await (const piece of fs.createReadStream(path)) hash.update(piece as Buffer)
  return hash.digest('hex')
}

/** A deck in the file it was written to. */
export interface SavedDeck {
  /** What deckFileHash has for the file */
  hash: string
  /** Where the parts went that were in a file before */
  moved: ReadonlyMap<Part, ZipItem>
}

/** So many bytes of a part are copied at once, no less than ZipWriter writes at once */
const COPIED = 4 * MB
/** Parts that are packed while another one is written */
const AHEAD = 8

interface PackedPart extends Omit<ZipItem, 'header'> {
  data: Uint8Array | StoredPart
}

async function pack(name: string, part: Part | string): Promise<PackedPart> {
  if (part instanceof StoredPart && part.file)
    return { name, ...(await part.packing()), data: part }
  const bytes = typeof part === 'string' ? Buffer.from(part, 'utf8') : partBytes(part)
  // Pictures, films and fonts are packed as they are: to deflate them takes long and saves nothing
  const deflated = isXmlPart(name)
  const data = deflated ? await deflate(bytes, { level: 6 }) : bytes
  return { name, size: bytes.length, packed: data.length, crc: crc32(bytes), deflated, data }
}

/** Packs the parts on several threads, a few ahead of the one that is asked for. */
async function* packAll(parts: Iterable<readonly [string, Part | string]>) {
  const ahead: Array<Promise<PackedPart>> = []
  for (const [name, part] of parts) {
    const work = pack(name, part)
    // It is thrown to whoever takes it out
    work.catch(() => {})
    ahead.push(work)
    if (ahead.length > AHEAD) yield ahead.shift()!
  }
  yield* ahead
}

async function writeArchive(
  path: string,
  parts: Iterable<readonly [string, Part | string]>,
  options?: { zip64: boolean },
): Promise<SavedDeck> {
  const file = await open(path, 'w')
  try {
    const zip = new ZipWriter(file)
    const moved = new Map<Part, ZipItem>()
    for await (const { data, ...item } of packAll(parts)) {
      const written = await zip.add(item)
      if (data instanceof StoredPart) {
        moved.set(data, written)
        for await (const piece of data.copy(item)) await zip.write(piece)
      } else await zip.write(data)
    }
    return { hash: await zip.end(options), moved }
  } finally {
    await file.close()
  }
}

/**
 * Saves a deck, or a copy of it. The file is cut off before the first byte is written: who saves
 * over a deck gives the path of a file beside it, and puts that in its place when it is complete
 * (Slides does so through atomicWriteVia).
 */
export async function savePptxToFile(opened: OpenedPptx, filePath: string): Promise<SavedDeck> {
  const parts = partsToSave(opened)
  try {
    return await writeArchive(filePath, parts)
  } catch (error) {
    forgetSave(opened)
    throw error
  }
}

/**
 * Writes a .potx; the template content type exists in the written bytes only, never in `opened`.
 * `thumbnailJpeg` becomes the template's preview picture when the deck carries none.
 */
export async function saveTemplateToFile(
  opened: OpenedPptx,
  filePath: string,
  thumbnailJpeg?: Uint8Array,
): Promise<void> {
  // the copy below replaces the archive's content types, so it has to start from the pruned ones
  pruneDanglingContentTypeOverrides(opened.archive)
  const types = contentTypesAs(opened.archive.readText('[Content_Types].xml') ?? '', 'template')
  if (types === null) throw new Error('not a presentation')
  const copy = new Map([['[Content_Types].xml', types]])
  const thumb = thumbnailJpeg?.length
    ? withThumbnailParts(types, opened.archive.readText('_rels/.rels') ?? '')
    : null
  if (thumb) {
    copy.set('[Content_Types].xml', thumb.contentTypes)
    copy.set('_rels/.rels', thumb.rootRels)
  }
  const parts = partsToSave(opened, copy)
  if (thumb && thumbnailJpeg) parts.push([thumb.path, thumbnailJpeg])
  await writeArchive(filePath, parts)
}

/** The part of a recovery copy that names what it left out: names, sizes and checksums */
const LEFT_OUT = 'ieum-left-out.json'

/**
 * Writes a copy of a deck for after a crash. The parts that are in the file of the deck itself
 * (`deck`) are left out: they are as large as the deck, the copy is written every half a minute,
 * and they will still be there.
 */
export async function writeRecoveryCopy(
  opened: OpenedPptx,
  filePath: string,
  deck?: string,
): Promise<void> {
  const parts = partsToSave(opened, new Map())
  const there = new Set(deck ? partsIn(deck, opened.archive.entries.unread()) : [])
  const leftOut: Array<[string, number, number]> = []
  const written = parts.filter(([name, part]) => {
    if (!(part instanceof StoredPart) || !there.has(part)) return true
    leftOut.push([name, part.size, part.crc])
    return false
  })
  if (leftOut.length) written.push([LEFT_OUT, JSON.stringify(leftOut)])
  // An older version of the app knows nothing of this. It refuses a zip64 archive, and opens the
  // deck itself instead of a copy without pictures.
  await writeArchive(filePath, written, { zip64: leftOut.length > 0 })
}

/** Opens such a copy, with what it left out read from the deck. `missing` = how many parts are not
 *  there any more; they are empty. */
export async function openRecoveryCopy(
  copy: Buffer,
  deck?: string,
): Promise<{ opened: OpenedPptx; missing: number }> {
  const file = inMemory(copy)
  const { items, hash } = readDirectory(file)
  const parts = await readParts(file, items)
  const list = parts.get(LEFT_OUT)
  if (!list) return { opened: readDeck(new PackageArchive(parts, hash)), missing: 0 }
  parts.delete(LEFT_OUT)
  const leftOut = JSON.parse(Buffer.from(list).toString('utf8')) as Array<[string, number, number]>
  const found = deck === undefined ? [] : await findParts(deck, leftOut)
  for (const [i, [name]] of leftOut.entries()) parts.set(name, found[i] ?? new Uint8Array())
  const missing = leftOut.filter((_, i) => !found[i]).length
  return { opened: readDeck(new PackageArchive(parts, hash)), missing }
}

/** Parts by their contents, from a deck that may be gone or be another by now */
async function findParts(
  deck: string,
  parts: Array<[string, number, number]>,
): Promise<Array<Part | undefined>> {
  let file: HeldFile | undefined
  try {
    const held = (file = await HeldFile.open(deck))
    const there = byContent((await held.directory()).items)
    const found = parts.map(([, size, crc]) => {
      const item = there.get(contentKey({ size, crc }))
      return item && new StoredPart(held, item)
    })
    if (!found.some(Boolean)) held.close()
    await loadHeads(found)
    return found
  } catch {
    file?.close()
    return []
  }
}

const filesOf = (parts: Iterable<Part>): Set<HeldFile> => {
  const files = new Set<HeldFile>()
  for (const part of parts) if (part instanceof StoredPart && part.file) files.add(part.file)
  return files
}

/** The parts that are read from the file at a path */
function partsIn(path: string, parts: Iterable<Part>): StoredPart[] {
  const all = [...new Set(parts)].filter((part) => part instanceof StoredPart)
  const there = new Set([...filesOf(all)].filter((file) => file.is(path)))
  return all.filter(({ file }) => file && there.has(file))
}

/**
 * Has the parts of a saved deck read from the file it was saved to, and lets go of the one that
 * was in its place: Windows puts no other there while it is open. To be called when `written` is
 * complete, before it takes the name `target`. `kept` = the parts that anything still needs, of
 * this deck and of others; those that are in `target` but not in the deck any more, for an undo,
 * go to a file of their own.
 */
export async function moveToSaved(
  { moved }: SavedDeck,
  written: string,
  target: string,
  kept: Iterable<Part>,
): Promise<void> {
  const all = new Set([...kept, ...moved.keys()])
  const before = filesOf(moved.keys())
  const leaving = partsIn(target, all)
  for (const file of filesOf(leaving)) before.add(file)
  await setAside(leaving.filter((part) => !moved.has(part)))
  if (moved.size) {
    const file = await HeldFile.open(written)
    file.path = target
    for (const [part, item] of moved) (part as StoredPart).move(file, item)
  }
  closeFiles(before, all)
}

/** Puts parts into a file that has no name, and is gone when it is closed. */
async function setAside(parts: StoredPart[]): Promise<void> {
  if (!parts.length) return
  const dir = join(tmpdir(), 'genoffice-slides')
  await fs.promises.mkdir(dir, { recursive: true })
  const path = join(dir, `${randomUUID()}.zip`)
  try {
    const { moved } = await writeArchive(
      path,
      parts.map((part, i) => [`${i}`, part]),
    )
    const file = await HeldFile.open(path)
    for (const part of parts) part.move(file, moved.get(part)!)
  } finally {
    await fs.promises.unlink(path).catch(() => {})
  }
}

/** Reads into memory what is in the file at `target`, which a protected deck will take the place
 *  of; such a deck must not be on the disk as it is. */
export function keepInMemory(target: string, kept: Iterable<Part>): void {
  const all = [...kept]
  const parts = partsIn(target, all)
  const files = filesOf(parts)
  for (const part of parts) part.keep()
  closeFiles(files, all)
}

/** Closes the files that the parts of a deck are in, but not those that others are read from. */
export function closeFilesOf(gone: Iterable<Part>, kept: Iterable<Part>): void {
  closeFiles(filesOf(gone), kept)
}

function closeFiles(files: Iterable<HeldFile>, kept: Iterable<Part>): void {
  const used = filesOf(kept)
  for (const file of files) if (!used.has(file)) file.close()
}
