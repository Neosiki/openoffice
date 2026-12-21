// Home-screen line icons for mobile v2 track V2 scan (owned by T6).
// Uses SvgIcon directly so components/icons/index.ts stays untouched.
import { SvgIcon, type IconProps } from './svgIcon'

/** Vertical three-dot overflow menu icon for draft rows. */
export function ScanMoreIcon(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <circle cx="12" cy="6" r="1.2" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none" />
      <circle cx="12" cy="18" r="1.2" fill="currentColor" stroke="none" />
    </SvgIcon>
  )
}
