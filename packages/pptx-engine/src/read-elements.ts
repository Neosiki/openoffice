import { parseSlideFromArchive } from './index'
import { isMasterPartPath, parseMasterPart } from './master-edit'
import type { Slide, SlideElement } from './types'
import type { PackageArchive } from './zip'

/**
 * Fragments of the slide (or layout, or master) as reopening it would read them, with what its
 * theme and the levels above it give them. Null when they are not read as one element each.
 */
export function readElements(
  archive: PackageArchive,
  slide: Slide,
  xmls: readonly string[],
): SlideElement[] | null {
  const { path } = slide
  const stored = archive.entries.get(path)
  if (!stored) return null
  const xml = slide.bodyPrefix + xmls.join('') + slide.bodySuffix
  archive.entries.set(path, Buffer.from(xml, 'utf8'))
  try {
    const read = isMasterPartPath(path)
      ? parseMasterPart(archive, path)
      : parseSlideFromArchive(archive, path)
    return read?.elements.length === xmls.length ? read.elements : null
  } finally {
    archive.entries.set(path, stored)
  }
}
