export type DocErrorCode =
  /** the file was changed by somebody else since it was read */
  | 'changed-elsewhere'
  | 'file-gone'
  /** what was written does not hold the sound; nothing was deleted */
  | 'not-written'
  /** the place does not let a file be replaced in one step; what was there is as it was */
  | 'not-replaced'
  | 'not-possible'

/** Names no file. */
export class DocError extends Error {
  constructor(readonly code: DocErrorCode) {
    super(`voice note: ${code}`)
    this.name = 'DocError'
  }
}
