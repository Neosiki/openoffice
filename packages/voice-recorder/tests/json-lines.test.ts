import { PassThrough } from 'node:stream'
import { describe, expect, it } from 'vitest'
import { readLines } from '../src/lines'

/** Collect every JSON value `readLines` hands over, then close the stream. */
function collect(chunks: string[]): Promise<unknown[]> {
  return new Promise((resolve, reject) => {
    const input = new PassThrough()
    const seen: unknown[] = []
    readLines(input, (message) => {
      // Callers read `.type` on every message. A non-object must never arrive.
      seen.push((message as { type: unknown }).type)
    })
    input.on('error', reject)
    input.on('end', () => resolve(seen))
    for (const chunk of chunks) input.write(chunk)
    input.end()
  })
}

describe('readLines', () => {
  it('hands over object messages and ignores JSON that is not an object', async () => {
    await expect(
      collect(['null\n', 'true\n', '1\n', '"x"\n', '[]\n', '{"type":"attached"}\n']),
    ).resolves.toEqual(['attached'])
  })
})
