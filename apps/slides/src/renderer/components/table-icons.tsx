/** Glyphs of the table tabs, in the line and on the grid of icons.tsx. */
import { IconGlyph } from './icons'

const DASHED = 'stroke-dasharray="1.9 2.6" opacity="0.55"'
const FRAME = 'x="4.53" y="4.53" width="14.94" height="14.94" rx="0.6"'
const CROSS = 'M 4.53 12 H 19.47 M 12 4.53 V 19.47'
/** A border command: the lines it draws on a cell block that is otherwise only hinted at */
const border = (d: string) =>
  `<rect ${FRAME} ${DASHED}/><path d="${CROSS}" ${DASHED}/>${d && `<path d="${d}"/>`}`
const cellText = (first: number) =>
  '<rect x="4.53" y="5.15" width="14.94" height="13.69" rx="1"/>' +
  `<path d="M 7.6 ${first} h 8.8 M 7.6 ${first + 2.75} h 5.6"/>`

const GLYPHS = {
  select:
    '<path d="M 10.6 18.84 H 5.53 a 1 1 0 0 1 -1 -1 V 6.15 a 1 1 0 0 1 1 -1 H 18.47 a 1 1 0 0 1 1 1 V 10.6 M 4.53 9.76 H 19.47 M 9.51 5.15 V 18.84"/>' +
    '<path d="m 13 13 7 2.7 -3 1.2 -1.2 3 z"/>',
  delete:
    '<path d="M 12.6 18.84 H 5.53 a 1 1 0 0 1 -1 -1 V 6.15 a 1 1 0 0 1 1 -1 H 18.47 a 1 1 0 0 1 1 1 V 12.6 M 4.53 9.76 H 19.47 M 9.51 5.15 V 18.84"/>' +
    '<path d="m 15.4 15.4 4.4 4.4 M 19.8 15.4 l -4.4 4.4"/>',
  above:
    '<path d="M 12 9.3 V 4.5 M 9.95 6.55 12 4.5 l 2.05 2.05"/><rect x="5.15" y="11.4" width="13.7" height="8" rx="0.9"/>' +
    '<path d="M 5.15 15.4 H 18.85 M 12 11.4 v 8"/>',
  below:
    '<rect x="5.15" y="4.6" width="13.7" height="8" rx="0.9"/><path d="M 5.15 8.6 H 18.85 M 12 4.6 v 8"/>' +
    '<path d="M 12 14.7 v 4.8 M 9.95 17.45 12 19.5 l 2.05 -2.05"/>',
  left:
    '<path d="M 9.3 12 H 4.5 M 6.55 9.95 4.5 12 l 2.05 2.05"/><rect x="11.4" y="5.15" width="8" height="13.7" rx="0.9"/>' +
    '<path d="M 15.4 5.15 V 18.85 M 11.4 12 h 8"/>',
  right:
    '<rect x="4.6" y="5.15" width="8" height="13.7" rx="0.9"/><path d="M 8.6 5.15 V 18.85 M 4.6 12 h 8"/>' +
    '<path d="M 14.7 12 h 4.8 M 17.45 9.95 19.5 12 l -2.05 2.05"/>',
  merge:
    '<rect x="4.5" y="6.2" width="15" height="11.6" rx="0.9"/><path d="M 12 6.2 v 2.3 M 12 15.5 v 2.3"/>' +
    '<path d="M 6.7 12 h 3.4 M 8.6 10.5 10.1 12 l -1.5 1.5 M 17.3 12 h -3.4 M 15.4 10.5 13.9 12 l 1.5 1.5"/>',
  split:
    '<rect x="4.5" y="6.2" width="15" height="11.6" rx="0.9"/><path d="M 12 6.2 v 11.6"/>' +
    '<path d="M 10.2 12 H 6.8 M 8.3 10.5 6.8 12 l 1.5 1.5 M 13.8 12 h 3.4 M 15.7 10.5 17.2 12 l -1.5 1.5"/>',
  evenRows:
    '<rect x="4.53" y="5.15" width="10.4" height="13.69" rx="1"/><path d="M 4.53 9.71 h 10.4 M 4.53 14.28 h 10.4"/>' +
    '<path d="M 18.4 6.2 v 11.6 M 16.9 7.7 l 1.5 -1.5 1.5 1.5 M 16.9 16.3 l 1.5 1.5 1.5 -1.5"/>',
  evenCols:
    '<rect x="5.15" y="4.53" width="13.69" height="10.4" rx="1"/><path d="M 9.71 4.53 v 10.4 M 14.28 4.53 v 10.4"/>' +
    '<path d="M 6.2 18.4 h 11.6 M 7.7 16.9 l -1.5 1.5 1.5 1.5 M 16.3 16.9 l 1.5 1.5 -1.5 1.5"/>',
  height:
    '<path d="M 5 4.8 H 19 M 5 19.2 H 19 M 12 7.6 v 8.8 M 9.9 9.7 12 7.6 l 2.1 2.1 M 9.9 14.3 l 2.1 2.1 2.1 -2.1"/>',
  width:
    '<path d="M 4.8 5 V 19 M 19.2 5 V 19 M 7.6 12 h 8.8 M 9.7 9.9 7.6 12 l 2.1 2.1 M 14.3 9.9 l 2.1 2.1 -2.1 2.1"/>',
  margins:
    `<rect x="4.53" y="5.15" width="14.94" height="13.69" rx="1"/>` +
    `<rect x="7.7" y="8.3" width="8.6" height="7.4" ${DASHED}/>`,
  textTop: cellText(8.4),
  textMiddle: cellText(10.6),
  textBottom: cellText(12.9),
  shading:
    '<path d="M 11.2 5.6 17.7 12.1 11.9 17.9 a 1.3 1.3 0 0 1 -1.8 0 L 5.8 13.6 a 1.3 1.3 0 0 1 0 -1.8 z M 9.4 3.8 l 1.8 1.8 M 5.6 12.4 H 17.4"/>' +
    '<path d="M 19.3 14.6 c 0.9 1.3 1.3 2 1.3 2.6 a 1.3 1.3 0 0 1 -2.6 0 c 0 -0.6 0.4 -1.3 1.3 -2.6 z"/>',
  pattern:
    `<rect ${FRAME}/>` +
    '<path d="M 4.9 11 11 4.9 M 4.9 17 17 4.9 M 7 19.1 19.1 7 M 13 19.1 19.1 13"/>',
  gridlines: `<rect ${FRAME} ${DASHED}/><path d="${CROSS}" ${DASHED}/>`,
  none: border(''),
  draw:
    '<path d="M 10 18.84 H 5.53 a 1 1 0 0 1 -1 -1 V 6.15 a 1 1 0 0 1 1 -1 H 18.47 a 1 1 0 0 1 1 1 V 8.4 M 4.53 9.76 H 14.2 M 9.51 5.15 V 15"/>' +
    '<path d="m 12.2 20.2 0.8 -3 6.1 -6.1 a 1.35 1.35 0 0 1 1.9 0 l 0.3 0.3 a 1.35 1.35 0 0 1 0 1.9 L 15.2 19.4 Z"/>',
  eraser:
    '<path d="M 9.6 18.84 H 5.53 a 1 1 0 0 1 -1 -1 V 6.15 a 1 1 0 0 1 1 -1 H 18.47 a 1 1 0 0 1 1 1 V 8.6 M 4.53 9.76 H 14.6 M 9.51 5.15 V 14.4"/>' +
    '<path d="m 12.3 16.1 4.6 -4.6 a 1.3 1.3 0 0 1 1.85 0 l 2.1 2.1 a 1.3 1.3 0 0 1 0 1.85 L 16.4 19.9 h -2.2 l -1.9 -1.95 a 1.3 1.3 0 0 1 0 -1.85 Z M 14.7 13.7 l 3.95 3.95"/>',
  all: `<rect ${FRAME}/><path d="${CROSS}"/>`,
  outside: `<rect ${FRAME}/><path d="${CROSS}" ${DASHED}/>`,
  inside: `<rect ${FRAME} ${DASHED}/><path d="${CROSS}"/>`,
  top: border('M 4.53 4.53 H 19.47'),
  bottom: border('M 4.53 19.47 H 19.47'),
  borderLeft: border('M 4.53 4.53 V 19.47'),
  borderRight: border('M 19.47 4.53 V 19.47'),
  insideH: border('M 4.53 12 H 19.47'),
  insideV: border('M 12 4.53 V 19.47'),
  diagonalDown: border('M 4.53 4.53 L 19.47 19.47'),
  diagonalUp: border('M 4.53 19.47 L 19.47 4.53'),
} as const

export type TableGlyph = keyof typeof GLYPHS

export function TableIcon({ name, size }: { name: TableGlyph; size?: number }) {
  return <IconGlyph body={GLYPHS[name]} size={size} />
}
