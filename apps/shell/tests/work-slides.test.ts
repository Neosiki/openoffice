import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { findSlideTemplate } from '@genoffice/pipelines/slides/templates'
import { buildPageSystemPrompt } from '@genoffice/pipelines/slides/writer-prompt'
import { createSlidesWriter } from '../src/main/projects/work/writers/slides'
import { pageSpec } from '../src/main/projects/work/writers/slides-page'
import {
  caller,
  commandDeps,
  realCommand,
  scriptedCommand,
  type Answer,
  type CommandCall,
} from './work-command-double'

const text = (words: string, y = 90, sizePt = 24) => ({
  type: 'text',
  x: 80,
  y,
  w: 1000,
  h: 60,
  paragraphs: [{ runs: [{ text: words, sizePt }] }],
})
const page = (number: number, words = `쪽 ${number}`, sizePt = 24) => ({
  number,
  title: `제목 ${number}`,
  spec: { background: '#FFFFFF', elements: [text(words, 90, sizePt)] },
})
const OVERLAP = { audit: { issues: [{ message: 'Overlap: e_1a2b"가" and e_3c4d"나" intersect' }] } }

/** Pages of the spec the command got, by their first words */
const wordsOf = (call: CommandCall): string[] =>
  (
    call.input as { pages: { elements: { paragraphs: { runs: { text: string }[] }[] }[] }[] }
  ).pages.map((p) => p.elements[0]!.paragraphs[0]!.runs[0]!.text)

function setup(
  answer: (call: CommandCall) => Answer | Promise<Answer> = () => undefined,
  draft?: unknown,
) {
  const command = scriptedCommand(answer)
  const { deps, folders } = commandDeps(command.cli)
  const writer = createSlidesWriter(deps, draft)
  const send = caller(writer)
  return {
    ...command,
    folders,
    writer,
    design: (input: Record<string, unknown> = { topic: '도서관' }) => send('design_slides', input),
    write: (pages: unknown, more: boolean, signal?: AbortSignal) =>
      send('write_slides', { pages, more }, signal),
  }
}

describe('design_slides', () => {
  it('gives the default template when none is named, with the texts of the slides editor', async () => {
    const { design } = setup()
    const { output } = await design()
    const template = findSlideTemplate('research-talk')!
    expect(output).toContain(template.pageGuide)
    expect(output).toContain(
      buildPageSystemPrompt({ canvasW: 1280, canvasH: 720, templateDevices: true }),
    )
    expect(output).toContain('no page has an image element')
    expect(output).not.toContain('image_search')
  })

  it('takes a template by name, and a wish on top of it', async () => {
    const { output } = await setup().design({ topic: 'x', template: 'signal', style: '초록 위주' })
    expect(output).toContain('gold')
    expect(output).toContain('1. 초록 위주')
  })

  it('offers only templates that exist', async () => {
    const { writer, design } = setup()
    for (const [, name] of writer.prompt.matchAll(/^- "([^"]+)": /gm))
      expect(findSlideTemplate(name!)?.name).toBe(name)
    const unknown = await design({ topic: 'x', template: '없는 것' })
    expect(unknown.isError).toBe(true)
    expect(unknown.output).toContain('Research Talk')
  })

  it('asks for the structure of an own style first', async () => {
    const { design, write } = setup()
    const { output } = await design({ topic: 'x', template: 'own' })
    expect(output).toContain('Main background: #hex')
    expect((await write([page(1)], true)).isError).toBe(true)
    expect((await design({ topic: 'x', template: 'own', style: 'MY STYLE' })).output).toContain(
      '## Deck style (the same on every page)\nMY STYLE',
    )
  })
})

