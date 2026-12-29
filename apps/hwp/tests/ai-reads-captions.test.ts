/**
 * The captions of tables and pictures in what the assistant reads, over the real plugin and
 * engine: reading the text, listing, reading a table and both searches. Before, a table whose
 * title was its caption looked untitled, and the title was typed again as body text.
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import init, { HwpDocument } from '@rhwp/core'
import { PseudonymVault, type AgentToolCall } from '@genoffice/agent-core'
import { agentPlugin, type AgentPluginHost } from '../studio-plugin/agent-plugin.mjs'
import type { AgentBridge } from '../src/renderer/ai/agent-bridge'
import { createHwpSkill } from '../src/renderer/ai/hwp-skill'
import { wrapSkillWithPseudonym } from '../src/renderer/ai/privacy-layer'

const require = createRequire(import.meta.url)

/** the cell index the engine takes for the caption of a table */
const CAPTION_CELL = 65534
const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a8b8AAAAASUVORK5CYII=',
  'base64',
)

beforeAll(async () => {
  const wasm = join(dirname(require.resolve('@rhwp/core')), 'rhwp_bg.wasm')
  await init({ module_or_path: readFileSync(wasm) })
})

/** `lines` as body paragraphs, a 2×2 table after the first with `first` in its first cell. */
function tableDocument(caption: string | null, direction: 'Top' | 'Bottom' = 'Top') {
  const doc = HwpDocument.createEmpty()
  doc.createBlankDocument()
  doc.insertText(0, 0, 0, '사업 개요')
  doc.splitParagraph(0, 0, 5)
  const table = JSON.parse(doc.createTable(0, 1, 0, 2, 2)) as {
    paraIdx: number
    controlIdx: number
  }
  doc.insertTextInCell(0, table.paraIdx, table.controlIdx, 0, 0, 0, '구분')
  const last = doc.getParagraphCount(0)
  doc.insertParagraph(0, last)
  doc.insertText(0, last, 0, '표 다음 문단')
  if (caption !== null) addCaption(doc, table, caption, direction)
  return { doc, table }
}

/** The engine writes "표 n" itself; the text goes after it. */
function addCaption(
  doc: HwpDocument,
  table: { paraIdx: number; controlIdx: number },
  text: string,
  direction: 'Top' | 'Bottom' = 'Top',
) {
  const { paraIdx, controlIdx } = table
  doc.setTableProperties(
    0,
    paraIdx,
    controlIdx,
    JSON.stringify({ hasCaption: true, captionDirection: direction === 'Top' ? 2 : 3 }),
  )
  doc.insertTextInCell(0, paraIdx, controlIdx, CAPTION_CELL, 0, 3, ` ${text}`)
}

function assistantOver(start: HwpDocument) {
  let doc = start
  const host = {
    read: (fn: (d: never) => unknown) => fn(doc as never),
    transaction: (_label: string, fn: (tx: never) => unknown) => {
      const before = doc.exportHwp()
      try {
        return fn({ doc: () => doc, deferPagination: () => {} } as never)
      } catch (thrown) {
        doc = new HwpDocument(before)
        throw thrown
      }
    },
    events: { on: () => {} },
    automation: { execute: () => null },
  } as unknown as AgentPluginHost
  const plugin = agentPlugin.activate(host) as unknown as Record<
    string,
    (...args: unknown[]) => unknown
  >
  const bridge = new Proxy({} as AgentBridge, {
    get:
      (_target, method: string) =>
      async (...args: unknown[]) =>
        plugin[method]!(...args),
  })
  const { skill, refreshContext } = createHwpSkill({
    bridge,
    label: (key, params) => (params ? `${key}:${JSON.stringify(params)}` : key),
    onChange: () => {},
    confirmMemoRemoval: async () => false,
  })
  const call = async (name: string, input: Record<string, unknown> = {}) =>
    (await skill.executeTool({ id: '1', name, input } satisfies AgentToolCall)).output
  return { plugin, skill, call, refreshContext }
}

