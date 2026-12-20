import { useLayoutEffect, type MouseEvent, type ReactElement, type ReactNode } from 'react'
import { useModalKeys } from '@genoffice/ui'
import { Icon, type IconName } from './icons'

export function IconButton({
  icon,
  label,
  kbd,
  disabled,
  round,
  popup,
  onClick,
}: {
  icon: IconName
  label: string
  kbd?: string
  disabled?: boolean
  round?: boolean
  /** it opens a menu */
  popup?: boolean
  onClick(event: MouseEvent<HTMLButtonElement>): void
}): ReactElement {
  return (
    <button
      type="button"
      className={`vn-icon${round ? ' round' : ''}`}
      aria-haspopup={popup ? 'menu' : undefined}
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
  small,
  children,
  onClick,
}: {
  /** One `primary` at most in a window or a dialog. */
  kind?: 'plain' | 'primary' | 'danger' | 'link'
  icon?: IconName
  disabled?: boolean
  /** has the keyboard when its dialog opens */
  first?: boolean
  /** beside other small things, as in a panel */
  small?: boolean
  children: ReactNode
  onClick(): void
}): ReactElement {
  return (
    <button
      type="button"
      className={`vn-btn ${kind}${small ? ' small' : ''}`}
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
  wide,
  onClose,
}: {
  title: string
  wide?: boolean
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
        className={`vn-dialog${wide ? ' wide' : ''}`}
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
