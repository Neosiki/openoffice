/**
 * Entry of the process that writes one large workbook save (Electron
 * utilityProcess, started by sheets-main.ts through save-runner.ts; bundled as
 * its own chunk via `?modulePath`). It answers one `save` message; the parent
 * ends the process after that.
 */
import {
  saveWorkbookViaSidecar,
  type ArchiveClient,
} from '@genoffice/xlsx-gateway/gateway/xlsx-package-io'
import { textOf, type FromSaveProcess, type ToSaveProcess } from './save-runner'

export interface SavePort {
  on(event: 'message', listener: (event: { readonly data: ToSaveProcess }) => void): unknown
  postMessage(message: FromSaveProcess): void
}

export function serveSave(port: SavePort): void {
  const waiting = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>()
  let calls = 0
  const ask = (method: keyof ArchiveClient, input: unknown): Promise<unknown> =>
    new Promise((resolve, reject) => {
      const id = (calls += 1)
      waiting.set(id, { resolve, reject })
      port.postMessage({ type: 'call', id, method, input })
    })
  const client: ArchiveClient = {
    archiveManifest: (path) => ask('archiveManifest', path),
    readEntries: (input) => ask('readEntries', input),
    scanEntries: (input) => ask('scanEntries', input),
    saveArchive: (input) => ask('saveArchive', input),
  }
  port.on('message', ({ data }) => {
    if (data.type === 'save') {
      saveWorkbookViaSidecar({ ...data.request, client }).then(
        (result) => port.postMessage({ type: 'saved', result }),
        (error: unknown) => port.postMessage({ type: 'failed', message: textOf(error) }),
      )
      return
    }
    const call = waiting.get(data.id)
    waiting.delete(data.id)
    if (data.type === 'answer') call?.resolve(data.value)
    else call?.reject(new Error(data.message))
  })
}

const { parentPort } = process as unknown as { readonly parentPort?: SavePort }
if (parentPort) serveSave(parentPort)
