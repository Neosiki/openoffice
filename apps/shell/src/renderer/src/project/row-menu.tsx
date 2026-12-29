import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactElement } from 'react'
import { createPortal } from 'react-dom'
import { useDismissablePopover } from '@genoffice/ui'
import { useProjectTabText } from '../i18n/project-tab'

export interface RowMenuItem {
  key: string
  label: string
  run: () => void
}

/** Where a menu opens, in window pixels */
export interface MenuPoint {
  x: number
  y: number
}

/** Kept between a menu and the edges of the window */
const EDGE = 8

export interface RowMenuProps {
  at: MenuPoint
  label: string
  items: readonly RowMenuItem[]
  /** gives the focus back to the row; called before the chosen item runs */
  onClose: (refocus: boolean) => void
}

/** The menu of one row, opened by the right button, the menu key or the row's own button */
export function RowMenu({ at, label, items, onClose }: RowMenuProps): ReactElement {
  const box = useRef<HTMLDivElement>(null)
  const [place, setPlace] = useState(at)

  // the box itself is not scaled with the interface, only the menu in it is:
  // its place stays in the pixels the pointer is told in
  useLayoutEffect(() => {
    const node = box.current
    if (!node) return
    const { width, height } = node.getBoundingClientRect()
    const rightToLeft = document.documentElement.dir === 'rtl'
    const inside = (wanted: number, size: number, room: number): number =>
      Math.max(EDGE, Math.min(wanted, room - size - EDGE))
    setPlace({
      x: inside(
        rightToLeft ? at.x - width : at.x,
        width,
        document.documentElement.clientWidth || window.innerWidth,
      ),
      y: inside(at.y, height, window.innerHeight),
    })
    node.querySelector<HTMLElement>('[role="menuitem"]')?.focus()
  }, [at])

  useDismissablePopover(true, () => onClose(false), { inside: () => [box.current] })

  const onKeyDown = (event: KeyboardEvent): void => {
    const buttons = [...(box.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])]
    const index = buttons.indexOf(document.activeElement as HTMLElement)
    const go = (next: number): void => buttons[(next + buttons.length) % buttons.length]?.focus()
    if (event.key === 'ArrowDown') go(index + 1)
    else if (event.key === 'ArrowUp') go(index - 1)
    else if (event.key === 'Home') go(0)
    else if (event.key === 'End') go(-1)
    else if (event.key === 'Escape' || event.key === 'Tab') onClose(true)
    else return
    event.preventDefault()
    event.stopPropagation()
  }

  return createPortal(
    <div ref={box} className="project-menu-place" style={{ left: place.x, top: place.y }}>
      <div className="project-menu" role="menu" aria-label={label} onKeyDown={onKeyDown}>
        {items.map((item) => (
          <button
            key={item.key}
            type="button"
            role="menuitem"
            tabIndex={-1}
            onClick={() => {
              onClose(true)
              item.run()
            }}
          >
            {item.label}
          </button>
        ))}
      </div>
    </div>,
    document.body,
  )
}

/** Opens the menu of a row, below itself */
export function MoreButton({
  name,
  tabIndex,
  open,
  onMenu,
}: {
  /** the document of the row */
  name: string
  tabIndex: number
  open: boolean
  onMenu: (at: MenuPoint) => void
}): ReactElement {
  const tx = useProjectTabText('documents')
  return (
    <button
      type="button"
      className="project-icon-button"
      tabIndex={tabIndex}
      aria-label={tx('menu', { name })}
      aria-haspopup="menu"
      aria-expanded={open}
      onClick={(event) => {
        const box = event.currentTarget.getBoundingClientRect()
        const rightToLeft = document.documentElement.dir === 'rtl'
        onMenu({ x: rightToLeft ? box.right : box.left, y: box.bottom + 4 })
      }}
    >
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="currentColor">
        <circle cx="3.2" cy="8" r="1.35" />
        <circle cx="8" cy="8" r="1.35" />
        <circle cx="12.8" cy="8" r="1.35" />
      </svg>
    </button>
  )
}
