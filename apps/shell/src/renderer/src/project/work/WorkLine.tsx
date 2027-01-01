import { useState, type ReactElement } from 'react'
import type { ProjectId } from '@genoffice/project-store'
import type { WorkSnapshot } from '@genoffice/project-store/work-api'
import { IconChevronRight } from '@genoffice/ui/icons'
import { useProjectTabText } from '../../i18n/project-tab'
import type { AppLine } from '../../kb-ask-project'
import { useI18n } from '../../locale'
import { nameOf } from '../document-path'
import type { ShowView } from '../views'
import { lineText } from './line-text'
import { usePanelText } from './work-text'
import './panel.css'

export interface WorkLineProps {
  projectId: ProjectId
  line: AppLine
  work: WorkSnapshot | null
  onShow: ShowView
}

/** What the app says in the conversation about documents handed over: no answer of an AI */
export function WorkLine({ projectId, line, work, onShow }: WorkLineProps): ReactElement {
  const { lang } = useI18n()
  const tx = usePanelText()
  const documents = useProjectTabText('documents')
  const [problem, setProblem] = useState<string | null>(null)
  const { note } = line
  const text = lineText(lang, line)

  /** It may have another name since, which the app knows as long as nobody opened it */
  const pathNow = (id: string, written: string): string => {
    const state = work?.documents.find((each) => each.id === id)?.state
    return state?.kind === 'done' ? state.path : written
  }

  const open = async (path: string): Promise<void> => {
    setProblem(null)
    let status: string | undefined
    try {
      status = (await window.projectBundleApi?.openDocument({ projectId, path }))?.status
    } catch {
      // said below
    }
    if (status === 'ok') return
    const name = nameOf(path)
    setProblem(status === 'missing' ? tx('lineGone', { name }) : documents('openFailed', { name }))
  }

  const act = ((): (() => void) | null => {
    switch (note?.note) {
      case 'made':
        return () => void open(pathNow(note.id, note.path))
      case 'changed':
        return note.made + note.left > 0
          ? () => onShow({ kind: 'changes', path: pathNow(note.id, note.path) })
          : null
      case 'asking':
        return () => onShow({ kind: 'question', id: note.id })
      case 'stopped':
      case 'waits':
        return () => onShow({ kind: 'documents' })
      default:
        return null
    }
  })()
  return (
    <div className="work-line">
      {act ? (
        <button type="button" onClick={act}>
          <span>{text}</span>
          <IconChevronRight />
        </button>
      ) : (
        <p>{text}</p>
      )}
      {problem && (
        <p className="work-line-problem" role="alert">
          {problem}
        </p>
      )}
    </div>
  )
}
