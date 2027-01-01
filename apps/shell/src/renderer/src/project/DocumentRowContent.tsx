import { useState, type ReactElement } from 'react'
import { projectFullTime, projectRelativeTime } from '@genoffice/ui'
import type { DocumentRow } from '@genoffice/project-store/bundle-api'
import { FileBadge } from '../Home'
import { useI18n } from '../locale'
import { useProjectTabText } from '../i18n/project-tab'
import { folderOf, nameOf } from './document-path'
import type { DocumentRowsProps } from './document-rows'
import { REFUSALS } from './refusal'
import { MoreButton, type MenuPoint } from './row-menu'
import { toldBy, type RowItem } from './work/made-items'
import { changedText, fromText, titleOf, useEditText, useWorkText } from './work/work-text'
import { ChangedLink, NewDocument, type WorkActions } from './work/WorkRows'

export interface RowContentProps extends Omit<DocumentRowsProps, 'work'> {
  /** null while AI is off */
  work: WorkActions | null
  row: DocumentRow
  /** the whole line: what the AI did, and sources that changed */
  item: RowItem
  /** its buttons are in the tab order: the list has its tab stop on this row */
  reachable: boolean
  menuOpen: boolean
  onMenu: (at: MenuPoint) => void
}

/** The line of a file of the folder: what it needs, what was changed in it, when it was edited */
export function RowContent(props: RowContentProps): ReactElement {
  const { row, item, role, actions, trace, sharedNames, reachable, work } = props
  const { state } = row
  const tx = useProjectTabText('documents')
  const shell = useProjectTabText('shell')
  const { lang } = useI18n()
  const workTx = useWorkText()
  const edit = useEditText()
  const told = toldBy(item)
  const stale = told === 'stale' ? item.stale! : null
  const isNew = told === 'new'
  const [deciding, setDeciding] = useState(false)
  const tabIndex = reachable ? 0 : -1
  const { setRole } = actions
  const folder = folderOf(row.path)
  const traced = trace ? (row.places[trace.id] ?? 0) : 0
  const refusal = state.kind === 'blocked' ? REFUSALS[state.why] : null
  const named = (label: string): string => `${label}: ${row.name}`

  const about = (): string | null => {
    const { byAi, changed } = row
    if (changed > 0 && byAi) {
      return byAi.left > 0 ? edit('leftAsYours', { count: byAi.left }) : byAi.summary
    }
    if (told === 'unchanged') return edit('nothingToChange')
    if (stale) {
      return stale.length === 1
        ? edit('sourceChanged', { name: nameOf(stale[0]!) })
        : edit('sourcesChanged', { count: stale.length })
    }
    const { base, from = [], how } = item.work ?? {}
    if (isNew && how === 'copy' && base) return edit('madeCopied', { name: titleOf(base) })
    return (
      (isNew ? fromText(workTx, 'made', from) : null) ??
      (row.madeFrom.length > 0 ? madeFromText(tx, row.madeFrom) : null)
    )
  }
  const sub = about()

  const button = (label: string, run: () => void, more: object = {}): ReactElement => (
    <button
      type="button"
      className="project-button"
      tabIndex={tabIndex}
      aria-label={named(label)}
      onClick={run}
      {...more}
    >
      {label}
    </button>
  )

  return (
    <>
      <div role="gridcell" className="project-row-text">
        <span className="project-row-icon">
          <FileBadge ext={row.ext} size={role === 'made' ? 28 : 20} />
        </span>
        <div className="project-row-lines">
          <div className="project-row-name" title={row.path}>
            <span>{row.name}</span>
            {folder && <span className="project-faint"> {folder}</span>}
            {trace && traced > 0 && (
              <span className="project-trace">
                {' '}
                {tx('trace', { name: trace.name, count: traced })}
              </span>
            )}
          </div>
          {sub && <div className="project-row-sub">{sub}</div>}
          {refusal && <div className="project-row-sub">{tx(refusal.why)}</div>}
          {props.moved?.has(row.path) && (
            <div className="project-row-sub">
              <span>{tx('moved')}</span>
              {setRole && (
                <button
                  type="button"
                  className="project-link"
                  tabIndex={tabIndex}
                  aria-label={named(tx('toReferenceShort'))}
                  onClick={() => setRole(row.path, 'reference')}
                >
                  {tx('toReferenceShort')}
                </button>
              )}
            </div>
          )}
          {state.kind === 'differs' && deciding && (
            <div className="project-row-sub">
              {button(tx('differsAlign'), () => actions.answerDiffers(row, 'align'))}
              {button(tx('differsKeep'), () => actions.answerDiffers(row, 'keep'))}
            </div>
          )}
        </div>
      </div>
      <div role="gridcell" className="project-row-state">
        {row.changed > 0 && state.kind !== 'changed' && (
          <ChangedLink
            row={row}
            tabIndex={tabIndex}
            onShow={() => actions.onShow({ kind: 'changes', path: row.path })}
          />
        )}
        {state.kind === 'blocked' && (
          <>
            <strong>{tx('blocked')}</strong>
            {refusal?.step === 'open' && button(tx('openDocument'), () => actions.open(row.path))}
            {refusal?.step === 'again' && button(shell('tryAgain'), actions.tryAgain)}
          </>
        )}
        {state.kind === 'old' && (
          <>
            <strong>{tx('old', { count: state.count })}</strong>
            {button(tx('showOld'), () => actions.onShow({ kind: 'align', path: row.path }))}
          </>
        )}
        {state.kind === 'differs' && (
          <>
            <strong>
              {tx('differs', {
                names: listText(
                  lang,
                  state.shared.map((id) => sharedNames.get(id) ?? id),
                ),
              })}
            </strong>
            {button(tx('differsAsk'), () => setDeciding((open) => !open), {
              'aria-expanded': deciding,
            })}
          </>
        )}
        {state.kind === 'changed' && (
          <>
            <strong>{changedText(tx, edit, row)}</strong>
            {button(tx('confirm'), () => actions.onShow({ kind: 'changes', path: row.path }))}
          </>
        )}
        {stale && (
          <>
            <button
              type="button"
              className="project-link"
              tabIndex={tabIndex}
              aria-label={named(edit('keepAsIs'))}
              onClick={() => actions.keepAsIs(row.path)}
            >
              {edit('keepAsIs')}
            </button>
            {work &&
              button(edit('reflect'), () => work.reflect(row.path), {
                'aria-disabled': work.pressed !== null,
                'aria-busy': work.pressed === row.path,
              })}
          </>
        )}
        {state.kind === 'idle' && isNew && (
          <NewDocument name={row.name} tabIndex={tabIndex} onOpen={() => actions.open(row.path)} />
        )}
        {state.kind === 'idle' && !isNew && !stale && (
          <span title={projectFullTime(state.editedAt, lang)}>{editedText(tx, state, lang)}</span>
        )}
      </div>
      <div role="gridcell" className="project-row-more">
        <MoreButton
          name={row.name}
          tabIndex={tabIndex}
          open={props.menuOpen}
          onMenu={props.onMenu}
        />
      </div>
    </>
  )
}

type DocumentsText = ReturnType<typeof useProjectTabText<'documents'>>

/** "yesterday", "Mar 1": when a document was last edited, or nothing if that is not known */
export function editedText(
  tx: DocumentsText,
  { editedAt }: { editedAt: string },
  lang: Parameters<typeof projectRelativeTime>[2],
): string {
  const when = projectRelativeTime(editedAt, Date.now(), lang)
  return when && tx('edited', { when })
}

const listText = (lang: string, names: readonly string[]): string =>
  new Intl.ListFormat(lang, { type: 'unit', style: 'short' }).format(names)

/** Materials named on a row; the rest are counted */
const NAMED_MATERIALS = 2

function madeFromText(tx: DocumentsText, names: readonly string[]): string {
  const more = names.length - NAMED_MATERIALS
  const named = names.slice(0, NAMED_MATERIALS).join(', ')
  return more > 0
    ? tx('madeFromMore', { names: named, count: more })
    : tx('madeFrom', { names: named })
}
