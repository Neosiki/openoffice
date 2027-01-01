/** Insert > Screenshot: what is listed, and at what size one source is taken. */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  measured: [682, 466] as unknown,
  asked: [] as Array<{ types: string[]; thumbnailSize: { width: number; height: number } }>,
  pages: 0,
}))

vi.mock('electron', () => {
  const picture = (size: { width: number; height: number }) => ({
    isEmpty: () => size.width === 0,
    getSize: () => size,
    toDataURL: () => 'data:image/png;base64,AA',
    toPNG: () => Buffer.from('png'),
    resize: () => picture(size),
  })
  return {
    screen: { getAllDisplays: () => [{ size: { width: 1920, height: 1080 }, scaleFactor: 1.5 }] },
    systemPreferences: { getMediaAccessStatus: () => 'granted' },
    session: {
      fromPartition: () => ({
        setPermissionRequestHandler: () => undefined,
        setPermissionCheckHandler: () => undefined,
        protocol: { isProtocolHandled: () => true, handle: () => undefined },
      }),
    },
    BrowserWindow: class {
      webContents = { executeJavaScript: async () => state.measured }
      constructor() {
        state.pages++
      }
      loadURL = async () => undefined
      destroy = () => void state.pages--
    },
    desktopCapturer: {
      getSources: async (o: (typeof state.asked)[number]) => {
        state.asked.push(o)
        return [
          { id: 'screen:0:0', name: 'Screen 1', thumbnail: picture(o.thumbnailSize) },
          { id: 'window:7:1', name: 'Mine', thumbnail: picture(o.thumbnailSize) },
          { id: 'window:9:0', name: 'Report', thumbnail: picture(o.thumbnailSize) },
        ].filter((s) => o.types.includes(s.id.split(':')[0]!))
      },
    },
  }
})

import { captureScreenSource, captureSizeFor, listScreenSources } from '../src/screen-capture'

const on = (platform: string) => vi.stubGlobal('process', { ...process, platform })
const last = () => state.asked.at(-1)!

beforeEach(() => {
  state.asked = []
  state.measured = [682, 466]
  on('win32')
})

describe('listScreenSources', () => {
  it('leaves out the window that asks', async () => {
    const { sources } = await listScreenSources('window:7:1')
    expect(sources.map((s) => [s.kind, s.name])).toEqual([
      ['screen', 'Screen 1'],
      ['window', 'Report'],
    ])
  })
})

describe('captureScreenSource', () => {
  it('takes a window at the size it has, not blown up to that of the display', async () => {
    const shot = await captureScreenSource('window:9:0')
    expect(last()).toMatchObject({ types: ['window'], thumbnailSize: { width: 683, height: 466 } })
    expect(shot).toMatchObject({ width: 683, height: 466, mediaType: 'image/png' })
    // the page that measured it is gone
    expect(state.pages).toBe(0)
  })

  it('takes a screen at the size of the display, and looks at no window for it', async () => {
    await captureScreenSource('screen:0:0')
    expect(last()).toMatchObject({
      types: ['screen'],
      thumbnailSize: { width: 2880, height: 1620 },
    })
  })

  it.each([[[2, 2]], [null], ['denied']])(
    'falls back to the display size when a window does not say its own: %j',
    async (measured) => {
      state.measured = measured
      await captureScreenSource('window:9:0')
      expect(last().thumbnailSize).toEqual({ width: 2880, height: 1620 })
    },
  )

  it('measures nothing on Linux, where each look may ask the person', async () => {
    on('linux')
    await captureScreenSource('window:9:0')
    expect(last().thumbnailSize).toEqual({ width: 2880, height: 1620 })
  })

  it('gives nothing for a window that is gone', async () => {
    expect(await captureScreenSource('window:404:0')).toBeNull()
  })
})

it('never asks for more than the largest display shows', () => {
  const displays = [{ size: { width: 1280, height: 720 }, scaleFactor: 1 }]
  expect(captureSizeFor(displays, { width: 5000, height: 900 })).toEqual({
    width: 1920,
    height: 1080,
  })
})
