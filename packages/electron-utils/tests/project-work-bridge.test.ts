import { describe, expect, it, vi } from 'vitest'
import {
  PROJECT_WORK_CHANNELS,
  PROJECT_WORK_EVENTS,
  type ProjectWorkApi,
} from '@genoffice/project-store/work-api'
import { projectWorkBridge, type ProjectWorkBridgeIpc } from '../src/project-work-bridge'

type Listener = (event: unknown, payload: unknown) => void

function setup() {
  const handlers = new Map<string, Set<Listener>>()
  const ipc = {
    invoke: vi.fn(async (_channel: string, _args?: unknown): Promise<unknown> => ({
      status: 'ok',
    })),
    on: vi.fn((channel: string, listener: Listener) => {
      handlers.set(channel, (handlers.get(channel) ?? new Set()).add(listener))
      return ipc
    }),
    removeListener: vi.fn((channel: string, listener: Listener) => {
      handlers.get(channel)?.delete(listener)
      return ipc
    }),
  }
  const emit = (channel: string, payload: unknown) => {
    for (const listener of handlers.get(channel) ?? []) listener({}, payload)
  }
  return { ipc, emit, bridge: projectWorkBridge(ipc as unknown as ProjectWorkBridgeIpc) }
}

describe('projectWorkBridge', () => {
  it('has every method of the contract', () => {
    const { bridge } = setup()
    const expected = [
      ...Object.keys(PROJECT_WORK_CHANNELS),
      ...Object.keys(PROJECT_WORK_EVENTS),
    ].sort()
    expect(Object.keys(bridge).sort()).toEqual(expected)
    for (const name of expected) {
      expect(typeof bridge[name as keyof ProjectWorkApi], name).toBe('function')
    }
  })

  it('invokes each request on its own channel, with the argument as given', async () => {
    const { bridge, ipc } = setup()
    await bridge.counts()
    expect(ipc.invoke).toHaveBeenLastCalledWith(PROJECT_WORK_CHANNELS.counts)
    const args = { projectId: 'p1', planId: 'v1', mode: 'turn' as const, ask: true }
    expect(await bridge.start(args)).toEqual({ status: 'ok' })
    expect(ipc.invoke).toHaveBeenLastCalledWith(PROJECT_WORK_CHANNELS.start, args)
    ipc.invoke.mockRejectedValueOnce(new Error('not this window'))
    await expect(bridge.open({ projectId: 'p2' })).rejects.toThrow('not this window')
  })

  it('delivers both events to each listener until it unsubscribes', () => {
    const { bridge, emit } = setup()
    const changed = vi.fn()
    const other = vi.fn()
    const view = vi.fn()
    const off = bridge.onChanged(changed)
    bridge.onChanged(other)
    bridge.onShowWork(view)
    emit(PROJECT_WORK_EVENTS.onChanged, { projectId: 'p1' })
    off()
    off()
    emit(PROJECT_WORK_EVENTS.onChanged, { projectId: 'p1' })
    emit(PROJECT_WORK_EVENTS.onShowWork, { projectId: 'p1', view: 'plan' })
    expect(changed.mock.calls).toEqual([[{ projectId: 'p1' }]])
    expect(other).toHaveBeenCalledTimes(2)
    expect(view.mock.calls).toEqual([[{ projectId: 'p1', view: 'plan' }]])
  })
})
