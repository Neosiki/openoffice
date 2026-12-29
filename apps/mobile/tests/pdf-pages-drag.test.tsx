// Dragging a page by its grip in the PDF page organizer. The dragged tile is drawn under the
// finger, so the place it goes to must not be read from the tile itself.
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { emptyEditSnapshot } from '../src/renderer/editors/pdf/edit'
import { PagesSheet } from '../src/renderer/editors/pdf/features/pages/PagesSheet'
import { pdfPageGeom, type PdfOpenedDocument } from '../src/renderer/editors/pdf/view/model'
import { translateMobile, type MobileStringKey } from '../src/renderer/i18n/strings'

const PAGES = [0, 1, 2, 3]
const TILE = 100
const none = () => undefined

let root: Root
let box: HTMLElement
const byId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)!

beforeEach(() => {
  // two tiles in a row, 100 px each, moved by the transform they are drawn with
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    const page = /^pdf-pages-tile-(\d+)$/.exec(this.dataset.testid ?? '')?.[1]
    if (page === undefined) return new DOMRect(0, -1000, 200, 3000)
    const moved = /translate\((-?[\d.]+)px, (-?[\d.]+)px\)/.exec(this.style.transform)
    const x = (Number(page) % 2) * TILE + Number(moved?.[1] ?? 0)
    const y = Math.floor(Number(page) / 2) * TILE + Number(moved?.[2] ?? 0)
    return new DOMRect(x, y, TILE, TILE)
  })
  box = document.body.appendChild(document.createElement('div'))
  root = createRoot(box)
})

afterEach(() => {
  act(() => root.unmount())
  box.remove()
  vi.restoreAllMocks()
})

/** Drags the grip of `page` along `path` and returns what the sheet asked to move. */
function drag(page: number, path: readonly (readonly [number, number])[]) {
  const onMove = vi.fn()
  const model = {
    proxy: {},
    failedPages: new Set(PAGES.map((p) => p + 1)),
    pages: PAGES.map(() => ({ width: 595, height: 842, rotate: 0, origin: [0, 0], userUnit: 1 })),
  } as unknown as PdfOpenedDocument
  act(() =>
    root.render(
      <PagesSheet
        open
        t={(key: MobileStringKey, params) => translateMobile('en', key, params)}
        model={model}
        edits={emptyEditSnapshot()}
        pageGeom={(i) => pdfPageGeom(model, i)}
        visible={PAGES}
        selected={[]}
        busy={false}
        onClose={none}
        onToggle={none}
        onSelectAll={none}
        onClearSelection={none}
        onRotate={none}
        onDelete={none}
        onMoveEarlier={none}
        onMoveLater={none}
        onMove={onMove}
        onBlank={none}
        onImport={null}
      />,
    ),
  )
  const grip = byId(`pdf-pages-grip-${page}`)
  const send = (type: string, [clientX, clientY]: readonly [number, number]) =>
    act(
      () =>
        void grip.dispatchEvent(
          new PointerEvent(type, { pointerId: 1, clientX, clientY, bubbles: true }),
        ),
    )
  send('pointerdown', path[0]!)
  for (const point of path.slice(1)) send('pointermove', point)
  send('pointerup', path[path.length - 1]!)
  return onMove.mock.calls.map(([moving, gap]) => [[...(moving as Set<number>)], gap])
}

it('moves a page later although the finger trembles before it lets go', () => {
  expect(
    drag(0, [
      [80, 90],
      [150, 60],
      [180, 50],
      [181, 50],
      [180, 51],
    ]),
  ).toEqual([[[0], 2]])
})

it('moves a page earlier, and leaves it when it comes back to its own place', () => {
  expect(
    drag(3, [
      [180, 190],
      [30, 40],
      [31, 40],
    ]),
  ).toEqual([[[3], 0]])
  // over its own right half: the gap behind it, which changes nothing
  expect(
    drag(0, [
      [80, 90],
      [180, 50],
      [80, 90],
      [81, 90],
    ]),
  ).toEqual([[[0], 1]])
})
