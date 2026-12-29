/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AlignMark } from '@genoffice/project-store/align-marks'
import { followAlignMarks, useAlignMarks } from '../src/align-marks'
import { createProjectChatController } from '../src/use-project-chat'
import { fakeProjectBridge, flush } from './project-fake-bridge'

const mark = (now: string): AlignMark => ({ now, before: 'before', after: 'after' })

function fakeBridge(told: AlignMark[]) {
  const listeners = new Set<() => void>()
  const bridge = {
    told,
    alignMarks: vi.fn(async () => bridge.told),
    onAlignMarksChanged: vi.fn((listener: () => void) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    }),
  }
  const change = async (next: AlignMark[]) => {
    bridge.told = next
    for (const listener of listeners) listener()
    await flush()
  }
  return { bridge, listeners, change }
}

/** what a panel does right before it sends a request to an AI */
const sendToAi = () =>
  createProjectChatController({
    editor: 'docs',
    bridge: fakeProjectBridge().bridge,
    legacyApi: null,
    loop: () => null,
    onOpen: () => undefined,
    onRemoteMessage: () => undefined,
  }).prepareSend()

describe('following the places an alignment changed', () => {
  it('shows what is told, again when that changes, and nothing in the end', async () => {
    const { bridge, change } = fakeBridge([mark('a'), mark('b')])
    const show = vi.fn()
    const stop = followAlignMarks(show, bridge)
    await flush()
    expect(show.mock.calls).toEqual([[[mark('a'), mark('b')]]])
    await change([mark('b')])
    await change([])
    expect(show.mock.calls.slice(1)).toEqual([[[mark('b')]], [[]]])
    // nothing shown: nothing to take off
    await change([])
    expect(show).toHaveBeenCalledTimes(3)
    stop()
  })

  it('does nothing for a document nobody aligned', async () => {
    const { bridge } = fakeBridge([])
    const show = vi.fn()
    const stop = followAlignMarks(show, bridge)
    await flush()
    stop()
    await sendToAi()
    expect(show).not.toHaveBeenCalled()
  })

  it('takes them off with a new request to an AI, until the document is opened again', async () => {
    const { bridge, listeners, change } = fakeBridge([mark('a'), mark('b')])
    const show = vi.fn()
    const stop = followAlignMarks(show, bridge)
    await flush()
    await sendToAi()
    expect(show).toHaveBeenLastCalledWith([])
    await change([mark('b')])
    expect(show).toHaveBeenCalledTimes(2)
    expect(listeners.size).toBe(0)
    stop()
    // the marks of the AI's own change may be there now: they are not touched
    expect(show).toHaveBeenCalledTimes(2)

    const stopAgain = followAlignMarks(show, bridge)
    await flush()
    expect(show).toHaveBeenLastCalledWith([mark('b')])
    stopAgain()
  })

  it('lets an answer go that comes after a request to an AI, or after the document went', async () => {
    const { bridge } = fakeBridge([mark('a')])
    const show = vi.fn()
    followAlignMarks(show, bridge)
    await sendToAi()
    await flush()
    followAlignMarks(show, bridge)()
    await flush()
    expect(show).not.toHaveBeenCalled()
  })

  it('takes them off when it ends', async () => {
    const { bridge, listeners } = fakeBridge([mark('a')])
    const show = vi.fn()
    const stop = followAlignMarks(show, bridge)
    await flush()
    stop()
    expect(show).toHaveBeenLastCalledWith([])
    expect(listeners.size).toBe(0)
  })

  it('does nothing without the bridge, with one that does not know of them, or on a failure', async () => {
    const show = vi.fn(() => {
      throw new Error('the editor is gone')
    })
    followAlignMarks(show, null)()
    followAlignMarks(show, {})()
    const { bridge, change } = fakeBridge([mark('a')])
    bridge.alignMarks.mockRejectedValueOnce(new Error('no answer'))
    const stop = followAlignMarks(show, bridge)
    await flush()
    expect(show).not.toHaveBeenCalled()
    await change([mark('a')])
    expect(show).toHaveBeenCalledTimes(1)
    stop()
  })
})

describe('useAlignMarks', () => {
  afterEach(() => {
    delete (globalThis as { projectFolderApi?: unknown }).projectFolderApi
  })

  it('asks once for each document that is open and shown', async () => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    const { bridge } = fakeBridge([mark('a')])
    Object.assign(globalThis, { projectFolderApi: bridge })
    const seen: string[] = []
    const Editor = ({ opened, render }: { opened: number | null; render: string }) => {
      useAlignMarks(opened, (marks) => seen.push(`${render}:${marks.map((m) => m.now).join()}`))
      return null
    }
    const root = createRoot(document.createElement('div'))
    const show = async (opened: number | null, render: string) => {
      await act(async () => {
        root.render(createElement(Editor, { opened, render }))
        await flush()
      })
    }
    await show(null, 'loading')
    expect(bridge.alignMarks).not.toHaveBeenCalled()
    await show(1, 'first')
    await show(1, 'again')
    expect(bridge.alignMarks).toHaveBeenCalledTimes(1)
    await show(2, 'second')
    expect(seen).toEqual(['first:a', 'second:', 'second:a'])
    await act(async () => root.unmount())
    expect(seen.at(-1)).toBe('second:')
  })
})
