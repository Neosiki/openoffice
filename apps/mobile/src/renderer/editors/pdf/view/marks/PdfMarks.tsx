// The sheets of contents and bookmarks over the document, and what the panel beside it opens too:
// the menu of a bookmark, its name, editing the contents.
import { forwardRef, useCallback, useImperativeHandle, useMemo, useState } from 'react'
import { Sheet } from '../../../../components/Sheet'
import { HomeActRenameIcon, HomeActTrashIcon } from '../../../../components/icons/home'
import { ActionList, ChoiceGroup, iconPx } from '../../../../ds'
import type { PageBookmark } from '../bookmarks'
import { ContentsSheet } from './ContentsSheet'
import { editableContents } from './contentsEdit'
import {
  BookmarkList,
  ContentsList,
  type ContentsRows,
  type MarksSource,
  type MarksTab,
} from './MarksLists'
import { NameSheet, type NameQuestion } from './NameSheet'

export interface PdfMarksHandle {
  open(): void
  editContents(): void
  menu(mark: PageBookmark): void
}

export const PdfMarks = forwardRef<
  PdfMarksHandle,
  {
    readonly source: MarksSource
    readonly contents: ContentsRows
    /** Changing the contents belongs to edit mode, as writing on a page does. */
    readonly onEnterEdit: () => void
  }
>(function PdfMarks({ source, contents, onEnterEdit }, ref) {
  const { t, marks } = source
  const editing = marks?.editing
  const { rows } = contents
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<MarksTab>('contents')
  const [contentsOpen, setContentsOpen] = useState(false)
  const [menu, setMenu] = useState<PageBookmark | null>(null)
  const [question, setQuestion] = useState<NameQuestion | null>(null)
  const close = useCallback(() => setOpen(false), [])
  const entries = useMemo(() => rows && editableContents(rows), [rows])

  const editContents = () => {
    if (!editing || rows === null) return
    if (!entries) return editing.refuse(t('pdfMarksFixed'))
    setOpen(false)
    onEnterEdit()
    setContentsOpen(true)
  }
  useImperativeHandle(ref, () => ({
    open: () => setOpen(true),
    editContents,
    menu: setMenu,
  }))

  return (
    <>
      <Sheet
        open={open}
        title={t(marks ? 'pdfMarksTitle' : 'pdfMarksContents')}
        closeLabel={t('readersClose')}
        onClose={close}
        testId="pdf-outline-sheet"
      >
        {marks && (
          <div className="m-pdf-marks-tabs">
            <ChoiceGroup<MarksTab>
              label={t('pdfMarksTitle')}
              layout="row"
              value={tab}
              onChange={setTab}
              options={[
                { value: 'contents', label: t('pdfMarksContents'), testId: 'pdf-marks-contents' },
                {
                  value: 'bookmarks',
                  label: t('pdfMarksBookmarks'),
                  testId: 'pdf-marks-bookmarks',
                },
              ]}
            />
          </div>
        )}
        {marks && tab === 'bookmarks' ? (
          <BookmarkList source={source} marks={marks} onPicked={close} onMenu={setMenu} />
        ) : (
          <ContentsList
            source={source}
            contents={contents}
            onPicked={close}
            onEdit={editContents}
          />
        )}
      </Sheet>
      {editing && (
        <ContentsSheet
          open={contentsOpen}
          source={source}
          entries={entries}
          want={contents.want}
          editing={editing}
          onClose={() => setContentsOpen(false)}
        />
      )}
      <Sheet
        open={menu !== null}
        title={menu?.title ?? ''}
        closeLabel={t('cancel')}
        onClose={() => setMenu(null)}
        initialDetent="auto"
        testId="pdf-bookmark-menu"
      >
        {menu && editing && (
          <ActionList
            items={[
              {
                id: 'rename',
                label: t('homeActRename'),
                icon: <HomeActRenameIcon size={iconPx('m')} />,
                onSelect: () => {
                  setMenu(null)
                  setQuestion({
                    title: t('homeActRename'),
                    name: menu.title,
                    onName: (name) => name !== menu.title && editing.rename(menu, name),
                  })
                },
                testId: 'pdf-bookmark-rename',
              },
              {
                id: 'remove',
                label: t('homeActDelete'),
                icon: <HomeActTrashIcon size={iconPx('m')} />,
                danger: true,
                onSelect: () => {
                  setMenu(null)
                  editing.remove(menu)
                },
                testId: 'pdf-bookmark-remove',
              },
            ]}
          />
        )}
      </Sheet>
      <NameSheet question={question} t={t} onClose={() => setQuestion(null)} />
    </>
  )
})
