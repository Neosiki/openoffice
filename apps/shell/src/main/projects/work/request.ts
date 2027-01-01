import { aiCreateRefusal } from '@genoffice/electron-utils/ai-create-guard'
import {
  WORK_LIMITS,
  type CannotChange,
  type RequestedDocument,
  type WorkFormat,
  type WorkHow,
} from '@genoffice/project-store/work-api'
import { isValidRenameName } from '../../rename-validation'
import { extOf, nameIn } from '../bundle/documents'
import { realPlainFileIn, secondNameIn } from '../folder-files'
import type { ProjectAiVisibility } from '../project-guide'
import type { AskedDocument, StoredCannot } from './records'
import type { MayChange } from './types'

/**
 * What an AI asks for, checked. Every refusal goes back to it, so it is made of what it gave
 * and tells it what to do instead.
 */

export interface RequestDeps {
  /** Those there is a writer for */
  formats: ReadonlySet<WorkFormat>
  mayChange: MayChange
  newId(): string
  platform: NodeJS.Platform
}

export type CheckedRequest =
  | { status: 'ok'; documents: AskedDocument[]; cannot: StoredCannot[] }
  | { status: 'invalid'; why: string }

const ALL_FORMATS: ReadonlySet<string> = new Set<WorkFormat>([
  'hwpx',
  'hwp',
  'docx',
  'xlsx',
  'pptx',
  'md',
])

class Refused extends Error {}
const refuse = (why: string): never => {
  throw new Refused(why)
}

const keyOf = (name: string) => name.normalize('NFC').toLowerCase()

/** What a model writes behind a name although it was told not to */
const EXTENSION = /\.(?:hwpx|hwp|docx|xlsx|pptx|md)$/i

/** The 255 bytes most file systems take, without the longest extension and a number behind the name */
const BASE_BYTES = 255 - '.hwpx'.length - ' (99)'.length

