import { EventEmitter } from 'node:events'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { atomicWriteFile } from '../src/main/atomic-write'
import { createDriveRunGuard } from '../src/main/drive/drive-consent'
import { createDriveDocuments } from '../src/main/drive/drive-documents'
import { DriveMarks } from '../src/main/projects/work/drive-marks'

/**
 * A document that is Drive content stays one under another name (decision 0085). Wired like the
 * shell does it: the guard, the marks on this PC and the files the windows show.
 */

let dir: string
let marks: DriveMarks
let shown: Map<number, string>
const path = (name: string) => join(dir, name)
const DRIVE = () => join(dir, 'drive-cache', 'f1', 'salaries.docx')

const launch = async () => {
  marks = new DriveMarks({
    path: join(dir, 'marks.json'),
    platform: process.platform,
    writeFile: atomicWriteFile,
    log: () => {},
  })
  await marks.load()
}
const window = (id: number) => Object.assign(new EventEmitter(), { id, isDestroyed: () => false })

function setup() {
  const isDriveCopy = (file: string) => file.includes('drive-cache') || marks.hasDocument(file)
  const documentOf = (id: number) => shown.get(id) ?? null
  const guard = createDriveRunGuard({
    documentOf,
    isDrivePath: isDriveCopy,
    refusal: () => 'blocked',
  })
  const documents = createDriveDocuments({
    ...{ documentOf, isDriveCopy },
    holdsMaterials: guard.holdsMaterials,
    mark: guard.mark,
    markFile: (file) => void marks.markDocument(file),
  })
  /** Save As: the window shows the new name afterwards */
  const save = (id: number, file: string) => {
    documents.written(id, file)
    shown.set(id, file)
  }
  const send = (id: number, provider = 'gemini') =>
    guard.check({ senderId: id, provider, model: '' })
  return { guard, documents, save, send }
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'drive-documents-'))
  shown = new Map()
  await launch()
})
afterEach(async () => {
  // The app does not wait for its marks. The folder goes once the last of them is on disk.
  await marks.markDocument(path('last'))
  await rm(dir, { recursive: true, force: true })
})

describe('a copy of a Drive file under another name', () => {
  it('is Drive content in every window, and after the app started again', async () => {
    shown.set(1, DRIVE())
    const first = setup()
    first.save(1, path('mine.docx'))
    first.save(1, path('mine again.docx'))
    expect(first.send(1)).toBe('blocked')
    expect(first.send(1, 'claude-code')).toBeNull()

    await marks.markDocument(path('mine.docx')) // resolves when all of them are on disk
    await launch()
    const { send } = setup()
    shown.set(2, path('mine.docx'))
    shown.set(3, path('mine again.docx'))
    shown.set(4, path('another.docx'))
    expect([send(2), send(3), send(4)]).toEqual(['blocked', 'blocked', null])
  })

  it('goes for exports, duplicates and conversions too', () => {
    const { documents, send } = setup()
    shown.set(1, DRIVE())
    documents.written(1, path('export.pdf'))
    documents.copied([path('export.pdf')], path('export copy.pdf'))
    documents.copied([path('local.pdf')], path('local copy.pdf'))
    shown.set(2, path('export.pdf'))
    shown.set(3, path('export copy.pdf'))
    shown.set(4, path('local copy.pdf'))
    expect([send(2), send(3), send(4)]).toEqual(['blocked', 'blocked', null])
    // the window's own document stayed where it was
    expect(send(1)).toBe('blocked')
  })
})

describe('a document made of Drive files', () => {
  it('is one from its first save on, also when it was never saved before', () => {
    const { documents, save, send } = setup()
    documents.madeOf(window(1), [path('local.docx'), DRIVE()])
    documents.madeOf(window(2), [path('local.docx')])
    expect([send(1), send(2)]).toEqual(['blocked', null])
    save(1, path('made.pptx'))
    save(2, path('local.pptx'))
    shown.set(3, path('made.pptx'))
    shown.set(4, path('local.pptx'))
    expect([send(3), send(4)]).toEqual(['blocked', null])
  })

  it('is what the AI of a window with Drive content made, as a tab or as a file', () => {
    const { guard, documents, save, send } = setup()
    guard.mark(window(1))
    documents.madeIn(window(2), 1)
    documents.madeIn(window(3), 9)
    save(2, path('answer.docx'))
    save(3, path('plain.docx'))
    documents.madeByAi(1, path('answer.md'))
    // the preview of a template: a copy of the document, not of what the window read
    documents.copyOf(window(4), 1)
    documents.copyOf(window(5), 2)
    expect([send(4), send(5)]).toEqual([null, 'blocked'])
    documents.madeByAi(9, path('plain.md'))
    const files = ['answer.docx', 'answer.md', 'plain.docx', 'plain.md']
    files.forEach((name, at) => shown.set(20 + at, path(name)))
    expect(files.map((_, at) => send(20 + at))).toEqual(['blocked', 'blocked', null, null])
  })

  it('is over when the window opens another file, or closes', () => {
    const { documents, save, send } = setup()
    const contents = window(1)
    documents.madeOf(contents, [DRIVE()])
    documents.opened(1, path('unrelated.docx'))
    save(1, path('unrelated copy.docx'))
    shown.set(2, path('unrelated copy.docx'))
    expect(send(2)).toBeNull()

    documents.madeOf(contents, [DRIVE()])
    contents.emit('destroyed')
    save(1, path('later.docx'))
    shown.set(3, path('later.docx'))
    expect(send(3)).toBeNull()
  })
})

