// How this person looks at PDFs: the pages or their text, how the pages stand, the paper's color.
// One choice for every document, remembered on the device; nothing of it goes into a file.
import { useSyncExternalStore } from 'react'
import type { PdfArrangement } from '../layout'

export type PdfPaperColor = 'white' | 'cream' | 'dark'

/** `spread` and `flow` are the viewer's `arrangement`. */
export interface PdfLook extends PdfArrangement {
  readonly view: 'pages' | 'text'
  readonly paper: PdfPaperColor
}

export const PDF_LOOK_KEY = 'ieum.mobile.pdf.look'

export const FIRST_PDF_LOOK: PdfLook = {
  view: 'pages',
  spread: 'one',
  flow: 'down',
  paper: 'white',
}

const VALUES: { readonly [K in keyof PdfLook]: readonly PdfLook[K][] } = {
  view: ['pages', 'text'],
  spread: ['one', 'two', 'cover'],
  flow: ['down', 'across'],
  paper: ['white', 'cream', 'dark'],
}

/** What is stored, with the first value for whatever this version does not know. */
export function readPdfLook(raw: string | null): PdfLook {
  let stored: Partial<Record<keyof PdfLook, unknown>> = {}
  try {
    stored = (raw && (JSON.parse(raw) as typeof stored | null)) || {}
  } catch {
    // not ours or cut short: the first values
  }
  const known = <K extends keyof PdfLook>(key: K): PdfLook[K] =>
    VALUES[key].find((value) => value === stored[key]) ?? FIRST_PDF_LOOK[key]
  return {
    view: known('view'),
    spread: known('spread'),
    flow: known('flow'),
    paper: known('paper'),
  }
}

function stored(): string | null {
  try {
    return window.localStorage.getItem(PDF_LOOK_KEY)
  } catch {
    return null
  }
}

let lastRaw: string | null = null
let look = FIRST_PDF_LOOK
/** The device keeps nothing (storage refused): the choice lasts while the app runs. */
let unkept: PdfLook | null = null
const listeners = new Set<() => void>()

/** The same object until something is chosen. */
export function getPdfLook(): PdfLook {
  if (unkept) return unkept
  const raw = stored()
  if (raw !== lastRaw) {
    lastRaw = raw
    look = readPdfLook(raw)
  }
  return look
}

export function setPdfLook(patch: Partial<PdfLook>): void {
  const next = { ...getPdfLook(), ...patch }
  try {
    window.localStorage.setItem(PDF_LOOK_KEY, JSON.stringify(next))
    unkept = null
  } catch {
    unkept = next
  }
  for (const listener of [...listeners]) listener()
}

export function subscribePdfLook(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export const usePdfLook = (): PdfLook => useSyncExternalStore(subscribePdfLook, getPdfLook)
