// Line icons of the lists of contents and bookmarks (drawn with the shared SvgIcon frame).
import type { ReactNode } from 'react'
import { SvgIcon, type IconProps } from '../../../../components/icons/svgIcon'

const icon = (drawing: ReactNode) =>
  function MarksIcon(props: IconProps) {
    return <SvgIcon {...props}>{drawing}</SvgIcon>
  }

export const IconMarkGrip = icon(<path d="M8 7h8M8 12h8M8 17h8" />)
export const IconMarkPoint = icon(
  <>
    <path d="M7 3.5h7l4 4V20.5H7z" />
    <path d="M3 13h9M9 10l3 3-3 3" />
  </>,
)
export const IconMarkInsert = icon(<path d="M4 6h16M4 10h10M12 14v7M8.5 17.5h7" />)
/** In and out follow the direction of the screen language (marks.css turns them). */
export const IconMarkDeeper = icon(<path d="M4 5h16M11 10h9M11 14h9M4 19h16M4 9.5L7 12l-3 2.5" />)
export const IconMarkHigher = icon(<path d="M4 5h16M11 10h9M11 14h9M4 19h16M7 9.5L4 12l3 2.5" />)
