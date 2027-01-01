/** What `project-copies/` says about the changes of a document, and reading that again */
import type { AlignMark } from '@genoffice/project-store/align-marks'
import type { PlaceWhere } from '@genoffice/project-store/bundle-api'
import { bundlePath } from './file'
import type { Change, MadeChange } from './revise/types'
import type { RewriteResult } from './types'

type Moved = Extract<RewriteResult, { status: 'ok' }>['moved']

/** An alignment says which item it wrote, and always has a mark */
export type StoredPlace = Omit<MadeChange, 'mark'> & { sharedId?: string; mark?: AlignMark }

/** A place the person had changed, where theirs stayed */
export interface StoredLeft {
  id: string
  where: PlaceWhere
  /** What the person was shown to be there */
  now: string
  wanted: string
  /**
   * How it is put in after all: `change` belongs to the bytes of the run's copy, where the place
   * reads `reads`. Absent when nobody can say where it goes
   */
  take?: { change: Change; reads: string }
}

/** What an alignment does not have */
export interface AiPart {
  summary: string
  /** The work it was done for; absent for a place put in afterwards */
  work?: string
  left: StoredLeft[]
  /** The app was gone meanwhile, and the document holds neither the old bytes nor the new ones */
  guessed?: true
}

/** One change of one document by the app: an alignment, or what an AI was asked for */
export interface StoredRun {
  id: string
  /** Folder-relative */
  path: string
  /** ISO 8601; a later run of the same document always has a later one */
  at: string
  beforeHash: string
  /** The same as `beforeHash` when every change was left */
  afterHash: string
  /** As they were named then */
  shared: { id: string; name: string }[]
  places: StoredPlace[]
  /** Paragraph hashes, so that kept places find their paragraph again when this is taken back */
  moved: Moved
  finished: boolean
  ai?: AiPart
  /**
   * Puts in what the run `run` had left. `joins`: it becomes a part of that run, which nothing
   * has changed the document after
   */
  takes?: { run: string; left: string; joins: boolean }
}

/**
 * That the changes of some work were put in. It holds nothing of the document and outlives the
 * run, which the person may confirm or take back: work that goes on after a crash asks for this
 */
export interface Landing {
  /** Of the run */
  id: string
  work: string
  at: string
  made: number
  left: number
  beforeHash: string
  /** The same as `beforeHash` when nothing was written */
  afterHash: string
}

/** A taking back that can itself be undone */
export interface TakenBack {
  id: string
  path: string
  at: string
  /** Of the document right before, which is what the copy holds */
  hash: string
  run: StoredRun
}

/** Whether it wrote the document: one with nothing but left places cannot be taken back */
export const hasChanged = ({ beforeHash, afterHash, places }: StoredRun): boolean =>
  beforeHash !== afterHash || places.length > 0

export const newestFirst = (a: { at: string }, b: { at: string }): number =>
  Date.parse(b.at) - Date.parse(a.at)

// ────────────────────────── reading a record ──────────────────────────

export type Raw = Record<string, unknown>

const HASH = /^[0-9a-f]{64}$/

export const objectOf = (value: unknown): Raw | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Raw) : null

const areStrings = (raw: Raw | null, keys: readonly string[]): boolean =>
  raw !== null && keys.every((key) => typeof raw[key] === 'string')

const isList = (value: unknown, fits: (entry: Raw | null) => boolean): boolean =>
  Array.isArray(value) && value.every((entry) => fits(objectOf(entry)))

const isTime = (value: unknown): boolean =>
  typeof value === 'string' && !Number.isNaN(Date.parse(value))

const isHash = (value: unknown): boolean => typeof value === 'string' && HASH.test(value)

const isWhere = (value: unknown): boolean => areStrings(objectOf(value), ['area'])
const isMark = (value: unknown): boolean => areStrings(objectOf(value), ['now', 'before', 'after'])

const isPlace = (place: Raw | null, isOfAi: boolean): boolean =>
  areStrings(place, ['before', 'was', 'now', 'after']) &&
  isWhere(place!.where) &&
  (isOfAi
    ? place!.mark === undefined || isMark(place!.mark)
    : typeof place!.sharedId === 'string' && isMark(place!.mark))

function isLeft(left: Raw | null): boolean {
  if (!areStrings(left, ['id', 'now', 'wanted']) || !isWhere(left!.where)) return false
  if (left!.take === undefined) return true
  const take = objectOf(left!.take)
  return areStrings(take, ['reads']) && objectOf(take!.change) !== null
}

function isAiPart(value: unknown): boolean {
  const ai = objectOf(value)
  return (
    areStrings(ai, ['summary']) &&
    (ai!.work === undefined || typeof ai!.work === 'string') &&
    isList(ai!.left, isLeft)
  )
}

function isTaking(value: unknown): boolean {
  const takes = objectOf(value)
  return areStrings(takes, ['run', 'left']) && typeof takes!.joins === 'boolean'
}

/** The run a record holds, or null when this app cannot use it */
export function runOf(value: unknown, id?: string): StoredRun | null {
  const raw = objectOf(value)
  if (!raw || typeof raw.id !== 'string' || (id !== undefined && raw.id !== id)) return null
  const isOfAi = raw.ai !== undefined
  const fits =
    bundlePath(raw.path) === raw.path &&
    isTime(raw.at) &&
    isHash(raw.beforeHash) &&
    isHash(raw.afterHash) &&
    typeof raw.finished === 'boolean' &&
    isList(raw.shared, (item) => areStrings(item, ['id', 'name'])) &&
    isList(raw.moved, (pair) => areStrings(pair, ['from', 'to'])) &&
    isList(raw.places, (place) => isPlace(place, isOfAi)) &&
    (!isOfAi || isAiPart(raw.ai)) &&
    (raw.takes === undefined || isTaking(raw.takes))
  return fits ? (raw as unknown as StoredRun) : null
}

export function landingOf(value: unknown, id: string): Landing | null {
  const raw = objectOf(value)
  const fits =
    raw !== null &&
    raw.id === id &&
    typeof raw.work === 'string' &&
    isTime(raw.at) &&
    [raw.made, raw.left].every((count) => Number.isSafeInteger(count)) &&
    isHash(raw.beforeHash) &&
    isHash(raw.afterHash)
  return fits ? (raw as unknown as Landing) : null
}

export function takenBackOf(value: unknown, id: string): TakenBack | null {
  const raw = objectOf(value)
  const run = runOf(raw?.run)
  if (!raw || !run || raw.id !== id) return null
  if (bundlePath(raw.path) !== raw.path || !isTime(raw.at) || !isHash(raw.hash)) return null
  return raw as unknown as TakenBack
}
