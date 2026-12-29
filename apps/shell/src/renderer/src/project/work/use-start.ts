import { useCallback, useEffect, useRef, useState } from 'react'
import type { WorkStart } from '@genoffice/project-store/work-api'
import type { ProjectTabTextOf } from '../../i18n/project-tab'
import { doneText } from '../done-text'
import { useProjectAi, type ProjectAiUse } from '../project-ai'
import { useShown } from '../use-answer'
import type { Message } from '../view-message'
import type { WorkText } from './work-text'

/** Main does not know the state of the connection right after the app started */
const PATIENCE_MS = 20_000
const AGAIN_MS = 1_000

/** `failed`: main gave no answer */
export type StartOutcome = WorkStart | { status: 'failed' }

export interface Starter {
  /** what was pressed and has not begun yet */
  pressed: string | null
  /** it waits for the state of the connection */
  isChecking: boolean
  /**
   * Asks main to begin, again and again while it has yet to learn whether the AI can be
   * reached. null: something else was pressed before, or the screen is gone.
   */
  begin: (
    pressed: string,
    ask: () => Promise<WorkStart> | undefined,
  ) => Promise<StartOutcome | null>
}

/**
 * For [Start], [Go on], [Answer and go on] and a draft: they pass the same gate. `ai`: which of
 * the project's two is asked, so that this one is offered for connecting
 */
export function useStart(ai: ProjectAiUse = 'write'): Starter {
  const { connection, askConnect, askNotice } = useProjectAi()
  const [pressed, setPressed] = useState<string | null>(null)
  const [isChecking, setIsChecking] = useState(false)
  const busy = useRef(false)
  const wake = useRef<() => void>(() => undefined)
  const isShown = useShown()

  const { statuses } = connection
  useEffect(() => wake.current(), [statuses])

  const begin = useCallback<Starter['begin']>(
    async (what, ask) => {
      if (busy.current) return null
      busy.current = true
      setPressed(what)
      let isLate = false
      const patience = setTimeout(() => {
        isLate = true
        wake.current()
      }, PATIENCE_MS)
      let outcome: StartOutcome
      for (;;) {
        try {
          outcome = (await ask()) ?? { status: 'failed' }
        } catch {
          outcome = { status: 'failed' }
        }
        if (outcome.status !== 'checking' || !isShown.current) break
        if (isLate) {
          outcome = { status: 'not-connected' }
          break
        }
        setIsChecking(true)
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, AGAIN_MS)
          wake.current = () => {
            clearTimeout(timer)
            resolve()
          }
        })
        if (!isShown.current) break
      }
      clearTimeout(patience)
      busy.current = false
      if (!isShown.current) return null
      setPressed(null)
      setIsChecking(false)
      if (outcome.status === 'not-connected') askConnect(ai)
      if (outcome.status === 'notice-due') askNotice()
      return outcome
    },
    [ai, askConnect, askNotice, isShown],
  )
  return { pressed, isChecking, begin }
}

/** Why nothing began. Where the AI panel shows what to do, only a screen reader is told here */
export function startMessage(
  tx: WorkText,
  shell: ProjectTabTextOf<'shell'>,
  { status }: StartOutcome,
  what: 'plan' | 'document',
): Message {
  switch (status) {
    case 'not-connected':
      return { text: tx('notConnected'), quiet: true }
    case 'notice-due':
      return { text: tx('noticeDue'), quiet: true }
    case 'no-tools':
      return { text: tx('noTools') }
    case 'ai-off':
      return { text: tx('aiIsOff') }
    case 'gone':
      return { text: tx(what === 'plan' ? 'planGone' : 'documentGone') }
    case 'invalid':
      return { text: tx('valueInvalid') }
    case 'missing':
    case 'unwritable':
      return { text: doneText(shell, status) }
    default:
      return { text: shell('failed') }
  }
}
