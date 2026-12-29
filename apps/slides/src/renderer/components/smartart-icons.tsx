/** Glyphs of the SmartArt Design tab, in the line and on the grid of icons.tsx. */
import { IconGlyph } from './icons'

const FAINT = 'opacity="0.55"'

const GLYPHS = {
  // a box of the diagram and one more after it
  addShape:
    '<rect x="4.5" y="8.2" width="6.6" height="7.6" rx="0.9"/><path d="M 11.1 12 h 2.2"/>' +
    `<rect x="13.3" y="8.2" width="6.6" height="7.6" rx="0.9" ${FAINT} stroke-dasharray="1.9 2.2"/>` +
    '<path d="M 16.6 10.2 v 3.6 M 14.8 12 h 3.6"/>',
  addBullet:
    '<circle cx="5.7" cy="7" r="0.9"/><path d="M 9 7 h 10"/>' +
    '<circle cx="5.7" cy="12" r="0.9"/><path d="M 9 12 h 5"/><path d="M 16.6 13.6 v 6 M 13.6 16.6 h 6"/>',
  textPane:
    '<rect x="4.5" y="5.2" width="15" height="13.6" rx="1"/><path d="M 11 5.2 v 13.6"/>' +
    '<path d="M 6.7 8.6 h 2.2 M 6.7 11.6 h 2.2 M 6.7 14.6 h 2.2"/>',
  rightToLeft:
    '<path d="M 18.6 8.2 H 5.4 M 8.4 5.2 l -3 3 3 3"/><path d="M 5.4 15.8 H 18.6 M 15.6 12.8 l 3 3 -3 3" ' +
    `${FAINT}/>`,
  moveBefore: '<path d="M 12 19 V 5 M 6.6 10.4 12 5 l 5.4 5.4"/>',
  moveAfter: '<path d="M 12 5 V 19 M 6.6 13.6 12 19 l 5.4 -5.4"/>',
  // a box with the boxes under it hanging from one line
  branch:
    '<rect x="8.6" y="4.4" width="6.8" height="4.2" rx="0.8"/><path d="M 12 8.6 v 9 M 12 12.2 h 2.6 M 12 17.6 h 2.6"/>' +
    '<rect x="14.6" y="10.3" width="5" height="3.8" rx="0.7"/><rect x="14.6" y="15.7" width="5" height="3.8" rx="0.7"/>',
  layouts:
    '<rect x="4.5" y="5.4" width="6.4" height="5.2" rx="0.8"/><rect x="13.1" y="5.4" width="6.4" height="5.2" rx="0.8"/>' +
    '<rect x="4.5" y="13.4" width="6.4" height="5.2" rx="0.8"/><rect x="13.1" y="13.4" width="6.4" height="5.2" rx="0.8"/>',
  styles:
    '<rect x="4.6" y="4.9" width="11.6" height="11.2" rx="0.9"/>' +
    `<path d="M 18.6 8.2 v 9.4 a 1 1 0 0 1 -1 1 H 8" ${FAINT}/>`,
  reset:
    '<path d="M 6.3 8.2 A 7.2 7.2 0 1 1 4.8 12.6 M 5.9 4.6 v 3.9 h 3.9"/>' +
    '<rect x="8.7" y="10.2" width="6.6" height="4.6" rx="0.8"/>',
  // the boxes of a diagram turning into lines of text
  convert:
    '<rect x="4.5" y="4.6" width="5.6" height="4.2" rx="0.8"/><rect x="4.5" y="11.4" width="5.6" height="4.2" rx="0.8"/>' +
    '<path d="M 7.3 8.8 v 2.6"/><path d="M 12.6 6.7 h 3.2 a 1.6 1.6 0 0 1 1.6 1.6 v 2.4 M 15.4 8.9 l 2 2 2 -2"/>' +
    '<path d="M 12.8 14.4 h 6.7 M 12.8 17 h 6.7 M 12.8 19.6 h 4.2"/>',
  // lines of text turning into the boxes of a diagram
  fromText:
    '<path d="M 4.5 5.6 h 6.6 M 4.5 8.2 h 6.6 M 4.5 10.8 h 4.2"/><path d="M 13.4 6.6 h 2.4 a 1.6 1.6 0 0 1 1.6 1.6 v 1.2"/>' +
    '<path d="M 15.6 7.8 l 1.8 1.8 1.8 -1.8"/><rect x="13" y="12.2" width="6.6" height="3" rx="0.7"/>' +
    '<rect x="13" y="16.8" width="6.6" height="3" rx="0.7"/><rect x="4.5" y="14.4" width="5.6" height="3.4" rx="0.7"/><path d="M 10.1 16.1 h 2.9"/>',
} as const

export type SmartArtGlyph = keyof typeof GLYPHS

export function SmartArtIcon({ name, size }: { name: SmartArtGlyph; size?: number }) {
  return <IconGlyph body={GLYPHS[name]} size={size} />
}
