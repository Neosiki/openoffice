import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFRawStream,
  PDFRef,
  PDFString,
} from 'pdf-lib'
import type { PDFObject } from 'pdf-lib'
import type { PdfAttachmentOps } from '../shared/ipc'

/**
 * Embedded files (§7.11): the catalog's /Names → /EmbeddedFiles name tree maps
 * names to Filespec dictionaries, each pointing at the file's bytes through
 * /EF. Only a flat tree (/Names array, no /Kids) is edited — a /Kids hierarchy
 * fails the whole attachments edit rather than being rewritten by
 * approximation, because a subtly wrong tree silently loses files in other
 * readers. Removals leave the Filespec objects in the file; the tree is what
 * readers enumerate, and unreferenced objects are invisible to them.
 */

export class AttachmentsError extends Error {}

const EMBEDDED_FILES = PDFName.of('EmbeddedFiles')

/** the catalog's /EmbeddedFiles node, or null when the document has none */
function embeddedTree(doc: PDFDocument): PDFDict | null {
  const names = doc.catalog.lookupMaybe(PDFName.of('Names'), PDFDict)
  if (!names) return null
  return names.lookupMaybe(EMBEDDED_FILES, PDFDict) ?? null
}

function decodeText(value: unknown): string {
  // Most producers write /F and /UF as literal strings; PDFString.toString()
  // returns the value with its parentheses, which is not a name.
  return value instanceof PDFHexString || value instanceof PDFString
    ? value.decodeText()
    : String(value)
}

/** label → the tree slot of one attachment (its name object and filespec value) */
interface Slot {
  nameObject: unknown
  filespec: unknown
}

function existingSlots(doc: PDFDocument, tree: PDFDict): Map<string, Slot> {
  const out = new Map<string, Slot>()
  const array = tree.lookupMaybe(PDFName.of('Names'), PDFArray)
  if (!array) return out
  for (let i = 0; i + 1 < array.size(); i += 2) {
    const spec = doc.context.lookup(array.get(i + 1))
    if (!(spec instanceof PDFDict)) continue
    // The name-tree key is what pdf.js reports as the attachment's id — keying
    // by /UF or /F drifts the moment a producer writes them differently.
    const key = decodeText(array.get(i))
    if (key) out.set(key, { nameObject: array.get(i), filespec: array.get(i + 1) })
  }
  return out
}

/** The tree's slots, or a refusal of a /Kids hierarchy */
function editableSlots(doc: PDFDocument): { tree: PDFDict | null; slots: Map<string, Slot> } {
  const tree = embeddedTree(doc)
  if (tree && tree.get(PDFName.of('Kids')) !== undefined) {
    throw new AttachmentsError(
      'the embedded-files name tree uses /Kids; refusing to edit it by approximation',
    )
  }
  return { tree, slots: tree ? existingSlots(doc, tree) : new Map<string, Slot>() }
}

/**
 * Embed one file this app keeps in the document and points at itself; `name` picks one that is
 * not taken. In a /Kids hierarchy the file is embedded without being listed among the
 * attachments: a tree that cannot be edited must not stop the save.
 */
export function addEmbeddedFile(
  doc: PDFDocument,
  file: {
    name: (taken: ReadonlySet<string>) => string
    bytes: Uint8Array
    mime: string
    description?: string
  },
): { label: string; filespec: PDFRef } {
  if (embeddedTree(doc)?.get(PDFName.of('Kids')) !== undefined) {
    const label = file.name(new Set())
    const filespec = registerFilespec(doc, label, file.bytes, file.mime, file.description)
    return { label, filespec }
  }
  const { tree, slots } = editableSlots(doc)
  const label = file.name(new Set(slots.keys()))
  const filespec = registerFilespec(doc, label, file.bytes, file.mime, file.description)
  slots.set(label, { nameObject: PDFHexString.fromText(label), filespec })
  writeTree(doc, tree, slots)
  return { label, filespec }
}

