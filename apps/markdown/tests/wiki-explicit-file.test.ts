import { expect, it } from 'vitest'
import { join } from 'node:path'
import { resolveWikiLinks } from '../src/main/wiki-resolve'
async function lookup(name: string, files: string[]) {
  const result = await resolveWikiLinks(
    [name],
    { root: 'vault', fromPath: join('vault', 'Here.md') },
    { isFile: async () => false, list: async () => ({ files, dirs: [] }) },
  )
  return result.get(name)
}
it.each(['Map.png', 'Plan.txt', 'Notes.md'])(
  'prefers the explicit file %s over a similarly named note',
  async (name) => {
    expect((await lookup(name, [name + '.md', name]))?.path).toBe(join('vault', name))
  },
)
it('does not open a Markdown note as a missing picture', async () => {
  expect((await lookup('Map.png', ['Map.png.md']))?.found).toBe(false)
})
it('still resolves dotted note stems', async () => {
  expect((await lookup('Plan.v2', ['Plan.v2.md']))?.found).toBe(true)
})
