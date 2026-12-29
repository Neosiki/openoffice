/**
 * @vitest-environment jsdom
 */
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Lang } from '@genoffice/i18n'
import { LocaleProvider } from '../src/renderer/src/locale'
import { SaveNoticeLines } from '../src/renderer/src/project/SaveNotice'
import { noticeText } from '../src/renderer/src/project/SaveNoticeBar'
import type { SaveNotice, SaveNoticeLine } from '../src/shared/save-notice-api'

const NOTICE: SaveNotice = {
  number: 1,
  project: '봄 워크숍',
  values: [{ name: '날짜', kind: 'date', value: '2027-03-21' }],
  documents: 2,
  places: 3,
}
const LINE: SaveNoticeLine = { ...NOTICE, left: 300, top: 40, width: 500, maxHeight: 280 }

describe('what the line says', () => {
  const ko = (patch: Partial<SaveNotice> = {}) => noticeText('ko', { ...NOTICE, ...patch })
  const en = (patch: Partial<SaveNotice> = {}) => noticeText('en', { ...NOTICE, ...patch })

  it('is the change and what the others still hold', () => {
    expect(ko()).toEqual([
      '날짜를 2027년 3월 21일(일)로 바꿨습니다.',
      '봄 워크숍의 다른 문서 2개에 옛 내용이 3곳 남아 있습니다.',
    ])
    expect(en({ project: 'Spring', documents: 1, places: 1 })[1]).toBe(
      'In Spring, 1 other document still has the old content in 1 place.',
    )
  })

  it('names the first of several, and the kind of one without a name', () => {
    const values: SaveNotice['values'] = [
      { name: '', kind: 'amount', value: 1_180_000, currency: 'KRW' },
      ...NOTICE.values,
    ]
    expect(ko({ values })[0]).toBe('금액을 1,180,000원으로 바꿨습니다(외 1개).')
    expect(en({ values })[0]).toBe('You changed Amount to ₩1,180,000 and 1 more value.')
  })

  it('names the cell another value came from', () => {
    const link = { file: '예산안.xlsx', label: '합계' }
    expect(ko({ link })[1]).toBe('예산안.xlsx의 합계와 다릅니다.')
    expect(ko({ link: { ...link, label: '' } })[1]).toBe('예산안.xlsx와 다릅니다.')
  })
})

describe('the line on the page', () => {
  let root: Root
  let host: HTMLElement
  let changed: (lines: SaveNoticeLine[]) => void
  let focus: (number: number) => void
  const bridge = {
    get: vi.fn(async () => [] as SaveNoticeLine[]),
    onChanged: (listener: typeof changed) => {
      changed = listener
      return () => undefined
    },
    onFocus: (listener: typeof focus) => {
      focus = listener
      return () => undefined
    },
    answer: vi.fn(),
    measured: vi.fn(),
    leave: vi.fn(),
  }
  const status = () => host.querySelector('[role="status"]')!
  const buttons = () => [...host.querySelectorAll('button')]
  const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))))
  const show = async (...lines: SaveNoticeLine[]) => {
    act(() => changed(lines))
    // the first line brings its code along
    await vi.waitFor(async () => {
      await settle()
      expect(host.querySelectorAll('.save-notice')).toHaveLength(lines.length)
    })
  }

  beforeEach(async () => {
    vi.clearAllMocks()
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe(): void {}
        disconnect(): void {}
      },
    )
    window.aiOfficeSaveNotice = bridge
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
    const lang: Lang = 'ko'
    act(() =>
      root.render(
        createElement(LocaleProvider, { initial: lang, children: createElement(SaveNoticeLines) }),
      ),
    )
    await settle()
  })
  afterEach(() => {
    act(() => root.unmount())
    host.remove()
    delete window.aiOfficeSaveNotice
    vi.unstubAllGlobals()
  })

  it('stands where main says, is measured, and is said once without taking the focus', async () => {
    expect(status().textContent).toBe('')
    const editor = document.createElement('input')
    host.append(editor)
    editor.focus()
    await show(LINE)
    const { style } = host.querySelector<HTMLElement>('.save-notice')!
    expect([style.left, style.top, style.width]).toEqual(['300px', '40px', '500px'])
    expect(bridge.measured).toHaveBeenCalledWith(1, 0)
    expect(status().textContent).toContain('날짜를 2027년 3월 21일(일)로 바꿨습니다.')
    expect(status().textContent).toContain('Ctrl+F6을 누르면')
    expect(document.activeElement).toBe(editor)
    // away with its tab and here again
    const said = status().textContent
    await show()
    await show({ ...LINE, top: 60 })
    expect(status().textContent).toBe(said)
  })

  it('sends its number with each answer', async () => {
    await show(LINE)
    expect(buttons().map((node) => node.textContent || node.title)).toEqual([
      '맞출 곳 보기',
      '이 문서만 다르게',
      '닫기',
    ])
    for (const button of buttons()) act(() => button.click())
    expect(bridge.answer.mock.calls).toEqual([
      [1, 'align'],
      [1, 'keep'],
      [1, 'close'],
    ])
    await show({ ...LINE, number: 2, link: { file: '예산안.xlsx', label: '합계' } })
    expect(buttons()[0]!.textContent).toBe('예산안.xlsx 열기')
    act(() => buttons()[0]!.click())
    expect(bridge.answer).toHaveBeenLastCalledWith(2, 'open')
  })

  it('takes the keyboard when main gives it, and Escape gives it back', async () => {
    await show(LINE)
    act(() => focus(9))
    expect(host.contains(document.activeElement)).toBe(false)
    act(() => focus(1))
    expect(document.activeElement).toBe(buttons()[0])
    act(() => {
      const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
      document.activeElement!.dispatchEvent(event)
    })
    expect(bridge.leave).toHaveBeenCalledTimes(1)
    expect(bridge.answer).not.toHaveBeenCalled()
  })
})