/** Take such a file out of the list of attachments and its bytes out of the document */
export function removeEmbeddedFile(doc: PDFDocument, label: string, filespec: PDFRef): void {
  if (embeddedTree(doc)?.get(PDFName.of('Kids')) === undefined) {
    const { tree, slots } = editableSlots(doc)
    if (slots.get(label)?.filespec === filespec) {
      slots.delete(label)
      writeTree(doc, tree, slots)
    }
  }
  const spec = doc.context.lookup(filespec)
  const ef = spec instanceof PDFDict ? spec.lookup(PDFName.of('EF')) : undefined
  const bytes = ef instanceof PDFDict ? ef.get(PDFName.of('F')) : undefined
  if (bytes instanceof PDFRef) doc.context.delete(bytes)
  doc.context.delete(filespec)
}

/**
 * Apply add/remove ops to the embedded-files tree. Removals run first; adds
 * then claim their names, and any surviving collision fails the edit. The
 * rebuilt /Names stays sorted by name, like producers write it.
 */
export function applyAttachments(doc: PDFDocument, ops: PdfAttachmentOps): void {
  const { tree, slots } = editableSlots(doc)
  for (const name of ops.remove ?? []) {
    if (!slots.delete(name)) throw new AttachmentsError(`attachment not found: ${name}`)
  }
  for (const add of ops.add ?? []) {
    if (slots.has(add.name)) throw new AttachmentsError(`attachment name already used: ${add.name}`)
    slots.set(add.name, {
      nameObject: PDFHexString.fromText(add.name),
      filespec: filespecRef(doc, add),
    })
  }
  writeTree(doc, tree, slots)
}

function filespecRef(
  doc: PDFDocument,
  add: { name: string; bytesBase64: string; description?: string },
): unknown {
  const bytes = new Uint8Array(Buffer.from(add.bytesBase64, 'base64'))
  return registerFilespec(doc, add.name, bytes, 'application/octet-stream', add.description)
}

function registerFilespec(
  doc: PDFDocument,
  label: string,
  bytes: Uint8Array,
  mime: string,
  description?: string,
): PDFRef {
  const context = doc.context
  const streamDict = context.obj({
    Type: 'EmbeddedFile',
    Subtype: mime,
    Params: context.obj({ Size: bytes.length }),
    Length: bytes.length,
  })
  const streamRef = context.nextRef()
  context.assign(streamRef, PDFRawStream.of(streamDict, bytes))
  // context.obj maps a bare string to a NAME; the file's name entries are strings
  const name = PDFHexString.fromText(label)
  const desc = description ? PDFHexString.fromText(description) : undefined
  const spec = context.obj({
    Type: 'Filespec',
    F: name,
    UF: name,
    ...(desc ? { Desc: desc } : {}),
    EF: context.obj({ F: streamRef, UF: streamRef }),
  })
  return context.register(spec)
}

function writeTree(doc: PDFDocument, tree: PDFDict | null, slots: Map<string, Slot>): void {
  const context = doc.context
  const flat: PDFObject[] = []
  for (const [, slot] of [...slots.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    flat.push(slot.nameObject as PDFObject, slot.filespec as PDFObject)
  }
  const array = context.obj(flat)
  if (tree) {
    tree.set(PDFName.of('Names'), array)
    tree.delete(PDFName.of('Limits'))
    return
  }
  const created = context.register(context.obj({ Names: array }))
  const catalogNames = doc.catalog.lookupMaybe(PDFName.of('Names'), PDFDict)
  if (catalogNames) {
    catalogNames.set(EMBEDDED_FILES, created)
    return
  }
  doc.catalog.set(PDFName.of('Names'), context.register(context.obj({ EmbeddedFiles: created })))
}

/** labels a reader enumerates for this document, in tree order */
export function attachmentLabels(doc: PDFDocument): string[] {
  const tree = embeddedTree(doc)
  if (!tree) return []
  const out: string[] = []
  const array = tree.lookupMaybe(PDFName.of('Names'), PDFArray)
  if (!array) return out
  for (let i = 0; i + 1 < array.size(); i += 2) {
    const spec = doc.context.lookup(array.get(i + 1))
    if (!(spec instanceof PDFDict)) continue
    const key = decodeText(array.get(i))
    if (key) out.push(key)
  }
  return out
}
