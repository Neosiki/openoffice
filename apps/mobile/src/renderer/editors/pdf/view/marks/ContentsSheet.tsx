// [Edit contents]: the entries with a grip to move each and a menu for the rest. Every change is
// one step of the document's own undo; the file changes when the document is saved.
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Sheet } from '../../../../components/Sheet'
import { HomeActRenameIcon, HomeActTrashIcon } from '../../../../components/icons/home'
import { IconMore, IconPlus } from '../../../../components/MobileIcons'
import { ActionList, Button, IconButton, iconPx, type ActionItem } from '../../../../ds'
import {
  contentsTree,
  deeperEntry,
  endOf,
  higherEntry,
  insertBelow,
  insertByPage,
  moveEntry,
  pointEntry,
  removeEntry,
  renameEntry,
  type ContentsEntry,
} from './contentsEdit'
import {
  IconMarkDeeper,
  IconMarkGrip,
  IconMarkHigher,
  IconMarkInsert,
  IconMarkPoint,
} from './icons'
import type { MarksSource } from './MarksLists'
import type { PdfMarksEditing } from './marksChrome'
import { NameSheet, type NameQuestion } from './NameSheet'
import { useEntryDrag } from './useEntryDrag'

const NO_ENTRIES: readonly ContentsEntry[] = []

