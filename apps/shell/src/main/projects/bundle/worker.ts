/** Worker thread entry: documents are read, searched and rewritten in memory here */
import { parentPort } from 'node:worker_threads'
import { DocumentWork, handedOver, type Work } from './document-work'

export interface WorkerQuestion {
  id: number
  work: Work
}

export type WorkerAnswer = { id: number; answer: unknown } | { id: number; failed: string }

const port = parentPort
const documents = new DocumentWork()

port?.on('message', async ({ id, work }: WorkerQuestion) => {
  try {
    const answer = await documents.answer(work)
    port.postMessage({ id, answer } satisfies WorkerAnswer, handedOver(answer))
  } catch (error) {
    const failed = error instanceof Error ? error.message : String(error)
    port.postMessage({ id, failed } satisfies WorkerAnswer)
  }
})
