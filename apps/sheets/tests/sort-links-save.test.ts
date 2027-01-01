// @vitest-environment jsdom
/**
 * Issue #1357: a sort of a small table moved the cells and left their links on
 * the old rows. Every case sorts a real workbook, saves it, and reads the links
 * of the saved file.
 */
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { CommandType, ICommandService, RedoCommand, UndoCommand, type IRange } from '@univerjs/core'
import JSZip from 'jszip'
import { afterEach, describe, expect, it, vi } from 'vitest'

const electron = vi.hoisted(() => {
  type Handler = (event: { sender: unknown }, ...args: unknown[]) => unknown
  const handlers = new Map<string, Handler>()
  const exposed = new Map<string, unknown>()
  const bridge: { contents: unknown } = { contents: null }
  const temp = process.env.TEMP ?? process.env.TMPDIR ?? '/tmp'
  const module = {
    app: {
      getPath: () => temp,
      getName: () => 'sheets-test',
      getVersion: () => '0',
      getAppPath: () => temp,
      getLocale: () => 'en-US',
      getSystemLocale: () => 'en-US',
      isPackaged: false,
      on: () => {},
      once: () => {},
      whenReady: () => new Promise(() => {}),
    },
    ipcMain: {
      handle: (channel: string, handler: Handler) => handlers.set(channel, handler),
      on: () => {},
      removeHandler: () => {},
    },
    ipcRenderer: {
      invoke: async (channel: string, ...args: unknown[]) => {
        const handler = handlers.get(channel)
        if (!handler) throw new Error(`handler not registered: ${channel}`)
        return handler({ sender: bridge.contents }, ...args)
      },
      on: () => {},
      send: () => {},
      removeListener: () => {},
    },
    contextBridge: {
      exposeInMainWorld: (key: string, api: unknown) => exposed.set(key, api),
    },
    webFrame: {},
    webUtils: {},
    BrowserWindow: class {
      static fromWebContents(): null {
        return null
      }
    },
    WebContentsView: class {
      webContents = (bridge.contents = {
        id: 901,
        isDestroyed: () => false,
        setWindowOpenHandler: () => {},
        loadURL: () => {},
        send: () => {},
        on: () => {},
        once: () => {},
      })
    },
    clipboard: {},
    desktopCapturer: {},
    dialog: { showMessageBox: async () => ({ response: 1 }) },
    net: {},
    screen: {},
    session: {},
    shell: {},
    systemPreferences: {},
    webContents: { getAllWebContents: () => [], fromId: () => null },
  }
  return { handlers, exposed, bridge, module }
})

vi.mock('electron', () => electron.module)
vi.mock('@genoffice/ai-provider/subscription', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@genoffice/ai-provider/subscription')>()),
  ensureSubscriptionIpc: () => ({}),
  sharedSubscriptionStatuses: () => ({}),
}))

import type { WorkbookOperation } from '@genoffice/xlsx-gateway/domain/workbook-dsl'
import type { ApplyOutcome } from '@genoffice/xlsx-gateway/domain/workbook.types'
import { univerApplyGuard, univerRevertVerdict } from '../src/renderer/ai/ai-run-receipt'
import { ROW_COLUMN_MUTATIONS } from '../src/renderer/app-constants'
import {
  hyperlinkEditAt,
  nothingReplaced,
  recordStructuralOp,
  toSaveHyperlinkEdits,
} from '../src/renderer/edit-journal'
import { shiftLinks, sortLinks } from '../src/renderer/moved-links'
import { applyChangePlan, type OpExecutorContext } from '../src/renderer/op-executor'
import { proposeOperations, type PlanContext } from '../src/renderer/plan-operations'
import { installSortFormulaRefs } from '../src/renderer/sort-formula-refs'
import {
  captureUndoCarry,
  consumePendingUndoCarry,
  stashUndoCarry,
  undoStackItems,
} from '../src/renderer/undo-carry'
import {
  beginUndoStep,
  installUndoJournal,
  noteRestoredLines,
  restoring,
} from '../src/renderer/undo-journal'
import {
  installJournalSuppressionUndoFilter,
  journalSuppression,
} from '../src/renderer/univer-state'
import {
  applyAiHyperlink,
  fileHyperlinkAt,
  journalRangeSnapshot,
  recordHyperlinks,
} from '../src/renderer/univer-sync'
import {
  buildWorkbook,
  openForSave,
  savedCell,
  type FixtureCell,
  type SaveSession,
} from './save-recalculation-harness'

