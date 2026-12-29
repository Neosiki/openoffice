import { useCallback, useEffect, useRef, useState } from 'react'
import { iconPx } from '../ds/sizes'
import { IconCheck } from './MobileIcons'

export interface ToastAction {
  readonly label: string
  readonly onPress: () => void
}

export interface ToastRequest {
  readonly message: string
  readonly action?: ToastAction
  readonly tone?: 'info' | 'error'
  /** Lets the one who showed it take it down (`dismissToast(id)`), and only it. */
  readonly id?: string
}

interface ToastState extends ToastRequest {
  readonly key: number
}

/** Plain toasts stay 4s; toasts with an action (undo) stay 8s and pause while touched or focused. */
export const TOAST_MS = 4000
export const TOAST_ACTION_MS = 8000

export function useToast(): {
  readonly toast: ToastState | null
  readonly showToast: (request: ToastRequest | string) => void
  /** With an id: only that toast, if it is still the one shown. */
  readonly dismissToast: (id?: string) => void
} {
  const [toast, setToast] = useState<ToastState | null>(null)
  const seqRef = useRef(0)
  const showToast = useCallback((request: ToastRequest | string) => {
    seqRef.current += 1
    const next = typeof request === 'string' ? { message: request } : request
    setToast({ ...next, key: seqRef.current })
  }, [])
  const dismissToast = useCallback(
    (id?: string) => setToast((shown) => (id === undefined || shown?.id === id ? null : shown)),
    [],
  )
  return { toast, showToast, dismissToast }
}

export interface ToastHostProps {
  readonly toast: ToastState | null
  readonly onDismiss: () => void
}

/**
 * One toast at a time (design system 5.9), drawn above the bottom bar and the
 * keyboard. Status toasts use role="status"; errors use role="alert".
 */
export function ToastHost({ toast, onDismiss }: ToastHostProps) {
  // Which toast is held, not only that one is: pressing its button takes it away with the focus on
  // it, and no blur comes. The next one would then stay for good.
  const [heldKey, setHeldKey] = useState<number | null>(null)
  const held = toast !== null && heldKey === toast.key
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = null
    if (!toast || held) return
    timerRef.current = setTimeout(onDismiss, toast.action ? TOAST_ACTION_MS : TOAST_MS)
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current)
    }
  }, [toast, held, onDismiss])

  if (!toast) return null
  const isError = toast.tone === 'error'
  return (
    <div
      key={toast.key}
      className="mobile-toast"
      data-tone={toast.tone ?? 'info'}
      role={isError ? 'alert' : 'status'}
      aria-live={isError ? 'assertive' : 'polite'}
      data-testid="mobile-toast"
      onPointerDown={() => setHeldKey(toast.key)}
      onPointerUp={() => setHeldKey(null)}
      onPointerCancel={() => setHeldKey(null)}
      onFocus={() => setHeldKey(toast.key)}
      onBlur={() => setHeldKey(null)}
    >
      {!isError && <IconCheck size={iconPx('s')} />}
      <span className="mobile-toast-text">{toast.message}</span>
      {toast.action && (
        <button
          type="button"
          className="mobile-toast-action"
          onClick={() => {
            toast.action?.onPress()
            onDismiss()
          }}
        >
          {toast.action.label}
        </button>
      )}
    </div>
  )
}
