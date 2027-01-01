// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { defaultAiSettings } from '@genoffice/ai-provider'
import { Home, formatModified } from '../src/renderer/src/Home'
import { LocaleProvider } from '../src/renderer/src/locale'
import { sortByModified } from '../src/renderer/src/file-sort'
import type { SubscriptionConnection } from '../src/renderer/src/subscription-client'
import type { FolderListing, FolderRoot, RecentEntry } from '../src/shared/home-api'

const JUNE = Date.UTC(2026, 5, 18, 10, 0)
const DEC = Date.UTC(2026, 11, 2, 10, 0)
const YESTERDAY = Date.UTC(2026, 11, 30, 1, 0)
const TODAY = Date.UTC(2026, 11, 31, 3, 14)

function entry(name: string, mtimeMs: number, extra: Partial<RecentEntry> = {}): RecentEntry {
  const ext = name.slice(name.lastIndexOf('.') + 1)
  return {
    path: `/fixtures/${name}`,
    name,
    ext,
    mtimeMs,
    sizeBytes: 1024,
    starred: false,
    ...extra,
  }
}

const ROOT: FolderRoot = {
  path: '/root',
  name: 'root',
  usable: true,
  readable: true,
  removable: false,
}

let root: Root
let container: HTMLDivElement
let connection: SubscriptionConnection
let recentEntries: RecentEntry[]
let listing: FolderListing

beforeEach(async () => {
  recentEntries = []
  listing = { dir: ROOT.path, folders: [], files: [] }
  HTMLElement.prototype.scrollTo = vi.fn()
  class NoopIntersectionObserver {
    root = null
    rootMargin = ''
    thresholds = []
    observe() {}
    unobserve() {}
    disconnect() {}
    takeRecords() {
      return []
    }
  }
  vi.stubGlobal('IntersectionObserver', NoopIntersectionObserver)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal(
    'fetch',
    vi.fn(() => {
      throw new Error('No network in file sort tests')
    }),
  )
  const known: Record<string, unknown> = {
    folderRoots: async () => [ROOT],
    onFolderChanged: () => () => {},
    listFolder: vi.fn(async (dir: string) =>
      dir === ROOT.path ? listing : { dir, folders: [], files: [] },
    ),
    recents: vi.fn(async (query: { offset?: number; limit?: number } = {}) => {
      const offset = query.offset ?? 0
      const limit = query.limit ?? 50
      return {
        entries: limit === 0 ? [] : recentEntries.slice(offset, offset + limit),
        total: recentEntries.length,
        totalAll: recentEntries.length,
      }
    }),
    recentFileSettings: async () => ({ showOnHome: true, record: true }),
    onRecentFilesChanged: () => () => {},
    starred: vi.fn(async () => ({ entries: [], total: 0, totalAll: 0 })),
    starredGroups: async () => [],
    accountStatus: async () => ({ loggedIn: false }),
    onOpenSettings: () => () => {},
    onAccountLogin: () => () => {},
    kbList: async () => [],
    aiGetSettings: async () => defaultAiSettings(),
    onAiSettingsChanged: () => () => {},
  }
  window.aiOffice = new Proxy(known, {
    get: (target, name: string) =>
      target[name] ?? (name.startsWith('on') ? () => () => undefined : async () => null),
  }) as unknown as Window['aiOffice']
  connection = {
    statuses: {
      'claude-code': { provider: 'claude-code', state: 'not-installed', meteredAccepted: false },
      codex: { provider: 'codex', state: 'not-installed', meteredAccepted: false },
    },
    busy: false,
    failed: {},
    codexImageAvailable: false,
    install: vi.fn(),
    update: vi.fn(),
    cancelLogin: vi.fn(),
    login: vi.fn(),
    switchAccount: vi.fn(),
    logout: vi.fn(),
    recheck: vi.fn(),
    refresh: vi.fn(),
    acceptMetered: vi.fn(async () => undefined),
    openInstallHelp: vi.fn(),
  } as unknown as SubscriptionConnection
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

async function mountHome(): Promise<void> {
  await act(async () =>
    root.render(
      createElement(LocaleProvider, {
        initial: 'en',
        children: createElement(Home, {
          connection,
          aiSettings: defaultAiSettings(),
          noticeDue: false,
          onNoticeAcknowledge: vi.fn(),
        }),
      }),
    ),
  )
}

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

async function waitFor<T>(read: () => T | null | undefined, timeoutMs = 4000): Promise<T> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const found = read()
    if (found) return found
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10))
    })
  }
  throw new Error('Timed out waiting for the home list')
}

