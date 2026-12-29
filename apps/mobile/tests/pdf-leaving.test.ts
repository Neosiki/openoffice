// What an open PDF does before it is left (edit/leaving.ts), and that both ways out of the document
// go through it: Back, and another document that opens.
import type { ReactElement } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { EditorHost, EditorWorkspaceProps } from '../src/renderer/editors/editorKind'
import { startPdfEditDocument } from '../src/renderer/editors/pdf/edit'
import { createPdfLeaving } from '../src/renderer/editors/pdf/edit/leaving'
import type { PdfOpenedDocument } from '../src/renderer/editors/pdf/view/model'

const later = () => {
  let done = () => {}
  let fail = (_: Error) => {}
  const promise = new Promise<void>((resolve, reject) => {
    done = resolve
    fail = reject
  })
  return { promise, done, fail }
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('before a PDF is left', () => {
  afterEach(() => vi.restoreAllMocks())

  it('goes at once when nothing has to be waited for', () => {
    const leaving = createPdfLeaving()
    const left = vi.fn()
    leaving.before(left)()
    expect(left).toHaveBeenCalledTimes(1)
    const step = vi.fn()
    leaving.add(step)
    leaving.before(left)()
    expect(step).toHaveBeenCalledTimes(1)
    expect(left).toHaveBeenCalledTimes(2)
    expect(leaving.run()).toBeNull()
  })

  it('takes one step after the other, and leaves after the last', async () => {
    const leaving = createPdfLeaving()
    const [a, b] = [later(), later()]
    const said: string[] = []
    leaving.add(() => {
      said.push('a')
      return a.promise
    })
    leaving.add(() => void said.push('at once'))
    leaving.add(() => {
      said.push('b')
      return b.promise
    })
    leaving.before(() => said.push('left'))()
    expect(said).toEqual(['a'])
    a.done()
    await settle()
    expect(said).toEqual(['a', 'at once', 'b'])
    b.done()
    await settle()
    expect(said).toEqual(['a', 'at once', 'b', 'left'])
  })

  it('runs once however often it is asked', async () => {
    const leaving = createPdfLeaving()
    const work = later()
    const step = vi.fn(() => work.promise)
    leaving.add(step)
    const left = vi.fn()
    const back = leaving.before(left)
    back()
    back()
    const other = leaving.run()
    expect(other).toBe(leaving.run())
    work.done()
    await other
    await settle()
    expect(step).toHaveBeenCalledTimes(1)
    expect(left).toHaveBeenCalledTimes(1)
    // the person stayed (they cancelled the question): the next time it runs again
    back()
    expect(step).toHaveBeenCalledTimes(2)
  })

  it('is not held up by a step that fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const leaving = createPdfLeaving()
    const last = vi.fn()
    leaving.add(() => {
      throw new Error('at once')
    })
    leaving.add(() => Promise.reject(new Error('later')))
    leaving.add(last)
    const left = vi.fn()
    leaving.before(left)()
    await settle()
    expect(last).toHaveBeenCalledTimes(1)
    expect(left).toHaveBeenCalledTimes(1)
  })

  it('stands in both ways out of an open PDF', async () => {
    const doc = startPdfEditDocument(
      { client: {}, translate: (key: string) => key } as unknown as EditorHost,
      { pages: [], lock: null, readOnlyReason: null } as unknown as PdfOpenedDocument,
      { session: {}, unlockProbe: async () => ({}) } as unknown as Parameters<
        typeof startPdfEditDocument
      >[2],
    )
    const work = later()
    const step = vi.fn(() => work.promise)
    doc.leaving.add(step)
    const onBack = vi.fn()
    const Workspace = doc.Workspace as (props: EditorWorkspaceProps) => ReactElement<{
      frame: { onBack: () => void }
    }>
    const shown = Workspace({ frame: { onBack } } as unknown as EditorWorkspaceProps)
    shown.props.frame.onBack()
    const known = doc.changesKnown!()
    await settle()
    expect(onBack).not.toHaveBeenCalled()
    work.done()
    await known
    await settle()
    expect(step).toHaveBeenCalledTimes(1)
    expect(onBack).toHaveBeenCalledTimes(1)
    doc.dispose?.()
  })

  it('forgets a step that was taken back', () => {
    const leaving = createPdfLeaving()
    const step = vi.fn()
    leaving.add(step)()
    leaving.run()
    expect(step).not.toHaveBeenCalled()
  })
})