describe('a window that only read a Drive file', () => {
  it('is held back itself, but its document is not marked', async () => {
    const { guard, documents, save, send } = setup()
    shown.set(1, path('letter.docx'))
    guard.trackMaterials(window(1), [DRIVE()])
    save(1, path('letter 2.docx'))
    documents.written(1, path('letter.pdf'))
    expect(send(1)).toBe('blocked')
    shown.set(2, path('letter 2.docx'))
    shown.set(3, path('letter.pdf'))
    expect([send(2), send(3)]).toEqual([null, null])
    await expect(readFile(join(dir, 'marks.json'))).rejects.toThrow()
  })
})

describe('shell wiring (src/main/index.ts needs a running Electron, so the text is pinned)', () => {
  const index = readFileSync(join(__dirname, '../src/main/index.ts'), 'utf8').replace(/\s+/g, ' ')
  const after = (start: string, length = 420): string => {
    const at = index.indexOf(start)
    expect(at, start).toBeGreaterThan(0)
    return index.slice(at, at + length)
  }

  it('marks before the tab takes the new name, in the one function every Save As ends in', () => {
    const saved = after('function documentSaved(', 200)
    const marked = saved.indexOf('driveService?.documents.written(contents.id, path)')
    expect(marked).toBeGreaterThan(0)
    expect(saved.indexOf('documentShown(contents, path)')).toBeGreaterThan(marked)
    const shown = after('function documentShown(', 260)
    const opened = shown.indexOf('driveService?.documents.opened(contents.id, path)')
    expect(opened).toBeGreaterThan(0)
    expect(shown.indexOf('setTabFileFor(contents.id, path)')).toBeGreaterThan(opened)
    for (const hook of [
      'setDocsFileSavedHook(',
      'setMarkdownFileSavedHook(',
      'setHtmlFileSavedHook(',
      'setMindmapFileSavedHook(',
      'setHwpFileSavedHook(',
      'setEpubFileSavedHook(',
      'setDiagramFileSavedHook(',
      'setWhiteboardFileSavedHook(',
      'setPdfRedactionSavedHook(',
      'fileSaved: (contents, path) =>',
    ]) {
      expect(after(hook, 90), hook).toContain('documentSaved(')
    }
    // these two tell of opened files as well
    for (const hook of ['setSheetsWorkbookOpenedHook(', 'setSlidesOpenedHook(']) {
      expect(after(hook, 200), hook).toMatch(
        /if \(how === 'saved'\) documentSaved\(wc, path\) else documentShown\(wc, path\)/,
      )
    }
    expect(after('setImageFileSavedHook(', 90)).toContain('documentSaved(')
  })

  it('follows the copies the shell makes itself, and what the AI makes', () => {
    for (const [start, call, length] of [
      ['async function openLegacyCopyTab(', 'documents.madeOf(opened.contents, [filePath])', 2200],
      ['function openPdfCopyAsHwp(', 'documents.madeOf(contents, [pdfPath])', 900],
      ['function afterFileMoved(', 'documents.copied([oldPath], newPath)', 220],
      ['function duplicateFile(', 'documents.copied([path], target)', 300],
      ['previewOpenedFor: (', 'documents.copyOf(contents, ownerId)', 120],
      ['writeDocumentFile: async (', 'documents.madeByAi(owner, made.path)', 700],
      ['openAiDocTabFor: (', 'documents.madeIn(contents, owner)', 500],
      ['openUntitledCopy: (', 'documents.madeIn(contents, askedBy)', 400],
      [
        "ipcMain.handle('kb:create-document'",
        'documents.madeByAi(event.sender.id, made.path)',
        1500,
      ],
    ] as const) {
      expect(after(start, length), start).toContain(call)
    }
    // PDF to Word, PowerPoint and Excel, and the copy of Save As
    expect(index.match(/documents\.written\(tab\.webContents\.id, /g)).toHaveLength(4)
  })

  it('hears of every file an editor makes, while Drive is registered', () => {
    const drive = readFileSync(join(__dirname, '../src/main/drive/drive-ipc.ts'), 'utf8')
    expect(drive.replace(/\s+/g, ' ')).toMatch(
      /onDocumentMade\(\(\{ path, webContentsId, byAi, sources = \[\] \}\) => \{ documents\.copied\(sources, path\)/,
    )
    expect(drive).toContain('onDocumentMade(null)')
    const NOTES = {
      'docs/src/main/docs-main.ts': 7,
      'html/src/main/html-main.ts': 4,
      'markdown/src/main/markdown-main.ts': 7,
      'hwp/src/main/hwp-main.ts': 3,
      'sheets/src/main/sheets-main.ts': 5,
      'slides/src/main/slides-main.ts': 2,
      'pdf/src/main/pdf-main.ts': 8,
      'epub/src/main/epub-main.ts': 1,
      'mindmap/src/main/export-main.ts': 4,
      'diagram/src/main/export-main.ts': 2,
      'whiteboard/src/main/export-main.ts': 2,
      'shell/src/main/pdf-structure-ipc.ts': 1,
      'shell/src/main/pdf-tools/pdf-tools-window.ts': 1,
    }
    for (const [path, count] of Object.entries(NOTES)) {
      const text = readFileSync(join(__dirname, '../../', path), 'utf8')
      expect(text.match(/noteDocumentMade\(/g)?.length, path).toBeGreaterThanOrEqual(count)
    }
  })
})