function rowNames(): string[] {
  return [...container.querySelectorAll('.recent-list .recent-row .recent-name')].map(
    (row) => row.textContent ?? '',
  )
}

function sortArrow(): SVGElement {
  return container.querySelector<SVGElement>('.cloud-col-sort-btn svg')!
}

async function toggleSortMenu(): Promise<void> {
  const header = container.querySelector<HTMLButtonElement>('.cloud-col-sort-btn')
  expect(header).toBeTruthy()
  await act(async () => header!.click())
}

/** the menu's items top to bottom, the checked one marked */
async function sortMenu(): Promise<string[]> {
  await toggleSortMenu()
  const items = [...container.querySelectorAll<HTMLElement>('.cloud-sort-menu button')].map(
    (item) => `${item.getAttribute('aria-checked') === 'true' ? '* ' : ''}${item.textContent}`,
  )
  await toggleSortMenu()
  return items
}

async function chooseSort(
  label: 'Last opened' | 'Default order' | 'Recent' | 'Oldest',
): Promise<void> {
  await toggleSortMenu()
  const option = [...container.querySelectorAll<HTMLButtonElement>('.cloud-sort-menu button')].find(
    (button) => button.textContent === label,
  )
  expect(option).toBeTruthy()
  await act(async () => option!.click())
}

describe('sortByModified', () => {
  it('sorts newest first for recent and oldest first for oldest, keeping missing entries last', () => {
    const rows = [
      entry('june.docx', JUNE),
      entry('gone.docx', 0, { missing: true }),
      entry('today.docx', TODAY),
      entry('dec.docx', DEC),
    ]
    expect(sortByModified(rows, 'recent').map((r) => r.name)).toEqual([
      'today.docx',
      'dec.docx',
      'june.docx',
      'gone.docx',
    ])
    expect(sortByModified(rows, 'oldest').map((r) => r.name)).toEqual([
      'june.docx',
      'dec.docx',
      'today.docx',
      'gone.docx',
    ])
  })

  it('leaves the rows as they came until an order is picked', () => {
    const rows = [
      entry('june.docx', JUNE),
      entry('gone.docx', 0, { missing: true }),
      entry('today.docx', TODAY),
    ]
    expect(sortByModified(rows, null)).toEqual(rows)
  })
})

