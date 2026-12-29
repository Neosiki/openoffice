/**
 * A writer throws it from `execute` when the file cannot be made and another try of the
 * model would not help: the run ends and the document stops with `failed: build`.
 */
export class BuildFailed extends Error {
  override readonly name = 'BuildFailed'
}
