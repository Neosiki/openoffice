// The files a PDF tool can make are the files the phone lets out: the native side has a list of its
// own, and what is not on it can be made but neither saved nor shared.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import type { ToolResultMime } from '../src/renderer/tools/engine/types'

/** A kind that is missing here does not pass the type check. */
const KINDS: Record<ToolResultMime, true> = {
  'application/pdf': true,
  'text/plain': true,
  'application/zip': true,
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': true,
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': true,
  'image/png': true,
  'image/jpeg': true,
}

it('lets every kind of result be saved and shared', () => {
  const source = readFileSync(join(__dirname, '../src-tauri/src/commands/pdf_tools.rs'), 'utf8')
  const list = /PDF_TOOLS_ALLOWED_MIMES: \[&str; (\d+)\] = \[([^\]]*)\]/.exec(source)!
  const allowed = [...list[2]!.matchAll(/"([^"]+)"/g)].map(([, mime]) => mime)
  expect(allowed.sort()).toEqual(Object.keys(KINDS).sort())
  expect(Number(list[1])).toBe(allowed.length)
})