describe('home modified-date sort', () => {
  it('keeps Recents in last-opened order until a sort is picked, then orders by modified time', async () => {
    // recents arrive in last-opened order, which need not follow the modified dates
    recentEntries = [
      entry('june.docx', JUNE),
      entry('dec.docx', DEC),
      entry('today.docx', TODAY),
      entry('yesterday.docx', YESTERDAY),
    ]
    await mountHome()
    await waitFor(() => (rowNames().length === 4 ? true : null))
    const lastOpened = ['june.docx', 'dec.docx', 'today.docx', 'yesterday.docx']
    expect(rowNames()).toEqual(lastOpened)
    // the header claims no direction the rows do not follow
    expect(sortArrow().style.visibility).toBe('hidden')
    expect(await sortMenu()).toEqual(['* Last opened', 'Recent', 'Oldest'])

    await chooseSort('Recent')
    expect(rowNames()).toEqual(['today.docx', 'yesterday.docx', 'dec.docx', 'june.docx'])
    expect(await sortMenu()).toEqual(['Last opened', '* Recent', 'Oldest'])
    expect(sortArrow().style.visibility).toBe('')

    await chooseSort('Oldest')
    expect(rowNames()).toEqual(['june.docx', 'dec.docx', 'yesterday.docx', 'today.docx'])

    // the checked one again changes nothing
    await chooseSort('Oldest')
    expect(rowNames()).toEqual(['june.docx', 'dec.docx', 'yesterday.docx', 'today.docx'])

    await chooseSort('Last opened')
    expect(rowNames()).toEqual(lastOpened)
    expect(sortArrow().style.visibility).toBe('hidden')
  })

  it('steps Quick Look through the rows in the order they are shown', async () => {
    recentEntries = [entry('june.docx', JUNE), entry('today.docx', TODAY), entry('dec.docx', DEC)]
    const preview = vi.fn(async (_path: string) => null)
    vi.stubGlobal('aiOfficeQuickLookHome', { preview })
    await mountHome()
    await waitFor(() => (rowNames().length === 3 ? true : null))
    await chooseSort('Recent')
    const press = (key: string) =>
      act(async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
      })
    await act(async () => container.querySelector<HTMLElement>('.recent-item')!.focus())
    await press(' ')
    await press('ArrowDown')
    await press('ArrowDown')
    expect(preview.mock.calls.map(([path]) => path)).toEqual([
      '/fixtures/today.docx',
      '/fixtures/dec.docx',
      '/fixtures/june.docx',
    ])
  })

  it('loads every page before ordering the modified dates', async () => {
    const older = Array.from({ length: 50 }, (_, i) =>
      entry(`old-${String(i).padStart(2, '0')}.docx`, JUNE + i * 1000),
    )
    // the newest file sits on the second page of the last-opened order
    recentEntries = [...older, entry('newest.docx', TODAY)]
    await mountHome()
    await waitFor(() => (rowNames().length === 50 ? true : null))
    // nothing picked yet: the tail page waits for the scroll as before
    expect(rowNames()[0]).toBe('old-00.docx')
    await chooseSort('Recent')
    await waitFor(() => (rowNames().length === 51 ? true : null), 1500)
    expect(rowNames()[0]).toBe('newest.docx')
    expect(rowNames()[1]).toBe('old-49.docx')
    expect(rowNames()[50]).toBe('old-00.docx')
  })

  it('asks for the tail page again when a refresh made the first answer stale', async () => {
    const older = Array.from({ length: 50 }, (_, i) => entry(`old-${i}.docx`, JUNE + i * 1000))
    recentEntries = [...older, entry('newest.docx', TODAY)]
    await mountHome()
    await waitFor(() => (rowNames().length === 50 ? true : null))
    const recents = vi.mocked(window.aiOffice.recents)
    const answer = recents.getMockImplementation()!
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    let tailAsks = 0
    recents.mockImplementation(async (query) => {
      if (query?.offset === 50 && ++tailAsks === 1) await held
      return answer(query)
    })
    await chooseSort('Recent')
    expect(tailAsks).toBe(1)
    // the window gets focus while a slow drive still answers: the list reloads under it
    await act(async () => {
      window.dispatchEvent(new Event('focus'))
    })
    await act(async () => release())
    await waitFor(() => (rowNames().length === 51 ? true : null), 1500)
    expect(rowNames()[0]).toBe('newest.docx')
    // complete: no further asks
    expect(tailAsks).toBe(2)
  })

  it('orders sub-folders and files in the folder view, each group by modified time', async () => {
    listing = {
      dir: ROOT.path,
      folders: [
        { path: '/root/alpha', name: 'alpha', mtimeMs: JUNE, hasSubfolders: false },
        { path: '/root/zeta', name: 'zeta', mtimeMs: TODAY, hasSubfolders: false },
      ],
      files: [entry('new.docx', TODAY - 1000), entry('old.xlsx', JUNE + 1000)],
    }
    await mountHome()
    const treeRow = await waitFor(() => container.querySelector<HTMLElement>('.tree-row'))
    await act(async () => treeRow.click())
    await waitFor(() => (container.querySelector('.folder-item') ? true : null))
    // as listed: folders by name, files newest first
    expect(rowNames()).toEqual(['alpha', 'zeta', 'new.docx', 'old.xlsx'])

    await chooseSort('Recent')
    expect(rowNames()).toEqual(['zeta', 'alpha', 'new.docx', 'old.xlsx'])

    await chooseSort('Oldest')
    expect(rowNames()).toEqual(['alpha', 'zeta', 'old.xlsx', 'new.docx'])

    await chooseSort('Default order')
    expect(rowNames()).toEqual(['alpha', 'zeta', 'new.docx', 'old.xlsx'])
    expect(await sortMenu()).toEqual(['* Default order', 'Recent', 'Oldest'])
  })

  it('shows Starred as newest first from the start, and leaves Recents alone', async () => {
    recentEntries = [entry('june.docx', JUNE), entry('today.docx', TODAY)]
    const starred = [entry('today.docx', TODAY), entry('dec.docx', DEC), entry('june.docx', JUNE)]
    vi.mocked(window.aiOffice.starred).mockImplementation(async (query) => ({
      entries: query?.limit === 0 ? [] : starred,
      total: starred.length,
      totalAll: starred.length,
    }))
    await mountHome()
    await waitFor(() => (rowNames().length === 2 ? true : null))
    const nav = (label: string) =>
      act(async () =>
        [...container.querySelectorAll<HTMLButtonElement>('.nav-item')]
          .find((item) => item.textContent?.startsWith(label))!
          .click(),
      )
    await nav('Starred')
    await waitFor(() => (rowNames().length === 3 ? true : null))
    expect(rowNames()).toEqual(['today.docx', 'dec.docx', 'june.docx'])
    expect(sortArrow().style.visibility).toBe('')
    expect(await sortMenu()).toEqual(['* Recent', 'Oldest'])

    // the checked one again is no pick: Recents keeps its last-opened order
    await chooseSort('Recent')
    await nav('Recent')
    await waitFor(() => (rowNames().length === 2 ? true : null))
    expect(rowNames()).toEqual(['june.docx', 'today.docx'])
  })
})

