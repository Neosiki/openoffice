// test double for the worker documents are read in: answers with its thread and the time it
// began and ended, unless the path of the document says that it dies, hangs or fills its heap
import { existsSync, writeFileSync } from 'node:fs'
import { parentPort, threadId } from 'node:worker_threads'

let answered = 0

parentPort.on('message', async ({ id, work }) => {
  const { path } = work
  if (path.includes('once') && !existsSync(`${path}.tried`)) {
    writeFileSync(`${path}.tried`, '')
    process.exit(3)
  }
  if (path.includes('throws')) {
    setImmediate(() => {
      throw new Error('a parser gave up')
    })
    return
  }
  if (path.includes('hangs')) return
  if (path.includes('fills')) {
    const hoard = []
    for (;;) hoard.push(new Array(10_000).fill(hoard.length))
  }
  if (path.includes('fails')) {
    parentPort.postMessage({ id, failed: 'no such thing' })
    return
  }
  const began = Date.now()
  await new Promise((resolve) => setTimeout(resolve, path.includes('slow') ? 150 : 1))
  answered++
  parentPort.postMessage({
    id,
    answer: {
      path,
      threadId,
      answered,
      began,
      ended: Date.now(),
      sidecar: process.env.GENOFFICE_PARSE_SIDECAR,
    },
  })
})
