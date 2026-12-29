/**
 * Runs work of the screen thread that ends in a `canvas.toBlob`. Android's WebView starts the
 * encoding only when the page is idle, and while nothing on it moves it never counts as idle:
 * every call then waits out a four second limit first. Asking for frames until the work is done
 * ends that wait. In the background no frame comes, and the picture arrives after the limit as
 * before.
 *
 * It lives here because the engine takes nothing from outside its folder; every screen uses it.
 */
export async function withFrames<T>(work: () => Promise<T>): Promise<T> {
  let frame = requestAnimationFrame(function next() {
    frame = requestAnimationFrame(next)
  })
  try {
    return await work()
  } finally {
    cancelAnimationFrame(frame)
  }
}

/** `canvas.toBlob` with frames; rejects where it throws (a canvas that may not be read back). */
export function canvasToBlob(
  canvas: HTMLCanvasElement,
  type: string,
  quality?: number,
): Promise<Blob | null> {
  return withFrames(
    () => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality)),
  )
}
