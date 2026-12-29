import { useId, useRef, useState, type FormEvent, type ReactElement, type ReactNode } from 'react'
import type { ProjectId } from '@genoffice/project-store'
import type {
  BundleDone,
  BundleSnapshot,
  SaveSharedResult,
  SharedLinkView,
  SharedRow,
} from '@genoffice/project-store/bundle-api'
import { IconPlus } from '@genoffice/ui/icons'
import type { Lang } from '@genoffice/i18n'
import { useProjectTabText, type ProjectTabTextOf } from '../i18n/project-tab'
import type { ProjectTabKeys } from '../i18n/project-tab/types'
import { useI18n } from '../locale'
import { nameOf } from './document-path'
import { doneText } from './done-text'
import { currencyOf, formatValue } from './format-value'
import { SharedEditor, ValueField, invalidKey, type InvalidField } from './SharedEditor'
import type { ShowView } from './views'

/** With fewer documents there is nothing to keep in line */
const ENOUGH = 2

export interface SharedSectionProps {
  projectId: ProjectId
  snapshot: BundleSnapshot
  /** the project's file cannot be written: nothing here offers to change it */
  readOnly: boolean
  aiOn: boolean
  /** the item whose places the document rows tell */
  traced: string | null
  onTrace: (id: string | null) => void
  onShow: ShowView
  reload: () => Promise<void>
  /** does it, says on screen why it did not work, reads the project again; whether it worked */
  act: (call: () => Promise<BundleDone> | undefined) => Promise<boolean>
}

type Saved = Extract<SaveSharedResult, { status: 'ok' }>

