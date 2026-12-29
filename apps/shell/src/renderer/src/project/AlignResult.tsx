import type { ReactElement, Ref } from 'react'
import type { AlignedDocument } from '@genoffice/project-store/bundle-api'
import { useProjectTabText } from '../i18n/project-tab'
import { ResultLine } from './ResultLine'

/** "Aligned: 4, not aligned: 1" */
export function useResultText(): (documents: readonly AlignedDocument[]) => string {
  const tx = useProjectTabText('align')
  return (documents) => {
    const failed = documents.filter(({ refused }) => refused).length
    const done = documents.length - failed
    return failed > 0 ? tx('doneSome', { done, failed }) : tx('done', { done })
  }
}

export interface AlignResultProps {
  documents: readonly AlignedDocument[]
  heading: Ref<HTMLHeadingElement>
  onOpen: (path: string) => void
  onAgain: () => void
}

/** What the alignment did, one line for each document it was asked for */
export function AlignResult({
  documents,
  heading,
  onOpen,
  onAgain,
}: AlignResultProps): ReactElement {
  const text = useResultText()
  return (
    <section aria-labelledby="align-result">
      <h3 id="align-result" ref={heading} tabIndex={-1} className="align-result-head">
        {text(documents)}
      </h3>
      <ul className="project-frame project-rows">
        {documents.map((document) => (
          <ResultLine key={document.path} document={document} onOpen={onOpen} onAgain={onAgain} />
        ))}
      </ul>
    </section>
  )
}
