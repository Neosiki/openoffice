import type { ReactElement, ReactNode } from 'react'
import type { Lang, Params } from '@genoffice/i18n'
import { projectPanelText, type ProjectPanelStringKey } from '@genoffice/ui'
import { projectsText, type ProjectsStringKey } from '../i18n/strings-projects'

/** A sentence to show, kept as a key so it is translated when drawn */
export type Note =
  | { from: 'screen'; key: ProjectsStringKey; params?: Params; tone?: 'info' | 'warning' }
  | { from: 'panel'; key: ProjectPanelStringKey; params?: Params; tone?: 'info' | 'warning' }

function noteText(lang: Lang, note: Note): string {
  return note.from === 'screen'
    ? projectsText(lang, note.key, note.params)
    : projectPanelText(lang, note.key, note.params)
}

export function NoteLine({
  lang,
  note,
  className,
  children,
}: {
  lang: Lang
  note: Note
  className: string
  children?: ReactNode
}): ReactElement {
  return (
    <p className={className} role={note.tone === 'warning' ? 'alert' : 'status'}>
      <span>{noteText(lang, note)}</span>
      {children}
    </p>
  )
}
