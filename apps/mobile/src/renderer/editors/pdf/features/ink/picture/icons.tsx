import { SvgIcon, type IconProps } from '../../../../../components/icons/svgIcon'

/** Crop: two corners laid over each other. */
export function IconPictureCrop(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M7 3.5V17h13.5M3.5 7H17v13.5" />
    </SvgIcon>
  )
}