describe('write_slides', () => {
  it('builds each page when it comes and all of them at the end', async () => {
    const { design, write, writer, calls } = setup()
    await design()
    expect((await write([page(1), page(2)], true)).output).toContain('Pages kept: 1, 2.')
    expect(writer.made).toBeNull()
    await write([page(3)], false)
    expect(calls.map(wordsOf)).toEqual([['쪽 1'], ['쪽 2'], ['쪽 3'], ['쪽 1', '쪽 2', '쪽 3']])
    expect(calls.map(({ args }) => args.includes('--audit'))).toEqual([true, true, true, false])
    expect(writer.made?.format).toBe('pptx')
  })

  it('names the page that does not build and keeps the one next to it', async () => {
    const { design, write, writer } = setup((call) =>
      wordsOf(call).includes('깨짐') ? { error: 'no valid pages' } : undefined,
    )
    await design()
    const { output, isError } = await write([page(1, '깨짐'), page(2)], false)
    expect(isError).toBe(true)
    expect(output).toContain('Page 1 was not taken: it did not build (no valid pages)')
    expect(output).toContain('Still missing: page 1.')
    expect(writer.made).toBeNull()
    await write([page(1)], false)
    expect(writer.made).not.toBeNull()
  })

  it('sends findings back with the page number, and takes the fixed page', async () => {
    const { design, write, writer, calls } = setup((call) =>
      wordsOf(call).includes('겹침') && call.args.includes('--audit')
        ? {
            ...OVERLAP,
            issues: [{ page: 0, warnings: ['element 3: outside the canvas, dropped'] }],
          }
        : undefined,
    )
    await design()
    const { output, isError } = await write([page(1), page(2, '겹침')], false)
    expect(isError).toBe(true)
    expect(output).toContain(
      'Page 2 is kept, but fix this and send it again: element 3: outside the canvas, dropped; Overlap: text "가" and text "나" intersect.',
    )
    expect(writer.made).toBeNull()
    await write([page(2, '고침')], false)
    expect(wordsOf(calls.at(-1)!)).toEqual(['쪽 1', '고침'])
    expect(writer.made).not.toBeNull()
  })

  it('does not go round for ever over a finding that stays', async () => {
    const { design, write, writer } = setup((call) =>
      call.args.includes('--audit') ? OVERLAP : undefined,
    )
    await design()
    for (let i = 0; i < 2; i++) expect((await write([page(1)], false)).isError).toBe(true)
    await write([page(1)], false)
    expect(writer.made).not.toBeNull()
  })

  it('finds text too small for a screen', async () => {
    const { design, write } = setup()
    await design()
    expect((await write([page(1, '작다', 11)], true)).output).toContain(
      'below 14pt (smallest 11pt)',
    )
  })

  it.each([
    { type: 'image', url: 'https://example.com/a.png', x: 0, y: 0, w: 10, h: 10 },
    { type: 'image', url: 'C:\\Users\\me\\secret.png', x: 0, y: 0, w: 10, h: 10 },
    { type: 'IMAGE', url: 'data:image/png;base64,AAAA' },
    { type: 'shape', shape: 'rect', fill: { src: '\\\\server\\share\\a.png' } },
  ])('never hands a picture to the command: %j', async (element) => {
    const { design, write, calls } = setup()
    await design()
    const spec = { elements: [text('가'), element] }
    for (const given of [spec, JSON.stringify(spec)]) {
      const { output, isError } = await write([{ number: 1, title: 'x', spec: given }], false)
      expect(isError).toBe(true)
      expect(output).toContain('Pictures are not available')
    }
    expect(calls).toHaveLength(0)
  })

  it('passes nothing on but the background and the elements, and takes a gradient', () => {
    const fill = { kind: 'path', path: 'circle', stops: [] }
    const elements = [{ type: 'shape', shape: 'rect', fill }]
    expect(pageSpec({ background: '#FFF', elements, localImages: true })).toEqual({
      spec: { background: '#FFF', elements },
    })
  })

  it('keeps to two pages a call and forty in all', async () => {
    const { design, write, calls } = setup()
    await design()
    expect((await write([page(1), page(2), page(3)], true)).output).toContain('At most 2 pages')
    expect((await write([page(41)], true)).output).toContain('at most 40 pages')
    expect((await write([page(0)], true)).isError).toBe(true)
    expect(calls).toHaveLength(0)
    expect((await write([page(40)], false)).output).toContain('Still missing: page 1, 2, 3')
    expect((await write([], false)).isError).toBe(true)
  })

  it('does not make a deck a page fell out of', async () => {
    const { design, write, writer } = setup(({ args }) =>
      args.includes('--audit') ? undefined : { issues: [{ page: 1, error: 'empty' }] },
    )
    await design()
    const { output } = await write([page(1), page(2)], false)
    expect(output).toContain('could not make the file: page 2: empty')
    expect(writer.made).toBeNull()
  })

  it('stops with the run and leaves no folder', async () => {
    const stop = new AbortController()
    const { design, write, calls, writer } = setup(() => {
      stop.abort()
      return undefined
    })
    await design()
    await expect(write([page(1), page(2)], false, stop.signal)).rejects.toThrow()
    expect(calls).toHaveLength(1)
    expect(writer.draft()).toMatchObject({ pages: [] })
  })

  it('says of a timeout that it happened, and goes on from the kept pages', async () => {
    let broken = false
    const { design, write, writer } = setup(() => (broken ? 'crash' : undefined))
    await design()
    await write([page(1)], true)
    broken = true
    const { output } = await write([], false)
    expect(output).toContain('the app could not run the conversion')
    expect(output).not.toContain('work-writer')
    broken = false
    await write([], false)
    expect(writer.made).not.toBeNull()
  })
})

