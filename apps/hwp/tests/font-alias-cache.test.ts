import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import { describe, expect, it, vi } from 'vitest'
import { applyPatch, STUDIO_PATCHES } from '../scripts/rhwp-patches.mjs'

// Keep the upstream normalization and the two call sites runnable without a studio checkout.
const source = String.raw`
function normalizeFontAlias(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/\u0000/g, '')
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .trim()
    .toLocaleLowerCase('en-US');
}

function makeLocalFontRecord(fontData, sfntNames, detectionSource) {
  const families = normalizeFontNames([fontData.family, ...sfntNames.families]);
  return families;
}

function unresolvedCandidateFamilies(records, candidateFamilies) {
  const lookup = buildLocalFontLookup(records);
  return candidateFamilies.filter(name => !lookup.has(normalizeFontAlias(name)));
}
`

function catalog(mobile = false) {
  const lookup = vi.fn((names: string[]) => new Set(names))
  const patched = applyPatch('studio-font-alias-cache', source)
  const script = ts.transpileModule(patched, {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText
  const api = runInNewContext(
    script +
      '\n({ makeLocalFontRecord, normalizeFontAlias, unresolvedCandidateFamilies, cache: () => ieumFontAliases })',
    {
      queueMicrotask,
      isMobileStudioHostForFontProbe: () => mobile,
      normalizeFontNames: (names: string[]) => names,
      buildLocalFontLookup: lookup,
    },
  )
  const begin = (origin = 'local-font-access') =>
    api.makeLocalFontRecord({ family: 'A' }, { families: [] }, origin)
  return { ...api, begin, lookup }
}

describe('the studio PC font catalog', () => {
  it('preserves aliases only for the current synchronous pass', async () => {
    expect(STUDIO_PATCHES).toContain('studio-font-alias-cache')
    const { begin, cache, normalizeFontAlias } = catalog()
    expect(normalizeFontAlias('Foo')).toBe('foo')
    expect(cache()).toBeUndefined()
    begin()
    const writes = vi.spyOn(cache(), 'set')
    const family = '  A\u0000\t한글  İ '
    expect(normalizeFontAlias(family)).toBe('a 한글 i\u0307')
    expect(normalizeFontAlias(family)).toBe('a 한글 i\u0307')
    expect(writes).toHaveBeenCalledTimes(1)
    expect(normalizeFontAlias(null)).toBe('')
    await Promise.resolve()
    expect(cache()).toBeUndefined()
  })

  it('does not retain unusually long names, grow beyond the limit or change the fallback', () => {
    const { begin, cache, normalizeFontAlias } = catalog()
    begin()
    expect(normalizeFontAlias('A'.repeat(257))).toBe('a'.repeat(257))
    expect(cache().size).toBe(0)
    for (let i = 0; i < 8192; i++) normalizeFontAlias(String(i))
    expect(normalizeFontAlias('More')).toBe('more')
    expect(cache().size).toBe(8192)
  })

  it('does not start a cache for mobile or a fallback font probe', () => {
    const mobile = catalog(true)
    mobile.begin()
    expect(mobile.cache()).toBeUndefined()
    const desktop = catalog()
    desktop.begin('font-presence-probe')
    expect(desktop.cache()).toBeUndefined()
  })

  it('skips building the index only for an empty candidate list', () => {
    const { lookup, unresolvedCandidateFamilies } = catalog()
    expect(unresolvedCandidateFamilies(['a'], [])).toEqual([])
    expect(lookup).not.toHaveBeenCalled()
    expect(unresolvedCandidateFamilies(['a'], ['A', 'Missing'])).toEqual(['Missing'])
    expect(lookup).toHaveBeenCalledTimes(1)
  })
})
