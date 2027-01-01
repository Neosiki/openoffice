/** Who waits for a document hears when it may be free */
import { join, resolve } from 'node:path'
import { beforeEach, expect, it } from 'vitest'
import { FreedDocuments } from '../src/main/projects/bundle/freed'

const at = (name: string) => join(resolve('/none'), name)
const [A, B] = [at('a.md'), at('b.md')]

let freed: FreedDocuments
let heard: string[]
let logged: string[]
beforeEach(() => {
  heard = []
  logged = []
  freed = new FreedDocuments({ platform: 'win32', log: (message) => logged.push(message) })
  freed.onFreed((path) => heard.push(path))
})
const told = () => heard.splice(0)

it('when it was saved, closed or put back among the tabs', () => {
  freed.saved(A)
  expect(told()).toEqual([A])
  freed.shown([
    { path: A, tabId: 't1' },
    { path: B, tabId: null },
    { path: B, tabId: 't2' },
  ])
  freed.shown([
    { path: A.toUpperCase(), tabId: 't1' },
    { path: B, tabId: null },
  ])
  expect(told()).toEqual([])
  freed.shown([{ path: B, tabId: 't2' }])
  expect(told()).toEqual([A.toUpperCase(), B])
  freed.shown([])
  expect(told()).toEqual([B])
})

it('when no AI is at work in its window any more', () => {
  freed.aiAtWorkIn([A, B])
  freed.aiAtWorkIn([A, B])
  expect(told()).toEqual([])
  freed.aiAtWorkIn([B])
  expect(told()).toEqual([A])
  freed.aiAtWorkIn([])
  expect(told()).toEqual([B])
})

it('unless it stopped listening; one that fails keeps nobody from hearing', () => {
  const others: string[] = []
  freed.onFreed(() => {
    throw new Error('closed')
  })
  const stop = freed.onFreed((path) => others.push(path))
  freed.saved(A)
  stop()
  freed.saved(B)
  expect(others).toEqual([A])
  expect(told()).toEqual([A, B])
  expect(logged).toHaveLength(2)
})
