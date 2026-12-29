import type { Run } from '@genoffice/docx-engine'

/**
 * The face an rtl run is drawn in when this editor chose it. Word reads w:cs alone
 * for such a run, while a font picked here lands in the Latin slot, so the pick has
 * to reach w:cs too. That goes for a font picked for the run and for one the text
 * was typed in before it became an rtl run.
 *
 * Null means nothing to add: the file's own slots or the document default decide.
 */
export function pickedRtlFace(
  run: Pick<Run, 'rawRPr' | 'fontAscii' | 'rtl'>,
  themedAscii: string | undefined,
): string | null {
  const { fontAscii } = run
  if (!fontAscii || fontAscii === themedAscii) return null
  const raw = run.rawRPr ?? ''
  const slots = /<w:rFonts [^>]*>/.exec(raw)?.[0] ?? ''
  const rawAscii = (/ w:ascii="([^"]*)"/.exec(slots) ?? / w:hAnsi="([^"]*)"/.exec(slots))?.[1]
  if (fontAscii !== rawAscii) return fontAscii
  // without its own w:rtl the run is an rtl one by its style, as the file had it
  const fileDecides = !run.rtl || /<w:rtl[ /]/.test(raw) || / w:cs(?:theme)?=/.test(slots)
  return fileDecides ? null : fontAscii
}
