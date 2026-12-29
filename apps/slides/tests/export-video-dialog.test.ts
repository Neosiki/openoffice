import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { ExportVideoDialog } from '../src/renderer/components/ExportVideoDialog'
import { t } from '../src/renderer/i18n/locale'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

type Create = Parameters<typeof ExportVideoDialog>[0]['onCreate']

const mounted: Array<{ root: Root; container: HTMLElement }> = []
const unmount = () => {
  for (const { root, container } of mounted.splice(0)) {
    act(() => root.unmount())
    container.remove()
  }
}
afterEach(unmount)

async function mount(onCreate: Create, timings: object[] = []) {
  window.slidesApi = { getShowTimings: async () => timings } as unknown as typeof window.slidesApi
  const onClose = vi.fn()
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  mounted.push({ root, container })
  await act(async () => root.render(createElement(ExportVideoDialog, { onCreate, onClose })))
  const find = <E extends HTMLElement>(css: string) => document.querySelector<E>(css)
  const click = (el: HTMLElement) => act(async () => el.click())
  return {
    onClose,
    find,
    click,
    ok: () => find<HTMLButtonElement>('.export-video-dialog .primary')!,
    type: (value: string) =>
      act(async () => {
        const input = find<HTMLInputElement>('.export-video-dialog input[type=text]')!
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
          input,
          value,
        )
        input.dispatchEvent(new Event('input', { bubbles: true }))
      }),
  }
}

/** Stands for a video being made: goes on until it is told how it went. */
function making() {
  let finish!: (done: boolean) => void
  let progress!: (fraction: number) => void
  let signal!: AbortSignal
  const onCreate = vi.fn<Create>((_opts, onProgress, stop) => {
    progress = onProgress
    signal = stop
    return new Promise((resolve) => (finish = resolve))
  })
  return {
    onCreate,
    progress: (fraction: number) => act(async () => progress(fraction)),
    finish: (done: boolean) => act(async () => finish(done)),
    stopped: () => signal.aborted,
  }
}

describe('ExportVideoDialog', () => {
  it('offers the times of the slides only when the deck has some', async () => {
    const without = await mount(async () => true, [{ advanceMs: null }])
    expect(without.find('.export-video-dialog input[type=checkbox]')).toBeNull()
    unmount()
    const timed = await mount(async () => true, [{ advanceMs: null }, { advanceMs: 2000 }])
    expect(timed.find<HTMLInputElement>('input[type=checkbox]')!.checked).toBe(true)
    unmount()
    const narrated = await mount(async () => true, [{ advanceMs: null, narrationIds: ['4'] }])
    expect(narrated.find('input[type=checkbox]')).not.toBeNull()
  })

  it('makes a Full HD video of five seconds a slide unless told otherwise', async () => {
    const onCreate = vi.fn<Create>(async () => true)
    const d = await mount(onCreate, [{ advanceMs: 2000 }])
    await d.click(d.ok())
    expect(onCreate.mock.calls[0]![0]).toEqual({
      height: 1080,
      defaultSlideMs: 5000,
      useTimings: true,
    })
    expect(d.onClose).toHaveBeenCalledOnce()
  })

  it('takes a time with a decimal comma, and none that is out of range', async () => {
    const onCreate = vi.fn<Create>(async () => true)
    const d = await mount(onCreate)
    for (const wrong of ['', '0', '3601', 'x']) {
      await d.type(wrong)
      expect(d.ok().disabled, wrong).toBe(true)
    }
    await d.type('2,5')
    await d.click(d.ok())
    expect(onCreate.mock.calls[0]![0]).toMatchObject({ defaultSlideMs: 2500, useTimings: false })
  })

  it('keeps the choices up when no place was picked', async () => {
    const d = await mount(async () => false)
    await d.type('7')
    await d.click(d.ok())
    expect(d.onClose).not.toHaveBeenCalled()
    expect(d.find<HTMLInputElement>('input[type=text]')!.value).toBe('7')
    expect(d.ok().disabled).toBe(false)
  })

  it('shows how far it has got, and stops when asked to', async () => {
    const video = making()
    const d = await mount(video.onCreate)
    await d.click(d.ok())
    await video.progress(0.429)
    expect(d.find('[role=progressbar]')!.getAttribute('aria-valuenow')).toBe('42')
    expect(d.find('.export-video-dialog p')!.textContent).toBe(
      t('appExportVideoProgress', { percent: 42 }),
    )
    await d.click(d.find('.export-video-dialog button')!)
    expect(video.stopped()).toBe(true)
    // the page goes on to put its things away: the window stays until it has
    expect(d.onClose).not.toHaveBeenCalled()
    await video.finish(true)
    expect(d.onClose).toHaveBeenCalledOnce()
  })

  it('does not start a second video while the first is asking where to go', async () => {
    const video = making()
    const d = await mount(video.onCreate)
    await d.click(d.ok())
    await d.click(d.ok())
    expect(video.onCreate).toHaveBeenCalledOnce()
    await video.finish(false)
  })

  it('stops the video when it goes away', async () => {
    const video = making()
    const d = await mount(video.onCreate)
    await d.click(d.ok())
    unmount()
    expect(video.stopped()).toBe(true)
  })
})
