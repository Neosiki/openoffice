import { expect, it } from 'vitest'
import { join } from 'node:path'
import { resolveWikiLinks } from '../src/main/wiki-resolve'
it.each(['Plan.v2', 'Release.2026'])('prefers the adjacent %s note', async (name) => {
  const root = join('vault')
  const sibling = join(root, 'sub', name + '.md')
  const hits = await resolveWikiLinks(
    [name],
    { root, fromPath: join(root, 'sub', 'Now.md') },
    {
      isFile: async (p) => p === sibling,
      list: async () => ({ files: [name + '.md'], dirs: [] }),
    },
  )
  expect(hits.get(name)?.path).toBe(sibling)
})
it('still probes a requested image literally', async () => {
  const tried: string[] = []
  await resolveWikiLinks(
    ['x.png'],
    { root: '', fromPath: join('folder', 'Now.md') },
    {
      isFile: async (p) => {
        tried.push(p)
        return false
      },
      list: async () => ({ files: [], dirs: [] }),
    },
  )
  expect(tried).toEqual([join('folder', 'x.png')])
})
