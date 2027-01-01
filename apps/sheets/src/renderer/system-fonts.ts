import {
  BUILTIN_FONT_FAMILIES,
  familiesAndWeights,
  createSystemFontSource,
  isRegisteredFontWeight,
  partitionFontFamilies,
  splitHangulFamilies,
  useSystemFontSource,
  type FontFamilyInfoMap,
  type SystemFonts,
} from '@genoffice/ui'
import { TEMPLATE_FONT_FAMILY_NAMES } from '@genoffice/ui/template-fonts'

/** Suite-wide font dropdown candidates, kept under the historical sheets-side name. */
export const DEFAULT_FONT_FAMILIES: readonly string[] = BUILTIN_FONT_FAMILIES

/// The enumeration names every family in English only, so the main process
/// reads the Korean names from the font files; without them the list still works.
const source = createSystemFontSource(async (families) =>
  families.length === 0 ? [] : window.desktopApi.fontFamilyInfo(families),
)

const usedFonts = new Set<string>()

function loadUsedWeights(): void {
  const fonts = typeof document === 'undefined' ? undefined : document.fonts
  for (const family of usedFonts) {
    if (!isRegisteredFontWeight(family)) continue
    usedFonts.delete(family)
    // done: installTemplateFontRefresh lays the cells out again
    void fonts?.load(`16px ${JSON.stringify(family)}`).catch(() => [])
  }
}

/// Fonts cells are set in. The grid is a canvas, which draws a fallback for a font
/// weight the page reaches through a face of its own (registerFontWeights) until
/// somebody asks for that face. The faces come with the list of the PC's fonts,
/// often after the workbook, so a font that is not one yet is asked for then.
export function noteFontsInUse(families: Iterable<string>): void {
  for (const family of families) usedFonts.add(family)
  loadUsedWeights()
}
source.subscribe(loadUsedWeights)

/// Loads when the first picker mounts (and again from a picker's open click if
/// that failed); every picker of the page shares the list. Returns every
/// family: candidates vs system section is decided per render by
/// partitionFontFamilies (which also hides candidates the machine lacks).
export function useSystemFontFamilies(): SystemFonts & { readonly load: () => void } {
  return useSystemFontSource(source)
}

/// The echoed value stays listed even when uninstalled (document echo). The
/// bundled template families stay listed too: the OS enumeration cannot see
/// them, yet template-fonts.ts registers them for the grid. With
/// `hangulInfo` (the Korean UI passes it) the installed Korean fonts are split
/// out of the system section so they can be listed right below the common ones.
export function fontFamilyGroups(
  systemFamilies: readonly string[],
  echoFamily: string | null | undefined,
  hangulInfo?: FontFamilyInfoMap,
  info: FontFamilyInfoMap | undefined = hangulInfo,
): {
  readonly common: readonly string[]
  readonly hangul: readonly string[]
  readonly system: readonly string[]
} {
  const { builtin, system } = partitionFontFamilies(
    DEFAULT_FONT_FAMILIES,
    systemFamilies,
    TEMPLATE_FONT_FAMILY_NAMES,
  )
  const known =
    !echoFamily ||
    familiesAndWeights([...builtin, ...systemFamilies], info).includes(echoFamily) ||
    systemFamilies.includes(echoFamily)
  const { hangul, other } = splitHangulFamilies(system, hangulInfo)
  return {
    common: known ? builtin : [echoFamily, ...builtin],
    hangul,
    system: other,
  }
}
