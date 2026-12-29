import { SvgIcon, type IconProps } from './svgIcon'

/** A cloud: Google's own mark is not drawn (docs/standards.md, trademarks and icons). */
export function DriveIcon(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M7 19a4.5 4.5 0 0 1-.6-8.96 6 6 0 0 1 11.5 1.02A4 4 0 0 1 17.5 19z" />
    </SvgIcon>
  )
}
