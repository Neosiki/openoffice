import { SCHEME_SLOTS, type ThemeScheme } from '../theme-schemes'

const SHOWN = SCHEME_SLOTS.filter((k) => k.startsWith('accent'))

/** A set of theme colors, drawn in them: the ground and the six accents */
export function VariantSwatch({ scheme }: { scheme: ThemeScheme }) {
  return (
    <span className="variant-swatch" style={{ background: `#${scheme.colors.lt1}` }}>
      {SHOWN.map((k) => (
        <span
          key={k}
          className="variant-swatch-bar"
          style={{ background: `#${scheme.colors[k]}` }}
        />
      ))}
    </span>
  )
}