process.env.XLSX_SIDECAR_PATH ??= join(
  __dirname,
  '..',
  'native',
  'xlsx-engine',
  'target',
  'release',
  process.platform === 'win32' ? 'xlsx-sidecar.exe' : 'xlsx-sidecar',
)

const TIMEOUT = 60_000
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'

interface Link {
  readonly ref: string
  readonly target: string
  readonly extra?: string
}

const xmlText = (text: string): string => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;')

async function workbookWith(
  cells: Record<string, FixtureCell>,
  links: readonly Link[],
): Promise<Buffer> {
  const zip = await JSZip.loadAsync(await buildWorkbook([['Data', cells]]))
  const path = 'xl/worksheets/sheet1.xml'
  const xml = await zip.file(path)!.async('text')
  const elements = links.map(({ ref, target, extra = '' }, at) =>
    target.startsWith('#')
      ? `<hyperlink ref="${ref}" location="${xmlText(target.slice(1))}"${extra}/>`
      : `<hyperlink ref="${ref}" r:id="rId${at + 1}"${extra}/>`,
  )
  zip.file(
    path,
    xml
      .replace('<worksheet ', `<worksheet xmlns:r="${REL}" `)
      .replace('</worksheet>', `<hyperlinks>${elements.join('')}</hyperlinks></worksheet>`),
  )
  const rels = links.flatMap(({ target }, at) =>
    target.startsWith('#')
      ? []
      : `<Relationship Id="rId${at + 1}" Type="${REL}/hyperlink" Target="${xmlText(target)}" TargetMode="External"/>`,
  )
  zip.file(
    'xl/worksheets/_rels/sheet1.xml.rels',
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.join('')}</Relationships>`,
  )
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
}

async function sheetXml(bytes: Buffer): Promise<string> {
  const zip = await JSZip.loadAsync(bytes)
  return zip.file('xl/worksheets/sheet1.xml')!.async('text')
}

/** `ref` → target of every link in the saved file. */
async function savedLinks(bytes: Buffer): Promise<Record<string, string>> {
  const zip = await JSZip.loadAsync(bytes)
  const rels = (await zip.file('xl/worksheets/_rels/sheet1.xml.rels')?.async('text')) ?? ''
  const links = [...(await sheetXml(bytes)).matchAll(/<hyperlink\b[^>]*>/g)].map(([element]) => {
    const attribute = (name: string): string | undefined =>
      new RegExp(`\\s${name}="([^"]*)"`).exec(element)?.[1]
    const id = attribute('r:id')
    const target = id
      ? new RegExp(`Id="${id}"[^>]*Target="([^"]*)"`).exec(rels)?.[1]
      : `#${attribute('location')}`
    return [attribute('ref')!, (target ?? 'no target').replace(/&amp;/g, '&')] as const
  })
  const found = Object.fromEntries(links)
  expect(Object.keys(found)).toHaveLength(links.length)
  return found
}

let session: SaveSession | null = null
let installed: { dispose(): void }[] = []
async function close(): Promise<void> {
  for (const one of installed) one.dispose()
  installed = []
  await session?.dispose()
  session = null
}
afterEach(async () => {
  await close()
  stashUndoCarry(null)
})

