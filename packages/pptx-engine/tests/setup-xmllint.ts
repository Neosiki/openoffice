/**
 * Many tests also run the deck they wrote through the OOXML schemas (tools/ooxml-validate), which
 * needs xmllint. CI has it. On a PC without it the rest of each test still says something, so the
 * schema step answers "no problems" there instead of failing the test. Tests that check nothing
 * but the schema ask xmllintAvailable() themselves and skip.
 */
import { vi } from 'vitest'
import { xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'

if (!process.env.CI && !xmllintAvailable()) {
  vi.doMock('../../../tools/ooxml-validate/validate-pptx.mjs', async (original) => ({
    ...(await original<object>()),
    validatePptx: async () => [],
  }))
}