describe('a deck that was stopped goes on', () => {
  it('in the same design, after the pages it has', async () => {
    const first = setup()
    await first.design({ topic: 'x', template: 'signal' })
    await first.write([page(1, '첫 쪽의 글'), page(2)], true)
    const again = setup(undefined, JSON.parse(JSON.stringify(first.writer.draft())))
    expect(again.writer.prompt).toContain('1 "제목 1", 2 "제목 2"')
    // another design now would split the deck in two
    const { output } = await again.design({ topic: 'x', template: 'grove' })
    expect(output).toBe(
      `${(await setup().design({ topic: 'x', template: 'signal' })).output}\n\n## Pages already written in this design\n- page 1, "제목 1": 첫 쪽의 글\n- page 2, "제목 2": 쪽 2`,
    )
    await again.write([page(3)], false)
    expect(wordsOf(again.calls.at(-1)!)).toEqual(['첫 쪽의 글', '쪽 2', '쪽 3'])
  })

  it('and takes no picture from a draft', () => {
    const bad = { number: 1, title: 'x', spec: { elements: [{ type: 'image', url: 'C:/a.png' }] } }
    expect(setup(undefined, { pages: [bad] }).writer.draft()).toEqual({ pages: [] })
    for (const draft of [null, 'x', { sheets: [] }, { pages: [null, { number: 99 }] }])
      expect(setup(undefined, draft).writer.draft()).toEqual({ pages: [] })
  })
})

describe('the real command', () => {
  it('finds overlapping texts, takes the fix and makes the deck', async () => {
    const cli = realCommand()
    const { deps } = commandDeps(cli)
    const writer = createSlidesWriter(deps)
    const send = caller(writer)
    await send('design_slides', { topic: '도서관' })
    const crowded = {
      number: 2,
      title: '겹침',
      spec: { background: '#FFFFFF', elements: [text('위의 글', 200), text('아래의 글', 210)] },
    }
    const { output } = await send('write_slides', { pages: [page(1), crowded], more: false })
    expect(output).toMatch(/Page 2 is kept, but fix this .*Overlap: text "위의 글"/)
    const fixed = { ...crowded, spec: { elements: [text('위의 글', 200), text('아래의 글', 400)] } }
    expect((await send('write_slides', { pages: [fixed], more: false })).output).toContain(
      'The deck is made. It has 2 pages.',
    )
    await deps.withTempDir(async (dir) => {
      const file = join(dir, 'deck.pptx')
      await writeFile(file, writer.made!.bytes)
      const read = await cli.run(['slides', 'read', file])
      expect(read.ok).toBe(true)
      expect(JSON.stringify(read.json)).toContain('아래의 글')
    })
  }, 120_000)
})
