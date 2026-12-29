import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react'
import type { AiSettings } from '@genoffice/ai-provider/browser'
import { useFirstConnectionNotice } from '../FirstConnectionNotice'
import { useSubscriptionConnection, type SubscriptionConnection } from '../subscription-client'

/** Talking with the person, or writing the documents they hand over: a project may use two AIs */
export type ProjectAiUse = 'talk' | 'write'

/** The tab's one view of the AI connection, for the panel and for [Tidy up] in the settings */
export interface ProjectAi {
  connection: SubscriptionConnection
  /** as last read; null until they are */
  settings: AiSettings | null
  /** the first-connection notice was not read yet: nothing is sent before it */
  noticeDue: boolean
  acknowledgeNotice: () => void
  /** counts what was asked for while the notice is due: the panel, where it stands, unfolds */
  noticeAsked: number
  askNotice: () => void
  /** the same for the way to connect an AI, and which of the two is meant */
  connectAsked: { count: number; ai: ProjectAiUse }
  askConnect: (ai: ProjectAiUse) => void
  openSettings: () => void
}

const ProjectAiContext = createContext<ProjectAi | null>(null)

export function ProjectAiProvider({ children }: { children: ReactNode }): ReactElement {
  // like an editor's panel, the tab reads what is known and starts no check of its own
  const connection = useSubscriptionConnection({ checkOnMount: false })
  const notice = useFirstConnectionNotice(connection.statuses)
  const [noticeAsked, setNoticeAsked] = useState(0)
  const askNotice = useCallback(() => setNoticeAsked((n) => n + 1), [])
  const [connectAsked, setConnectAsked] = useState<ProjectAi['connectAsked']>({
    count: 0,
    ai: 'talk',
  })
  const askConnect = useCallback(
    (ai: ProjectAiUse) => setConnectAsked(({ count }) => ({ count: count + 1, ai })),
    [],
  )
  const { settings, due: noticeDue, acknowledge: acknowledgeNotice } = notice
  const value = useMemo<ProjectAi>(
    () => ({
      connection,
      settings,
      noticeDue,
      acknowledgeNotice,
      noticeAsked,
      askNotice,
      connectAsked,
      askConnect,
      openSettings: () => void window.aiOffice.openAiModelSettings().catch(() => undefined),
    }),
    [
      connection,
      settings,
      noticeDue,
      acknowledgeNotice,
      noticeAsked,
      askNotice,
      connectAsked,
      askConnect,
    ],
  )
  return <ProjectAiContext.Provider value={value}>{children}</ProjectAiContext.Provider>
}

export function useProjectAi(): ProjectAi {
  const ai = useContext(ProjectAiContext)
  if (!ai) throw new Error('a part of the project tab stands outside its AI provider')
  return ai
}
