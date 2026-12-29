/** Paths of documents as main gives them: relative to the project's folder, `/` separated */

export function nameOf(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1)
}

/** The subfolder a document is in, '' at the top of the project */
export function folderOf(path: string): string {
  return path.slice(0, Math.max(0, path.lastIndexOf('/')))
}

/** Where a document is on the disk, for the parts of the app that take whole paths */
export function diskPath(folder: string, path: string): string {
  const separator = folder.includes('\\') || !folder.includes('/') ? '\\' : '/'
  return [folder.replace(/[\\/]$/, ''), ...path.split('/')].join(separator)
}
