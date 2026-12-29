import type { ReactElement } from 'react'
import type { ProjectListItem } from '@genoffice/project-store'
import { useProjectTabText } from '../i18n/project-tab'
import type { ShowView } from './views'

/** The project's name, where its folder is, and the way to its settings */
export function ProjectHead({
  project,
  onShow,
}: {
  project: ProjectListItem
  onShow: ShowView
}): ReactElement {
  const tx = useProjectTabText('shell')
  return (
    <header className="project-head">
      <h1>{project.name}</h1>
      <span className="project-path" dir="ltr">
        {project.path}
      </span>
      <button type="button" className="project-button" onClick={() => onShow({ kind: 'settings' })}>
        {tx('settings')}
      </button>
    </header>
  )
}
