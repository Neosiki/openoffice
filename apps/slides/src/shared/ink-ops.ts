/**
 * Ink as it goes to the file. In a file of its own: the phone reads slides with the editor's ink
 * module, and must not take in every type of the desktop bridge (ipc.ts) with it.
 */

/** One stroke written as PowerPoint stores ink: an InkML part, with `base64` as its fallback picture. */
export interface InkStrokeOp {
  /** base64 of the transparent PNG (without the data: prefix) */
  base64: string
  /** fitWidth viewport px, alternating x, y */
  points: number[]
  /** hex without '#' */
  color: string
  tool: 'pen' | 'highlighter'
  /** EMU; the tool's own brush when omitted */
  brush?: { width: number; height: number }
  /** ms after the first stroke of its ink object began */
  timeOffset?: number
}

/** Strokes written as one ink object: one InkML part with a trace each, `base64` the picture of them all. */
export interface InkPartOp {
  base64: string
  strokes: Array<Omit<InkStrokeOp, 'base64'>>
}
