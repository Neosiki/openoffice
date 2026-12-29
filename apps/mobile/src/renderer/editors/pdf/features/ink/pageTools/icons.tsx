// Line icons of the page margin and note page sheets (shared SvgIcon frame).
import { SvgIcon, type IconProps } from '../../../../../components/icons/svgIcon'

/** Organizer action: add margin (a page with a dashed strip on its right). */
export function IconMarginAdd(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M4.5 4.5h9v15h-9z" />
      <path d="M13.5 4.5h6v15h-6" strokeDasharray="2 2.2" />
      <path d="M16.5 10.5v3M15 12h3" />
    </SvgIcon>
  )
}

/** Organizer action: insert a note page after (a ruled page with a plus). */
export function IconNotePage(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M5.5 3.5h10l3 3v14h-13z" />
      <path d="M8.5 10h7M8.5 13.5h7M8.5 17h4" />
    </SvgIcon>
  )
}

export function IconSideRight(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M4.5 4.5h15v15h-15z" />
      <path d="M13.5 4.5v15" />
    </SvgIcon>
  )
}

export function IconSideBottom(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M4.5 4.5h15v15h-15z" />
      <path d="M4.5 14.5h15" />
    </SvgIcon>
  )
}

export function IconScopeCurrent(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M6.5 3.5h11v17h-11z" />
      <path d="M9.5 8h5M9.5 11.5h5" />
    </SvgIcon>
  )
}

export function IconScopeAll(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M8.5 6.5h10v14h-10z" />
      <path d="M5.5 17.5v-14h10" />
    </SvgIcon>
  )
}