export function ContentsSheet({
  open,
  source,
  entries: known,
  want,
  editing,
  onClose,
}: {
  readonly open: boolean
  readonly source: MarksSource
  /** null while the file is read, again after each save. */
  readonly entries: readonly ContentsEntry[] | null
  readonly want: () => unknown
  readonly editing: PdfMarksEditing
  readonly onClose: () => void
}) {
  const { t, positionOf } = source
  const entries = (open && known) || NO_ENTRIES
  useEffect(() => {
    if (open) void want()
  }, [open, want])
  const [menu, setMenu] = useState<number | null>(null)
  const [question, setQuestion] = useState<NameQuestion | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const apply = (next: ContentsEntry[] | null) => next && editing.setContents(contentsTree(next))
  const { gap, gripProps } = useEntryDrag(listRef, entries, (at, to) =>
    apply(moveEntry(entries, at, to)),
  )
  /** The page behind the sheet, with a name to begin from. */
  const here = () => {
    const pageIndex = source.page()
    return { pageIndex, title: t('pdfViewPageLabel', { page: positionOf(pageIndex) + 1 }) }
  }
  // a save while the name is typed reads the entries anew: the answer goes to those
  const nowRef = useRef({ entries, apply })
  nowRef.current = { entries, apply }
  const ask = (
    title: string,
    name: string,
    change: (entries: readonly ContentsEntry[], name: string) => ContentsEntry[] | null,
  ) =>
    setQuestion({
      title,
      name,
      onName: (answer) => nowRef.current.apply(change(nowRef.current.entries, answer)),
    })
  const picked = menu === null ? undefined : entries[menu]

  const actions = (at: number): ActionItem[] => {
    const size = iconPx('m')
    const act = (id: string, label: string, icon: ActionItem['icon'], run: () => void) => ({
      id,
      label,
      icon,
      onSelect: () => {
        setMenu(null)
        run()
      },
      testId: `pdf-contents-${id}`,
    })
    const turned = (icon: ActionItem['icon']) => <span className="m-pdf-marks-turn">{icon}</span>
    const deeper = deeperEntry(entries, at)
    const higher = higherEntry(entries, at)
    return [
      act('rename', t('homeActRename'), <HomeActRenameIcon size={size} />, () =>
        ask(t('homeActRename'), entries[at]!.title, (now, name) =>
          now[at] ? renameEntry(now, at, name) : null,
        ),
      ),
      act('point', t('pdfMarksPointHere'), <IconMarkPoint size={size} />, () =>
        apply(pointEntry(entries, at, here().pageIndex)),
      ),
      {
        ...act('deeper', t('pdfMarksDeeper'), turned(<IconMarkDeeper size={size} />), () =>
          apply(deeper),
        ),
        disabled: deeper === null,
      },
      {
        ...act('higher', t('pdfMarksHigher'), turned(<IconMarkHigher size={size} />), () =>
          apply(higher),
        ),
        disabled: higher === null,
      },
      act('insert', t('pdfMarksInsertBelow'), <IconMarkInsert size={size} />, () => {
        const { pageIndex, title } = here()
        ask(t('pdfMarksInsertBelow'), title, (now, name) =>
          now[at] ? insertBelow(now, at, { title: name, pageIndex }) : null,
        )
      }),
      {
        ...act('remove', t('homeActDelete'), <HomeActTrashIcon size={size} />, () =>
          apply(removeEntry(entries, at)),
        ),
        danger: true,
      },
    ]
  }

  /** The arrow keys move an entry past its neighbour, as the grip does with a finger. */
  const step = (at: number, down: boolean) => {
    const end = endOf(entries, at)
    if (down ? end >= entries.length : at === 0) return
    apply(moveEntry(entries, at, down ? endOf(entries, end) : at - 1))
  }

  return (
    <>
      <Sheet
        open={open}
        title={t('pdfMarksEdit')}
        closeLabel={t('readersClose')}
        onClose={onClose}
        testId="pdf-contents-sheet"
      >
        <div className="m-pdf-marks-edit">
          {entries.length === 0 && (
            <p className="m-pdf-sheet-note" role="status">
              {t(known ? 'pdfViewOutlineEmpty' : 'pdfViewLoading')}
            </p>
          )}
          <div
            ref={listRef}
            className="m-pdf-marks-list"
            role="group"
            aria-label={t('pdfMarksContents')}
          >
            {entries.map((entry, i) => (
              <div
                key={i}
                className="m-pdf-marks-row"
                style={{ '--ds-row-indent': entry.depth } as CSSProperties}
                data-testid="pdf-contents-entry"
                data-depth={entry.depth}
              >
                <IconButton
                  className="m-pdf-marks-grip"
                  label={t('pdfMarksMove', { title: entry.title })}
                  icon={<IconMarkGrip size={iconPx('m')} />}
                  onKeyDown={(e) => {
                    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
                    e.preventDefault()
                    step(i, e.key === 'ArrowDown')
                  }}
                  data-testid="pdf-contents-grip"
                  {...gripProps(i)}
                />
                <button
                  type="button"
                  className="mobile-list-row ds-list-row ds-list-row-one"
                  disabled={entry.pageIndex === null || positionOf(entry.pageIndex) < 0}
                  onClick={() => source.onGoTo(entry.pageIndex!, entry.top)}
                >
                  <span className="ds-row-text">
                    <span className="ds-list-row-title">
                      <bdi>{entry.title}</bdi>
                    </span>
                  </span>
                </button>
                <IconButton
                  label={t('pdfMarksMore', { title: entry.title })}
                  icon={<IconMore size={iconPx('m')} />}
                  aria-haspopup="dialog"
                  onClick={() => setMenu(i)}
                  data-testid="pdf-contents-more"
                />
              </div>
            ))}
          </div>
          {gap && <div className="m-pdf-marks-gap" style={{ top: gap.top }} aria-hidden="true" />}
          <div className="m-pdf-marks-foot">
            <Button
              wide
              icon={<IconPlus size={iconPx('m')} />}
              disabled={!known}
              onClick={() => {
                const { pageIndex, title } = here()
                ask(t('pdfMarksAddHere'), title, (now, name) =>
                  insertByPage(now, { title: name, pageIndex }, positionOf),
                )
              }}
              data-testid="pdf-contents-add"
            >
              {t('pdfMarksAddHere')}
            </Button>
          </div>
        </div>
      </Sheet>
      <Sheet
        open={open && picked !== undefined}
        title={picked?.title ?? ''}
        closeLabel={t('cancel')}
        onClose={() => setMenu(null)}
        initialDetent="auto"
        testId="pdf-contents-menu"
      >
        {menu !== null && picked && <ActionList items={actions(menu)} />}
      </Sheet>
      <NameSheet question={question} t={t} onClose={() => setQuestion(null)} />
    </>
  )
}
