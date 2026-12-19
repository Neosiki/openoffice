/** Runs the image engine away from the page: one call can take seconds on a large photo. */
import {
  ImageEngineError,
  ImageSession,
  initImageEngine,
  type ImageCommand,
  type Pixels,
} from '@genoffice/image-engine'
import type { Drawn, EngineCalls, EngineReply, EngineRequest, PictureState } from './protocol'

/** `self` is typed as a window here; in a worker it has these two. */
const scope = self as unknown as {
  postMessage(reply: EngineReply, transfer?: Transferable[]): void
  onmessage: (event: MessageEvent<EngineRequest>) => void
}
const ready = initImageEngine()

let session: ImageSession | null = null

function current(): ImageSession {
  if (!session) throw new Error('no picture is open')
  return session
}

/** Canvas bitmaps keep colour multiplied by opacity; the engine's own pixels stay exact. */
function bitmapOf({ data, width, height }: Pixels): Promise<ImageBitmap> {
  return createImageBitmap(new ImageData(data, width, height))
}

async function state(): Promise<PictureState> {
  return { info: current().info(), frame: await bitmapOf(current().composite()) }
}

type Async<F> = F extends (...args: infer A) => infer R ? (...args: A) => R | Promise<R> : never

const calls: { [K in keyof EngineCalls]: Async<EngineCalls[K]> } = {
  async open(bytes) {
    session?.dispose()
    session = null
    session = ImageSession.open(bytes)
    return { source: session.source(), ...(await state()) }
  },
  apply(label, commands, drawn) {
    const ids = drawn.map((pixels: Drawn) => current().addResource(pixels))
    const resolved = commands.map((command: ImageCommand) =>
      'resource' in command && command.resource !== undefined
        ? { ...command, resource: ids[command.resource] }
        : command,
    )
    current().apply(label, resolved)
    return state()
  },
  undo() {
    current().undo()
    return state()
  },
  redo() {
    current().redo()
    return state()
  },
  preview: (commands, maxSide) => bitmapOf(current().preview(commands, maxSide)),
  isOpaque() {
    const { data } = current().composite()
    for (let i = 3; i < data.length; i += 4) if (data[i] !== 255) return false
    return true
  },
  encode: (format, quality, keepMetadata) => current().encode(format, { quality, keepMetadata }),
}

function transfersOf(value: unknown): Transferable[] {
  if (value instanceof ImageBitmap) return [value]
  if (value instanceof Uint8Array) return [value.buffer as ArrayBuffer]
  const frame = (value as Partial<PictureState> | null)?.frame
  return frame ? [frame] : []
}

async function answer({ id, call, args }: EngineRequest): Promise<void> {
  try {
    await ready
    const value = await (calls[call] as (...args: unknown[]) => unknown)(...args)
    scope.postMessage({ id, value }, transfersOf(value))
  } catch (err) {
    const failure =
      err instanceof ImageEngineError
        ? { code: err.code, message: err.message, index: err.index }
        : { code: 'crashed' as const, message: err instanceof Error ? err.message : String(err) }
    scope.postMessage({ id, failure })
  }
}

// Some calls wait for a bitmap: the next one must not start in between.
let last = Promise.resolve()
scope.onmessage = (event) => {
  last = last.then(() => answer(event.data))
}
