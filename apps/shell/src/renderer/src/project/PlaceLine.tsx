import { memo, useId, type ReactElement, type ReactNode } from 'react'
import type { PlaceWhere } from '@genoffice/project-store/bundle-api'
import { useProjectTabText } from '../i18n/project-tab'
import type { ShownPlace } from './align-ticks'
import { checkText, whereText, type SharedNames } from './place-text'

export interface ChangeTextProps {
  before: string
  was: string
  now: string
  after: string
  /** what a screen reader says between the old text and the new one */
  becomes: string
}

/** A sentence of a document with the old text struck out and the new one after it */
export function ChangeText(props: ChangeTextProps): ReactElement {
  return (
    // a document may be written in the other direction than the screen
    <bdi>
      {props.before}
      <del>{props.was}</del> <span className="project-said">{props.becomes}</span>
      <ins>{props.now}</ins>
      {props.after}
    </bdi>
  )
}

/** A place that is only looked at: where it is, its sentence and a note below it */
export function PlainPlace({
  where,
  note,
  row,
  end,
  children,
}: {
  where: PlaceWhere
  note?: string
  /** names the row for the focus */
  row?: string
  /** what can be done about it */
  end?: ReactNode
  children: ReactNode
}): ReactElement {
  const tx = useProjectTabText('align')
  return (
    <li className="align-place" data-row={row}>
      <div className="align-place-text">
        <bdi className="align-where">{whereText(tx, where)}</bdi>
        <div className="align-sentence">
          {children}
          {note && <span className="align-note">{note}</span>}
        </div>
      </div>
      {end}
    </li>
  )
}

export interface PlaceLineProps {
  shown: ShownPlace
  ticked: boolean
  /** lost its tick to a place it cannot be changed together with */
  released: boolean
  /** the list has its tab stop on this row */
  reachable: boolean
  names: SharedNames
  onFlip: (key: string) => void
  onFocus: (key: string) => void
  /** absent when it cannot be remembered */
  onKeep?: (key: string) => void
}

/** One place to align, with its tick. There can be hundreds: only the row that changed is drawn anew */
export const PlaceLine = memo(function PlaceLine(props: PlaceLineProps): ReactElement {
  const { shown, onKeep } = props
  const { key, place } = shown
  const tx = useProjectTabText('align')
  const id = useId()
  const where = whereText(tx, place.where)
  const why = checkText(tx, place, props.names)
  return (
    <li className="align-place" data-row={`place:${key}`}>
      <label>
        <input
          type="checkbox"
          data-row-main=""
          checked={props.ticked}
          tabIndex={props.reachable ? 0 : -1}
          aria-labelledby={`${id}-where ${id}-text`}
          aria-describedby={`${id}-why`}
          onChange={() => props.onFlip(key)}
          onFocus={() => props.onFocus(key)}
        />
        <span className="align-place-text">
          <bdi id={`${id}-where`} className="align-where">
            {where}
          </bdi>
          <span className="align-sentence">
            <span id={`${id}-text`}>
              <ChangeText {...place} becomes={tx('becomes')} />
            </span>
            <span id={`${id}-why`}>
              {why && <span className="align-note">{why}</span>}
              {props.released && <span className="align-note">{tx('released')}</span>}
            </span>
          </span>
        </span>
      </label>
      {place.tier === 'check' && onKeep && (
        <button
          type="button"
          className="project-link"
          tabIndex={props.reachable ? 0 : -1}
          aria-label={`${tx('keep')}: ${where}, ${place.was}`}
          onClick={() => onKeep(key)}
        >
          {tx('keep')}
        </button>
      )}
    </li>
  )
})
