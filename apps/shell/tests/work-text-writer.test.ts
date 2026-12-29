import { describe, expect, it, vi } from 'vitest'
import { BuildFailed } from '../src/main/projects/work/writers/build-failed'
import {
  CONVERSION_LIMIT_MS,
  createTextWriter,
  TEXT_MAX_CHARS,
  type TextFormat,
} from '../src/main/projects/work/writers/text'
import { fakeMake, textOf, untilStopped } from './helpers/work-fakes'

function open(format: TextFormat, make = fakeMake(), draft?: unknown) {
  const writer = createTextWriter(format)(make, draft)
  const part = (content: string, more = false, signal?: AbortSignal) =>
    writer.execute({ id: 'c', name: 'write_document', input: { content, more } }, signal)
  return { writer, part, make }
}

describe('parts', () => {
  it('are joined as blocks and kept as the draft', async () => {
    const { writer, part } = open('md')
    await part('# A', true)
    await part('| a |\n| - |\n', true)
    expect(writer.draft()).toEqual({ content: '# A\n\n| a |\n| - |\n' })
    expect(writer.made).toBeNull()
    await part('end')
    expect(textOf(writer.made!.bytes)).toBe('# A\n\n| a |\n| - |\n\nend\n')
    expect(writer.made!.format).toBe('md')
    expect((await part('again')).isError).toBe(true)
  })

  it('go on behind an earlier draft, and an empty last part finishes it', async () => {
    const first = open('md')
    await first.part('# A', true)
    const next = open('md', fakeMake(), JSON.parse(JSON.stringify(first.writer.draft())))
    expect((await next.part('')).isError).toBeUndefined()
    expect(textOf(next.writer.made!.bytes)).toBe('# A\n')
  })

  it.each([undefined, null, 'x', { content: 3 }, { pages: [] }])(
    'ignore the foreign draft %j',
    (draft) => {
      expect(open('md', fakeMake(), draft).writer.draft()).toEqual({ content: '' })
    },
  )

  it('are refused when they are empty', async () => {
    const { writer, part } = open('md')
    expect((await part('  ', true)).isError).toBe(true)
    expect((await part('')).isError).toBe(true)
    expect(writer.made).toBeNull()
  })

  it('never make a draft longer than the limit', async () => {
    const { writer, part } = open('md')
    await part('a'.repeat(TEXT_MAX_CHARS - 10), true)
    const kept = writer.draft()
    expect((await part('b'.repeat(9), true)).isError).toBe(true)
    expect(writer.draft()).toEqual(kept)
    expect((await part('b'.repeat(8), true)).isError).toBeUndefined()
    expect((writer.draft() as { content: string }).content).toHaveLength(TEXT_MAX_CHARS)
    const long = { content: 'a'.repeat(TEXT_MAX_CHARS + 1) }
    expect(open('md', fakeMake(), long).writer.draft()).toEqual({ content: '' })
  })

  it('with line breaks escaped twice become lines', async () => {
    const { writer, part } = open('md')
    await part('# A\\n\\ntext')
    expect(textOf(writer.made!.bytes)).toBe('# A\n\ntext\n')
  })
})

describe('the file', () => {
  it.each([
    ['docx', 'docx:# A'],
    ['hwpx', 'hwpx:docx:# A'],
    ['hwp', 'hwp:docx:# A'],
  ] as const)('of %s goes through one conversion at a time', async (format, bytes) => {
    const { writer, part, make } = open(format)
    await part('# A')
    expect(writer.made!.format).toBe(format)
    expect(textOf(writer.made!.bytes)).toBe(bytes)
    expect(make.alone).toHaveBeenCalledOnce()
  })

  it('is an hwpx when the engine refuses the hwp', async () => {
    const make = fakeMake({
      hangulFromDocx: async (_docx, format) => {
        if (format === 'hwp') throw new Error('not in hwp')
        return new TextEncoder().encode('x')
      },
    })
    const { writer, part } = open('hwp', make)
    expect((await part('# A')).isError).toBeUndefined()
    expect(writer.made!.format).toBe('hwpx')
  })

  it('is tried once more with the reason, with the same text or a new one', async () => {
    let refusals = 1
    const flaky = () =>
      fakeMake({
        docxFromMarkdown: async (markdown) => {
          if (refusals-- > 0) throw new Error('bad table')
          return new TextEncoder().encode(markdown)
        },
      })
    const same = open('docx', flaky())
    expect((await same.part('# A')).output).toContain('bad table')
    await same.part('')
    expect(textOf(same.writer.made!.bytes)).toBe('# A')

    refusals = 1
    const other = open('docx', flaky())
    await other.part('# A')
    await other.part('# B', true)
    await other.part('more')
    expect(textOf(other.writer.made!.bytes)).toBe('# B\n\nmore')
  })

  it('gives up after the second failure', async () => {
    const make = fakeMake({ docxFromMarkdown: () => Promise.reject(new Error('no')) })
    const { part } = open('docx', make)
    expect((await part('# A')).isError).toBe(true)
    await expect(part('# B')).rejects.toThrow(BuildFailed)
  })

  it.each(['docx', 'hwp'] as const)('gives up when a converter to %s never answers', async (by) => {
    vi.useFakeTimers()
    try {
      const signals: AbortSignal[] = []
      const hangs = (signal: AbortSignal) => {
        signals.push(signal)
        return untilStopped(signal)
      }
      const make = fakeMake(
        by === 'docx'
          ? { docxFromMarkdown: (_markdown, signal) => hangs(signal) }
          : { hangulFromDocx: (_docx, _format, signal) => hangs(signal) },
      )
      const ending = expect(open(by, make).part('# A')).rejects.toThrow(BuildFailed)
      await vi.advanceTimersByTimeAsync(CONVERSION_LIMIT_MS - 1)
      expect(signals.map(({ aborted }) => aborted)).toEqual([false])
      await vi.advanceTimersByTimeAsync(1)
      await ending
      // no second try, and none in the other format
      expect(signals.map(({ aborted }) => aborted)).toEqual([true])
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it('does not count a stop as a failure', async () => {
    const { writer, part, make } = open('docx')
    expect((await part('# A', false, AbortSignal.abort())).isError).toBe(true)
    expect(make.docxFromMarkdown).not.toHaveBeenCalled()
    await part('')
    expect(writer.made).not.toBeNull()
  })
})
