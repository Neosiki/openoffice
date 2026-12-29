import { useRef, useState, type KeyboardEvent, type ReactElement } from 'react'
import { useProjectTabText } from '../i18n/project-tab'
import { isTickable, wholeState, type ShownDocument } from './align-ticks'
import { PlaceLine, PlainPlace } from './PlaceLine'
import { MANUAL, type SharedNames } from './place-text'
import { REFUSALS } from './refusal'
import { RefusalStep } from './RefusalStep'

export interface AlignDocumentProps {
  document: ShownDocument
  ticks: ReadonlySet<string>
  released: ReadonlySet<string>
  names: SharedNames
  aiOn: boolean
  onFlip: (key: string) => void
  onFlipDocument: (path: string) => void
  onOpen: (path: string) => void
  onAgain: () => void
  /** absent when the project's file cannot be changed */
  onKeep?: (key: string) => void
  onForgetKept?: (path: string) => void
}

/**
 * The places of one document. The tick of the document is one tab stop and its
 * places are another, with the arrow keys between them.
 */
export function AlignDocument(props: AlignDocumentProps): ReactElement {
  const { document, ticks, onOpen } = props
  const { path, name, places, near, manual, kept, refused } = document
  const tx = useProjectTabText('align')
  const texts = useProjectTabText('documents')
  const list = useRef<HTMLUListElement>(null)
  const [current, setCurrent] = useState<string | null>(null)

  const tickable = isTickable(document) && places.length > 0
  const tabStop = places.some(({ key }) => key === current) ? current : places[0]?.key
  const whole = wholeState(document, ticks)
  const picked = places.filter(({ key }) => ticks.has(key)).length
  const count = places.length

  const listKeys = (event: KeyboardEvent): void => {
    if (event.ctrlKey || event.metaKey || event.altKey) return
    const index = places.findIndex(({ key }) => key === tabStop)
    const steps: Record<string, number> = {
      ArrowDown: Math.min(index + 1, count - 1),
      ArrowUp: Math.max(index - 1, 0),
      Home: 0,
      End: count - 1,
    }
    const next = steps[event.key]
    if (next === undefined) return
    event.preventDefault()
    list.current?.querySelectorAll<HTMLElement>('input')[next]?.focus()
  }

  const openButton = (
    <button
      type="button"
      className="project-button"
      aria-label={`${texts('openDocument')}: ${name}`}
      onClick={() => onOpen(path)}
    >
      {texts('openDocument')}
    </button>
  )
  // one way to the document is enough
  const opensAbove = !!refused && REFUSALS[refused].step === 'open'

  return (
    <section className="align-document" aria-label={name}>
      <div className="align-document-head" data-row={`align:${path}`}>
        {tickable ? (
          <label>
            <input
              type="checkbox"
              data-row-main=""
              checked={whole === 'all'}
              ref={(node) => {
                if (node) node.indeterminate = whole === 'some'
              }}
              aria-label={tx('tickDocument', { name })}
              onChange={() => props.onFlipDocument(path)}
            />
            <span title={path}>{name}</span>
          </label>
        ) : (
          <span title={path}>{name}</span>
        )}
        {count > 0 && (
          <span className="align-count">
            {tickable && picked < count ? tx('picked', { picked, count }) : tx('places', { count })}
          </span>
        )}
      </div>
      {refused && (
        <div className="align-line">
          <p>{texts(REFUSALS[refused].why)}</p>
          <RefusalStep
            why={refused}
            name={name}
            onOpen={() => onOpen(path)}
            onAgain={props.onAgain}
          />
        </div>
      )}
      {tickable && document.tracked && (
        <div className="align-line">
          <p>{tx('tracked')}</p>
        </div>
      )}
      {tickable && document.open && (
        <div className="align-line">
          <p>{tx(props.aiOn ? 'openNote' : 'openNoteNoAi')}</p>
        </div>
      )}
      {count > 0 &&
        (tickable ? (
          <ul ref={list} className="project-rows" aria-label={name} onKeyDown={listKeys}>
            {places.map((shown) => (
              <PlaceLine
                key={shown.key}
                shown={shown}
                ticked={ticks.has(shown.key)}
                released={props.released.has(shown.key)}
                reachable={shown.key === tabStop}
                names={props.names}
                onFlip={props.onFlip}
                onFocus={setCurrent}
                onKeep={props.onKeep}
              />
            ))}
          </ul>
        ) : (
          <ul className="project-rows" aria-label={name}>
            {places.map(({ key, place }) => (
              <PlainPlace key={key} where={place.where}>
                <bdi>
                  {place.before}
                  <strong>{place.was}</strong>
                  {place.after}
                </bdi>
              </PlainPlace>
            ))}
          </ul>
        ))}
      {near.shown.length > 0 && (
        <div className="align-aside">
          <div className="align-line">
            <p>
              <strong>{tx('near')}</strong> {tx('nearLead')}
            </p>
            {!opensAbove && openButton}
          </div>
          <ul aria-label={tx('near')}>
            {near.shown.map((each, index) => (
              <PlainPlace key={index} where={each.where}>
                <bdi>
                  {each.before}
                  <strong>{each.text}</strong>
                  {each.after}
                </bdi>
              </PlainPlace>
            ))}
          </ul>
          {near.more > 0 && <p className="align-more">{tx('nearMore', { count: near.more })}</p>}
        </div>
      )}
      {manual.length > 0 && (
        <div className="align-aside">
          <div className="align-line">
            <p>
              <strong>{tx('manual')}</strong>
            </p>
            {!opensAbove && near.shown.length === 0 && openButton}
          </div>
          <ul aria-label={tx('manual')}>
            {manual.map((each, index) => (
              <PlainPlace key={index} where={each.where} note={tx(MANUAL[each.why])}>
                <bdi>
                  {each.before}
                  <strong>{each.was}</strong>
                  {each.after}
                </bdi>
              </PlainPlace>
            ))}
          </ul>
        </div>
      )}
      {kept > 0 && (
        <div className="align-line">
          <p>{tx('kept', { count: kept })}</p>
          {props.onForgetKept && (
            <button
              type="button"
              className="project-link"
              aria-label={`${tx('keptAgain')}: ${name}`}
              onClick={() => props.onForgetKept?.(path)}
            >
              {tx('keptAgain')}
            </button>
          )}
        </div>
      )}
    </section>
  )
}
