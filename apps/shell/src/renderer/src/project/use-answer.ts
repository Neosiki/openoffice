import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'

export interface Answer<T> {
  /** the newest answer; undefined before the first one */
  answer: T | undefined
  /** the last request came to nothing; `answer` is still the one before */
  failed: boolean
  /** asks now; done when that request was answered */
  load: () => Promise<void>
  /** answers still on their way tell of a moment that is over */
  drop: () => void
}

/**
 * What a view shows of the documents: asked when it opens and whenever `cause`
 * is another one, never replaced by the answer to an older question.
 */
export function useAnswer<T>(ask: () => Promise<T>, cause: unknown): Answer<T> {
  const [state, setState] = useState<Pick<Answer<T>, 'answer' | 'failed'>>({
    answer: undefined,
    failed: false,
  })
  const asked = useRef(0)
  const shown = useRef(0)
  const question = useRef(ask)
  question.current = ask

  const load = useCallback(async (): Promise<void> => {
    const number = ++asked.current
    try {
      const answer = await question.current()
      if (number < shown.current) return
      shown.current = number
      setState({ answer, failed: false })
    } catch {
      if (number === asked.current) setState((last) => ({ ...last, failed: true }))
    }
  }, [])
  const drop = useCallback((): void => {
    shown.current = ++asked.current
  }, [])

  useEffect(() => void load(), [cause, load])
  useEffect(() => drop, [drop])
  return { ...state, load, drop }
}

/** False once the view is gone: what was asked of main goes on, but there is nothing to tell */
export function useShown(): RefObject<boolean> {
  const shown = useRef(true)
  useEffect(() => {
    shown.current = true
    return () => {
      shown.current = false
    }
  }, [])
  return shown
}
