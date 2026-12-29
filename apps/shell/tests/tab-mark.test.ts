/**
 * @vitest-environment jsdom
 */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it } from 'vitest'
import { LocaleProvider } from '../src/renderer/src/locale'
import { TabBar } from '../src/renderer/src/TabBar'
import type { TabsApi, TabSummary } from '../src/shared/tabs-api'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

it('marks the tab of a project with something to look at, right after its name', async () => {
  const project: TabSummary = {
    ...{ id: 't1', kind: 'project', title: 'Sports day', projectId: 'p1' },
    ...{ closable: true, active: false },
  }
  Element.prototype.scrollIntoView = () => {}
  window.aiOfficeTabs = {
    list: async () => [
      { ...project, marked: true },
      { ...project, id: 't2' },
    ],
    onChanged: () => () => {},
    onSplitHint: () => () => {},
  } as unknown as TabsApi
  const host = document.createElement('div')
  const root = createRoot(host)
  await act(async () =>
    root.render(
      createElement(LocaleProvider, { initial: 'ko' }, createElement(TabBar, { split: null })),
    ),
  )
  const marks = [...host.querySelectorAll('.tab-mark')]
  expect(marks).toHaveLength(1)
  expect(marks[0]!.previousElementSibling?.textContent).toBe('Sports day')
  expect(marks[0]!.getAttribute('role')).toBe('img')
  expect(marks[0]!.getAttribute('aria-label')).toBe('볼 것이 있습니다')
  act(() => root.unmount())
})
