/**
 * Saves a large workbook in a process of its own. A save rewrites the text of
 * whole worksheets: seconds of work for a large one, on the thread that takes
 * the input of every window, with several times the worksheet in memory. In a
 * process of its own it holds up nothing, and one that runs out of memory
 * ends the save and not the app.
 *
 * The archives stay with the sidecar of the main process; the calls for it
 * come back as messages. Electron-free: the process factory is injected
 * (utilityProcess.fork in the app, a pair of ports in the tests).
 */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type {
  ArchiveClient,
  StreamingSaveRequest,
  StreamingSaveResult,
} from '@genoffice/xlsx-gateway/gateway/xlsx-package-io'

export type ToSaveProcess =
  | { readonly type: 'save'; readonly request: Omit<StreamingSaveRequest, 'client'> }
  | { readonly type: 'answer'; readonly id: number; readonly value: unknown }
  | { readonly type: 'refusal'; readonly id: number; readonly message: string }
export type FromSaveProcess =
  | {
      readonly type: 'call'
      readonly id: number
      readonly method: keyof ArchiveClient
      readonly input: unknown
    }
  | { readonly type: 'saved'; readonly result: StreamingSaveResult }
  | { readonly type: 'failed'; readonly message: string }

/** The part of Electron's UtilityProcess that is used here. */
export interface SaveProcess {
  postMessage(message: ToSaveProcess): void
  kill(): boolean
  on(event: 'message', listener: (message: FromSaveProcess) => void): unknown
  on(event: 'exit', listener: (code: number) => void): unknown
}

/** The process ended without a word: it never got to its work. */
export class SaveProcessDidNotStart extends Error {}

/** `scratch`: where the process keeps its temporary files; removed however it ends. */
export async function saveInOwnProcess(
  start: (scratch: string) => SaveProcess,
  { client, ...request }: StreamingSaveRequest,
): Promise<StreamingSaveResult> {
  const scratch = await mkdtemp(join(tmpdir(), 'ieum-save-'))
  let child: SaveProcess | null = null
  try {
    child = start(scratch)
    return await answerOf(child, client, request)
  } finally {
    child?.kill()
    await rm(scratch, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined)
  }
}

function answerOf(
  child: SaveProcess,
  client: ArchiveClient,
  request: Omit<StreamingSaveRequest, 'client'>,
): Promise<StreamingSaveResult> {
  return new Promise((resolve, reject) => {
    let started = false
    child.on('message', (message) => {
      started = true
      if (message.type === 'saved') resolve(message.result)
      else if (message.type === 'failed') reject(new Error(message.message))
      else {
        const { id, method } = message
        const call = client[method] as (input: unknown) => Promise<unknown>
        call.call(client, message.input).then(
          (value) => child.postMessage({ type: 'answer', id, value }),
          (error: unknown) => child.postMessage({ type: 'refusal', id, message: textOf(error) }),
        )
      }
    })
    child.on('exit', (code) => {
      const text = `The process that writes the workbook ended (${code}).`
      reject(started ? new Error(text) : new SaveProcessDidNotStart(text))
    })
    child.postMessage({ type: 'save', request })
  })
}

export const textOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

/// From about here a save holds up the windows longer than a blink.
const MUCH_XML_BYTES = 16 * 1024 * 1024
/// About what a cell comes to in the text of its worksheet.
const XML_BYTES_PER_CELL = 40

interface Area {
  readonly startRow: number
  readonly endRow: number
  readonly startColumn: number
  readonly endColumn: number
}

/** Whether a save is one for a process of its own; a small one is done before that has started. */
export function isLargeSave(
  sheetXmlBytes: number,
  request: {
    readonly edits: readonly unknown[]
    readonly bulkConstantFills?: readonly Area[] | undefined
    readonly rangeStyles?: readonly Area[] | undefined
  },
): boolean {
  const areas = [...(request.bulkConstantFills ?? []), ...(request.rangeStyles ?? [])]
  const cells = areas.reduce(
    (sum, area) =>
      sum + (area.endRow - area.startRow + 1) * (area.endColumn - area.startColumn + 1),
    request.edits.length,
  )
  return sheetXmlBytes + cells * XML_BYTES_PER_CELL >= MUCH_XML_BYTES
}
