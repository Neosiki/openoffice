import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { vi } from 'vitest'
import type { Lang } from '@genoffice/i18n'
import type { ProjectFolderApi } from '@genoffice/project-store'
import type { BundleSnapshot, ProjectBundleApi } from '@genoffice/project-store/bundle-api'
import { LocaleProvider } from '../../src/renderer/src/locale'
import { projectTabText, type ProjectTabTextOf } from '../../src/renderer/src/i18n/project-tab'
import type { ProjectTabGroup } from '../../src/renderer/src/i18n/project-tab/types'
import { ProjectApp } from '../../src/renderer/src/project/ProjectApp'
import { fakeBundleBridge, fakeFolderBridge, PROJECT, snapshotOf } from './fake-project-bundle'
import { fakeAiOffice } from './fake-project-ai'

/** A project's tab on a page with fake bridges, and what a person does there */

export const textOf =
  <G extends ProjectTabGroup>(group: G): ProjectTabTextOf<G> =>
  (key, params) =>
    projectTabText('en', group, key, params)

/** an answer that comes when the test says so */
export function later<T>() {
  let answer!: (value: T) => void
  let refuse!: (error: Error) => void
  const promise = new Promise<T>((resolve, reject) => {
    answer = resolve
    refuse = reject
  })
  return { promise, answer, refuse }
}

export function openPage() {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
  environment.IS_REACT_ACT_ENVIRONMENT = true
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const bundle = fakeBundleBridge()
  const page = window as unknown as Record<string, unknown>
  window.projectBundleApi = bundle as unknown as ProjectBundleApi
  window.projectFolderApi = fakeFolderBridge() as unknown as ProjectFolderApi
  page.aiOffice = { ...fakeAiOffice(), revealPath: async () => undefined }
  // the AI panel scrolls to its newest message, which jsdom cannot
  Element.prototype.scrollTo = () => undefined
  const host = document.createElement('div')
  document.body.append(host)
  const root: Root = createRoot(host)

  /** lets answers and the coalesced reading come in */
  const settle = () => act(async () => void (await vi.advanceTimersByTimeAsync(100)))
  const all = (selector: string, within: ParentNode = document) =>
    [...within.querySelectorAll<HTMLElement>(selector)].filter((node) => !node.closest('[hidden]'))
  const one = <T extends HTMLElement = HTMLElement>(selector: string, within?: ParentNode): T => {
    const found = all(selector, within)
    if (found.length !== 1) throw new Error(`${found.length} of ${selector}`)
    return found[0] as T
  }
  const buttons = (label: string, within?: ParentNode) =>
    all('button', within).filter((node) => node.textContent?.trim() === label)

  const view = {
    bundle,
    settle,
    all,
    one,
    show: async (patch: Partial<BundleSnapshot> = {}, lang: Lang = 'en') => {
      bundle.snapshot = snapshotOf(patch)
      await act(async () => {
        const app = createElement(ProjectApp, { projectId: PROJECT.id })
        root.render(createElement(LocaleProvider, { initial: lang, children: app }))
      })
      await settle()
    },
    /** main tells of a change */
    changed: async () => {
      // every answer of main is an object of its own
      bundle.snapshot = { ...bundle.snapshot }
      act(() => bundle.changed())
      await settle()
    },
    title: () => all('.project-view-head h2')[0]?.textContent,
    /** the view on screen, without the words only a screen reader gets */
    text: () => {
      const copy = one('.project-column > .project-view').cloneNode(true) as HTMLElement
      for (const said of copy.querySelectorAll('.project-said')) said.remove()
      return copy.textContent ?? ''
    },
    /** what the view's live region says now */
    said: () => one('.project-column > .project-view > [role="status"]').textContent,
    row: (key: string) => one(`[data-row="${key}"]`),
    buttons,
    button: (label: string, within?: ParentNode) => {
      const found = buttons(label, within)
      if (found.length !== 1) throw new Error(`${found.length} buttons "${label}"`)
      return found[0] as HTMLButtonElement
    },
    click: async (node: HTMLElement) => {
      await act(async () => {
        node.focus()
        node.click()
      })
      await settle()
    },
    key: async (name: string, node: Element = document.activeElement!) => {
      const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true })
      await act(async () => void node.dispatchEvent(event))
      await settle()
    },
    type: async (node: HTMLElement, value: string) => {
      await act(async () => {
        const property = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')
        property!.set!.call(node, value)
        node.dispatchEvent(new Event('input', { bubbles: true }))
      })
    },
    close: () => {
      act(() => root.unmount())
      host.remove()
      for (const name of ['projectBundleApi', 'projectFolderApi', 'aiOffice']) delete page[name]
      delete page.aiOfficeEditorChoice
      vi.useRealTimers()
    },
  }
  return view
}

export type Page = ReturnType<typeof openPage>
