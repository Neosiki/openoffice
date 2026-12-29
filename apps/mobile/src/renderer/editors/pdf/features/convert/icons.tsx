// Line icons of "change to another format" (the shared SvgIcon frame).
import { SvgIcon, type IconProps } from '../../../../components/icons/svgIcon'

export function IconConvert(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M6 3.5h8l4 4V13M6 3.5V20.5h6" />
      <path d="M14 18h7M18 15l3 3-3 3" />
    </SvgIcon>
  )
}

export function IconToWord(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M6 3.5h8l4 4v13H6z" />
      <path d="M9 11h6M9 14h6M9 17h4" />
    </SvgIcon>
  )
}

export function IconToText(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M4 6h16M4 10h16M4 14h16M4 18h10" />
    </SvgIcon>
  )
}
