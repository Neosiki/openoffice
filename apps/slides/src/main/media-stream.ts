/**
 * The films and sounds of a deck, sent to the player as it asks for them: from where it is to play,
 * and no faster than it plays. A film can be longer than what memory takes.
 */
import { partPieces, partSize, type Part } from '@genoffice/pptx-engine'

/** The answer to a request, of which `range` is the Range header */
export function streamPart(part: Part, mime: string, range: string | null): Response {
  const size = partSize(part)
  let from = 0
  let to = size - 1
  const asked = /^bytes=(\d*)-(\d*)$/.exec(range ?? '')
  if (asked?.[1]) {
    from = Number(asked[1])
    if (asked[2]) to = Math.min(to, Number(asked[2]))
  } else if (asked?.[2]) from = Math.max(0, size - Number(asked[2]))
  const headers: Record<string, string> = {
    'Content-Type': mime,
    'Accept-Ranges': 'bytes',
    'Access-Control-Allow-Origin': '*',
    'Cache-Control': 'no-store',
  }
  if (asked && from > to) {
    headers['Content-Range'] = `bytes */${size}`
    return new Response(null, { status: 416, headers })
  }
  headers['Content-Length'] = String(to - from + 1)
  if (asked) headers['Content-Range'] = `bytes ${from}-${to}/${size}`
  const pieces = partPieces(part, from, to + 1)
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { done, value } = await pieces.next()
      if (done) controller.close()
      else controller.enqueue(value)
    },
    async cancel() {
      await pieces.return(undefined)
    },
  })
  return new Response(body, { status: asked ? 206 : 200, headers })
}
