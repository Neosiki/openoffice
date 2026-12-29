// Line icons of the ways to look at a PDF (drawn with the shared SvgIcon frame).
import type { ReactNode } from 'react'
import { SvgIcon, type IconProps } from '../../../../components/icons/svgIcon'

const icon = (drawing: ReactNode) =>
  function LookIcon(props: IconProps) {
    return <SvgIcon {...props}>{drawing}</SvgIcon>
  }

/** An open book: the entry in [⋯]. */
export const IconPdfLook = icon(
  <>
    <path d="M4 6.5C6.5 5 9.5 5 12 7c2.5-2 5.5-2 8-.5V18c-2.5-1.5-5.5-1.5-8 .5-2.5-2-5.5-2-8-.5z" />
    <path d="M12 7v11.5" />
  </>,
)
export const IconLookText = icon(<path d="M4 6h16M4 10h16M4 14h16M4 18h10" />)
export const IconLookOne = icon(<rect x="6.5" y="4" width="11" height="16" rx="1" />)
export const IconLookTwo = icon(
  <>
    <rect x="3" y="5.5" width="8.2" height="13" rx="1" />
    <rect x="12.8" y="5.5" width="8.2" height="13" rx="1" />
  </>,
)
export const IconLookCover = icon(
  <>
    <rect x="13" y="3" width="6" height="8" rx="1" />
    <rect x="6" y="13" width="6" height="8" rx="1" />
    <rect x="13" y="13" width="6" height="8" rx="1" />
  </>,
)
export const IconLookDown = icon(<path d="M12 4v16M6.5 14.5L12 20l5.5-5.5" />)
// the pages go to the right in every screen language
export const IconLookAcross = icon(<path d="M4 12h16M14.5 6.5L20 12l-5.5 5.5" />)
