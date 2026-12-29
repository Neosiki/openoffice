import type { ProjectId } from '@genoffice/project-store'
import { useProjectTabText } from '../i18n/project-tab'
import { nameOf } from './document-path'
import type { ViewMessage } from './view-message'

/** Opens a document of the project in a tab, or says that it could not */
export function useOpenDocument(
  projectId: ProjectId,
  { tell, clear }: ViewMessage,
): (path: string) => void {
  const tx = useProjectTabText('documents')
  return (path) => {
    clear()
    const opened = window.projectBundleApi?.openDocument({ projectId, path })
    void Promise.resolve(opened).then(
      (done) => {
        if (done?.status !== 'ok') tell({ text: tx('openFailed', { name: nameOf(path) }) })
      },
      () => tell({ text: tx('openFailed', { name: nameOf(path) }) }),
    )
  }
}