/** The file name without its extension: a name only, with what no file name may hold taken out */
function baseOf(given: string): string {
  const name = given.normalize('NFC').trim()
  if (/[\\/]/.test(name) || /^[a-z]:/i.test(name) || /^\.+$/.test(name)) {
    refuse(
      `"${given}" is not a file name. Give a name without a folder: documents are made at the top of the project folder.`,
    )
  }
  const base = name
    .replace(EXTENSION, '')
    // eslint-disable-next-line no-control-regex -- control characters are what no name may hold
    .replace(/[:*?"<>|\u0000-\u001f]+/g, ' ')
    .replace(/\s+/g, ' ')
    // hidden files are hidden from the AI too, and Windows drops dots and spaces at the end
    .replace(/^[\s.]+|[\s.]+$/g, '')
  if (!base) refuse('Every document needs a name.')
  if (Array.from(base).length > WORK_LIMITS.nameChars) {
    refuse(
      `The name "${base.slice(0, 40)}..." is too long: at most ${WORK_LIMITS.nameChars} characters.`,
    )
  }
  if (Buffer.byteLength(base) > BASE_BYTES) {
    refuse(
      `The name "${base.slice(0, 40)}..." is too long: at most about ${Math.floor(BASE_BYTES / 3)} characters in Korean, Chinese or Japanese.`,
    )
  }
  if (!isValidRenameName(`${base}.md`)) refuse(`"${given}" cannot be the name of a file.`)
  return base
}

const refuseIfOff = (format: string): void => {
  const refusal = aiCreateRefusal(format)
  if (refusal) refuse(refusal)
}

function formatOf({ name, format }: RequestedDocument, { formats }: RequestDeps): WorkFormat {
  if (!ALL_FORMATS.has(format) || !formats.has(format as WorkFormat)) {
    refuse(
      `The format "${format}" of "${name}" cannot be made. Give one of: ${[...formats].join(', ')}.`,
    )
  }
  refuseIfOff(format)
  return format as WorkFormat
}

function howOf({ how = 'new', name, path }: RequestedDocument): WorkHow {
  if (how !== 'new' && how !== 'edit' && how !== 'copy') {
    return refuse(`how is "${how}". Give new, edit or copy.`)
  }
  if (how === 'new' && path) {
    refuse(
      `"${name || path}" has a path, but how is new. Give edit to change that document, copy to change a copy of it, or put the path into from.`,
    )
  }
  if (how !== 'new' && !path) refuse(`Give in path which document to ${how}.`)
  return how
}

const segmentsOf = (given: string): string[] =>
  given
    .trim()
    .replace(/\\/g, '/')
    .split('/')
    .filter((segment) => segment !== '' && segment !== '.')

/** The path of a file the AI may see, as it is on disk; null when it is none */
async function fileOf(
  given: string,
  { root, isVisible }: ProjectAiVisibility,
  find: typeof realPlainFileIn,
  platform: NodeJS.Platform,
): Promise<string | null> {
  const segments = segmentsOf(given)
  const isInside = segments.length > 0 && !segments.some((s) => s === '..' || s.includes(':'))
  if (!isInside || !isVisible(segments.join('/'))) return null
  // by the name on disk too: a short name may stand for a hidden or ignored file
  const path = (await find(root, segments, platform))?.segments.join('/')
  return path !== undefined && isVisible(path) ? path : null
}

/** Folder-relative paths of files the AI may see, as they are on disk */
async function sourcesOf(
  from: readonly string[],
  name: string,
  visibility: ProjectAiVisibility,
  platform: NodeJS.Platform,
): Promise<string[]> {
  if (from.length > WORK_LIMITS.from) {
    refuse(`"${name}" names too many files in from: at most ${WORK_LIMITS.from}.`)
  }
  const paths: string[] = []
  for (const given of from) {
    const path = await fileOf(given, visibility, realPlainFileIn, platform)
    if (path === null) {
      refuse(
        `"${given}" in from of "${name}" is no file of the project you can see. Use a path of the file list; a document of this call belongs into after.`,
      )
    } else if (!paths.includes(path)) paths.push(path)
  }
  return paths
}

/** The document to change or to copy, and why it cannot be as far as its name tells */
async function baseOfCall(
  given: string,
  how: 'edit' | 'copy',
  visibility: ProjectAiVisibility,
  platform: NodeJS.Platform,
): Promise<{ base: string; why: CannotChange | null }> {
  const base = await fileOf(given, visibility, realPlainFileIn, platform)
  if (base === null) {
    // the file list names it, and nothing reads a file that may belong to another place as well
    const linked = await fileOf(given, visibility, secondNameIn, platform)
    if (linked !== null) return { base: linked, why: 'linked-file' }
    return refuse(
      `"${given}" in path is no file of the project you can see. Use a path of the file list.`,
    )
  }
  if (!ALL_FORMATS.has(extOf(base))) return { base, why: 'unsupported' }
  if (how === 'copy') refuseIfOff(extOf(base))
  return { base, why: null }
}

/** One line for the person */
export function summaryOf(text: string): string {
  const line = Array.from(text.replace(/\s+/g, ' ').trim())
  const { summaryChars } = WORK_LIMITS
  return line.length <= summaryChars
    ? line.join('')
    : `${line
        .slice(0, summaryChars - 1)
        .join('')
        .trimEnd()}…`
}

function assertNoCircle(documents: readonly Pick<AskedDocument, 'id' | 'name' | 'after'>[]): void {
  const done = new Set<string>()
  for (;;) {
    const next = documents.filter(
      ({ id, after }) => !done.has(id) && after.every((needed) => done.has(needed)),
    )
    for (const { id } of next) done.add(id)
    if (done.size === documents.length) return
    if (next.length === 0) {
      const left = documents.filter(({ id }) => !done.has(id)).map(({ name }) => `"${name}"`)
      refuse(`These documents wait for each other: ${left.join(', ')}. Change after.`)
    }
  }
}

interface Named {
  given: RequestedDocument
  id: string
  name: string
  how: WorkHow
  /** Absent for a kind of file the app cannot change */
  format?: WorkFormat
  base?: string
  why: CannotChange | null
}

async function named(
  given: RequestedDocument,
  visibility: ProjectAiVisibility,
  deps: RequestDeps,
): Promise<Named> {
  const how = howOf(given)
  const id = deps.newId()
  if (how === 'new') {
    const format = formatOf(given, deps)
    return { given, id, how, format, name: `${baseOf(given.name)}.${format}`, why: null }
  }
  const own = how === 'copy' ? baseOf(given.name) : null
  const { base, why } = await baseOfCall(given.path!, how, visibility, deps.platform)
  const ext = extOf(base)
  const name = own === null ? nameIn(base) : `${own}.${ext}`
  if (how === 'copy' && keyOf(name) === keyOf(base)) {
    refuse(`"${name}" is the document to copy itself. Give the copy a name of its own.`)
  }
  return {
    ...{ given, id, how, name, base, why },
    ...(ALL_FORMATS.has(ext) && { format: ext as WorkFormat }),
  }
}

/** Finds a document of the call by what an `after` calls it */
function finderOf(all: readonly Named[]): (wanted: string, by: string) => string {
  const byKey = (keys: (one: Named) => string[]) => {
    const ids = new Map<string, Set<string>>()
    for (const one of all) {
      for (const key of keys(one)) {
        const own = keyOf(key)
        ids.set(own, (ids.get(own) ?? new Set()).add(one.id))
      }
    }
    return (wanted: string): string[] => [...(ids.get(keyOf(wanted)) ?? [])]
  }
  const named = byKey(({ how, name, base }) => (how === 'edit' && base ? [name, base] : [name]))
  // a name without its extension is enough where only one document has it
  const bare = byKey(({ name }) => [name.replace(/\.[^.]*$/, '')])
  return (wanted, by) => {
    const found = [named(wanted), bare(wanted), bare(wanted.replace(EXTENSION, ''))].find(
      (ids) => ids.length > 0,
    )
    if (!found) return refuse(`"${wanted}" in after of "${by}" is no document of this call.`)
    if (found.length > 1) {
      refuse(
        `"${wanted}" in after of "${by}" can be several documents of this call. Give the name with its extension, or the path of one that is changed.`,
      )
    }
    return found[0]!
  }
}

function assertOnce(all: readonly Named[]): void {
  const seen = new Set<string>()
  for (const { how, name, base } of all) {
    const key = how === 'edit' ? `edit ${keyOf(base!)}` : `made ${keyOf(name)}`
    if (seen.has(key)) {
      refuse(
        how === 'edit'
          ? `"${base}" is to be changed twice. Put everything that is to be different in it into one entry.`
          : `"${name}" was asked for twice. Give each document its own name.`,
      )
    }
    seen.add(key)
  }
}

async function documentsOf(
  given: readonly RequestedDocument[],
  visibility: ProjectAiVisibility,
  deps: RequestDeps,
): Promise<{ documents: AskedDocument[]; cannot: StoredCannot[] }> {
  if (given.length === 0) refuse('Name at least one document.')
  if (given.length > WORK_LIMITS.documents) {
    refuse(`At most ${WORK_LIMITS.documents} documents can be asked for at once.`)
  }
  const all: Named[] = []
  for (const document of given) all.push(await named(document, visibility, deps))
  assertOnce(all)
  const find = finderOf(all)
  const checked: { one: Named; asked: Omit<AskedDocument, 'format'> }[] = []
  for (const one of all) {
    const { given: document, id, name, how, base } = one
    const what = document.what.trim()
    if (!what) {
      refuse(
        how === 'new'
          ? `Say in what what to write in "${name}".`
          : `Say in what what is to be different in "${name}".`,
      )
    }
    if (what.length > WORK_LIMITS.whatChars) {
      refuse(`what of "${name}" is too long: at most ${WORK_LIMITS.whatChars} characters.`)
    }
    const from = await sourcesOf(document.from ?? [], name, visibility, deps.platform)
    const asked = {
      ...{ id, name, what, from: from.filter((path) => path !== base) },
      after: [...new Set((document.after ?? []).map((wanted) => find(wanted.trim(), name)))],
      ...(how !== 'new' && { how, base, summary: summaryOf(document.summary || what) }),
    }
    checked.push({ one, asked })
  }
  assertNoCircle(checked.map(({ asked }) => asked))

  // last: this reads the documents, which takes a while
  const documents: AskedDocument[] = []
  const cannot: StoredCannot[] = []
  for (const { one, asked } of checked) {
    const { id, how, base, format } = one
    const document = format && { ...asked, format }
    const why =
      one.why ??
      (how === 'new' || base === undefined
        ? null
        : await deps.mayChange(visibility.root, base, how))
    if (why && how !== 'new') {
      cannot.push({ ...{ id, path: base!, how, why }, ...(document && { document }) })
    } else if (document) documents.push(document)
  }
  return { documents, cannot }
}

export async function checkRequest(
  given: readonly RequestedDocument[],
  visibility: ProjectAiVisibility,
  deps: RequestDeps,
): Promise<CheckedRequest> {
  try {
    return { status: 'ok', ...(await documentsOf(given, visibility, deps)) }
  } catch (error) {
    if (error instanceof Refused) return { status: 'invalid', why: error.message }
    throw error
  }
}
