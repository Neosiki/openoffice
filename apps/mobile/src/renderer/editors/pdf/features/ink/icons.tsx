// Line icons of the handwriting bar (shared SvgIcon frame, stroke 1.85).
import { SvgIcon, type IconProps } from '../../../../components/icons/svgIcon'

/** Fountain pen nib. */
export function IconInkFountain(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M12 3l4.5 6.5L12 20l-4.5-10.5z" />
      <path d="M12 20v-7" />
      <circle cx="12" cy="11.5" r="1.2" />
    </SvgIcon>
  )
}

/** Ballpoint pen tip. */
export function IconInkBallpoint(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M9.5 3h5v11l-2.5 5-2.5-5z" />
      <path d="M9.5 14h5" />
      <path d="M12 3v4" />
    </SvgIcon>
  )
}

/** Pen menu: two sliders. */
export function IconInkPenMenu(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M4 8h16M4 16h16" />
      <circle cx="15" cy="8" r="2" />
      <circle cx="9" cy="16" r="2" />
    </SvgIcon>
  )
}

/** Hand highlighter: a chisel marker. */
export function IconInkHandHighlighter(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M14.5 4.5l5 5L11 18H6v-5z" />
      <path d="M6 13l5 5" />
      <path d="M4 20.5h7" />
    </SvgIcon>
  )
}

/** Text highlighter: a text caret over a marked line. */
export function IconInkTextHighlighter(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M8 4h8M12 4v12" />
      <path d="M5 20h14" />
      <path d="M5 16.5v3.5M19 16.5v3.5" />
    </SvgIcon>
  )
}

export function IconInkEraser(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M8.5 19.5L3.8 14.8a1.6 1.6 0 010-2.3l8.7-8.7a1.6 1.6 0 012.3 0l5.4 5.4a1.6 1.6 0 010 2.3l-8.1 8z" />
      <path d="M8 9l7 7" />
      <path d="M8.5 19.5H20" />
    </SvgIcon>
  )
}

/** Lasso: a loose loop with its tail. */
export function IconInkLasso(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path
        d="M7 15.5C4.6 14.4 3 12.6 3 10.5 3 7 7 4 12 4s9 3 9 6.5S17 17 12 17c-1.4 0-2.7-.2-3.8-.6"
        strokeDasharray="3 2.6"
      />
      <path d="M8.2 16.4c-1 .6-1.2 1.8-.4 2.6.9.9 2.2.5 2.2-.8" />
    </SvgIcon>
  )
}

export function IconInkTextBox(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
      <path d="M8.5 9h7M12 9v7" />
    </SvgIcon>
  )
}

/** Signature: a scribble on a line. */
export function IconInkSign(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M3 15c2-4 3.5-7 5-7 2 0-1 8 1 8 1.4 0 2.4-3.4 3.6-3.4 1 0 .8 2.4 2 2.4 1 0 1.8-1.5 3-1.5" />
      <path d="M3 19.5h18" />
    </SvgIcon>
  )
}

export function IconInkMore(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <circle cx="5.5" cy="12" r="1" />
      <circle cx="12" cy="12" r="1" />
      <circle cx="18.5" cy="12" r="1" />
    </SvgIcon>
  )
}

/** The phone bar's [More tools]: chevron up. */
export function IconInkExpand(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M6 15l6-6 6 6" />
    </SvgIcon>
  )
}

/** The phone bar's [Fold]: chevron down. */
export function IconInkCollapse(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M6 9l6 6 6-6" />
    </SvgIcon>
  )
}

/** Zoom writing: a page with a writing strip. */
export function IconInkZoomWriting(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
      <rect x="6.5" y="7.5" width="6" height="4" rx="0.5" />
      <path d="M6.5 15h11" />
    </SvgIcon>
  )
}

export function IconInkChevron(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M9 6l6 6-6 6" />
    </SvgIcon>
  )
}
