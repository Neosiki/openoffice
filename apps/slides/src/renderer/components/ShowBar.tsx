/**
 * The faint buttons at the lower left of a full-screen show, where PowerPoint has them: a show
 * run by touch or pen has no arrow keys and no right button. They go with the resting pointer.
 */
import { useRef } from 'react'
import { useI18n } from '../i18n/locale'
import type { ShowPointer } from '../show-keys'
import {
  IconPen,
  IconShowBack,
  IconShowForward,
  IconShowGrid,
  IconShowLaser,
  IconShowMore,
} from './icons'

export function ShowBar({
  idle,
  pointer,
  tools,
  onPrev,
  onNext,
  onPointer,
  onSeeAll,
  onMenu,
}: {
  idle: boolean
  pointer: ShowPointer
  /** Pen and laser: a show in the app window has none */
  tools: boolean
  onPrev: () => void
  onNext: () => void
  onPointer: (pointer: ShowPointer) => void
  onSeeAll: () => void
  /** The show menu, its lower left corner there */
  onMenu: (x: number, y: number) => void
}) {
  const { t } = useI18n()
  const ref = useRef<HTMLDivElement>(null)
  const button = (label: string, icon: React.ReactNode, onClick: () => void, on?: boolean) => (
    <button
      type="button"
      className={`ss-bar-btn${on ? ' on' : ''}`}
      aria-label={label}
      data-tip={label}
      {...(on === undefined ? {} : { 'aria-pressed': on })}
      // the keys stay the show's: a focused button would take Space and Enter
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      {icon}
    </button>
  )
  const tool = (which: 'pen' | 'laser') => () => onPointer(pointer === which ? 'arrow' : which)
  return (
    <div
      ref={ref}
      className={`ss-bar${idle ? ' idle' : ''}`}
      onClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.stopPropagation()}
    >
      {button(t('paneShowMenuPrev'), <IconShowBack size={18} />, onPrev)}
      {button(t('paneShowMenuNext'), <IconShowForward size={18} />, onNext)}
      {tools && (
        <>
          {button(
            t('paneShowMenuPointerPen'),
            <IconPen size={18} />,
            tool('pen'),
            pointer === 'pen',
          )}
          {button(
            t('paneShowMenuPointerLaser'),
            <IconShowLaser size={18} />,
            tool('laser'),
            pointer === 'laser',
          )}
        </>
      )}
      {button(t('paneShowMenuSeeAll'), <IconShowGrid size={18} />, onSeeAll)}
      {button(t('paneShowMenuPointer'), <IconShowMore size={18} />, () => {
        const r = ref.current?.getBoundingClientRect()
        if (r) onMenu(r.right - 36, r.top)
      })}
    </div>
  )
}