/** Opens a workbook, and journals its sorts, its rows and its undo as App.tsx does. */
async function open(bytes: Buffer) {
  // Loading is no step to undo.
  installJournalSuppressionUndoFilter()
  session = await openForSave(electron as never, bytes, 'grid')
  const { api, runtime, state } = session
  const { editJournal } = state
  const unitId = `file-${state.file.sha256}`
  const commands = runtime.univer.__getInjector().get(ICommandService)
  const sheet = runtime.univerAPI.getActiveWorkbook()!.getActiveSheet()
  const sheetId = sheet.getSheetId()
  // The links come after the cells in the file: the app reads the window it
  // shows again once the sheet is indexed.
  await vi.waitUntil(async () => {
    const { sessionId, sheets } = state.file
    const { rowCount, columnCount } = sheets[0]!
    const read = await api.readWorkbookRange({
      sessionId,
      sheetId,
      range: { startRow: 0, endRow: rowCount - 1, startColumn: 0, endColumn: columnCount - 1 },
    })
    recordHyperlinks(state, sheetId, read.hyperlinks)
    return read.indexingComplete
  })
  editJournal.replaced = nothingReplaced()
  installed = [
    installSortFormulaRefs(runtime),
    installUndoJournal({
      runtime,
      lazyWorkbookRef: { current: state },
      onRestored: () => undefined,
    }),
    commands.beforeCommandExecuted(({ type }) => {
      if (type === CommandType.COMMAND && !journalSuppression.active) beginUndoStep(state)
    }),
    commands.onCommandExecuted((command) => {
      const { range, order } = (command.params ?? {}) as {
        range: IRange
        order: Record<number, number>
      }
      const lines = ROW_COLUMN_MUTATIONS[command.id]
      if (lines) {
        const { startRow: index, endRow } = range
        const op = { kind: lines.kind, index, count: endRow - index + 1 }
        const undone = recordStructuralOp(editJournal, sheetId, op, undefined, restoring.active)
        shiftLinks(state, sheetId, op, undone)
        if (undone) noteRestoredLines(sheetId, op)
      }
      if (command.id !== 'sheet.mutation.reorder-range') return
      const { startRow, endRow } = range
      const from = Array.from(
        { length: endRow - startRow + 1 },
        (_row, at) => order[startRow + at] ?? startRow + at,
      )
      sortLinks(state, sheetId, range, from)
      journalRangeSnapshot(runtime, state, sheetId, range, order)
    }),
  ]
  const columnB = (row: number) => ({ startRow: row, endRow: row, startColumn: 1, endColumn: 1 })
  return {
    ...session,
    sheet,
    /** `order`: for each row that moves, the row its cells come from. */
    async sort(order: Record<number, number>, columns: readonly [number, number] = [0, 1]) {
      const rows = Object.keys(order).map(Number)
      const range = {
        ...{ startRow: Math.min(...rows), endRow: Math.max(...rows) },
        ...{ startColumn: columns[0], endColumn: columns[1] },
      }
      const params = { unitId, subUnitId: sheetId, range, order }
      expect(await commands.executeCommand('sheet.command.reorder-range', params)).toBe(true)
      await session!.settled()
    },
    async undo() {
      expect(await commands.executeCommand(UndoCommand.id)).toBe(true)
      await session!.settled()
    },
    async redo() {
      expect(await commands.executeCommand(RedoCommand.id)).toBe(true)
      await session!.settled()
    },
    async saved(): Promise<Record<string, string>> {
      expect(await session!.save()).toMatchObject({ ok: true })
      return savedLinks(session!.bytes())
    },
    /** What column B shows and what a click on it opens, row by row. */
    seen: (rows: readonly number[]) =>
      rows.map((row) => {
        const edited = hyperlinkEditAt(editJournal, sheetId, row, 1)
        const target = edited === undefined ? fileHyperlinkAt(state, sheetId, row, 1) : edited
        const { startRow, startColumn } = columnB(row)
        return [sheet.getSheet().getCellRaw(startRow, startColumn)?.v ?? null, target ?? null]
      }),
    /** As the ribbon and an AI set and clear a link. */
    setLink: (address: string, target: string | null) =>
      applyAiHyperlink(state, sheet as never, { op: 'set_hyperlink', sheetId, address, target }),
    /** The operations of an AI, by the function its tool calls; `apply: false`: only planned. */
    async ask(operations: readonly object[], how: { apply?: boolean; sortsLinks?: boolean } = {}) {
      const { apply = true, sortsLinks = true } = how
      const given = { runtime, state, sortsLinks, workbook: runtime.univerAPI.getActiveWorkbook()! }
      const nothing = (): void => undefined
      const context = {
        ...given,
        lazyWorkbookRef: { current: state },
        ...{ setMessage: nothing, setPendingEdits: nothing, queueChartDataSync: nothing },
      } as unknown as OpExecutorContext
      const plans = {
        univerRef: { current: runtime },
        lazyWorkbookRef: { current: state },
        ...{ lazyPreviewRef: { current: null }, setPreview: nothing },
        autoApplySafePlan: async (plan: Parameters<typeof applyChangePlan>[0]) =>
          apply ? applyChangePlan(plan, context) : ({ ok: false } satisfies ApplyOutcome),
      } as unknown as PlanContext
      const before = undoStackItems(runtime)
      const proposed = proposeOperations(
        plans,
        operations.map((one) => ({ sheetId, ...one })) as WorkbookOperation[],
        'sort',
      )
      expect(proposed).toMatchObject({ ok: true })
      if (proposed.ok) expect(await proposed.applied).toMatchObject({ ok: apply })
      await session!.settled()
      const guard = univerApplyGuard(before, undoStackItems(runtime))
      return {
        steps: guard.steps,
        verdict: () => univerRevertVerdict(guard, undoStackItems(runtime)),
      }
    },
    linkEdits: () => toSaveHyperlinkEdits(editJournal),
    ops: () => editJournal.structuralOps.get(sheetId) ?? [],
    /** What the app does after a save: the saved file opened, the undo steps with it. */
    async reopen() {
      const saved = session!.bytes()
      const sha = createHash('sha256').update(saved).digest('hex')
      stashUndoCarry(captureUndoCarry(runtime, sha, state.formulaMode))
      await close()
      const next = await open(saved)
      expect(next.state.file.sha256).toBe(sha)
      consumePendingUndoCarry(next.runtime, `file-${sha}`, next.state.formulaMode)
      return next
    },
  }
}

