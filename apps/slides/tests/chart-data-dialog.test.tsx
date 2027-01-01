/** @vitest-environment jsdom */
/** An empty cell of the chart data window is an empty cell of the chart, not a 0. */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ChartDataDialog } from '../src/renderer/components/ChartDataDialog'

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  container = document.body.appendChild(document.createElement('div'))
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

const cells = () => [...container.querySelectorAll<HTMLInputElement>('td input')]
const type = (el: HTMLInputElement, text: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, text)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })

it('shows an empty cell as empty and hands it back as null', () => {
  const onConfirm = vi.fn()
  const init = {
    categories: ['2020', '2021', '2022', '2023'],
    series: [{ name: 'Sales', values: [3, null, 5, 0] }],
  }
  act(() => root.render(<ChartDataDialog init={init} onConfirm={onConfirm} onClose={vi.fn()} />))
  expect(cells().map((c) => c.value)).toEqual(['3', '', '5', '0'])

  const ok = container.querySelector<HTMLButtonElement>('.btn-primary')!
  act(() => ok.click())
  expect(onConfirm).toHaveBeenLastCalledWith(init.categories, init.series)

  // clearing a cell empties it, a 0 somebody types stays a 0
  type(cells()[0]!, ' ')
  type(cells()[1]!, '0')
  act(() => ok.click())
  expect(onConfirm).toHaveBeenLastCalledWith(init.categories, [
    { name: 'Sales', values: [null, 0, 5, 0] },
  ])
})
