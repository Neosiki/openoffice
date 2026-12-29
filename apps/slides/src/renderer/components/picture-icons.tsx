/** Glyphs of the Picture Format tab, in the line and on the grid of icons.tsx. */
import { IconGlyph } from './icons'

/** The picture every glyph is about: a frame with a hill */
const PICTURE =
  '<rect x="4.53" y="5.6" width="14.94" height="12.8" rx="1"/><path d="m 4.9 16.6 4.2 -4.3 3 3 2.3 -2.2 4.7 4.4"/>'

const GLYPHS = {
  corrections:
    '<circle cx="12" cy="12" r="3.6"/><path d="M 12 8.4 a 3.6 3.6 0 0 1 0 7.2 z" fill="currentColor"/>' +
    '<path d="M 12 3.8 v 1.9 M 12 18.3 v 1.9 M 3.8 12 h 1.9 M 18.3 12 h 1.9 M 6.2 6.2 l 1.35 1.35 M 16.45 16.45 l 1.35 1.35 M 6.2 17.8 l 1.35 -1.35 M 16.45 7.55 l 1.35 -1.35"/>',
  color:
    '<path d="M 12 4.4 a 7.6 7.6 0 1 0 0 15.2 c 1.3 0 1.9 -0.9 1.6 -1.9 c -0.4 -1.3 0.3 -2.4 1.7 -2.4 h 1.9 a 2.4 2.4 0 0 0 2.4 -2.4 c 0 -4.8 -3.4 -8.5 -7.6 -8.5 z"/>' +
    '<circle cx="8" cy="10.6" r="0.9"/><circle cx="11.6" cy="7.9" r="0.9"/><circle cx="15.6" cy="9.6" r="0.9"/>',
  artistic:
    '<path d="m 19.2 4.8 -8 8.1 2 2 6.9 -8.9 c 0.6 -0.9 -0.1 -1.8 -0.9 -1.2 z"/>' +
    '<path d="M 10.4 13.6 c -2.3 -0.2 -3.4 1.2 -3.6 3 c -0.1 1 -0.9 1.8 -2.1 2.1 c 3.3 1.3 7.4 0.6 7.6 -3.2 z"/>',
  transparency: `${PICTURE.replace('/>', ' opacity="0.55" stroke-dasharray="1.9 2.6"/>')}<path d="M 12 5.6 v 12.8"/>`,
  compress:
    '<rect x="8.2" y="8.2" width="7.6" height="7.6" rx="0.8"/>' +
    '<path d="m 3.9 3.9 3 3 M 6.9 4.6 v 2.3 h -2.3 M 20.1 20.1 l -3 -3 M 17.1 19.4 v -2.3 h 2.3 M 20.1 3.9 l -3 3 M 17.1 4.6 v 2.3 h 2.3 M 3.9 20.1 l 3 -3 M 6.9 19.4 v -2.3 h -2.3"/>',
  change:
    '<rect x="4.53" y="8.2" width="11" height="10.2" rx="1"/><path d="m 5 17 3 -3.1 2.3 2.2 1.7 -1.6 3 2.9"/>' +
    '<path d="M 11.2 5.2 h 6.2 a 2 2 0 0 1 2 2 v 5.2 M 17.4 10.6 l 2 2 2 -2"/>',
  reset:
    '<path d="M 6.3 8.2 A 7.2 7.2 0 1 1 4.8 12.6 M 5.9 4.6 v 3.9 h 3.9"/><path d="m 8.6 15 2.4 -2.5 1.7 1.7 1.3 -1.2 2.2 2.1"/>',
  styles:
    '<rect x="4.5" y="4.9" width="15" height="14.2" rx="0.8"/><rect x="7.3" y="7.7" width="9.4" height="8.6"/>' +
    '<path d="m 7.5 14.8 2.7 -2.7 1.9 1.9 1.5 -1.4 2.9 2.7"/>',
  border:
    '<path d="M 5 16.9 15.9 6 a 1.4 1.4 0 0 1 2 2 L 7 18.9 l -2.7 0.7 z"/><path d="M 11.6 19.4 h 8"/>',
  effects:
    '<rect x="4.6" y="4.9" width="11.6" height="11.2" rx="0.9"/>' +
    '<path d="M 18.6 8.2 v 9.4 a 1 1 0 0 1 -1 1 H 8" opacity="0.55"/><path d="M 20.8 10.8 v 8 a 1.9 1.9 0 0 1 -1.9 1.9 h -8.2" opacity="0.3"/>',
  altText:
    '<path d="M 5.5 5 h 13 a 1 1 0 0 1 1 1 v 8.6 a 1 1 0 0 1 -1 1 h -7.2 l -3.6 3.6 v -3.6 H 5.5 a 1 1 0 0 1 -1 -1 V 6 a 1 1 0 0 1 1 -1 z"/>' +
    '<path d="M 8 8.8 h 8 M 8 11.8 h 5.2"/>',
  crop: '<path d="M 7.6 3.6 v 12.8 h 12.8 M 3.6 7.6 h 12.8 v 12.8"/>',
} as const

export type PictureGlyph = keyof typeof GLYPHS

export function PictureIcon({ name, size }: { name: PictureGlyph; size?: number }) {
  return <IconGlyph body={GLYPHS[name]} size={size} />
}
