/// Insert → Screenshot: list what the OS lets us capture, then grab one source
/// at full resolution. Shared by the apps that offer the picker.
import { BrowserWindow, desktopCapturer, screen, session, systemPreferences } from 'electron'

export interface ScreenSource {
  id: string
  name: string
  kind: 'screen' | 'window'
  /// Small preview as a data URL; empty when the OS returned none.
  thumbnail: string
}

export interface ScreenSourcesList {
  /// 'denied': the OS blocks capture (macOS Screen Recording permission)
  status: 'ok' | 'denied'
  sources: ScreenSource[]
}

export interface ScreenCapture {
  mediaType: 'image/png'
  base64: string
  width: number
  height: number
}

/// `selfSourceId` is the asking window's own media source id, left out of the list.
export async function listScreenSources(selfSourceId?: string): Promise<ScreenSourcesList> {
  // macOS gates desktopCapturer behind the Screen Recording permission and
  // returns black frames instead of failing; surface a real denied state.
  if (process.platform === 'darwin') {
    const status = systemPreferences.getMediaAccessStatus('screen')
    if (status !== 'granted' && status !== 'not-determined') {
      return { status: 'denied', sources: [] }
    }
  }
  const sources = await desktopCapturer.getSources({
    types: ['screen', 'window'],
    thumbnailSize: { width: 320, height: 200 },
    fetchWindowIcons: false,
  })
  if (
    process.platform === 'darwin' &&
    systemPreferences.getMediaAccessStatus('screen') !== 'granted'
  ) {
    return { status: 'denied', sources: [] }
  }
  return {
    status: 'ok',
    sources: sources
      .filter((source) => source.id !== selfSourceId)
      .map((source) => ({
        id: source.id,
        name: source.name,
        kind: source.id.startsWith('screen') ? 'screen' : 'window',
        thumbnail: source.thumbnail.isEmpty() ? '' : source.thumbnail.toDataURL(),
      })),
  }
}

const MEASURE_URL = 'https://measure.invalid/'
/// Opening the stream of another program's window takes a second or two
const MEASURE_TIMEOUT_MS = 5000
/// A window that cannot be streamed gives frames of 2 × 2 pixels instead of an error
const LEAST_PIXELS = 16

/// The pixels a window really has. A thumbnail is scaled up as readily as down, so a small window
/// asked for at the size of the display comes back blurred; only a stream of it says how large it is.
/// The stream is opened for that alone, in a page of its own that reaches nothing else, and closed.
/// Null when it does not say (Linux is not asked: there each look at the screen may raise a prompt).
async function windowPixels(id: string): Promise<{ width: number; height: number } | null> {
  if (process.platform !== 'win32' && process.platform !== 'darwin') return null
  const ses = session.fromPartition('ieum-window-size')
  ses.setPermissionRequestHandler((_contents, permission, allow) => allow(permission === 'media'))
  ses.setPermissionCheckHandler((_contents, permission) => permission === 'media')
  if (!ses.protocol.isProtocolHandled('https')) {
    ses.protocol.handle('https', (request) =>
      request.url === MEASURE_URL
        ? new Response('<!doctype html>', { headers: { 'Content-Type': 'text/html' } })
        : new Response(null, { status: 404 }),
    )
  }
  const page = new BrowserWindow({
    show: false,
    webPreferences: { session: ses, sandbox: true, contextIsolation: true },
  })
  const measure = async (): Promise<{ width: number; height: number } | null> => {
    await page.loadURL(MEASURE_URL)
    const size: unknown = await page.webContents.executeJavaScript(`(async () => {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { mandatory: {
          chromeMediaSource: 'desktop',
          chromeMediaSourceId: ${JSON.stringify(id)},
          maxWidth: 8192,
          maxHeight: 8192,
        } },
      })
      try {
        const video = document.createElement('video')
        video.muted = true
        video.srcObject = stream
        await new Promise((done) => { video.onloadedmetadata = done })
        return [video.videoWidth, video.videoHeight]
      } finally {
        for (const track of stream.getTracks()) track.stop()
      }
    })()`)
    if (!Array.isArray(size)) return null
    const [width, height] = size.map(Number) as [number, number]
    return width >= LEAST_PIXELS && height >= LEAST_PIXELS ? { width, height } : null
  }
  try {
    return await Promise.race([
      measure(),
      new Promise<null>((done) => setTimeout(() => done(null), MEASURE_TIMEOUT_MS)),
    ])
  } catch {
    return null
  } finally {
    page.destroy()
  }
}

/// The size to ask for: the source's own, up to that of the largest physical display.
export function captureSizeFor(
  displays: ReadonlyArray<{ size: { width: number; height: number }; scaleFactor: number }>,
  own: { width: number; height: number } | null,
): { width: number; height: number } {
  const largest = {
    width: Math.min(
      4096,
      Math.max(1920, ...displays.map((d) => Math.ceil(d.size.width * d.scaleFactor))),
    ),
    height: Math.min(
      4096,
      Math.max(1080, ...displays.map((d) => Math.ceil(d.size.height * d.scaleFactor))),
    ),
  }
  // a pixel wider than it is: the picture is fitted by its height, and none is lost to rounding
  return own && own.width <= largest.width && own.height <= largest.height
    ? { width: own.width + 1, height: own.height }
    : largest
}

export async function captureScreenSource(id: string): Promise<ScreenCapture | null> {
  const isScreen = id.startsWith('screen')
  // desktopCapturer only ever returns thumbnails, so a full-res capture is
  // a re-listing with the thumbnail sized to the source.
  const sources = await desktopCapturer.getSources({
    types: [isScreen ? 'screen' : 'window'],
    thumbnailSize: captureSizeFor(
      screen.getAllDisplays(),
      isScreen ? null : await windowPixels(id),
    ),
    fetchWindowIcons: false,
  })
  const source = sources.find((candidate) => candidate.id === id)
  if (!source || source.thumbnail.isEmpty()) return null
  let image = source.thumbnail
  let png = image.toPNG()
  if (png.length > 20 * 1024 * 1024) {
    image = image.resize({ width: Math.round(image.getSize().width / 2) })
    png = image.toPNG()
  }
  const { width, height } = image.getSize()
  return { mediaType: 'image/png', base64: png.toString('base64'), width, height }
}
