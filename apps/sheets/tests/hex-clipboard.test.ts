import { expect, it } from 'vitest'
import { extractExternalHtmlFormulas } from '../src/renderer/formula-clipboard'
it.each(['&#X2B;', '&#x2b;', '&#43;'])('decodes %s in an external formula', (entity) => {
  const html = '<table><tr><td x:fmla="=1' + entity + '2"></td></tr></table>'
  expect(extractExternalHtmlFormulas(html)?.cells.get('0:0')?.formula).toBe('=1+2')
})
