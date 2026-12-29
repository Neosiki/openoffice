/**
 * @vitest-environment jsdom
 */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  ProjectChangedEvent,
  ProjectFolderApi,
  ProjectListItem,
} from '@genoffice/project-store'
import { LocaleProvider } from '../src/renderer/src/locale'
import { projectsText } from '../src/renderer/src/i18n/strings-projects'
import { projectTabText } from '../src/renderer/src/i18n/project-tab'
import type { HomeApi } from '../src/shared/home-api'
import { fakeAiOffice } from './helpers/fake-project-ai'
import { ProjectApp } from '../src/renderer/src/project/ProjectApp'

/** What a project's own tab knows of its project, against a fake project folder bridge */

const actEnvironment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
actEnvironment.IS_REACT_ACT_ENVIRONMENT = true

const PROJECT: ProjectListItem = {
  id: 'p1',
  name: 'Sports day',
  path: 'D:\\work\\sports',
  pinned: false,
  lastUsedAt: '2026-12-01T00:00:00.000Z',
  missing: false,
  unwritable: false,
  syncFolder: false,
}

let host: HTMLDivElement
let root: Root
let listed: ProjectListItem[]
const listeners = new Set<(event: ProjectChangedEvent) => void>()
const changed = (event: ProjectChangedEvent) => {
  for (const listener of [...listeners]) listener(event)
}
const listProjects = vi.fn(async () => listed)

beforeEach(() => {
  listed = [PROJECT]
  listeners.clear()
  listProjects.mockClear()
  window.projectFolderApi = {
    listProjects,
    onProjectChanged: (listener: (event: ProjectChangedEvent) => void) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  } as unknown as ProjectFolderApi
  window.aiOffice = fakeAiOffice() as unknown as HomeApi
  Element.prototype.scrollTo = () => undefined
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  delete window.projectFolderApi
})

const show = () =>
  act(async () => {
    const app = createElement(ProjectApp, { projectId: 'p1' })
    root.render(createElement(LocaleProvider, { initial: 'en', children: app }))
  })
const note = () => host.querySelector('[role="status"]')?.textContent

describe('a project’s tab', () => {
  it('shows the project’s name, and the new one after a rename', async () => {
    await show()
    expect(host.querySelector('h1')?.textContent).toBe('Sports day')
    expect(note()).toBeUndefined()
    listed = [{ ...PROJECT, name: 'Spring sports day' }]
    await act(async () => changed({ projectId: 'p1', part: 'settings' }))
    expect(host.querySelector('h1')?.textContent).toBe('Spring sports day')
  })

  it('says that the folder is gone, and stops when it is found again', async () => {
    listed = [{ ...PROJECT, missing: true }]
    await show()
    expect(host.querySelector('h1')?.textContent).toBe('Sports day')
    expect(note()).toBe(projectsText('en', 'missingNote'))
    listed = [PROJECT]
    await act(async () => {
      window.dispatchEvent(new Event('focus'))
    })
    expect(note()).toBeUndefined()
  })

  it('says so when the project left the list', async () => {
    await show()
    listed = []
    await act(async () => changed({ projectId: 'p1', part: 'settings' }))
    expect(host.querySelector('h1')).toBeNull()
    expect(note()).toBe(projectTabText('en', 'settings', 'gone'))
  })

  it('does not let a late answer take the place of a newer one', async () => {
    const answers: Array<(projects: ProjectListItem[]) => void> = []
    listProjects.mockImplementation(() => new Promise((resolve) => answers.push(resolve)))
    await show()
    await act(async () => changed({ projectId: 'p1', part: 'settings' }))
    const [first, second] = answers.slice(-2)
    await act(async () => second!([{ ...PROJECT, name: 'New' }]))
    await act(async () => first!([PROJECT]))
    expect(host.querySelector('h1')?.textContent).toBe('New')
    listProjects.mockImplementation(async () => listed)
  })

  it('stops listening when it goes', async () => {
    await show()
    act(() => root.render(null))
    expect(listeners.size).toBe(0)
  })
})
