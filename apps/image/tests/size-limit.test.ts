// @vitest-environment jsdom
/** The largest size a picture may have, as people type it. */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it, vi } from 'vitest'
import { LimitField } from '../src/renderer/components/SaveFields'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/** The bytes the field gives for what is typed as kilobytes. */
async function bytesFor(typed: string): Promise<unknown> {
  const onChange = vi.fn()
  const host = document.createElement('div')
  const root = createRoot(host)
  await act(async () =>
    root.render(createElement(LimitField, { initial: 500_000, lossy: true, onChange })),
  )
  const input = host.querySelector<HTMLInputElement>('input[type="text"]')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, typed)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await act(async () => root.unmount())
  return onChange.mock.lastCall?.[0]
}

describe('LimitField', () => {
  it('reads a comma between thousands and one before a fraction', async () => {
    expect(await bytesFor('1,000')).toBe(1_000_000)
    expect(await bytesFor('1,024.5')).toBe(1_024_500)
    expect(await bytesFor('200')).toBe(200_000)
    expect(await bytesFor('1,5')).toBe(1500)
    expect(await bytesFor('0,125')).toBe(125)
    expect(await bytesFor('1,2,3')).toBe(0)
  })
})