/** The values several documents share: what they are, where they are written, what is still old */
export function SharedSection(props: SharedSectionProps): ReactElement {
  const { projectId, snapshot, readOnly, onShow, act } = props
  const { shared, suggestionCount } = snapshot
  const tx = useProjectTabText('shared')
  /** an item's id, or `new` */
  const [editing, setEditing] = useState<string | null>(null)
  const [sameAs, setSameAs] = useState<{ id: string; names: string[] } | null>(null)

  const edit = (id: string | null): void => {
    setEditing(id)
    if (id) setSameAs(null)
  }

  const saved = async ({ id, sameAs: names, toAlign }: Saved): Promise<void> => {
    setSameAs(names.length > 0 ? { id, names } : null)
    if (toAlign > 0) onShow({ kind: 'align', shared: [id] })
    // the row shows the new value before its editor goes
    await props.reload()
    setEditing(null)
  }

  const editor = {
    projectId,
    defaultCurrency: snapshot.defaultCurrency,
    aiOn: props.aiOn,
    onSaved: saved,
    onClose: () => edit(null),
  }

  const pickTwo = snapshot.made.length < ENOUGH
  return (
    <section className="project-section" aria-labelledby="project-shared">
      <div className="project-section-head">
        <h2 id="project-shared">{tx('title')}</h2>
        <p>{tx('lead')}</p>
      </div>
      <div className="project-frame">
        {pickTwo && (
          <div className="project-line-offer">
            <p>{tx('pickTwo')}</p>
            {!readOnly && (
              <button
                type="button"
                className="project-button"
                onClick={() => onShow({ kind: 'pick' })}
              >
                {tx('pickDocuments')}
              </button>
            )}
          </div>
        )}
        {suggestionCount > 0 && !readOnly && (
          <div className="project-line-offer">
            <p>{tx('suggestions', { count: suggestionCount })}</p>
            <button
              type="button"
              className="project-button"
              onClick={() => onShow({ kind: 'suggest' })}
            >
              {tx('showSuggestions')}
            </button>
          </div>
        )}
        {shared.length > 0 && (
          <ul className="project-rows" aria-labelledby="project-shared">
            {shared.map((row) => (
              <li key={row.id} data-row={`shared:${row.id}`}>
                <SharedLine
                  {...props}
                  row={row}
                  editing={editing === row.id}
                  onEdit={() => edit(editing === row.id ? null : row.id)}
                />
                {sameAs?.id === row.id && (
                  <p className="project-shared-note" role="status">
                    {tx('sameAs', { names: sameAs.names.join(', ') })}
                  </p>
                )}
                {editing === row.id && !readOnly && (
                  <SharedEditor
                    {...editor}
                    row={row}
                    onRemove={async () => {
                      const done = await act(() =>
                        window.projectBundleApi?.removeShared({ projectId, id: row.id }),
                      )
                      if (done) edit(null)
                      return done
                    }}
                  />
                )}
              </li>
            ))}
          </ul>
        )}
        {!readOnly && (
          <div data-row="shared:new">
            {editing === 'new' ? (
              <SharedEditor {...editor} />
            ) : (
              <button
                type="button"
                className="project-add"
                data-row-main=""
                onClick={() => edit('new')}
              >
                <IconPlus />
                {tx('add')}
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  )
}

interface SharedLineProps extends SharedSectionProps {
  row: SharedRow
  editing: boolean
  onEdit: () => void
}

function SharedLine(props: SharedLineProps): ReactElement {
  const { row, snapshot, readOnly, aiOn, onShow, projectId, act } = props
  const tx = useProjectTabText('shared')
  const { lang } = useI18n()
  const value = formatValue(row.kind, row, lang)
  const written = tx('written', { documents: row.documents, places: row.places })
  const tracing = props.traced === row.id
  const { link } = row
  // a value nobody has read the documents for yet is not "in no document"
  const asksWas = row.nowhere && !snapshot.counting && !readOnly && snapshot.made.length > 0
  return (
    <>
      <div className="project-shared">
        <span className="project-shared-name">{row.name}</span>
        <span className="project-shared-value">
          <strong>{value}</strong>
          {row.short && (
            <span className="project-faint"> {tx('shortForm', { short: row.short })}</span>
          )}
        </span>
        {row.checkPlaces > 0 && (
          <span className="project-faint">{tx('check', { count: row.checkPlaces })}</span>
        )}
        {row.oldPlaces > 0 && (
          <span className="project-shared-old">
            <strong>{tx('old', { count: row.oldPlaces })}</strong>
            <button
              type="button"
              className="project-button"
              aria-label={`${tx('showOld')}: ${row.name}`}
              onClick={() => onShow({ kind: 'align', shared: [row.id] })}
            >
              {tx('showOld')}
            </button>
          </span>
        )}
        <span className="project-shared-end">
          {row.places > 0 ? (
            <button
              type="button"
              className="project-written"
              aria-pressed={tracing}
              aria-label={tx('writtenAria', { name: row.name, written })}
              onClick={() => props.onTrace(tracing ? null : row.id)}
            >
              {written}
            </button>
          ) : (
            <span className="project-written">
              {tx(snapshot.counting ? 'counting' : 'notWritten')}
            </span>
          )}
          {!readOnly && (
            <button
              type="button"
              className="project-link"
              data-row-main=""
              aria-expanded={props.editing}
              aria-label={`${tx('edit')}: ${row.name}`}
              onClick={props.onEdit}
            >
              {tx('edit')}
            </button>
          )}
        </span>
      </div>
      {link && (
        <LinkNote row={row} link={link}>
          {!readOnly && link.changed && (
            <button
              type="button"
              className="project-button"
              aria-label={`${tx('acceptLinked')}: ${row.name}`}
              onClick={() =>
                void act(() =>
                  window.projectBundleApi?.acceptLinked({ projectId, id: row.id }),
                ).then((done) => {
                  if (done) onShow({ kind: 'align', shared: [row.id] })
                })
              }
            >
              {tx('acceptLinked')}
            </button>
          )}
          {!readOnly && (
            <button
              type="button"
              className="project-link"
              aria-label={`${tx('unlink')}: ${row.name}`}
              onClick={() =>
                void act(() => window.projectBundleApi?.unlinkShared({ projectId, id: row.id }))
              }
            >
              {tx('unlink')}
            </button>
          )}
        </LinkNote>
      )}
      {aiOn && row.heldBack && (
        <p className="project-shared-note">
          {tx('heldBack', { document: nameOf(row.heldBack.path) })}
        </p>
      )}
      {aiOn && !row.heldBack && !row.ai && <p className="project-shared-note">{tx('notSent')}</p>}
      {asksWas && !props.editing && <WasQuestion {...props} />}
    </>
  )
}

const LINK_LOST: Record<Exclude<SharedLinkView['status'], 'ok'>, ProjectTabKeys['shared']> = {
  lost: 'linkLost',
  empty: 'linkEmpty',
  'not-a-number': 'linkNotANumber',
  missing: 'linkMissing',
}

/** The workbook cell a value came from, and how the two stand to each other now */
function LinkNote({
  row,
  link,
  children,
}: {
  row: SharedRow
  link: SharedLinkView
  children: ReactNode
}): ReactElement {
  const tx = useProjectTabText('shared')
  const { lang } = useI18n()
  return (
    <div className="project-shared-note">
      <span title={link.path}>{linkText(tx, row, link, lang)}</span>
      {children}
    </div>
  )
}

function linkText(
  tx: ProjectTabTextOf<'shared'>,
  row: SharedRow,
  link: SharedLinkView,
  lang: Lang,
): string {
  const params = { file: nameOf(link.path), label: link.label }
  if (link.status !== 'ok') return tx(LINK_LOST[link.status], params)
  if (link.changed) {
    const to = formatValue(row.kind, { ...row, value: link.changed.to }, lang)
    return tx('linkChanged', { ...params, to })
  }
  return tx(link.differs ? 'linkDiffers' : 'linkOk', params)
}

/** Asks what the documents hold now, for a value that is in none of them */
function WasQuestion({
  row,
  projectId,
  onShow,
  reload,
}: Pick<SharedLineProps, 'row' | 'projectId' | 'onShow' | 'reload'>): ReactElement {
  const tx = useProjectTabText('shared')
  const shell = useProjectTabText('shell')
  const id = useId()
  const [raw, setRaw] = useState('')
  const [currency, setCurrency] = useState(currencyOf(row))
  const [invalid, setInvalid] = useState<InvalidField | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const busy = useRef(false)

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault()
    if (busy.current) return
    busy.current = true
    setInvalid(null)
    setProblem(null)
    try {
      const result = await window.projectBundleApi?.setWas({
        projectId,
        id: row.id,
        raw,
        ...(row.kind === 'amount' && { currency }),
      })
      if (result?.status === 'invalid') {
        setInvalid(result.field)
        setProblem(tx(invalidKey(result.field, row.kind)))
      } else if (result?.status !== 'ok') setProblem(doneText(shell, result?.status))
      else {
        if (result.nowhere) setProblem(tx('stillNowhere'))
        if (result.toAlign > 0) onShow({ kind: 'align', shared: [row.id] })
        await reload()
      }
    } catch {
      setProblem(shell('failed'))
    }
    busy.current = false
  }

  return (
    <form className="project-was" noValidate onSubmit={(event) => void submit(event)}>
      <p>{tx('nowhere')}</p>
      <div className="project-field-line">
        <ValueField
          label={tx('nowhereAria', { name: row.name })}
          kind={row.kind}
          raw={raw}
          onRaw={setRaw}
          currency={currency}
          onCurrency={setCurrency}
          invalid={invalid}
          describedBy={`${id}-problem`}
        />
        <button type="submit" className="project-button">
          {tx('setWas')}
        </button>
      </div>
      {problem && (
        <p id={`${id}-problem`} className="project-field-error" role="alert">
          {problem}
        </p>
      )}
    </form>
  )
}
