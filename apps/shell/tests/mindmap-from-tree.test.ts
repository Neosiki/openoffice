import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { outlineToSheets, type XmindTopic } from '@genoffice/xmind-engine'
import { mindMapTreeToOutline } from '../src/main/mindmap-from-tree'

const titles = (topic: XmindTopic): unknown => ({
  title: topic.title,
  children: (topic.children?.attached ?? []).map(titles),
})

describe('mindMapTreeToOutline', () => {
  it('writes one sheet named after the root, with the tree as its branches', () => {
    const outline = mindMapTreeToOutline({
      label: '광합성',
      block: 0,
      children: [
        { label: '빛 반응', children: [{ label: '틸라코이드' }] },
        { label: '캘빈 회로', block: 3 },
      ],
    })
    expect(outline).toBe(
      ['# 광합성', '', '- 광합성', '  - 빛 반응', '    - 틸라코이드', '  - 캘빈 회로', ''].join(
        '\n',
      ),
    )
    const sheets = outlineToSheets(outline, { untitled: 'Untitled' })
    expect(sheets).toHaveLength(1)
    expect(sheets[0]!.title).toBe('광합성')
    expect(titles(sheets[0]!.rootTopic)).toEqual({
      title: '광합성',
      children: [
        { title: '빛 반응', children: [{ title: '틸라코이드', children: [] }] },
        { title: '캘빈 회로', children: [] },
      ],
    })
  })

  it('keeps labels that look like outline syntax as plain titles', () => {
    const labels = ['[draft] plan', '<https://example.com>', '(summary) totals', 'C# ##', '> quote']
    const outline = mindMapTreeToOutline({
      label: 'Root #',
      children: labels.map((label) => ({ label })),
    })
    const [sheet] = outlineToSheets(outline, { untitled: 'Untitled' })
    expect(sheet!.title).toBe('Root #')
    expect(sheet!.rootTopic.title).toBe('Root #')
    const kids = sheet!.rootTopic.children?.attached ?? []
    expect(kids.map((k) => k.title)).toEqual(labels)
    expect(kids.every((k) => k.labels === undefined && k.href === undefined)).toBe(true)
  })
})

describe('the shell opens the card as a map', () => {
  const index = readFileSync(
    fileURLToPath(new URL('../src/main/index.ts', import.meta.url)),
    'utf8',
  )
  const start = index.indexOf('setMarkdownOpenMindMapHook(async')
  const hook = index.slice(start, index.indexOf('\n  })', start))

  it('asks for the map editor before anything opens', () => {
    expect(start).toBeGreaterThan(0)
    const asked = hook.indexOf("entrances.editorEntrance('mindmap')")
    expect(asked).toBeGreaterThan(0)
    expect(asked).toBeLessThan(hook.indexOf('openMindmapFromOutline('))
  })

  it("keeps the asking window's Drive mark and project on the new map", () => {
    expect(hook).toContain('driveService?.documents.madeIn(contents, wc.id)')
    expect(hook).toContain('followOpenerProject(contents, ')
  })
})
