/** Worker thread of a split PDF export: its data are the parts, its answer is the joined PDF. */
import { isMainThread, parentPort, workerData } from 'node:worker_threads'

import { joinPdfs } from './pdf-join'

if (!isMainThread && parentPort) {
  const port = parentPort
  void joinPdfs(workerData as Uint8Array[]).then((pdf) => port.postMessage(new Uint8Array(pdf)))
}