describe('captions in what the assistant reads', () => {
  it('puts the caption of a table in the text, above or below its cells', async () => {
    for (const [direction, order] of [
      ['Top', ['사업 개요', '[table caption] 표 1 분기별 매출', '구분', '표 다음 문단']],
      ['Bottom', ['사업 개요', '구분', '[table caption] 표 1 분기별 매출', '표 다음 문단']],
    ] as const) {
      const { doc } = tableDocument('분기별 매출', direction)
      const { call } = assistantOver(doc)
      const lines = (await call('read_document')).split('\n').filter((line) => line.trim())
      expect(lines.slice(1)).toEqual(order)
    }
  })

  it('reads the same from a saved .hwp and .hwpx', async () => {
    const { doc } = tableDocument('분기별 매출')
    for (const bytes of [doc.exportHwp(), doc.exportHwpx()]) {
      const { call } = assistantOver(new HwpDocument(bytes))
      expect(await call('read_document')).toContain('[table caption] 표 1 분기별 매출')
      expect(await call('list_tables')).toContain('caption “표 1 분기별 매출”')
    }
  })

  it('names the caption when listing and reading tables', async () => {
    const { call } = assistantOver(tableDocument('분기별 매출').doc)
    expect(await call('list_tables')).toContain(
      'Table 1: 2 row(s) × 2 column(s), caption “표 1 분기별 매출”, after the line “사업 개요”',
    )
    expect(await call('read_table', { table: 1 })).toContain('Caption: 표 1 분기별 매출')
  })

  it('finds text in a caption without counting it as a place to edit', async () => {
    const { call } = assistantOver(tableDocument('분기별 매출').doc)
    const exact = await call('find_text', { text: '분기별' })
    expect(exact).toContain('No occurrence in the text.')
    expect(exact).toContain('can read but not change: table 1: "표 1 분기별 매출"')
    const searched = await call('find_in_document', { query: '표\\s*\\d', regex: true })
    expect(searched).toContain('No matches found in the text.')
    expect(searched).toContain('table 1: "표 1 분기별 매출"')
    expect(await call('find_in_document', { query: '분기', whole_word: true })).toBe(
      'No matches found.',
    )
  })

  it('says a style filter does not reach captions, only when there are some', async () => {
    const withCaption = assistantOver(tableDocument('분기별 매출').doc)
    expect(await withCaption.call('find_in_document', { style: '바탕글' })).toContain(
      'do not reach captions',
    )
    const without = assistantOver(tableDocument(null).doc)
    expect(await without.call('find_in_document', { style: '바탕글' })).not.toContain('captions')
  })

  it('answers as before for a document without captions', async () => {
    const { plugin, call } = assistantOver(tableDocument(null).doc)
    expect(plugin.readText!({ captions: true })).toBe(plugin.readText!())
    expect(await call('list_tables')).not.toContain('caption')
    expect(await call('find_text', { text: '없는 글' })).toBe('No occurrence.')
  })

  it('leaves the plain text without captions, for the readers that compare its lines', () => {
    const { plugin } = assistantOver(tableDocument('분기별 매출').doc)
    expect(plugin.readText!()).not.toContain('분기별 매출')
    expect(plugin.readText!({ captions: true })).toContain('분기별 매출')
    expect(plugin.readText!()).not.toContain('분기별 매출')
  })

  it('keeps a caption and a body title of the same words apart', async () => {
    const { doc } = tableDocument('분기별 매출')
    doc.insertText(0, 0, 5, ' 표 1 분기별 매출')
    const { call } = assistantOver(doc)
    const text = await call('read_document')
    expect(text).toContain('사업 개요 표 1 분기별 매출')
    expect(text).toContain('[table caption] 표 1 분기별 매출')
  })

  it('gives the caption of a table inside a cell to that table', async () => {
    const { doc, table } = tableDocument('바깥 표')
    doc.createTableInCellByPath(
      0,
      table.paraIdx,
      JSON.stringify([{ controlIndex: table.controlIdx, cellIndex: 3, cellParaIndex: 0 }]),
      0,
      JSON.stringify({ rowCount: 1, colCount: 1 }),
    )
    const { call } = assistantOver(doc)
    const [outer, inner] = (await call('list_tables')).split('\n')
    expect(outer).toContain('caption “표 1 바깥 표”')
    expect(inner).toContain('inside a cell of table 1')
    expect(inner).not.toContain('caption')
  })

  it('reads the captions of pictures and tables of a real document', async () => {
    const fixture = join(__dirname, 'fixtures', 'caption-footnote-flow.hwpx')
    const { plugin, call } = assistantOver(new HwpDocument(new Uint8Array(readFileSync(fixture))))
    const marked = (plugin.readText!({ captions: true }) as string)
      .split('\n')
      .flatMap((line) => /^\[(?:table|picture) caption\] \[.+?\]/.exec(line)?.[0] ?? [])
    expect(marked).toEqual([
      '[picture caption] [그림 1]',
      '[table caption] [표 1]',
      '[picture caption] [그림 2]',
      '[table caption] [표 2]',
    ])
    expect(await call('list_pictures')).toMatch(/1\. .*caption "\[그림 1\]/)
    expect(await call('find_text', { text: '[그림 2]' })).toContain('picture 2: "[그림 2]')
  })

  it('names the caption of a picture that has no words beside it', async () => {
    const { doc } = tableDocument('분기별 매출')
    const para = doc.getParagraphCount(0)
    doc.insertParagraph(0, para)
    doc.insertPicture(0, para, 0, '[]', PNG_1X1, 4000, 4000, 100, 100, 'png', 'plain')
    expect(await assistantOver(doc).call('list_pictures')).not.toContain('caption')
  })

  it('masks personal data in a caption wherever a caption is read', async () => {
    const phone = '010-9876-5432'
    const { skill, refreshContext } = assistantOver(tableDocument(`연락처 ${phone}`).doc)
    const wrapped = wrapSkillWithPseudonym(skill, () => 'standard', new PseudonymVault('standard'))
    await refreshContext()
    expect(skill.buildContext!()).toContain(phone)
    expect(wrapped.buildContext!()).not.toContain(phone)
    for (const [name, input] of [
      ['read_document', {}],
      ['list_tables', {}],
      ['read_table', { table: 1 }],
      ['find_text', { text: '연락처' }],
      ['find_in_document', { query: '연락처' }],
    ] as const) {
      const { output } = await wrapped.executeTool({ id: '1', name, input })
      expect(output, name).toContain('연락처')
      expect(output, name).not.toContain(phone)
    }
  })

  it('sends the caption in the opening context too', async () => {
    const { skill, refreshContext } = assistantOver(tableDocument('분기별 매출').doc)
    await refreshContext()
    expect(skill.buildContext!()).toContain('[table caption] 표 1 분기별 매출')
  })
})