describe('formatModified', () => {
  const words = { today: 'Today', yesterday: 'Yesterday' } as Record<string, string>
  const show = (at: Date, now: Date, dateLocale = 'en-US') =>
    formatModified(at.getTime(), { t: (key) => words[key] ?? key, dateLocale }, now)
  const newYear = new Date(2027, 0, 1, 0, 30)

  it('adds the year only to a date outside this year', () => {
    const now = new Date(2026, 11, 31, 18, 0)
    expect(show(new Date(2026, 5, 18), now)).toBe('Jun 18')
    expect(show(new Date(2026, 0, 1), now)).toBe('Jan 1')
    expect(show(new Date(2025, 11, 31, 23, 59), now)).toBe('Dec 31, 2025')
  })

  it('counts days, not years, across New Year', () => {
    expect(show(new Date(2027, 0, 1, 0, 5), newYear)).toMatch(/^Today · /)
    expect(show(new Date(2026, 11, 31, 23, 59), newYear)).toBe('Yesterday')
    expect(show(new Date(2026, 11, 30, 23, 59), newYear)).toBe('Dec 30, 2026')
  })

  it('shows a date ahead of the clock as that date, not as today', () => {
    const now = new Date(2026, 11, 31, 18, 0)
    expect(show(new Date(2026, 11, 31, 23, 0), now)).toMatch(/^Today · /)
    expect(show(new Date(2027, 0, 1, 9, 0), now)).toBe('Jan 1, 2027')
    expect(show(new Date(2026, 11, 31, 9, 0), new Date(2026, 11, 30, 9, 0))).toBe('Dec 31')
  })

  it.each([
    ['ko-KR', '2025년 12월 2일'],
    ['ja-JP', '2025年12月2日'],
    ['de-DE', '2. Dez. 2025'],
    ['th-TH', '2 ธ.ค. 2568'],
  ])('writes the year the way %s does', (locale, expected) => {
    expect(show(new Date(2025, 11, 2), new Date(2026, 11, 31), locale)).toBe(expected)
  })
})
