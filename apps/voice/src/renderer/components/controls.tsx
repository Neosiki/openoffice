import { useLayoutEffect, type ReactElement, type ReactNode } from 'react'
import { useModalKeys } from '@genoffice/ui'
import { Icon, type IconName } from './icons'

export function IconButton({
  icon,
  label,
  kbd,
  disabled,
  onClick,
}: {
  icon: IconName
  label: string
  kbd?: string
  disabled?: boolean
  onClick(): void
}): ReactElement {
  return (
    <button
      type="button"
      className="vn-icon"
      aria-label={label}
      data-tip={label}
      data-tip-kbd={kbd}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon name={icon} />
    </button>
  )
}

export function Button({
  kind = 'plain',
  icon,
  disabled,
  first,
  children,
  onClick,
}: {
  /** One `primary` at most in a window or a dialog. */
  kind?: 'plain' | 'primary' | 'danger' | 'link'
  icon?: IconName
  disabled?: boolean
  /** has the keyboard when its dialog opens */
  first?: boolean
  children: ReactNode
  onClick(): void
}): ReactElement {
  return (
    <button
      type="button"
      className={`vn-btn ${kind}`}
      disabled={disabled}
      data-first={first || undefined}
      onClick={onClick}
    >
      {icon && <Icon name={icon} />}
      {children}
    </button>
  )
}

/** `onClose` is what Escape does: never something that cannot be taken back. */
export function Dialog({
  title,
  children,
  buttons,
  onClose,
}: {
  title: string
  children: ReactNode
  buttons: ReactNode
  onClose(): void
}): ReactElement {
  const modal = useModalKeys(onClose)
  useLayoutEffect(() => {
    const before = document.activeElement
    modal.ref.current?.querySelector<HTMLElement>('[data-first]')?.focus()
    return () => {
      if (before instanceof HTMLElement && before.isConnected) before.focus()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- when it opens and when it closes
  }, [])
  return (
    <div className="vn-scrim">
      <div
        {...modal}
        className="vn-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
      >
        <h2>{title}</h2>
        {children}
        <div className="vn-foot">{buttons}</div>
      </div>
    </div>
  )
}