const GOOGLE = 'https://www.google.com'
const GITHUB = 'https://github.com'
const IEUM = 'https://ieumoffice.com'
/** The reported workbook: a title row, and three links. */
const REPORTED = () =>
  workbookWith(
    { A1: 'num', B1: 'address', A2: 1, B2: GOOGLE, A3: 2, B3: GITHUB, A4: 3, B4: IEUM },
    [
      { ref: 'B2', target: GOOGLE },
      { ref: 'B4', target: IEUM },
      { ref: 'B3', target: GITHUB },
    ],
  )
const DESCENDING = { 1: 3, 2: 2, 3: 1 }

const SORTED = { B2: IEUM, B3: GITHUB, B4: GOOGLE }
const AS_REPORTED = { B2: GOOGLE, B3: GITHUB, B4: IEUM }
const same = (...links: string[]) => links.map((link) => [link, link])

describe('links of a sorted table in the saved file', { timeout: TIMEOUT }, () => {
  it('are on the rows their cells came to, also after an undo and a redo over saves', async () => {
    let book = await open(await REPORTED())
    await book.sort(DESCENDING)
    expect(book.seen([1, 2, 3])).toEqual(same(IEUM, GITHUB, GOOGLE))
    expect(await book.saved()).toEqual(SORTED)
    book = await book.reopen()
    expect(book.seen([1, 2, 3])).toEqual(same(IEUM, GITHUB, GOOGLE))
    await book.undo()
    expect(book.seen([1, 2, 3])).toEqual(same(GOOGLE, GITHUB, IEUM))
    expect(await book.saved()).toEqual(AS_REPORTED)
    book = await book.reopen()
    await book.redo()
    expect(book.seen([1, 2, 3])).toEqual(same(IEUM, GITHUB, GOOGLE))
    expect(await book.saved()).toEqual(SORTED)
  })

  it('leave nothing to save when the sort is undone', async () => {
    const book = await open(await REPORTED())
    await book.sort(DESCENDING)
    await book.undo()
    expect(book.seen([1, 2, 3])).toEqual(same(GOOGLE, GITHUB, IEUM))
    expect(book.linkEdits()).toEqual([])
    expect(book.ops()).toEqual([])
    await book.redo()
    expect(await book.saved()).toEqual(SORTED)
  })

  it('stay on a row the sort passes over, as one a filter hides', async () => {
    const book = await open(await REPORTED())
    await book.sort({ 1: 3, 3: 1 })
    expect(await book.saved()).toEqual(SORTED)
  })

  it('go along whatever they lead to, with all the file says of them', async () => {
    const bytes = await workbookWith(
      { A1: 1, B1: 'in', A2: 2, B2: 'mail', A3: 3, B3: 'none', A4: 4, B4: 'web' },
      [
        { ref: 'B1', target: "#'My Sheet'!B2" },
        { ref: 'B2', target: 'mailto:a@b.example?subject=x&cc=y' },
        { ref: 'B4', target: GOOGLE, extra: ' location="gid=0" tooltip="Search"' },
      ],
    )
    const book = await open(bytes)
    await book.sort({ 0: 3, 1: 2, 2: 1, 3: 0 })
    expect(await book.saved()).toEqual({
      B4: "#'My Sheet'!B2",
      B3: 'mailto:a@b.example?subject=x&cc=y',
      B1: GOOGLE,
    })
    expect(await sheetXml(book.bytes())).toContain(
      '<hyperlink ref="B1" r:id="rId3" location="gid=0" tooltip="Search"/>',
    )
  })

  it('are saved however many there are', async () => {
    const rows = Array.from({ length: 1_500 }, (_row, at) => at)
    const cells = rows.flatMap((at) => [
      [`A${at + 1}`, at] as const,
      [`B${at + 1}`, `link ${at}`] as const,
    ])
    const target = (at: number) => `https://example.com/${at}`
    const links = rows.map((at) => ({ ref: `B${at + 1}`, target: target(at) }))
    const book = await open(await workbookWith(Object.fromEntries(cells), links))
    await book.sort(Object.fromEntries(rows.map((at) => [at, 1_499 - at])))
    const saved = rows.map((at) => [`B${at + 1}`, target(1_499 - at)])
    expect(await book.saved()).toEqual(Object.fromEntries(saved))
    expect(book.linkEdits()).toEqual([])
  })

  it('that cover a range go with each of its cells', async () => {
    const bytes = await workbookWith(
      { A1: 1, B1: 'x', A2: 2, B2: 'x', A3: 3, B3: 'y', A4: 4, B4: 'z' },
      [
        { ref: 'B1:B2', target: GOOGLE },
        { ref: 'B4', target: IEUM },
      ],
    )
    const book = await open(bytes)
    const sorted = [
      ...[
        ['z', IEUM],
        ['y', null],
      ],
      ...[
        ['x', GOOGLE],
        ['x', GOOGLE],
      ],
    ]
    await book.sort({ 0: 3, 1: 2, 2: 1, 3: 0 })
    expect(book.seen([0, 1, 2, 3])).toEqual(sorted)
    await book.undo()
    expect(book.linkEdits()).toEqual([])
    await book.redo()
    expect(book.seen([0, 1, 2, 3])).toEqual(sorted)
    expect(await book.saved()).toEqual({ B1: IEUM, B3: GOOGLE, B4: GOOGLE })
  })

  it('stay cleared where the session cleared them, sorted or undone', async () => {
    const book = await open(await REPORTED())
    book.setLink('B2', null)
    await book.sort(DESCENDING)
    expect(book.seen([1, 2, 3])).toEqual([...same(IEUM, GITHUB), [GOOGLE, null]])
    expect(await book.saved()).toEqual({ B2: IEUM, B3: GITHUB })
  })

  it('stay cleared after the undo of the sort', async () => {
    const book = await open(await REPORTED())
    book.setLink('B2', null)
    await book.sort(DESCENDING)
    await book.undo()
    expect(await book.saved()).toEqual({ B3: GITHUB, B4: IEUM })
  })

  it('of the session go along, in a file that has none too', async () => {
    const book = await open(await workbookWith({ A1: 1, B1: 'x', A2: 2, B2: 'y' }, []))
    book.setLink('B1', GOOGLE)
    await book.sort({ 0: 1, 1: 0 })
    expect(book.ops()).toEqual([])
    expect(await book.saved()).toEqual({ B2: GOOGLE })
  })

  it('may all be cleared before the undo of the sort: the cells go back', async () => {
    const book = await open(await REPORTED())
    await book.sort(DESCENDING)
    for (const address of ['B2', 'B3', 'B4']) book.setLink(address, null)
    // Clearing a link takes its look away, which is a step of its own.
    for (let step = 0; step < 4; step += 1) await book.undo()
    expect(book.seen([1, 2, 3]).map(([text]) => text)).toEqual([GOOGLE, GITHUB, IEUM])
    expect(await book.saved()).toEqual({})
    const cells = ['A2', 'A3', 'A4'].map((address) => savedCell(book.bytes(), 1, address))
    expect(await Promise.all(cells)).toEqual(['1', '2', '3'])
  })

  it('are right after rows came, and after those are gone again', async () => {
    const book = await open(await REPORTED())
    book.sheet.insertRowsBefore(2, 1)
    expect(book.seen([1, 2, 3, 4])).toEqual([[GOOGLE, GOOGLE], [null, null], ...same(GITHUB, IEUM)])
    await book.undo()
    expect(book.seen([1, 2, 3])).toEqual(same(GOOGLE, GITHUB, IEUM))
    await book.redo()
    await book.sort({ 1: 4, 2: 3, 3: 2, 4: 1 })
    expect(await book.saved()).toEqual({ B2: IEUM, B3: GITHUB, B5: GOOGLE })
  })

  it('come back with the rows they were deleted with', async () => {
    const book = await open(await REPORTED())
    book.sheet.deleteRows(2, 1)
    expect(book.seen([1, 2])).toEqual(same(GOOGLE, IEUM))
    await book.undo()
    expect(book.seen([1, 2, 3])).toEqual(same(GOOGLE, GITHUB, IEUM))
    await book.sort(DESCENDING)
    expect(await book.saved()).toEqual(SORTED)
  })

  it('change nothing of how the cells of the sheet are saved', async () => {
    const cells: Record<string, FixtureCell> = {
      ...{ A1: 3, B1: { f: 'A1*10', v: 30 }, C1: 'three', D1: { f: 'B1', v: 30 } },
      ...{ A2: 1, B2: { f: 'A2*10', v: 10 }, C2: 'one', D2: { f: 'SUM(B1:B2)', v: 40 } },
      ...{ A3: 2, B3: { f: 'A3*10', v: 20 }, C3: 'two' },
    }
    const sorted = async (links: readonly Link[]): Promise<string> => {
      const book = await open(await workbookWith(cells, links))
      book.type('Data', 'C1', 'edited')
      book.sheet.getRange('A2').setBackground('#ff0000')
      book.sheet.getRange('C3').setFontWeight('bold')
      await book.sort({ 0: 1, 1: 2, 2: 0 }, [0, 2])
      await book.undo()
      await book.redo()
      await book.saved()
      expect(await savedCell(book.bytes(), 1, 'D1')).toBe('10')
      expect(await savedCell(book.bytes(), 1, 'D2')).toBe('30')
      const xml = await sheetXml(book.bytes())
      await close()
      return xml.replace(/<hyperlinks>.*<\/hyperlinks>/, '')
    }
    expect(await sorted([{ ref: 'C1', target: GOOGLE }])).toBe(await sorted([]))
  })
})

