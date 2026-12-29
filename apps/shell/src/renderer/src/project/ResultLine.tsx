import type { ReactElement } from 'react'
import type { AlignedDocument } from '@genoffice/project-store/bundle-api'
import { useProjectTabText } from '../i18n/project-tab'
import { nameOf } from './document-path'
import { leftText } from './place-text'
import { REFUSALS } from './refusal'
import { RefusalStep } from './RefusalStep'

export interface ResultLineProps {
  document: AlignedDocument
  onOpen: (path: string) => void
  onAgain: () => void
}

/** What an alignment did to one document, or why it did nothing to it */
export function ResultLine({ document, onOpen, onAgain }: ResultLineProps): ReactElement {
  const { path, changed, refused, reopen, left } = document
  const tx = useProjectTabText('align')
  const documents = useProjectTabText('documents')
  const name = nameOf(path)
  // its places come again below: there is nothing to do about it here
  const isFoundAgain = refused === 'changed-since'
  return (
    <li className="align-result">
      <div className="align-result-text">
        <strong title={path}>{name}</strong>
        {refused && <p>{isFoundAgain ? tx('changedSince') : documents(REFUSALS[refused].why)}</p>}
        {reopen === 'stuck' && <p>{tx('stuck')}</p>}
        {left.old.length > 0 && <p>{leftText(tx, left.old)}</p>}
      </div>
      <span className="align-result-state">
        {refused ? tx('notAligned') : tx('changed', { count: changed })}
      </span>
      {refused && !isFoundAgain && (
        <RefusalStep why={refused} name={name} onOpen={() => onOpen(path)} onAgain={onAgain} />
      )}
    </li>
  )
}
