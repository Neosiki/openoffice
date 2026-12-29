import { useCallback, useState, type ReactElement, type ReactNode } from 'react'

export interface Message {
  text: string
  /** already to be seen where it happened: only a screen reader needs to hear it */
  quiet?: boolean
  /** what the person can do about it */
  step?: ReactNode
}

export interface ViewMessage {
  message: (Message & { number: number }) | null
  tell: (message: Message) => void
  clear: () => void
}

/** The one thing a view has to say at a time */
export function useMessage(): ViewMessage {
  const [message, setMessage] = useState<ViewMessage['message']>(null)
  const tell = useCallback((next: Message): void => {
    setMessage((last) => ({ ...next, number: (last?.number ?? 0) + 1 }))
  }, [])
  const clear = useCallback((): void => {
    setMessage((last) => last && { text: '', quiet: true, number: last.number })
  }, [])
  return { message, tell, clear }
}

/** The view's only live region. It stays in place, so that what comes into it is heard */
export function MessageLine({ message }: Pick<ViewMessage, 'message'>): ReactElement {
  return (
    <div className="project-messages" role="status">
      {message && (
        // the same words said again are a new message
        <p key={message.number} className={message.quiet ? 'project-said' : 'project-notice'}>
          <span>{message.text}</span>
          {message.step}
        </p>
      )}
    </div>
  )
}
