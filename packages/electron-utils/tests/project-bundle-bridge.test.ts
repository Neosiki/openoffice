import { describe, expect, it, vi } from 'vitest'
import {
  PROJECT_BUNDLE_CHANNELS,
  PROJECT_BUNDLE_EVENTS,
  type ProjectBundleApi,
} from '@genoffice/project-store/bundle-api'
import { projectBundleBridge, type ProjectBundleBridgeIpc } from '../src/project-bundle-bridge'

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
  return { ipc, emit, bridge: projectBundleBridge(ipc as unknown as ProjectBundleBridgeIpc) }
}

describe('projectBundleBridge', () => {
  it('has every method of the contract', () => {
    const { bridge } = setup()
    const expected = [
      ...Object.keys(PROJECT_BUNDLE_CHANNELS),
      ...Object.keys(PROJECT_BUNDLE_EVENTS),
    ].sort()
    expect(Object.keys(bridge).sort()).toEqual(expected)
    for (const name of expected) {
      expect(typeof bridge[name as keyof ProjectBundleApi], name).toBe('function')
    }
  })

  it('invokes each request on its own channel, with the argument as given', async () => {
    const { bridge, ipc } = setup()
    await bridge.lastCounts()
    expect(ipc.invoke).toHaveBeenLastCalledWith(PROJECT_BUNDLE_CHANNELS.lastCounts)
    const args = { projectId: 'p1', previewId: 'v1', placeIds: ['a'] }
    expect(await bridge.apply(args)).toEqual({ status: 'ok' })
    expect(ipc.invoke).toHaveBeenLastCalledWith(PROJECT_BUNDLE_CHANNELS.apply, args)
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
    bridge.onShowView(view)
    emit(PROJECT_BUNDLE_EVENTS.onChanged, { projectId: 'p1' })
    off()
    off()
    emit(PROJECT_BUNDLE_EVENTS.onChanged, { projectId: 'p1' })
    emit(PROJECT_BUNDLE_EVENTS.onShowView, { projectId: 'p1', view: 'align' })
    expect(changed.mock.calls).toEqual([[{ projectId: 'p1' }]])
    expect(other).toHaveBeenCalledTimes(2)
    expect(view.mock.calls).toEqual([[{ projectId: 'p1', view: 'align' }]])
  })
})
