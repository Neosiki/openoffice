import { SvgIcon, type IconProps } from '../../../../../components/icons/svgIcon'

/** [+] at the end of a color row. */
export function IconMoreColors(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M12 5.5v13M5.5 12h13" />
    </SvgIcon>
  )
}
