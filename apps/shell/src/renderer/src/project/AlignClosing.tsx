import type { ReactElement } from 'react'
import type { AlignedDocument, AlignPreview } from '@genoffice/project-store/bundle-api'
import { useProjectTabText } from '../i18n/project-tab'
import { namesText, type SharedNames } from './place-text'

export interface AlignClosingProps {
  /** what the alignment just made did; absent when there was nothing to align */
  aligned?: readonly AlignedDocument[]
  /** the documents as they were read after that */
  preview: AlignPreview
  /** what was looked for: some items only, or one document only */
  shared?: readonly string[]
  path?: string
  names: SharedNames
}

/**
 * What was looked at and what is left. It never says that everything is
 * aligned: the app looks for the ways of writing it knows, nothing else.
 */
export function AlignClosing(props: AlignClosingProps): ReactElement {
  const { aligned = [], preview, shared, path } = props
  const tx = useProjectTabText('align')
  const { documents } = preview

  const changed = aligned.filter((each) => each.changed > 0)
  const places = documents.flatMap((each) => each.places)
  const sum = (count: (document: AlignPreview['documents'][number]) => number): number =>
    documents.reduce((total, document) => total + count(document), 0)

  const isClear = places.length === 0 && aligned.every(({ left }) => left.old.length === 0)
  const noneLeft = path
    ? tx('noneLeftHere')
    : shared
      ? tx('noneLeftOf', { names: namesText(props.names, shared) })
      : tx('noneLeft')

  const remaining = (
    [
      ['remainingOld', places.filter(({ tier }) => tier === 'sure').length],
      ['remainingCheck', places.filter(({ tier }) => tier === 'check').length],
      ['remainingNear', sum(({ near }) => near.shown.length + near.more)],
      ['remainingManual', sum(({ manual }) => manual.length)],
      ['remainingKept', sum(({ kept }) => kept)],
      ['remainingUnread', preview.unread.length],
    ] as const
  ).flatMap(([key, count]) => (count > 0 ? tx(key, { count }) : []))

  return (
    <div className="align-closing">
      <p>
        {[
          changed.length > 0 &&
            tx('closing', {
              documents: changed.length,
              places: changed.reduce((total, each) => total + each.changed, 0),
            }),
          isClear && noneLeft,
          tx('notLooked'),
        ]
          .filter(Boolean)
          .join(' ')}
      </p>
      {remaining.length > 0 && <p>{tx('remaining', { list: remaining.join(', ') })}</p>}
      {preview.references > 0 && <p>{tx('references', { count: preview.references })}</p>}
    </div>
  )
}
