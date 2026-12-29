// The photos of a page on dark paper: a second canvas over the page picture, there only then, and
// not shown over a scan.
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../src/renderer/editors/pdf/view/pdfjs', () => ({
  AnnotationMode: { DISABLE: 0, ENABLE: 1, ENABLE_FORMS: 2, ENABLE_STORAGE: 3 },
  TextLayer: class {
    render() {
      return Promise.resolve()
    }
  },
}))

import { OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { PdfPageCanvas } from '../src/renderer/editors/pdf/view/PdfPageCanvas'

/** What the next photo pass leaves on its canvas: the share of the page that is covered. */
let coverage = 0.25
let photos = true
let renders: { photoPass: boolean; finish: () => Promise<void> }[] = []
let hold = false
/** Pictures in annotations, after the page's own: the opaque share of each image. */
let stamps: number[] = []
/** The images the last photo pass draws. */
let passed: unknown[] = []

const doc = {
  annotationStorage: { getRawValue: () => undefined, setValue: () => {}, remove: () => {} },
  getPage: async () => ({
    rotate: 0,
    getViewport: ({ scale }: { scale: number }) => ({
      width: 100 * scale,
      height: 100 * scale,
      convertToViewportPoint: (x: number, y: number) => [x * scale, (100 - y) * scale],
    }),
    getAnnotations: async () => [],
    streamTextContent: () => null,
    objs: {
      has: (id: string) => id in stamps,
      get: (id: string) => {
        const data = new Uint8ClampedArray(100 * 50 * 4)
        for (let i = 0; i < 5000; i++) data[i * 4 + 3] = i % 100 < stamps[+id]! * 100 ? 255 : 0
        return { width: 100, height: 50, data }
      },
    },
    render: ({ operationsFilter }: { operationsFilter?: (index: number) => boolean }) => {
      let done = () => {}
      const promise = new Promise<void>((resolve) => (done = resolve))
      renders.push({
        photoPass: operationsFilter !== undefined,
        finish: () => act(async () => done()),
      })
      if (!hold) done()
      const fnArray = photos ? [OPS.showText, OPS.paintImageXObject] : [OPS.showText]
      const argsArray: unknown[] = fnArray.map(() => ['page'])
      stamps.forEach((_, i) => {
        // a turned one has a box much larger than itself
        fnArray.push(OPS.beginAnnotation, OPS.paintImageXObject, OPS.endAnnotation)
        argsArray.push([`${i}R`, [0, 0, 100, 100]], [String(i)], [])
      })
      if (operationsFilter)
        passed = argsArray.flatMap((args, i) =>
          fnArray[i] === OPS.paintImageXObject && operationsFilter(i) ? args : [],
        )
      return {
        promise,
        cancel: () => {},
        _internalRenderTask: { operatorList: { fnArray, argsArray } },
      }
    },
  }),
} as unknown as PDFDocumentProxy

let root: Root
let host: HTMLElement

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})
beforeEach(() => {
  coverage = 0.25
  photos = true
  hold = false
  stamps = []
  passed = []
  renders = []
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () =>
      ({
        clearRect: () => {},
        putImageData: () => {},
        getImageData: (_x: number, _y: number, w: number, h: number) => {
          const data = new Uint8ClampedArray(w * h * 4)
          for (let i = 0; i < w * h * coverage; i++) data[i * 4 + 3] = 255
          return { data }
        },
      }) as never,
  )
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.restoreAllMocks()
})

const show = async (keepPhotos: boolean, scale = 1) => {
  await act(async () => {
    root.render(
      <PdfPageCanvas doc={doc} pageNo={1} scale={scale} rendered keepPhotos={keepPhotos} />,
    )
  })
  await act(async () => void (await new Promise((r) => setTimeout(r, 10))))
}
const over = () => host.querySelector('.m-pdf-photos')

describe('the photos of a page', () => {
  it('lie over its picture on dark paper only, without drawing the page again', async () => {
    await show(false)
    expect(over()).toBeNull()
    expect(renders.map((r) => r.photoPass)).toEqual([false])
    const picture = host.querySelector('canvas')
    await show(true)
    expect(over()?.previousElementSibling).toBe(picture)
    expect(renders.map((r) => r.photoPass)).toEqual([false, true])
    await show(false)
    expect(over()).toBeNull()
    expect(host.querySelector('canvas')).toBe(picture)
    expect(renders).toHaveLength(2)
  })

  it('are not drawn for a page without any, nor shown over a scan', async () => {
    photos = false
    await show(true)
    expect(renders).toHaveLength(1)
    photos = true
    coverage = 0.95
    await show(true, 2)
    expect(renders.map((r) => r.photoPass)).toEqual([false, false, true])
    expect(over()).toBeNull()
  })

  it('leave a signature to turn with the page: line art on nothing', async () => {
    stamps = [0.2]
    await show(true)
    expect(over()).not.toBeNull()
    expect(passed).toEqual(['page'])
    // nothing else on the page: there is no photo to draw
    photos = false
    await show(true, 2)
    expect(renders.map((r) => r.photoPass)).toEqual([false, true, false])
    expect(over()).toBeNull()
  })

  it('are told from line art by the image, not by what is in its box on the page', async () => {
    // a turned photo, and a signature that another photo lies across
    stamps = [1, 0.2, 0.6]
    coverage = 0.4
    await show(true)
    expect(passed).toEqual(['page', '0', '2'])
    coverage = 0.7
    await show(true, 2)
    expect(passed).toEqual(['page', '0', '2'])
  })

  it('stay on screen while a zoom draws the page anew', async () => {
    await show(true)
    const first = over()
    expect(first).not.toBeNull()
    hold = true
    await show(true, 2)
    await renders[2]!.finish()
    // the new picture is ready, its photos are not
    expect(renders).toHaveLength(4)
    expect(over()).toBe(first)
    await renders[3]!.finish()
    expect(over()).not.toBeNull()
    expect(over()).not.toBe(first)
  })
})
