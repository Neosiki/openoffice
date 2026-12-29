// Line icons of reading aloud (the shared SvgIcon frame).
import { SvgIcon, type IconProps } from '../../../../components/icons/svgIcon'

export function IconAloud(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M4 10v4h3.5L12 18V6L7.5 10z" />
      <path d="M15.5 9.5a4 4 0 0 1 0 5M18 7a8 8 0 0 1 0 10" />
    </SvgIcon>
  )
}

export function IconAloudPrevious(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M18 6l-8 6 8 6zM6.5 6v12" />
    </SvgIcon>
  )
}

export function IconAloudNext(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M6 6l8 6-8 6zM17.5 6v12" />
    </SvgIcon>
  )
}

export function IconAloudPlay(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M8 5.5l10 6.5-10 6.5z" />
    </SvgIcon>
  )
}

export function IconAloudPause(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M8.5 5.5v13M15.5 5.5v13" />
    </SvgIcon>
  )
}
