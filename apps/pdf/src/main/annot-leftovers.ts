import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRef,
  PDFStream,
  type PDFContext,
  type PDFObject,
} from 'pdf-lib'

/**
 * An annotation taken off its page stays in the file for as long as anything else points
 * at it: the /Parent of a popup that lies elsewhere on the page, the /IRT of a reply, a
 * structure-tree /OBJR. Saving "only what the document reaches" keeps it then, comment
 * text and all. This module cuts those references.
 */

const N = (s: string) => PDFName.of(s)
/** Text of a structure element that describes what it holds */
const ELEMENT_TEXT = ['Alt', 'ActualText', 'E', 'T'] as const

function eachChild(object: PDFObject, visit: (value: PDFObject) => void): void {
  if (object instanceof PDFStream) for (const [, v] of object.dict.entries()) visit(v)
  else if (object instanceof PDFDict) for (const [, v] of object.entries()) visit(v)
  else if (object instanceof PDFArray) for (const v of object.asArray()) visit(v)
}

/** Every dictionary and array in the file, nested direct ones included */
function* containers(ctx: PDFContext): Generator<PDFDict | PDFArray> {
  const stack: PDFObject[] = ctx.enumerateIndirectObjects().map(([, object]) => object)
  while (stack.length > 0) {
    const object = stack.pop()!
    if (object instanceof PDFStream) yield object.dict
    else if (object instanceof PDFDict || object instanceof PDFArray) yield object
    else continue
    eachChild(object, (v) => {
      if (!(v instanceof PDFRef)) stack.push(v)
    })
  }
}

/** The popup of a removed annotation, or an answer to it: both go with it. */
function belongsTo(dict: PDFDict, isRemoved: (v: PDFObject | undefined) => boolean): boolean {
  const subtype = dict.lookup(N('Subtype'))
  if (subtype === N('Popup')) return isRemoved(dict.get(N('Parent')))
  if (subtype === N('Widget') || !isRemoved(dict.get(N('IRT')))) return false
  // /RT /Group ties separate marks together. The others are marks of their own.
  return dict.lookup(N('RT')) !== N('Group')
}

/**
 * Take out what still leads to annotations removed earlier, along with their popups and
 * the replies to them. `removed` holds object numbers, which PDFium keeps when it saves.
 *
 * Returns null when none of them is left in the file; the bytes need no change then. The
 * result can still hold objects only the removed annotations used, such as appearance
 * streams, so the caller must save it once more keeping only what the document reaches.
 */
export async function cutRemovedAnnotations(
  bytes: Uint8Array,
  removed: ReadonlySet<number>,
): Promise<Uint8Array | null> {
  if (removed.size === 0) return null
  const doc = await PDFDocument.load(bytes, { updateMetadata: false })
  const ctx = doc.context
  const present = () => ctx.enumerateIndirectObjects()
  if (!present().some(([ref]) => removed.has(ref.objectNumber))) return null

  const gone = new Set(removed)
  const isGone = (v: PDFObject | undefined) => v instanceof PDFRef && gone.has(v.objectNumber)
  // a reply can have a popup and replies of its own
  for (let grew = true; grew;) {
    grew = false
    for (const [ref, object] of present()) {
      if (gone.has(ref.objectNumber) || !(object instanceof PDFDict)) continue
      if (!belongsTo(object, isGone)) continue
      gone.add(ref.objectNumber)
      grew = true
    }
  }

  const isObjectReference = (dict: PDFDict) => isGone(dict.get(N('Obj')))
  const leadsThere = (v: PDFObject): boolean => {
    if (isGone(v)) return true
    const target = v instanceof PDFRef ? ctx.lookup(v) : v
    return target instanceof PDFDict && (isObjectReference(target) || belongsTo(target, isGone))
  }
  for (const [ref] of present()) if (gone.has(ref.objectNumber)) ctx.delete(ref)
  // the list is taken before anything is cut: an entry is judged by the /Obj it still has
  const all = [...containers(ctx)]
  const cuts: (() => void)[] = []
  for (const holder of all) {
    if (holder instanceof PDFArray) {
      const items = holder.asArray()
      for (let i = items.length - 1; i >= 0; i--) {
        if (leadsThere(items[i]!)) cuts.push(() => holder.remove(i))
      }
      continue
    }
    for (const [key, value] of holder.entries()) {
      if (leadsThere(value)) cuts.push(() => holder.delete(key))
    }
    const kids = holder.get(N('K'))
    const list = kids instanceof PDFRef ? ctx.lookup(kids) : kids
    const held =
      kids !== undefined &&
      (leadsThere(kids) || (list instanceof PDFArray && list.asArray().some(leadsThere)))
    if (held) cuts.push(() => ELEMENT_TEXT.forEach((key) => holder.delete(N(key))))
  }
  for (const cut of cuts) cut()

  for (const holder of containers(ctx)) {
    let left = false
    eachChild(holder, (v) => (left ||= isGone(v)))
    if (left) throw new Error('an annotation under the redaction could not be removed completely')
  }
  return doc.save({ useObjectStreams: false, addDefaultPage: false, updateFieldAppearances: false })
}
