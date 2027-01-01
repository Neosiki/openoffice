/** What Word takes as a bookmark name: a letter of any script or `_` first, then letters, digits and `_`, 40 at most. */
const BOOKMARK_NAME = /^[\p{L}_][\p{L}\p{M}\p{N}_]{0,39}$/u

export function isBookmarkName(name: string): boolean {
  return BOOKMARK_NAME.test(name)
}
