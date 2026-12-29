// The panel beside the document of wide windows: its pages, its contents or its bookmarks. It is
// wider for the last two, whose titles need the room (shell.css reads `data-wide-panel`).
import { useSyncExternalStore, type ReactNode } from 'react'
import { ChoiceGroup } from '../../../../ds'
import type { PageBookmark } from '../bookmarks'
import { BookmarkList, ContentsList, type ContentsRows, type MarksSource } from './MarksLists'

export type NavTab = 'pages' | 'contents' | 'bookmarks'

/** Which one shows, kept outside React: the document is not drawn again for it. */
export interface NavTabs {
  get(): NavTab
  set(tab: NavTab): void
  subscribe(listener: () => void): () => void
}

export function createNavTabs(): NavTabs {
  let tab: NavTab = 'pages'
  const listeners = new Set<() => void>()
  return {
    get: () => tab,
    set(next) {
      tab = next
      for (const listener of [...listeners]) listener()
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

export function PdfNavPanel({
  tabs,
  pages,
  source,
  contents,
  onEditContents,
  onMenu,
}: {
  readonly tabs: NavTabs
  /** The page previews. */
  readonly pages: ReactNode
  readonly source: MarksSource
  readonly contents: ContentsRows
  readonly onEditContents: () => void
  readonly onMenu: (mark: PageBookmark) => void
}) {
  const { t, marks } = source
  const tab = useSyncExternalStore(tabs.subscribe, tabs.get)
  const label = {
    pages: 'pdfMarksPages',
    contents: 'pdfMarksContents',
    bookmarks: 'pdfMarksBookmarks',
  } as const
  const shown: readonly NavTab[] = marks
    ? ['pages', 'contents', 'bookmarks']
    : ['pages', 'contents']
  return (
    <div className="m-pdf-nav" data-wide-panel={tab === 'pages' ? undefined : ''}>
      <div className="m-pdf-nav-tabs">
        <ChoiceGroup<NavTab>
          label={t('pdfLookGroupFind')}
          layout="row"
          value={tab}
          onChange={tabs.set}
          options={shown.map((value) => ({
            value,
            label: t(label[value]),
            testId: `pdf-nav-${value}`,
          }))}
        />
      </div>
      <div className="m-pdf-nav-body" data-tab={tab}>
        {tab === 'pages' ? (
          pages
        ) : tab === 'bookmarks' && marks ? (
          <BookmarkList source={source} marks={marks} onMenu={onMenu} />
        ) : (
          <ContentsList source={source} contents={contents} onEdit={onEditContents} />
        )}
      </div>
    </div>
  )
}
