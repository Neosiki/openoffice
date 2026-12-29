/** Glyphs of the Playback tab, in the line and on the grid of icons.tsx. */
import { IconGlyph } from './icons'

const SPEAKER = '<path d="M 4.4 9.7 h 2.7 l 4.1 -3.6 v 11.8 l -4.1 -3.6 H 4.4 z"/>'

const GLYPHS = {
  play: '<circle cx="12" cy="12" r="7.6"/><path d="M 10.2 8.7 v 6.6 l 5.2 -3.3 z"/>',
  trim:
    '<rect x="4.4" y="8" width="15.2" height="8" rx="0.8"/><path d="M 8.6 5.4 v 13.2 M 15.4 5.4 v 13.2"/>' +
    '<path d="M 10.8 10.4 v 3.2 M 13.2 10.4 v 3.2" opacity="0.55"/>',
  volume: `${SPEAKER}<path d="M 14.2 9.4 a 3.7 3.7 0 0 1 0 5.2 M 16.7 7 a 7.1 7.1 0 0 1 0 10"/>`,
  mute: `${SPEAKER}<path d="m 14.8 9.7 4.6 4.6 M 19.4 9.7 l -4.6 4.6"/>`,
  noStyle: `${SPEAKER}<path d="M 14.2 9.4 a 3.7 3.7 0 0 1 0 5.2"/>`,
  background:
    '<path d="M 9 16.8 V 6.4 l 9.4 -1.8 v 10.6"/><circle cx="6.9" cy="16.8" r="2.1"/><circle cx="16.3" cy="15.2" r="2.1"/>' +
    '<path d="M 9 9.4 18.4 7.6" opacity="0.55"/>',
  save: '<path d="M 12 4.6 v 9.6 M 8.2 10.6 l 3.8 3.8 3.8 -3.8 M 4.9 15.4 v 2.7 a 1.2 1.2 0 0 0 1.2 1.2 h 11.8 a 1.2 1.2 0 0 0 1.2 -1.2 v -2.7"/>',
} as const

export function MediaIcon({ name, size }: { name: keyof typeof GLYPHS; size?: number }) {
  return <IconGlyph body={GLYPHS[name]} size={size} />
}
