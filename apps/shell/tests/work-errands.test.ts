/** What is asked of a connection beside the documents, such as the closing answer */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { settle, World } from './work-world'

let world: World
const running = new Map<string, { signal: AbortSignal; end(): void }>()
const add = (id: string, provider = 'app', projectId = 'p') => {
  const begun = world.queue.beside({
    ...{ projectId, id, ai: { provider } },
    run: (signal) =>
      new Promise((end) => {
        running.set(id, { signal, end })
        signal.addEventListener('abort', () => end())
      }),
  })
  return begun
}
beforeEach(() => {
  running.clear()
  world = new World()
  world.connections.one = { key: 'one', single: true, estimateMB: 50 }
})
afterEach(() => world.clear())

describe('an errand', () => {
  it('waits for a connection that takes one request, and holds it for the documents', async () => {
    await world.start(['a', 'b'], 'p', 'one')
    const begun = add('x', 'one', 'q')
    await settle()
    expect(running.size).toBe(0)
    await world.end('a')
    expect(await begun).toBe(true)
    expect(world.began).toEqual(['a'])
    running.get('x')!.end()
    await settle()
    expect(world.began).toEqual(['a', 'b'])
  })

  it('does not begin with a connection that is gone', async () => {
    world.connections.one = null
    expect(await add('x', 'one')).toBe(false)
  })

  it.each([
    [
      'the person stops the project',
      () => world.queue.stop({ why: 'person' }, { projectId: 'p' }),
      true,
    ],
    [
      'another project is stopped',
      () => world.queue.stop({ why: 'person' }, { projectId: 'q' }),
      false,
    ],
    [
      'one document is stopped',
      () => world.queue.stop({ why: 'person' }, { projectId: 'p', id: 'a' }),
      false,
    ],
    ['AI is turned off', () => world.queue.stop({ why: 'ai-off' }), true],
    ['the project leaves the list', () => world.queue.forget('p'), true],
    ['the app ends', () => world.queue.close(), true],
    [
      'its program is turned off',
      () => world.queue.stop({ why: 'connection', kind: 'off-in-app' }, { key: 'app' }),
      true,
    ],
    [
      'another program is turned off',
      () => world.queue.stop({ why: 'connection', kind: 'off-in-app' }, { key: 'z' }),
      false,
    ],
    // it finds out by itself, and says so
    [
      'the limit is reached',
      () => world.queue.stop({ why: 'limit', kind: 'rate-limit' }, { key: 'app' }),
      false,
    ],
  ])('when %s', async (_what, act, isEnded) => {
    await add('x')
    await act()
    await settle()
    expect(running.get('x')!.signal.aborted).toBe(isEnded)
    running.get('x')!.end()
  })

  it('ends when its connection is lost', async () => {
    await add('x', 'one')
    world.lost.one = 'signed-out'
    world.connections.one = null
    world.queue.look()
    expect(running.get('x')!.signal.aborted).toBe(true)
  })

  it('that still waits ends with the work, too', async () => {
    await world.start(['a'], 'p', 'one')
    const begun = add('x', 'one')
    await world.queue.stop({ why: 'person' }, { projectId: 'p' })
    expect(await begun).toBe(false)
    expect(running.size).toBe(0)
  })

  it('the end of the app waits until its programs are gone', async () => {
    let isGone = false
    await world.queue.beside({
      ...{ projectId: 'p', id: 'x', ai: null },
      run: (signal) =>
        new Promise((end) =>
          signal.addEventListener('abort', () =>
            setTimeout(() => {
              isGone = true
              end()
            }, 20),
          ),
        ),
    })
    await world.queue.stopForClosing()
    expect(isGone).toBe(true)
  })
})
