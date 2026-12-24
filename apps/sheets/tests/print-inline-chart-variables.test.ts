// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { collectPrintCss } from '../src/renderer/print-visuals'
afterEach(() => {
  document.head.innerHTML = ''
  document.body.innerHTML = ''
})
function collect(css: string, body: string): string {
  document.head.innerHTML = `<style>${css}</style>`
  document.body.innerHTML = body
  return collectPrintCss(document, Array.from(document.querySelectorAll('figure')))
}
describe('chart-specific custom properties survive print CSS extraction', () => {
  it('retains a figure point-size variable instead of substituting 1px', () => {
    const css = collect(
      '.axis { font-size: calc(9 * var(--chart-pt, 1px)); }',
      '<figure style="--chart-pt: 2px"><svg><text class="axis">Text</text></svg></figure>',
    )
    expect(css).toContain('var(--chart-pt')
  })
  it('preserves local ink while resolving its light-theme fallback', () => {
    const css = collect(
      ':root { --sheets-label: #333; } .axis { fill: var(--chart-ink, var(--sheets-label)); }',
      '<figure style="--chart-ink: #fff"><svg><text class="axis">Text</text></svg></figure>',
    )
    expect(css).toContain('var(--chart-ink')
    expect(css).toContain('#333')
    expect(css).not.toContain('var(--sheets-label')
  })
  it('lets two charts keep separate values through the same CSS rule', () => {
    const css = collect(
      '.axis { font-size: calc(var(--chart-cat-pt, 9) * var(--chart-pt, 1px)); }',
      '<figure style="--chart-pt: 2px; --chart-cat-pt: 12"><svg><text class="axis">A</text></svg></figure><figure style="--chart-pt: 3px"><svg><text class="axis">B</text></svg></figure>',
    )
    expect(css).toContain('var(--chart-cat-pt')
    expect(css).toContain('var(--chart-pt')
  })
  it('still resolves ordinary unknown-variable fallbacks', () => {
    expect(collect('figure { border-color: var(--edge, #ccc); }', '<figure></figure>')).toContain(
      'border-color: #ccc',
    )
  })
})
