// Line icons of the reference pane (drawn with the shared SvgIcon frame).
import { SvgIcon, type IconProps } from '../../../../components/icons/svgIcon'

export function IconSideSwap(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M4 8h15M15.5 4.5L19 8l-3.5 3.5M20 16H5M8.5 12.5L5 16l3.5 3.5" />
    </SvgIcon>
  )
}

/** Two panes: the entry in [⋯]. */
export function IconSidePane(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <rect x="3" y="5" width="18" height="14" rx="1.5" />
      <path d="M12 5v14" />
    </SvgIcon>
  )
}
