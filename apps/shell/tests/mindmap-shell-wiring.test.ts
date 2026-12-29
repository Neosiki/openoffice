import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { appForPath } from '../src/main/app-routing'
import { EXT_FAMILY } from '../src/main/recent-files'

const main = readFileSync(join(__dirname, '../src/main/index.ts'), 'utf8')
const home = readFileSync(join(__dirname, '../src/renderer/src/Home.tsx'), 'utf8')

/** the source of a top-level `const NAME = ...` up to the blank line after it */
function literal(source: string, name: string): string {
  const start = source.indexOf(`const ${name}`)
  if (start < 0) throw new Error(`no ${name}`)
  const end = source.indexOf('\n\n', start)
  return source.slice(start, end < 0 ? undefined : end)
}

describe('mind map formats in the shell lists', () => {
  it('names the same formats in every mind map family list', () => {
    const family = `xmind: [${EXT_FAMILY.xmind!.map((ext) => `'${ext}'`).join(', ')}]`
    expect(literal(main, 'SEARCH_EXT_FAMILY')).toContain(family)
    expect(literal(home, 'FILTER_FAMILY')).toContain(family)
  })

  it('shows each of them on the home screen as a mind map', () => {
    for (const ext of EXT_FAMILY.xmind!) {
      expect(appForPath(`plan.${ext}`)).toBe('mindmap')
      expect(literal(home, 'FILE_ICONS')).toContain(`${ext}: iconMindmap`)
      expect(literal(home, 'OPEN_LOCAL_EXTENSIONS')).toContain(`.${ext} /`)
    }
  })
})
