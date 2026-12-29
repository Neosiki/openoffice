// Bookmarks and recordings of the open file. Reading them parses the whole file in the engine
// worker, which takes seconds for a large one, and most files have none: so a file that is only
// looked at is asked whether it names them at all, and read when it does. No React.
import { GENOFFICE_INK_KEYS } from '../../../../../../pdf/src/shared/ipc'
import type { SavedStudyParts } from '../../../../../../pdf/src/main/read-study-parts'
import { OBJECT_STREAM, canLookInPacked, packedNames, placeOf } from './packedNames'
import { documentReadPassword } from './readPassword'
import type { PdfEngine } from '../engine'
import type { PdfOpenedDocument } from '../view'

type ReadModel = Pick<PdfOpenedDocument, 'originalBytes' | 'encrypted' | 'password'>
type OwnKey = keyof typeof GENOFFICE_INK_KEYS

/** Whether these letters stand somewhere in the file. */
export const holdsText = (file: Uint8Array, text: string): boolean =>
  text.length > 0 && placeOf(file, text) >= 0

/** Every key of this app begins so. */
const OWN = '/GenOffice'
const INK = '/Ink'
const nameOf = (key: OwnKey) => `/${GENOFFICE_INK_KEYS[key]}`
const WANTED = [
  ...(['tape', 'picture', 'bookmark', 'recordings'] as const).map(nameOf),
  INK,
] as const

/** The names of one open file: those in plain sight, and those in what a tool packed away. */
interface FileNames {
  readonly plain: Map<string, boolean>
  packed: ReadonlySet<string>
  /** There are packed parts, and nobody has looked in them yet. */
  unlooked: boolean
  looking: Promise<void> | null
  readonly listeners: Set<() => void>
}
const files = new WeakMap<ReadModel, FileNames>()

function namesIn(model: ReadModel): FileNames {
  let names = files.get(model)
  if (!names) {
    names = {
      plain: new Map(),
      packed: new Set(),
      // those of a protected file are locked as well
      unlooked:
        !model.encrypted && canLookInPacked() && holdsText(model.originalBytes, OBJECT_STREAM),
      looking: null,
      listeners: new Set(),
    }
    files.set(model, names)
  }
  return names
}

function holdsName(model: ReadModel, name: string): boolean {
  const { plain, packed } = namesIn(model)
  let holds = plain.get(name)
  if (holds === undefined) {
    // most files have nothing of this app, which one look tells for all its keys
    const own = name !== OWN && name.startsWith(OWN)
    holds = (!own || holdsName(model, OWN)) && holdsText(model.originalBytes, name)
    plain.set(name, holds)
  }
  return holds || packed.has(name)
}

/**
 * Whether the file names one of this app's keys, as far as is known now: this app writes them in
 * plain sight, also in a protected file, but a tool that compressed the file may have packed them
 * away. `lookInPacked` finds those. In a protected file, and on a phone that cannot unpack, they
 * are found once the marks are read for another reason (the contents were opened, or an edit begun).
 */
export const namesOwnKey = (model: ReadModel, key: OwnKey): boolean => holdsName(model, nameOf(key))

/** The same for ink annotations, whoever wrote them. */
export const namesInk = (model: ReadModel): boolean => holdsName(model, INK)

/** The file has packed parts that were not looked in yet: it may name more than is known. */
export const mayNameMore = (model: ReadModel): boolean => namesIn(model).unlooked

/** Looks in the packed parts, once for each open file. Done at once when there are none. */
export function lookInPacked(model: ReadModel): Promise<void> {
  const names = namesIn(model)
  if (!names.unlooked) return Promise.resolve()
  names.looking ??= packedNames(model.originalBytes, WANTED)
    .catch(() => new Set<string>())
    .then((packed) => {
      names.packed = packed
      names.unlooked = false
      for (const listener of [...names.listeners]) listener()
    })
  return names.looking
}

/** Tells when `lookInPacked` is through. */
export function onNamesKnown(model: ReadModel, listener: () => void): () => void {
  const { listeners } = namesIn(model)
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

/** Whether the file names the key anywhere, looking in the packed parts if it has to. */
export async function findsOwnKey(model: ReadModel, key: OwnKey): Promise<boolean> {
  if (!namesOwnKey(model, key)) await lookInPacked(model)
  return namesOwnKey(model, key)
}

const reads = new WeakMap<ReadModel, Promise<SavedStudyParts>>()

/** One read for all who ask; one that failed (the worker was stopped) is not kept. */
export function savedStudyParts(
  model: ReadModel,
  engine: () => Pick<PdfEngine, 'readStudyParts'>,
): Promise<SavedStudyParts> {
  let running = reads.get(model)
  if (!running) {
    running = engine().readStudyParts(model.originalBytes, documentReadPassword(model))
    reads.set(model, running)
    running.catch(() => reads.delete(model))
  }
  return running
}