describe('links of rows an AI sorts', { timeout: TIMEOUT }, () => {
  const byNumber = {
    op: 'sort_range',
    range: 'A1:B4',
    byColumn: 'A',
    order: 'desc',
    hasHeader: true,
  }

  it('go along, and one undo takes cells and links back, also once it is saved', async () => {
    let book = await open(await REPORTED())
    const change = await book.ask([byNumber])
    expect(change.steps).toBe(1)
    expect(change.verdict()).toBe('ok')
    expect(book.seen([0, 1, 2, 3])).toEqual([['address', null], ...same(IEUM, GITHUB, GOOGLE)])
    await book.undo()
    expect(book.seen([1, 2, 3])).toEqual(same(GOOGLE, GITHUB, IEUM))
    expect([book.ops(), book.linkEdits()]).toEqual([[], []])
    await book.redo()
    expect(await book.saved()).toEqual(SORTED)
    book = await book.reopen()
    await book.undo()
    expect(await book.saved()).toEqual(AS_REPORTED)
    expect(await savedCell(book.bytes(), 1, 'A2')).toBe('1')
  })

  it('are right when the sort is undone after a later edit', async () => {
    const book = await open(await REPORTED())
    const change = await book.ask([byNumber])
    book.type('Data', 'A2', 30)
    expect(change.verdict()).not.toBe('ok')
    await book.undo()
    expect(change.verdict()).toBe('ok')
    await book.undo()
    expect(book.seen([1, 2, 3])).toEqual(same(GOOGLE, GITHUB, IEUM))
    expect(book.ops()).toEqual([])
    book.type('Data', 'A2', 7)
    expect(await book.saved()).toEqual(AS_REPORTED)
    expect(await savedCell(book.bytes(), 1, 'A2')).toBe('7')
  })

  it('go through writes and two sorts of one request, taken back as one', async () => {
    const book = await open(await REPORTED())
    const change = await book.ask([
      { op: 'set_cell', address: 'A3', value: 9 },
      byNumber,
      { op: 'set_cell', address: 'A4', value: 0 },
      { ...byNumber, order: 'asc' },
    ])
    expect(change.steps).toBe(1)
    // 9 github, 3 ieum, 1 google; the last one becomes 0
    expect(book.seen([1, 2, 3])).toEqual(same(GOOGLE, IEUM, GITHUB))
    await book.undo()
    expect(book.seen([1, 2, 3])).toEqual(same(GOOGLE, GITHUB, IEUM))
    await book.redo()
    expect(await book.saved()).toEqual({ B2: GOOGLE, B3: IEUM, B4: GITHUB })
    const numbers = ['A2', 'A3', 'A4'].map((address) => savedCell(book.bytes(), 1, address))
    expect(await Promise.all(numbers)).toEqual(['0', '3', '9'])
  })

  it('leave no trace of a change that is not applied', async () => {
    const book = await open(await REPORTED())
    const change = await book.ask([byNumber], { apply: false })
    expect(change.steps).toBe(0)
    expect(book.seen([1, 2, 3])).toEqual(same(GOOGLE, GITHUB, IEUM))
    expect([book.ops(), book.linkEdits(), book.state.editJournal.cells.size]).toEqual([[], [], 0])
  })

  it('go along in a range too large to be planned cell by cell', async () => {
    const rows = Array.from({ length: 1_100 }, (_row, at) => at)
    const cells = rows.flatMap((at) => [
      [`A${at + 1}`, at] as const,
      [`B${at + 1}`, `link ${at}`] as const,
    ])
    const target = (at: number) => `https://example.com/${at}`
    const links = rows.map((at) => ({ ref: `B${at + 1}`, target: target(at) }))
    const book = await open(await workbookWith(Object.fromEntries(cells), links))
    await book.ask([{ ...byNumber, range: 'A1:B1100', hasHeader: false }])
    const saved = rows.map((at) => [`B${at + 1}`, target(1_099 - at)])
    expect(await book.saved()).toEqual(Object.fromEntries(saved))
    expect(await savedCell(book.bytes(), 1, 'A1')).toBe('1099')
  })

  it('take the format of their cell along; without links only values move', async () => {
    const boldRow = async (bytes: Buffer, sortsLinks?: boolean): Promise<number[]> => {
      const book = await open(bytes)
      book.sheet.getRange('B2').setFontWeight('bold')
      await book.ask([byNumber], sortsLinks === undefined ? {} : { sortsLinks })
      expect(book.seen([1])[0]![0]).toBe(IEUM)
      const { runtime, sheet } = book
      const styles = runtime.univerAPI.getActiveWorkbook()!.getWorkbook().getStyles()
      const isBold = (row: number) =>
        styles.getStyleByCell(sheet.getSheet().getCellRaw(row, 1))?.bl === 1
      const rows = [1, 2, 3].filter(isBold)
      await close()
      return rows
    }
    const cells = {
      A1: 'num',
      B1: 'address',
      A2: 1,
      B2: GOOGLE,
      A3: 2,
      B3: GITHUB,
      A4: 3,
      B4: IEUM,
    }
    expect(await boldRow(await REPORTED())).toEqual([3])
    expect(await boldRow(await workbookWith(cells, []))).toEqual([1])
    // the phone runs the same code and does not move links yet
    expect(await boldRow(await REPORTED(), false)).toEqual([1])
  })
})
