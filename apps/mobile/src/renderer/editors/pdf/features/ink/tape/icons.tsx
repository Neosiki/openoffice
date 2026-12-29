import { SvgIcon, type IconProps } from '../../../../../components/icons/svgIcon'

/** Show what is under all the tape: an eye. */
export function IconTapeShow(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M3 12c2.2-4.2 5.2-6.3 9-6.3s6.8 2.1 9 6.3c-2.2 4.2-5.2 6.3-9 6.3S5.2 16.2 3 12z" />
      <circle cx="12" cy="12" r="2.8" />
    </SvgIcon>
  )
}

/** Cover it again: the eye struck out. */
export function IconTapeCover(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M3 12c2.2-4.2 5.2-6.3 9-6.3s6.8 2.1 9 6.3c-2.2 4.2-5.2 6.3-9 6.3S5.2 16.2 3 12z" />
      <circle cx="12" cy="12" r="2.8" />
      <path d="M5 19.5 19 4.5" />
    </SvgIcon>
  )
}
