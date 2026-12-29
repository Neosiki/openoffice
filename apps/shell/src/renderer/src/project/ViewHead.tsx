import { useEffect, useRef, type ReactElement } from 'react'
import { IconChevronLeft } from '@genoffice/ui/icons'
import { useProjectTabText } from '../i18n/project-tab'

export interface ViewHeadProps {
  title: string
  /** without it there is no ‹: the view has its own way out */
  onBack?: () => void
  /** the view opened by itself, so the focus stays where the person has it */
  quiet?: boolean
}

/** The first line of a view that took the place of the documents: ‹ and its title, which takes the focus */
export function ViewHead({ title, onBack, quiet = false }: ViewHeadProps): ReactElement {
  const tx = useProjectTabText('shell')
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (!quiet) heading.current?.focus()
  }, [quiet])
  return (
    <div className="project-view-head">
      {onBack && (
        <button
          type="button"
          className="project-icon-button project-back"
          aria-label={tx('back')}
          title={tx('back')}
          onClick={onBack}
        >
          <IconChevronLeft />
        </button>
      )}
      <h2 ref={heading} tabIndex={-1}>
        {title}
      </h2>
    </div>
  )
}
