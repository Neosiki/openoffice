import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  noteDocumentMade,
  noteDocumentWritten,
  onDocumentMade,
  onDocumentWritten,
  type DocumentWritten,
} from '../src/document-saved'

const offs: Array<() => void> = []
function listen(listener: (written: DocumentWritten) => unknown): () => void {
  const off = onDocumentWritten(listener)
  offs.push(off)
  return off
}

/** long enough for everything a note scheduled to have run */
const settled = () => new Promise((resolve) => setTimeout(resolve, 5))

afterEach(() => {
  for (const off of offs.splice(0)) off()
})

const saved: DocumentWritten = { path: 'D:/plan/notice.docx', webContentsId: 7, auto: false }

describe('a document was written', () => {
  it('reaches every listener with the path, the window and whether it was automatic', async () => {
    const first = vi.fn()
    const second = vi.fn()
    listen(first)
    listen(second)
    noteDocumentWritten(saved)
    noteDocumentWritten({ ...saved, auto: true })
    await settled()
    for (const listener of [first, second]) {
      expect(listener.mock.calls).toEqual([[saved], [{ ...saved, auto: true }]])
    }
  })

  it('passes nothing but those three on', async () => {
    const listener = vi.fn()
    listen(listener)
    noteDocumentWritten({ ...saved, text: 'the document' } as DocumentWritten)
    await settled()
    expect(listener).toHaveBeenCalledWith(saved)
  })

  it('does not run listeners before the save has answered', async () => {
    const order: string[] = []
    listen(() => order.push('listener'))
    const save = async () => {
      noteDocumentWritten(saved)
      return 'answer'
    }
    order.push(await save())
    await settled()
    expect(order).toEqual(['answer', 'listener'])
  })

  it('a listener that throws or rejects reaches neither the caller nor the others', async () => {
    const unhandled = vi.fn()
    process.on('unhandledRejection', unhandled)
    const last = vi.fn()
    listen(() => {
      throw new Error('boom')
    })
    listen(async () => {
      throw new Error('async boom')
    })
    listen(last)
    expect(() => noteDocumentWritten(saved)).not.toThrow()
    await settled()
    process.off('unhandledRejection', unhandled)
    expect(last).toHaveBeenCalledTimes(1)
    expect(unhandled).not.toHaveBeenCalled()
  })

  it('stops at the unsubscribe, even for a save already noted', async () => {
    const gone = vi.fn()
    const stays = vi.fn()
    const off = listen(gone)
    listen(stays)
    noteDocumentWritten(saved)
    off()
    off()
    await settled()
    expect(gone).not.toHaveBeenCalled()
    expect(stays).toHaveBeenCalledTimes(1)
  })

  it('does not reach a listener that came after the save', async () => {
    const late = vi.fn()
    noteDocumentWritten(saved)
    listen(late)
    await settled()
    expect(late).not.toHaveBeenCalled()
  })

  it('crosses two copies of this module in one process', async () => {
    const listener = vi.fn()
    listen(listener)
    vi.resetModules()
    const copy = await import('../src/document-saved')
    expect(copy.noteDocumentWritten).not.toBe(noteDocumentWritten)
    copy.noteDocumentWritten(saved)
    await settled()
    expect(listener).toHaveBeenCalledWith(saved)
  })
})

describe('a file was made out of a document', () => {
  it('is heard at once, by the listener of now, and never fails the export', () => {
    const made = { path: 'D:/plan/notice.pdf', webContentsId: 7 }
    noteDocumentMade(made)
    const heard = vi.fn()
    onDocumentMade(heard)
    noteDocumentMade(made)
    expect(heard.mock.calls).toEqual([[made]])
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    onDocumentMade(() => {
      throw new Error('broken')
    })
    expect(() => noteDocumentMade(made)).not.toThrow()
    expect(warn).toHaveBeenCalledTimes(1)
    warn.mockRestore()
    onDocumentMade(null)
    noteDocumentMade(made)
    expect(heard).toHaveBeenCalledTimes(1)
  })
})
