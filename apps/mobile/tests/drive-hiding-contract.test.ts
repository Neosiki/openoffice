// The phone refuses to read a Drive file for the AI when it holds a hiding mark. Rust keeps its own
// copy of the marks (src-tauri/src/drive/hiding.rs): it has to know every one the editors write.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { HIDING_MEMO_PREFIXES } from '@genoffice/agent-core/hiding-memo'
import { REDACT_EL, REDACT_NS } from '@genoffice/agent-core/redact-range'
import { PPTX_REDACT_EXT_URI } from '../../../packages/file-parse/src/pptx-redaction'

const rust = readFileSync('src-tauri/src/drive/hiding.rs', 'utf8')

describe('hiding marks in Rust', () => {
  it('knows the Office marks', () => {
    const namespace = new URL(REDACT_NS).pathname
    for (const mark of [namespace, `<${REDACT_EL}`, PPTX_REDACT_EXT_URI]) {
      expect(rust).toContain(`"${mark}"`)
    }
  })

  it('knows the hiding memo of every language', () => {
    for (const prefix of Object.values(HIDING_MEMO_PREFIXES).flat()) {
      expect(rust).toContain(`"${prefix}"`)
    }
  })
})
