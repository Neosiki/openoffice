/**
 * Office-private font registration. Layout (main process) may resolve run fonts to files
 * Chromium cannot see (PowerPoint's bundled DFonts, Office cloud fonts); glyph positions are
 * baked with those metrics, so the canvas must draw with the same faces. Main exposes the
 * referenced faces + extracted sfnt bytes; here they become document FontFaces. Canvas layers
 * redraw via the FontFaceSet 'loadingdone' listener in SlideCanvas.
 *
 * Installed fonts are drawn by their names. Where that does not do, their files are taken as well.
 */

/** A private face this page registered: which file face (`src`) the id served at the time. */
interface RegisteredFace {
  src: string
  family: string
  face?: FontFace
}

declare global {
  interface Window {
    /** Set after each private-font sync completes; the fidelity harness waits on it before screenshots. */
    __genofficeDocFontsSynced?: boolean
    /** id -> registered face; shared with main's ground-truth refine script (shaped-metrics.ts) */
    __genofficePrivateFaces?: Map<string, RegisteredFace>
  }
}

function registry(): Map<string, RegisteredFace> {
  return (window.__genofficePrivateFaces ??= new Map())
}

/** What main says of a face the layout names (SlidesApi.privateFontFaces). */
interface ListedFace {
  id: string
  family: string
  bold: boolean
  italic: boolean
  weight?: string
  stretch?: string
  src?: string
  installed?: boolean
  strikes?: boolean
}

/** Latin, Korean, Chinese, and codes of symbol fonts */
const PROBE = 'Ilmg19가나다中文\uf06c\uf0a7'
/** What every font with pictures of its letters has */
const LATIN = 'Ilmg19'
/** Sizes small text comes in (px) */
const SMALL = [10, 12, 13.33, 16, 18.67, 21.33, 24]
const drawnByName = new Map<string, boolean>()

/**
 * Whether the page draws an installed font by its name as the file has it. There are some it does
 * not find: Windows makes a family of its own out of names like "HY헤드라인M". Others carry
 * pictures of their letters for small sizes (Gulim, Batang), and it sets their text by the whole
 * pixels of those, up to a tenth off.
 */
function tryName(family: string, strikes: boolean): boolean {
  const ctx = document.createElement('canvas').getContext('2d')
  if (!ctx) return true
  const width = (text: string, font: string, px = 100): number => {
    ctx.font = `${px}px ${font}`
    return ctx.measureText(text).width / px
  }
  const name = `'${family.replace(/[\\']/g, '\\$&')}'`
  const found = ['monospace', 'serif'].some(
    (rest) => width(PROBE, `${name}, ${rest}`) !== width(PROBE, rest),
  )
  if (!found || !strikes) return found
  const full = width(LATIN, name)
  return SMALL.every((px) => Math.abs(width(LATIN, name, px) - full) <= 0.003 * full)
}

/** Whether the page has to have the file of a face. */
export function needsFile({ family, installed, strikes }: ListedFace): boolean {
  if (!installed) return true
  let known = drawnByName.get(family)
  if (known === undefined) drawnByName.set(family, (known = tryName(family, !!strikes)))
  return !known
}

/** Fetch and register any private faces not yet requested. Safe to call often (idempotent). */
export async function syncPrivateFonts(): Promise<void> {
  window.__genofficeDocFontsSynced = false
  let faces: ListedFace[]
  try {
    faces = await window.slidesApi.privateFontFaces()
  } catch {
    window.__genofficeDocFontsSynced = true
    return
  }
  // Test harnesses stub the bridge with null results
  if (!Array.isArray(faces)) {
    window.__genofficeDocFontsSynced = true
    return
  }
  faces = faces.filter(needsFile)
  const reg = registry()
  // Faces of the deck this page showed before
  const listed = new Set(faces.map((f) => f.id))
  for (const [id, { face }] of reg) {
    if (listed.has(id)) continue
    if (face) document.fonts.delete(face)
    reg.delete(id)
  }
  const rejected: string[] = []
  const added = await Promise.all(
    faces
      // An id whose source changed (the deck's subset replaced by an installed font) registers again
      .filter((f) => reg.get(f.id)?.src !== (f.src ?? ''))
      .map(async (f) => {
        const prev = reg.get(f.id)
        // Until the new face loads, the old one is what the page draws (and may delete later)
        const entry: RegisteredFace = { src: f.src ?? '', family: f.family, face: prev?.face }
        reg.set(f.id, entry)
        let face: FontFace | undefined
        try {
          const data = await window.slidesApi.privateFontData(f.id)
          if (!data) return false
          face = new FontFace(f.family, data, {
            weight: f.weight ?? (f.bold ? '700' : '400'),
            style: f.italic ? 'italic' : 'normal',
            ...(f.stretch ? { stretch: f.stretch } : {}),
          })
          document.fonts.add(face)
          await face.load()
          // Another deck took the page over in the meantime
          if (reg.get(f.id) !== entry) {
            document.fonts.delete(face)
            return false
          }
          // The old face of this id would keep winning glyphs it has (blank ones included)
          if (prev?.face) document.fonts.delete(prev.face)
          entry.face = face
          return true
        } catch {
          // The text was measured with this face and would be drawn with another
          if (face) document.fonts.delete(face)
          // An installed one is still drawn by its name, as far as that goes
          if (f.src && !f.installed) rejected.push(f.src)
          return false
        }
      }),
  )
  if (rejected.length) await window.slidesApi.privateFontRejected?.(rejected)
  // ArrayBuffer-backed FontFaces parse synchronously in the constructor, so the set never
  // enters the loading state and never emits a real 'loadingdone' — canvases already
  // rastered with a fallback face would keep the stale pixels. Fire it by hand.
  if (added.some(Boolean)) {
    document.fonts.dispatchEvent(new Event('loadingdone'))
    // The listeners redraw Konva layers on the next animation frame; the fidelity
    // harness screenshots as soon as the synced flag flips, so hold it until the
    // redraw has actually presented (two rAFs = schedule + commit).
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
  }
  window.__genofficeDocFontsSynced = true
}
