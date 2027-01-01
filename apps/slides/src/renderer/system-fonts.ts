import {
  createSystemFontSource,
  partitionFontFamilies,
  useSystemFontSource,
  type SystemFonts,
} from '@genoffice/ui'
import { TEMPLATE_FONT_FAMILY_NAMES } from '@genoffice/ui/template-fonts'

/// The enumeration names every family in English only, so the main process
/// reads the Korean names from the font files; without them the list still works.
const source = createSystemFontSource(async (families) =>
  families.length === 0 ? [] : window.slidesApi.fontFamilyInfo(families),
)

/// The picker's sections: the bundled template fonts count as present although
/// the OS enumeration cannot see them (the main process serves their files).
export function pickerFontSections(
  candidates: readonly string[],
  systemFamilies: readonly string[],
): ReturnType<typeof partitionFontFamilies> {
  return partitionFontFamilies(candidates, systemFamilies, TEMPLATE_FONT_FAMILY_NAMES)
}

/// Loads when the first picker mounts (and again from a picker's open click if
/// that failed); every picker of the page shares the list. Returns every
/// family: candidates vs system section is decided per render by
/// partitionFontFamilies (which also hides candidates the machine lacks).
/// The lists write a weight, and a family PowerPoint does not know by its own name,
/// as PowerPoint names it (fontRows, familiesAndWeights): a slide that names the
/// group would open there in another font.
export function useSystemFontFamilies(): SystemFonts & { readonly load: () => void } {
  return useSystemFontSource(source)
}

/** The faces a font fills of a run, by the kind of script they are for (a:latin, a:ea, a:cs) */
export interface FontFaces {
  latinFont?: string
  eaFont?: string
  csFont?: string
}

/**
 * Where a font picked for some text goes, as in PowerPoint: a Latin font leaves the Hangul beside
 * it in the font it has. A font nothing is known of (not on this PC) goes everywhere.
 */
export function facesOf(family: string): FontFaces {
  const info = source.get().info.get(family)
  const known = info?.ea !== undefined
  return {
    latinFont: family,
    ...(!known || info.ea || info.hangul ? { eaFont: family } : {}),
    ...(!known || info.cs ? { csFont: family } : {}),
  }
}
