import { EventEmitter } from 'node:events'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { written, windows, printer } = vi.hoisted(() => ({
  written: [] as Array<{ path: string; bytes: string }>,
  windows: [] as Array<{ webContents: EventEmitter }>,
  printer: { print: async () => Buffer.from('page;') },
}))

vi.mock('electron', () => ({
  BrowserWindow: class {
    webContents = Object.assign(new EventEmitter(), { printToPDF: () => printer.print() })
    constructor() {
      windows.push(this)
    }
    static fromWebContents = () => null
    loadFile = async () => {}
    show = () => {}
    focus = () => {}
    once = () => {}
    isDestroyed = () => false
    destroy = () => {}
  },
  dialog: {},
}))
vi.mock('@genoffice/electron-utils', () => ({
  isHeadlessMode: () => true,
  isHiddenExport: () => false,
  showSaveDialogWithMemory: async () => ({ canceled: true }),
}))
vi.mock('../src/main/atomic-write', () => ({
  atomicWriteFile: async (path: string, bytes: Buffer) => {
    written.push({ path, bytes: bytes.toString() })
  },
}))
vi.mock('../src/main/template-fonts', () => ({
  sheetsTemplateFontsDir: () => '',
  withTemplateFontFaces: (html: string) => html,
}))
vi.mock('../src/main/pdf-join', () => ({
  joinPdfs: async (parts: Buffer[]) => Buffer.concat(parts),
}))

import { exportPdf } from '../src/main/pdf-export'

let nextSender = 1
function sender() {
  const contents = new EventEmitter() as EventEmitter & { id: number; isDestroyed(): boolean }
  let destroyed = false
  contents.id = nextSender++
  contents.isDestroyed = () => destroyed
  return {
    event: { sender: contents } as never,
    close: () => {
      destroyed = true
      contents.emit('destroyed')
    },
  }
}

const part = (index: number, last = false) =>
  ({
    fileName: 'Book.pdf',
    html: '<html></html>',
    landscape: false,
    pageSize: 'A4',
    margins: { top: 0, bottom: 0, left: 0, right: 0 },
    scale: 1,
    outPath: '/tmp/Book.pdf',
    part: { id: 'job', index, last },
  }) as never

describe('a PDF export sent in parts (main process)', () => {
  beforeEach(() => {
    written.length = 0
  })

  it('writes the joined PDF once, when the last part arrives', async () => {
    const { event } = sender()
    expect(await exportPdf(event, part(0))).toEqual({ canceled: false, path: '/tmp/Book.pdf' })
    expect(written).toEqual([])
    expect(await exportPdf(event, part(1, true))).toEqual({
      canceled: false,
      path: '/tmp/Book.pdf',
    })
    expect(written).toEqual([{ path: '/tmp/Book.pdf', bytes: 'page;page;' }])
  })

  it('fails when the window that lays out the pages dies instead of waiting for it', async () => {
    const { event } = sender()
    windows.length = 0
    const stuck = vi.spyOn(printer, 'print').mockReturnValue(new Promise(() => undefined))
    const first = exportPdf(event, part(0))
    await vi.waitFor(() => expect(windows).toHaveLength(1))
    windows[0]!.webContents.emit('render-process-gone', {}, { reason: 'oom' })
    await expect(first).rejects.toThrow('oom')
    stuck.mockRestore()
    await expect(exportPdf(event, part(1))).rejects.toThrow('out of order')
  })

  it('drops the parts printed so far when the window closes between two parts', async () => {
    const { event, close } = sender()
    await exportPdf(event, part(0))
    close()
    // nothing is left for a later part to continue
    await expect(exportPdf(event, part(1))).rejects.toThrow('out of order')
    expect(written).toEqual([])
  })

  it('does not keep a part that finished printing after the window closed', async () => {
    const { event, close } = sender()
    const first = exportPdf(event, part(0))
    close()
    expect(await first).toEqual({ canceled: true })
    await expect(exportPdf(event, part(1))).rejects.toThrow('out of order')
  })
})
